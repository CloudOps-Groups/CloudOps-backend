import { randomBytes, createHash } from "node:crypto";
import { query } from "../config/db";
import type { CustomToolIntegration } from "./customToolIntegrationValidation";
import { createCustomToolConnection, getCustomToolConnectionByIntegrationId, updateCustomToolConnection } from "./customToolConnectionService";

function base64url(buf: Buffer) {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function createPkce() {
  const verifier = base64url(randomBytes(32));
  const challenge = base64url(createHash("sha256").update(verifier).digest());
  return { verifier, challenge };
}

export async function createOAuthState(params: {
  userId: string;
  integrationId: string;
  redirectUri: string;
  codeVerifier: string;
}) {
  const state = base64url(randomBytes(24));
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  await query(
    new Map([["insert", `
      insert into public.custom_tool_oauth_states
        (user_id, integration_id, state, code_verifier, redirect_uri, expires_at)
      values ($1,$2,$3,$4,$5,$6)
    `]]),
    "insert",
    [params.userId, params.integrationId, state, params.codeVerifier, params.redirectUri, expiresAt],
  );
  return state;
}

export async function consumeOAuthState(state: string) {
  const rows = await query<any>(
    new Map([["consume", `
      delete from public.custom_tool_oauth_states
      where state = $1 and expires_at > now()
      returning user_id, integration_id, code_verifier, redirect_uri
    `]]),
    "consume",
    [state],
  );
  return rows[0] ?? null;
}

export async function exchangeOAuthCode(params: {
  tokenUrl: string;
  code: string;
  clientId?: string;
  clientSecret?: string;
  redirectUri: string;
  codeVerifier: string;
}) {
  const body = new URLSearchParams();
  body.set("grant_type", "authorization_code");
  body.set("code", params.code);
  body.set("redirect_uri", params.redirectUri);
  body.set("code_verifier", params.codeVerifier);
  if (params.clientId) body.set("client_id", params.clientId);
  if (params.clientSecret) body.set("client_secret", params.clientSecret);

  const res = await fetch(params.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body,
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error_description || data?.error || `OAuth token exchange failed (${res.status})`);
  }
  return data as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    token_type?: string;
    scope?: string;
  };
}

export async function saveOAuthTokens(params: {
  userId: string;
  integration: CustomToolIntegration;
  clientSecret?: string;
  token: {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    token_type?: string;
    scope?: string;
  };
}) {
  if (!params.token.access_token) {
    throw new Error("OAuth token response missing access_token");
  }

  const credentials: Record<string, unknown> = {
    access_token: params.token.access_token,
    ...(params.token.refresh_token ? { refresh_token: params.token.refresh_token } : {}),
    ...(params.token.token_type ? { token_type: params.token.token_type } : {}),
    ...(params.token.scope ? { scope: params.token.scope } : {}),
    ...(params.token.expires_in ? { expires_at: new Date(Date.now() + params.token.expires_in * 1000).toISOString() } : {}),
    ...(params.clientSecret ? { client_secret: params.clientSecret } : {}),
  };

  const existing = await getCustomToolConnectionByIntegrationId(params.userId, params.integration.id);
  if (existing) {
    // preserve client_secret/refresh_token if not passed this time
    const merged = { ...existing.credentials, ...credentials };
    if (!params.clientSecret && existing.credentials?.client_secret) merged.client_secret = existing.credentials.client_secret;
    if (!params.token.refresh_token && existing.credentials?.refresh_token) merged.refresh_token = existing.credentials.refresh_token;
    return await updateCustomToolConnection(params.userId, params.integration.id, merged as any);
  }

  return await createCustomToolConnection(params.userId, params.integration.id, credentials as any, "OAuth");
}

export async function markOAuthReconnectRequired(userId: string, integrationId: string, reason: string) {
  await query(
    new Map([["mark", `
      update public.custom_tool_connections
      set status = 'error',
          metadata = jsonb_set(coalesce(metadata,'{}'::jsonb), '{oauthReconnectRequired}', 'true'::jsonb) || jsonb_build_object('oauthError', $3::text),
          updated_at = now()
      where user_id = $1 and custom_integration_id = $2
    `]]),
    "mark",
    [userId, integrationId, reason],
  ).catch(() => undefined);
}

export async function clearOAuthReconnectRequired(userId: string, integrationId: string) {
  await query(
    new Map([["clear", `
      update public.custom_tool_connections
      set status = 'connected',
          metadata = (coalesce(metadata,'{}'::jsonb) - 'oauthReconnectRequired' - 'oauthError'),
          updated_at = now()
      where user_id = $1 and custom_integration_id = $2
    `]]),
    "clear",
    [userId, integrationId],
  ).catch(() => undefined);
}

export async function refreshOAuthTokenIfNeeded(params: {
  userId: string;
  integration: CustomToolIntegration;
  credentials: Record<string, unknown>;
}): Promise<Record<string, unknown>> {
  const expiresAt = typeof params.credentials.expires_at === "string" ? Date.parse(params.credentials.expires_at) : NaN;
  const shouldRefresh = Number.isFinite(expiresAt) ? expiresAt - Date.now() < 60_000 : false;
  const refreshToken = typeof params.credentials.refresh_token === "string" ? params.credentials.refresh_token : "";
  if (!shouldRefresh) return params.credentials;
  if (!refreshToken) {
    if (shouldRefresh) await markOAuthReconnectRequired(params.userId, params.integration.id, "missing_refresh_token");
    return params.credentials;
  }

  const tokenUrl = params.integration.authConfig?.tokenUrl;
  if (!tokenUrl) return params.credentials;

  const body = new URLSearchParams();
  body.set("grant_type", "refresh_token");
  body.set("refresh_token", refreshToken);
  const clientId = params.integration.authConfig?.clientId;
  const clientSecret = typeof params.credentials.client_secret === "string" ? params.credentials.client_secret : undefined;
  if (clientId) body.set("client_id", clientId);
  if (clientSecret) body.set("client_secret", clientSecret);

  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body,
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || !data?.access_token) {
    await markOAuthReconnectRequired(params.userId, params.integration.id, data?.error_description || data?.error || "refresh_failed");
    return params.credentials;
  }

  await saveOAuthTokens({
    userId: params.userId,
    integration: params.integration,
    clientSecret,
    token: data,
  });
  await clearOAuthReconnectRequired(params.userId, params.integration.id);

  return {
    ...params.credentials,
    access_token: data.access_token,
    ...(data.refresh_token ? { refresh_token: data.refresh_token } : {}),
    ...(data.token_type ? { token_type: data.token_type } : {}),
    ...(data.expires_in ? { expires_at: new Date(Date.now() + data.expires_in * 1000).toISOString() } : {}),
  };
}

export async function cleanupExpiredOAuthStates(): Promise<void> {
  await query(
    new Map([["cleanup", `delete from public.custom_tool_oauth_states where expires_at <= now()`]]),
    "cleanup",
  );
}

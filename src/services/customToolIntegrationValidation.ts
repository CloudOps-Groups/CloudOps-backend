import { randomUUID } from "node:crypto";

export type CustomAuthType =
  | "none"
  | "bearer"
  | "basic"
  | "custom_header"
  | "oauth";

export interface CustomAuthConfig {
  headerName?: string;
  valuePrefix?: string;
  authorizeUrl?: string;
  tokenUrl?: string;
  scopes?: string;
  clientId?: string;
}

export interface CustomToolIntegration {
  id: string;
  providerId: string;
  name: string;
  description: string;
  sourceType: "mcp_custom";
  mcpUrl: string;
  authType: CustomAuthType;
  authConfig: CustomAuthConfig;
  isEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCustomToolIntegrationInput {
  name: string;
  description?: string;
  mcpUrl: string;
  authType: CustomAuthType;
  authConfig?: CustomAuthConfig;
  isEnabled?: boolean;
}

export interface UpdateCustomToolIntegrationInput {
  name: string;
  description?: string;
  mcpUrl: string;
  authType: CustomAuthType;
  authConfig?: CustomAuthConfig;
  isEnabled?: boolean;
}

export interface ConnectionSchemaField {
  key: string;
  label: string;
  type: string;
  required: boolean;
  secret: boolean;
}

interface AuthStrategy {
  type: CustomAuthType;
  normalizeConfig(authConfig: unknown): CustomAuthConfig;
  connectionSchema(): { fields: ConnectionSchemaField[] };
}

function asTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

const noneAuthStrategy: AuthStrategy = {
  type: "none",
  normalizeConfig: () => ({}),
  connectionSchema: () => ({ fields: [] }),
};

const bearerAuthStrategy: AuthStrategy = {
  type: "bearer",
  normalizeConfig: () => ({}),
  connectionSchema: () => ({
    fields: [
      {
        key: "access_token",
        label: "Access Token",
        type: "password",
        required: true,
        secret: true,
      },
    ],
  }),
};

const basicAuthStrategy: AuthStrategy = {
  type: "basic",
  normalizeConfig: () => ({}),
  connectionSchema: () => ({
    fields: [
      {
        key: "username",
        label: "Username",
        type: "text",
        required: true,
        secret: false,
      },
      {
        key: "password",
        label: "Password / Token",
        type: "password",
        required: true,
        secret: true,
      },
    ],
  }),
};

const customHeaderAuthStrategy: AuthStrategy = {
  type: "custom_header",
  normalizeConfig: (authConfig: unknown) => {
    const raw =
      authConfig && typeof authConfig === "object" && !Array.isArray(authConfig)
        ? (authConfig as Record<string, unknown>)
        : {};

    const headerName = asTrimmedString(raw.headerName) || "Authorization";
    const valuePrefix =
      typeof raw.valuePrefix === "string" ? raw.valuePrefix : "";

    if (!/^[A-Za-z0-9-]+$/.test(headerName)) {
      throw new Error("Header name must contain only letters, numbers, or hyphens");
    }

    if (valuePrefix.length > 128) {
      throw new Error("Header value prefix is too long");
    }

    return { headerName, valuePrefix };
  },
  connectionSchema: () => ({
    fields: [
      {
        key: "header_value",
        label: "Header Value / Token",
        type: "password",
        required: true,
        secret: true,
      },
    ],
  }),
};

function normalizeOptionalUrl(value: unknown, name: string): string | undefined {
  const v = asTrimmedString(value);
  if (!v) return undefined;
  let parsed: URL;
  try { parsed = new URL(v); } catch { throw new Error(`${name} must be a valid URL`); }
  if (!["https:", "http:"].includes(parsed.protocol)) throw new Error(`${name} must use HTTP or HTTPS`);
  if (parsed.username || parsed.password) throw new Error(`${name} must not include credentials`);
  return parsed.toString();
}

const oauthAuthStrategy: AuthStrategy = {
  type: "oauth",
  normalizeConfig: (authConfig: unknown) => {
    const raw =
      authConfig && typeof authConfig === "object" && !Array.isArray(authConfig)
        ? (authConfig as Record<string, unknown>)
        : {};
    const authorizeUrl = normalizeOptionalUrl(raw.authorizeUrl, "OAuth authorize URL");
    const tokenUrl = normalizeOptionalUrl(raw.tokenUrl, "OAuth token URL");
    const scopes = asTrimmedString(raw.scopes);
    const clientId = asTrimmedString(raw.clientId);
    if (!authorizeUrl) throw new Error("OAuth authorize URL is required");
    if (!tokenUrl) throw new Error("OAuth token URL is required");
    if (!clientId) throw new Error("OAuth client ID is required");
    return {
      authorizeUrl,
      tokenUrl,
      clientId,
      ...(scopes ? { scopes } : {}),
    };
  },
  connectionSchema: () => ({
    fields: [
      {
        key: "client_secret",
        label: "OAuth Client Secret (optional for PKCE public apps)",
        type: "password",
        required: false,
        secret: true,
      },
    ],
  }),
};

const AUTH_STRATEGIES: Record<CustomAuthType, AuthStrategy> = {
  none: noneAuthStrategy,
  bearer: bearerAuthStrategy,
  basic: basicAuthStrategy,
  custom_header: customHeaderAuthStrategy,
  oauth: oauthAuthStrategy,
};

export function getAuthStrategy(authType: CustomAuthType): AuthStrategy {
  const strategy = AUTH_STRATEGIES[authType];
  if (!strategy) {
    throw new Error("Unsupported auth type");
  }
  return strategy;
}

function isBlockedIpLiteral(host: string): boolean {
  // IPv4
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const parts = ipv4.slice(1).map((n) => Number(n));
    if (parts.some((n) => n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    return false;
  }
  // IPv6 literal
  if (host.includes(":")) {
    const h = host.toLowerCase();
    if (h === "::1" || h === "::") return true;
    if (h.startsWith("fc") || h.startsWith("fd")) return true; // ULA
    if (h.startsWith("fe80:")) return true; // link-local
    if (h.startsWith("::ffff:")) return isBlockedIpLiteral(h.slice("::ffff:".length));
  }
  return false;
}

function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  return isBlockedIpLiteral(host);
}

export async function assertSafeMcpUrl(value: string): Promise<void> {
  const parsed = new URL(value);
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (isBlockedHostname(host)) {
    throw new Error("MCP URL host is not allowed");
  }
  // DNS resolution check (best-effort SSRF guard).
  if (!isBlockedIpLiteral(host)) {
    const dns = await import("node:dns/promises");
    try {
      const results = await dns.lookup(host, { all: true, verbatim: true });
      if (!results.length) throw new Error("MCP URL host could not be resolved");
      for (const result of results) {
        if (isBlockedHostname(result.address) || isBlockedIpLiteral(result.address.toLowerCase())) {
          throw new Error("MCP URL host is not allowed");
        }
      }
    } catch (error) {
      if (error instanceof Error && error.message === "MCP URL host is not allowed") throw error;
      if (error instanceof Error && error.message === "MCP URL host could not be resolved") throw error;
      // For DNS failures, fail closed.
      throw new Error("MCP URL host could not be resolved");
    }
  }
}

export function normalizeMcpUrl(value: unknown): string {
  const mcpUrl = asTrimmedString(value);

  if (!mcpUrl) {
    throw new Error("MCP URL is required");
  }

  let parsed: URL;
  try {
    parsed = new URL(mcpUrl);
  } catch {
    throw new Error("MCP URL must be a valid URL");
  }

  if (!["https:", "http:"].includes(parsed.protocol)) {
    throw new Error("MCP URL must use HTTP or HTTPS");
  }

  if (parsed.username || parsed.password) {
    throw new Error("MCP URL must not include credentials");
  }

  if (parsed.hash) {
    throw new Error("MCP URL must not include a fragment");
  }

  if (isBlockedHostname(parsed.hostname)) {
    throw new Error("MCP URL host is not allowed");
  }

  return parsed.toString();
}

export function normalizeAuthConfig(
  authType: CustomAuthType,
  authConfig: unknown,
): CustomAuthConfig {
  return getAuthStrategy(authType).normalizeConfig(authConfig);
}

export function normalizeCustomToolIntegrationInput(
  input: CreateCustomToolIntegrationInput | UpdateCustomToolIntegrationInput,
) {
  const name = asTrimmedString(input.name);
  const description = asTrimmedString(input.description);
  const mcpUrl = normalizeMcpUrl(input.mcpUrl);
  const authType = input.authType;
  const strategy = getAuthStrategy(authType);

  if (!name) {
    throw new Error("Connector name is required");
  }

  if (name.length > 100) {
    throw new Error("Connector name is too long");
  }

  if (description.length > 500) {
    throw new Error("Description is too long");
  }

  return {
    name,
    description: description || null,
    mcpUrl,
    authType,
    authConfig: strategy.normalizeConfig(input.authConfig),
    isEnabled: input.isEnabled !== false,
  };
}

export function buildCustomProviderId(id: string = randomUUID()): string {
  return `custom_${id.replace(/-/g, "")}`;
}

export function buildCustomConnectionSchema(authType: CustomAuthType) {
  return getAuthStrategy(authType).connectionSchema();
}

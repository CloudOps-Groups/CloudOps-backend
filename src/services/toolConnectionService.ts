import { query } from "../config/db";
import { TOOL_CONNECTION_SQL } from "../sql/toolConnections";
import { TOOL_INTEGRATION_SQL } from "../sql/toolIntegrations";
import { decryptSecret, encryptSecret } from "./encryption";

export interface ToolConnectionCredentials {
  [key: string]: unknown;
}

interface ToolConnectionField {
  key: string;
  label?: string;
  type?: string;
  required?: boolean;
  secret?: boolean;
}

interface ToolConnectionSchema {
  fields?: ToolConnectionField[];
}

interface ToolConnectionRow {
  id: string;
  integration_id: string;
  connection_name: string;
  metadata: Record<string, unknown>;
  status: string;
  created_at: string;
  updated_at: string;
}

interface ToolConnectionWithSecretRow extends ToolConnectionRow {
  encrypted_credentials: string;
  provider_id: string | null;
}

function mapToolConnection(row: ToolConnectionWithSecretRow) {
  return {
    id: row.id,
    integrationId: row.integration_id,
    providerId: row.provider_id ?? null,
    connectionName: row.connection_name,
    metadata: row.metadata,
    status: row.status,
    credentials: JSON.parse(
      decryptSecret(row.encrypted_credentials),
    ) as ToolConnectionCredentials,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function createToolConnection(
  userId: string,
  integrationId: string,
  credentials: ToolConnectionCredentials,
  connectionName = "Default",
  metadata: Record<string, unknown> = {},
) {
  const encryptedCredentials = encryptSecret(
    JSON.stringify(credentials),
  );

  const [data] = await query<ToolConnectionRow>(
    TOOL_CONNECTION_SQL,
    "create",
    [
      userId,
      integrationId,
      connectionName,
      encryptedCredentials,
      JSON.stringify(metadata),
    ],
  );

  return data;
}

export async function updateToolConnection(
  userId: string,
  integrationId: string,
  credentials: ToolConnectionCredentials,
) {
  const encryptedCredentials = encryptSecret(
    JSON.stringify(credentials),
  );

  const [data] = await query<ToolConnectionRow>(
    TOOL_CONNECTION_SQL,
    "update",
    [
      userId,
      integrationId,
      encryptedCredentials,
      new Date().toISOString(),
    ],
  );

  return data ?? null;
}

export async function getToolConnection(
  userId: string,
  integrationId: string,
) {
  const [data] = await query<ToolConnectionWithSecretRow>(
    TOOL_CONNECTION_SQL,
    "getOne",
    [userId, integrationId],
  );

  if (!data) {
    return null;
  }

  return mapToolConnection(data);
}

export async function getUserToolConnections(
  userId: string,
) {
  const rows = await query<ToolConnectionWithSecretRow>(
    TOOL_CONNECTION_SQL,
    "listConnected",
    [userId],
  );

  return rows.map(mapToolConnection);
}

export async function deleteToolConnection(
  userId: string,
  integrationId: string,
) {
  await query(TOOL_CONNECTION_SQL, "delete", [
    userId,
    integrationId,
  ]);
}

/**
 * Validate credentials against the integration's
 * connection schema before storing them.
 */
export async function validateToolConnectionCredentials(
  integrationId: string,
  credentials: ToolConnectionCredentials,
) {
  const [integration] = await query<{
    id: string;
    provider_id: string;
    connection_schema: ToolConnectionSchema | null;
    is_enabled: boolean;
  }>(TOOL_INTEGRATION_SQL, "getIntegrationById", [
    integrationId,
  ]);

  if (!integration) {
    throw new Error("Tool integration not found");
  }

  if (!integration.is_enabled) {
    throw new Error("Tool integration is disabled");
  }

  const schema = integration.connection_schema ?? {};
  const fields = schema.fields ?? [];

  for (const field of fields) {
    if (!field.required) {
      continue;
    }

    const value = credentials[field.key];

    if (
      value === undefined ||
      value === null ||
      (typeof value === "string" &&
        value.trim().length === 0)
    ) {
      throw new Error(
        `${field.label ?? field.key} is required`,
      );
    }
  }

  return integration;
}

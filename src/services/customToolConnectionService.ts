import { query } from "../config/db";
import { CUSTOM_TOOL_CONNECTION_SQL } from "../sql/customToolConnections";
import { decryptSecret, encryptSecret } from "./encryption";
import {
  buildCustomConnectionSchema,
  getCustomToolIntegrationById,
  getCustomToolIntegrationByProvider,
  type CustomToolIntegration,
} from "./customToolIntegrationService";

export interface CustomToolConnectionCredentials {
  [key: string]: unknown;
}

interface CustomToolConnectionRow {
  id: string;
  custom_integration_id: string;
  connection_name: string;
  metadata: Record<string, unknown>;
  status: string;
  created_at: string;
  updated_at: string;
}

interface CustomToolConnectionWithSecretRow extends CustomToolConnectionRow {
  encrypted_credentials: string;
  provider_id: string | null;
}

function mapRow(row: CustomToolConnectionWithSecretRow) {
  return {
    id: row.id,
    customIntegrationId: row.custom_integration_id,
    providerId: row.provider_id ?? null,
    connectionName: row.connection_name,
    metadata: row.metadata,
    status: row.status,
    credentials: JSON.parse(
      decryptSecret(row.encrypted_credentials),
    ) as CustomToolConnectionCredentials,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function validateCustomToolConnectionCredentials(
  integration: CustomToolIntegration,
  credentials: CustomToolConnectionCredentials,
) {
  const schema = buildCustomConnectionSchema(integration.authType);
  const fields = schema.fields ?? [];

  for (const field of fields) {
    if (!field.required) continue;

    const value = credentials[field.key];
    if (
      value === undefined ||
      value === null ||
      (typeof value === "string" && value.trim().length === 0)
    ) {
      throw new Error(`${field.label ?? field.key} is required`);
    }
  }

  return integration;
}

export async function getCustomToolIntegrationForConnect(
  userId: string,
  providerId: string,
) {
  return getCustomToolIntegrationByProvider(userId, providerId);
}

export async function createCustomToolConnection(
  userId: string,
  customIntegrationId: string,
  credentials: CustomToolConnectionCredentials,
  connectionName = "Default",
  metadata: Record<string, unknown> = {},
) {
  const encryptedCredentials = encryptSecret(JSON.stringify(credentials));

  const [row] = await query<CustomToolConnectionRow>(
    CUSTOM_TOOL_CONNECTION_SQL,
    "create",
    [
      userId,
      customIntegrationId,
      connectionName,
      encryptedCredentials,
      JSON.stringify(metadata),
    ],
  );

  return row;
}

export async function updateCustomToolConnection(
  userId: string,
  customIntegrationId: string,
  credentials: CustomToolConnectionCredentials,
) {
  const encryptedCredentials = encryptSecret(JSON.stringify(credentials));

  const [row] = await query<CustomToolConnectionRow>(
    CUSTOM_TOOL_CONNECTION_SQL,
    "update",
    [userId, customIntegrationId, encryptedCredentials],
  );

  return row ?? null;
}

export async function getCustomToolConnectionByIntegrationId(
  userId: string,
  customIntegrationId: string,
) {
  const [row] = await query<CustomToolConnectionWithSecretRow>(
    CUSTOM_TOOL_CONNECTION_SQL,
    "getOneByIntegrationId",
    [userId, customIntegrationId],
  );

  return row ? mapRow(row) : null;
}

export async function listCustomToolConnections(userId: string) {
  const rows = await query<CustomToolConnectionWithSecretRow>(
    CUSTOM_TOOL_CONNECTION_SQL,
    "listConnectedByUser",
    [userId],
  );

  return rows.map(mapRow);
}

export async function deleteCustomToolConnectionByIntegrationId(
  userId: string,
  customIntegrationId: string,
) {
  await query(CUSTOM_TOOL_CONNECTION_SQL, "deleteByIntegrationId", [
    userId,
    customIntegrationId,
  ]);
}

export async function getCustomToolIntegrationByIdForUser(
  userId: string,
  id: string,
) {
  return getCustomToolIntegrationById(userId, id);
}

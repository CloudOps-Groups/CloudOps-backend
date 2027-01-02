import { query } from "../config/db";
import { CUSTOM_TOOL_INTEGRATION_SQL } from "../sql/customToolIntegrations";
import {
  buildCustomProviderId,
  normalizeCustomToolIntegrationInput,
  type CreateCustomToolIntegrationInput,
  type CustomAuthConfig,
  type CustomAuthType,
  type CustomToolIntegration,
  type UpdateCustomToolIntegrationInput,
} from "./customToolIntegrationValidation";

export type {
  CreateCustomToolIntegrationInput,
  CustomAuthConfig,
  CustomAuthType,
  CustomToolIntegration,
  UpdateCustomToolIntegrationInput,
} from "./customToolIntegrationValidation";

export {
  buildCustomConnectionSchema,
  buildCustomProviderId,
  normalizeAuthConfig,
  normalizeCustomToolIntegrationInput,
  normalizeMcpUrl,
} from "./customToolIntegrationValidation";

interface CustomToolIntegrationRow {
  id: string;
  user_id: string;
  provider_id: string;
  name: string;
  description: string | null;
  source_type: "mcp_custom";
  mcp_url: string;
  auth_type: CustomAuthType;
  auth_config: CustomAuthConfig | null;
  is_enabled: boolean;
  last_tested_at: string | null;
  last_test_status: string | null;
  last_test_tool_count: number | null;
  last_test_error: string | null;
  last_test_tools: string[] | null;
  created_at: string;
  updated_at: string;
}

export type CustomToolIntegrationWithTest = CustomToolIntegration & {
  lastTestedAt: string | null;
  lastTestStatus: string;
  lastTestToolCount: number | null;
  lastTestError: string | null;
  lastTestTools: string[];
};

function mapRow(row: CustomToolIntegrationRow): CustomToolIntegrationWithTest {
  return {
    id: row.id,
    providerId: row.provider_id,
    name: row.name,
    description: row.description ?? "",
    sourceType: row.source_type,
    mcpUrl: row.mcp_url,
    authType: row.auth_type,
    authConfig: row.auth_config ?? {},
    isEnabled: row.is_enabled,
    lastTestedAt: row.last_tested_at ?? null,
    lastTestStatus: row.last_test_status ?? "untested",
    lastTestToolCount: row.last_test_tool_count ?? null,
    lastTestError: row.last_test_error ?? null,
    lastTestTools: Array.isArray(row.last_test_tools) ? row.last_test_tools : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listCustomToolIntegrations(userId: string) {
  const rows = await query<CustomToolIntegrationRow>(
    CUSTOM_TOOL_INTEGRATION_SQL,
    "listByUser",
    [userId],
  );

  return rows.map(mapRow);
}

export async function getCustomToolIntegrationById(
  userId: string,
  id: string,
) {
  const [row] = await query<CustomToolIntegrationRow>(
    CUSTOM_TOOL_INTEGRATION_SQL,
    "getByIdForUser",
    [id, userId],
  );

  return row ? mapRow(row) : null;
}

export async function getCustomToolIntegrationByProvider(
  userId: string,
  providerId: string,
) {
  const [row] = await query<CustomToolIntegrationRow>(
    CUSTOM_TOOL_INTEGRATION_SQL,
    "getByProviderForUser",
    [providerId, userId],
  );

  return row ? mapRow(row) : null;
}

export async function createCustomToolIntegration(
  userId: string,
  input: CreateCustomToolIntegrationInput,
) {
  const normalized = normalizeCustomToolIntegrationInput(input);
  const providerId = buildCustomProviderId();

  const [row] = await query<CustomToolIntegrationRow>(
    CUSTOM_TOOL_INTEGRATION_SQL,
    "create",
    [
      userId,
      providerId,
      normalized.name,
      normalized.description,
      normalized.mcpUrl,
      normalized.authType,
      JSON.stringify(normalized.authConfig),
      normalized.isEnabled,
    ],
  );

  return mapRow(row);
}

export async function updateCustomToolIntegration(
  userId: string,
  id: string,
  input: UpdateCustomToolIntegrationInput,
) {
  const normalized = normalizeCustomToolIntegrationInput(input);

  const [row] = await query<CustomToolIntegrationRow>(
    CUSTOM_TOOL_INTEGRATION_SQL,
    "update",
    [
      id,
      userId,
      normalized.name,
      normalized.description,
      normalized.mcpUrl,
      normalized.authType,
      JSON.stringify(normalized.authConfig),
      normalized.isEnabled,
    ],
  );

  return row ? mapRow(row) : null;
}

export async function deleteCustomToolIntegration(
  userId: string,
  id: string,
) {
  const [row] = await query<{ id: string }>(
    CUSTOM_TOOL_INTEGRATION_SQL,
    "delete",
    [id, userId],
  );

  return row?.id ?? null;
}

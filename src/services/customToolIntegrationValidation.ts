import { randomUUID } from "node:crypto";

export type CustomAuthType =
  | "none"
  | "bearer"
  | "basic"
  | "custom_header";

export interface CustomAuthConfig {
  headerName?: string;
  valuePrefix?: string;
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

const ALLOWED_AUTH_TYPES = new Set<CustomAuthType>([
  "none",
  "bearer",
  "basic",
  "custom_header",
]);

function asTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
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

  return parsed.toString();
}

export function normalizeAuthConfig(
  authType: CustomAuthType,
  authConfig: unknown,
): CustomAuthConfig {
  const raw =
    authConfig && typeof authConfig === "object" && !Array.isArray(authConfig)
      ? (authConfig as Record<string, unknown>)
      : {};

  if (authType !== "custom_header") {
    return {};
  }

  const headerName =
    asTrimmedString(raw.headerName) || "Authorization";
  const valuePrefix =
    typeof raw.valuePrefix === "string" ? raw.valuePrefix : "";

  if (!/^[A-Za-z0-9-]+$/.test(headerName)) {
    throw new Error("Header name must contain only letters, numbers, or hyphens");
  }

  if (valuePrefix.length > 128) {
    throw new Error("Header value prefix is too long");
  }

  return {
    headerName,
    valuePrefix,
  };
}

export function normalizeCustomToolIntegrationInput(
  input: CreateCustomToolIntegrationInput | UpdateCustomToolIntegrationInput,
) {
  const name = asTrimmedString(input.name);
  const description = asTrimmedString(input.description);
  const mcpUrl = normalizeMcpUrl(input.mcpUrl);
  const authType = input.authType;

  if (!name) {
    throw new Error("Connector name is required");
  }

  if (name.length > 100) {
    throw new Error("Connector name is too long");
  }

  if (description.length > 500) {
    throw new Error("Description is too long");
  }

  if (!ALLOWED_AUTH_TYPES.has(authType)) {
    throw new Error("Unsupported auth type");
  }

  return {
    name,
    description: description || null,
    mcpUrl,
    authType,
    authConfig: normalizeAuthConfig(authType, input.authConfig),
    isEnabled: input.isEnabled !== false,
  };
}

export function buildCustomProviderId(id: string = randomUUID()): string {
  return `custom_${id.replace(/-/g, "")}`;
}

export function buildCustomConnectionSchema(authType: CustomAuthType) {
  switch (authType) {
    case "none":
      return { fields: [] };
    case "bearer":
      return {
        fields: [
          {
            key: "access_token",
            label: "Access Token",
            type: "password",
            required: true,
            secret: true,
          },
        ],
      };
    case "basic":
      return {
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
      };
    case "custom_header":
      return {
        fields: [
          {
            key: "header_value",
            label: "Header Value / Token",
            type: "password",
            required: true,
            secret: true,
          },
        ],
      };
  }
}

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

const AUTH_STRATEGIES: Record<CustomAuthType, AuthStrategy> = {
  none: noneAuthStrategy,
  bearer: bearerAuthStrategy,
  basic: basicAuthStrategy,
  custom_header: customHeaderAuthStrategy,
};

export function getAuthStrategy(authType: CustomAuthType): AuthStrategy {
  const strategy = AUTH_STRATEGIES[authType];
  if (!strategy) {
    throw new Error("Unsupported auth type");
  }
  return strategy;
}

function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }

  // Block private/link-local IPv4 literals.
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const parts = ipv4.slice(1).map((n) => Number(n));
    if (parts.some((n) => n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return false;
  }

  // Block common private IPv6 literals.
  if (host.includes(":")) {
    if (host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) {
      return true;
    }
  }

  return false;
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

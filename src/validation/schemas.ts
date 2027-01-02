import { z } from "zod";

const MAX_MESSAGE_LENGTH = 100_000;
const MAX_CONTENT_LENGTH = 200_000;
const MAX_TITLE_LENGTH = 200;
const MAX_CREDENTIAL_LENGTH = 100_000;

function requiredString(label: string, max: number) {
  return z
    .string({ error: `${label} is required` })
    .min(1, `${label} is required`)
    .max(max, `${label} is too long`);
}

function nonBlankString(label: string, max: number) {
  return z
    .string({ error: `${label} is required` })
    .max(max, `${label} is too long`)
    .refine((value) => value.trim().length > 0, {
      message: `${label} is required`,
    });
}

const providerField = requiredString("Provider", 64);
const modelField = requiredString("Model", 200);

// ---------------------------------------------------------------------------
// Params
// ---------------------------------------------------------------------------

export const chatIdParamsSchema = z.object({
  chatId: z.uuid("Invalid chat ID"),
});

export const modelProviderParamsSchema = z.object({
  provider: requiredString("Provider", 64),
});

export const toolSecretParamsSchema = z.object({
  toolId: requiredString("Tool ID", 128),
});

export const toolProviderParamsSchema = z.object({
  providerId: requiredString("Provider ID", 100),
});

export const customToolIntegrationParamsSchema = z.object({
  id: z.uuid("Invalid custom connector ID"),
});

// ---------------------------------------------------------------------------
// Chats
// ---------------------------------------------------------------------------

export const createChatBodySchema = z.object({
  title: requiredString("Chat title", MAX_TITLE_LENGTH).optional(),
  provider: providerField.nullish(),
  model: modelField.nullish(),
});

export const generateChatTitleBodySchema = z.object({
  message: nonBlankString("Message", MAX_MESSAGE_LENGTH),
  provider: providerField.nullish(),
  model: modelField.nullish(),
});

export const updateChatTitleBodySchema = z.object({
  title: z
    .string({ error: "Chat title is required" })
    .trim()
    .min(1, "Chat title is required")
    .max(MAX_TITLE_LENGTH, "Chat title is too long"),
});

export const addMessageBodySchema = z.object({
  role: z.enum(["user", "assistant"], {
    error: "Role must be user or assistant",
  }),
  content: nonBlankString("Content", MAX_CONTENT_LENGTH),
});

// ---------------------------------------------------------------------------
// AI chat
// ---------------------------------------------------------------------------

export const aiChatBodySchema = z.object({
  message: nonBlankString("Message", MAX_MESSAGE_LENGTH),
  chatId: z.uuid("Invalid chat ID").nullish(),
  provider: providerField.nullish(),
  model: modelField.nullish(),
  tools: z
    .array(requiredString("Tool", 100), {
      error: "Tools must be a list",
    })
    .max(50, "Too many tools")
    .nullish(),
});

export const rcaBodySchema = z.object({
  symptom: nonBlankString("Symptom", MAX_MESSAGE_LENGTH),
  service: z.string().trim().max(200, "Service name is too long").nullish(),
  startedAt: z.string().trim().max(64).nullish(),
  lookbackMinutes: z
    .number()
    .int()
    .min(5)
    .max(10080)
    .optional(),
  chatId: z.uuid("Invalid chat ID").nullish(),
  provider: providerField.nullish(),
  model: modelField.nullish(),
});

// ---------------------------------------------------------------------------
// Model tokens
// ---------------------------------------------------------------------------

export const saveModelTokenBodySchema = z.object({
  token: requiredString("Token", 4096),
});

// ---------------------------------------------------------------------------
// Tool secrets
// ---------------------------------------------------------------------------

export const saveToolSecretBodySchema = z.object({
  credentials: z
    .string({ error: "Credentials are required" })
    .min(1, "Credentials are required")
    .max(MAX_CREDENTIAL_LENGTH, "Credentials are too long"),
});

// ---------------------------------------------------------------------------
// Tool connections
// ---------------------------------------------------------------------------

const credentialsRecordSchema = z.record(
  z.string(),
  z.unknown(),
  { error: "Credentials are required" },
);

export const connectToolBodySchema = z.object({
  credentials: credentialsRecordSchema,
  connectionName: z
    .string({ error: "Connection name must be a string" })
    .trim()
    .max(100, "Connection name is too long")
    .optional(),
});

export const updateToolBodySchema = z.object({
  credentials: credentialsRecordSchema,
});

const customAuthTypeSchema = z.enum(["none", "bearer", "basic", "custom_header", "oauth"], {
  error: "Auth type must be none, bearer, basic, custom_header, or oauth",
});

const customAuthConfigObjectSchema = z.object({
  headerName: z.string().trim().max(100).optional(),
  valuePrefix: z.string().max(128).optional(),
  authorizeUrl: z.string().trim().max(2000).optional(),
  tokenUrl: z.string().trim().max(2000).optional(),
  scopes: z.string().trim().max(1000).optional(),
  clientId: z.string().trim().max(500).optional(),
});

const customAuthConfigSchema = z.preprocess((value) => {
  if (typeof value === "string") {
    try { return JSON.parse(value); } catch { return value; }
  }
  return value;
}, customAuthConfigObjectSchema.optional());

export const createCustomToolIntegrationBodySchema = z.object({
  name: nonBlankString("Connector name", 100),
  description: z.string().trim().max(500).optional(),
  mcpUrl: requiredString("MCP URL", 2000),
  authType: customAuthTypeSchema,
  authConfig: customAuthConfigSchema,
  isEnabled: z.boolean().optional(),
});

export const updateCustomToolIntegrationBodySchema =
  createCustomToolIntegrationBodySchema;

export const testCustomToolIntegrationBodySchema = z.object({
  id: z.uuid("Invalid custom connector ID").optional(),
  mcpUrl: requiredString("MCP URL", 2000),
  authType: customAuthTypeSchema,
  authConfig: customAuthConfigSchema,
  credentials: credentialsRecordSchema.optional(),
  useSavedCredentials: z.boolean().optional(),
});

export type ChatIdParams = z.infer<typeof chatIdParamsSchema>;
export type AiChatBody = z.infer<typeof aiChatBodySchema>;
export type AddMessageBody = z.infer<typeof addMessageBodySchema>;
export type CreateCustomToolIntegrationBody = z.infer<typeof createCustomToolIntegrationBodySchema>;

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ZodType } from "zod";

import {
  addMessageBodySchema,
  aiChatBodySchema,
  chatIdParamsSchema,
  connectToolBodySchema,
  createChatBodySchema,
  createCustomToolIntegrationBodySchema,
  customToolIntegrationParamsSchema,
  generateChatTitleBodySchema,
  modelProviderParamsSchema,
  saveModelTokenBodySchema,
  saveToolSecretBodySchema,
  toolProviderParamsSchema,
  toolSecretParamsSchema,
  updateChatTitleBodySchema,
  updateToolBodySchema,
} from "../src/validation/schemas";

const CHAT_ID = "3f1e5d4c-9a7b-4c2d-8e1f-1234567890ab";

function firstError(schema: ZodType, input: unknown): string {
  const result = schema.safeParse(input);

  assert.equal(result.success, false, "expected validation to fail");

  return result.error!.issues[0].message;
}

describe("route param schemas", () => {
  it("accepts a UUID chatId", () => {
    assert.deepEqual(chatIdParamsSchema.parse({ chatId: CHAT_ID }), {
      chatId: CHAT_ID,
    });
  });

  it("rejects a non-UUID chatId", () => {
    assert.equal(
      firstError(chatIdParamsSchema, { chatId: "not-a-uuid" }),
      "Invalid chat ID",
    );
    assert.equal(
      firstError(chatIdParamsSchema, {}),
      "Invalid chat ID",
    );
  });

  it("validates provider, toolId and providerId params", () => {
    assert.deepEqual(
      modelProviderParamsSchema.parse({ provider: "gemini" }),
      { provider: "gemini" },
    );
    assert.equal(
      firstError(modelProviderParamsSchema, { provider: "" }),
      "Provider is required",
    );
    assert.equal(
      firstError(modelProviderParamsSchema, { provider: "x".repeat(65) }),
      "Provider is too long",
    );

    assert.deepEqual(toolSecretParamsSchema.parse({ toolId: "github" }), {
      toolId: "github",
    });
    assert.equal(
      firstError(toolSecretParamsSchema, { toolId: "" }),
      "Tool ID is required",
    );

    assert.deepEqual(
      toolProviderParamsSchema.parse({ providerId: "jenkins" }),
      { providerId: "jenkins" },
    );
    assert.equal(
      firstError(toolProviderParamsSchema, {}),
      "Provider ID is required",
    );
  });
});

describe("aiChatBodySchema", () => {
  it("accepts the frontend payload and strips unknown keys", () => {
    const parsed = aiChatBodySchema.parse({
      message: "hello",
      chatId: CHAT_ID,
      provider: "gemini",
      model: "gemini-2.5-pro",
      tools: ["github"],
      extra: "ignored",
    });

    assert.equal(parsed.message, "hello");
    assert.equal(parsed.chatId, CHAT_ID);
    assert.deepEqual(parsed.tools, ["github"]);
    assert.equal("extra" in parsed, false);
  });

  it("allows omitted or null optional fields", () => {
    const parsed = aiChatBodySchema.parse({
      message: "hello",
      chatId: null,
      provider: null,
      model: null,
      tools: null,
    });

    assert.equal(parsed.chatId, null);
    assert.equal(parsed.provider, null);
  });

  it("rejects missing, blank and oversized messages", () => {
    assert.equal(
      firstError(aiChatBodySchema, {}),
      "Message is required",
    );
    assert.equal(
      firstError(aiChatBodySchema, { message: "   " }),
      "Message is required",
    );
    assert.equal(
      firstError(aiChatBodySchema, { message: "x".repeat(100_001) }),
      "Message is too long",
    );
  });

  it("rejects invalid chatId, provider, model and tools", () => {
    assert.equal(
      firstError(aiChatBodySchema, { message: "hi", chatId: "abc" }),
      "Invalid chat ID",
    );
    assert.equal(
      firstError(aiChatBodySchema, { message: "hi", provider: "" }),
      "Provider is required",
    );
    assert.equal(
      firstError(aiChatBodySchema, { message: "hi", model: "" }),
      "Model is required",
    );
    assert.equal(
      firstError(aiChatBodySchema, { message: "hi", tools: "github" }),
      "Tools must be a list",
    );
    assert.equal(
      firstError(aiChatBodySchema, {
        message: "hi",
        tools: Array.from({ length: 51 }, (_, i) => `tool-${i}`),
      }),
      "Too many tools",
    );
  });
});

describe("chat schemas", () => {
  it("createChatBodySchema accepts defaults and optional fields", () => {
    assert.deepEqual(createChatBodySchema.parse({}), {});
    assert.deepEqual(
      createChatBodySchema.parse({
        title: "New Chat",
        provider: "gemini",
        model: "gemini-2.5-flash",
      }),
      {
        title: "New Chat",
        provider: "gemini",
        model: "gemini-2.5-flash",
      },
    );
    assert.equal(
      firstError(createChatBodySchema, { title: "" }),
      "Chat title is required",
    );
    assert.equal(
      firstError(createChatBodySchema, { title: "x".repeat(201) }),
      "Chat title is too long",
    );
  });

  it("updateChatTitleBodySchema trims and validates the title", () => {
    assert.deepEqual(
      updateChatTitleBodySchema.parse({ title: "  Renamed  " }),
      { title: "Renamed" },
    );
    assert.equal(
      firstError(updateChatTitleBodySchema, { title: "   " }),
      "Chat title is required",
    );
    assert.equal(
      firstError(updateChatTitleBodySchema, {}),
      "Chat title is required",
    );
  });

  it("generateChatTitleBodySchema requires a non-blank message", () => {
    const parsed = generateChatTitleBodySchema.parse({
      message: "hello",
      provider: "ollama",
      model: "llama3",
    });
    assert.equal(parsed.message, "hello");
    assert.equal(
      firstError(generateChatTitleBodySchema, { message: " " }),
      "Message is required",
    );
  });

  it("addMessageBodySchema only allows user and assistant roles", () => {
    assert.deepEqual(
      addMessageBodySchema.parse({ role: "user", content: "hi" }),
      { role: "user", content: "hi" },
    );
    assert.deepEqual(
      addMessageBodySchema.parse({ role: "assistant", content: "hello" }),
      { role: "assistant", content: "hello" },
    );
    assert.equal(
      firstError(addMessageBodySchema, { role: "system", content: "hi" }),
      "Role must be user or assistant",
    );
    assert.equal(
      firstError(addMessageBodySchema, { role: "user", content: "  " }),
      "Content is required",
    );
    assert.equal(
      firstError(addMessageBodySchema, { role: "user" }),
      "Content is required",
    );
  });
});

describe("credential schemas", () => {
  it("saveModelTokenBodySchema requires a string token", () => {
    assert.deepEqual(saveModelTokenBodySchema.parse({ token: "abc" }), {
      token: "abc",
    });
    assert.equal(
      firstError(saveModelTokenBodySchema, {}),
      "Token is required",
    );
    assert.equal(
      firstError(saveModelTokenBodySchema, { token: 123 }),
      "Token is required",
    );
    assert.equal(
      firstError(saveModelTokenBodySchema, { token: "x".repeat(4097) }),
      "Token is too long",
    );
  });

  it("saveToolSecretBodySchema requires a string credential payload", () => {
    assert.deepEqual(
      saveToolSecretBodySchema.parse({ credentials: "{\"a\":1}" }),
      { credentials: "{\"a\":1}" },
    );
    assert.equal(
      firstError(saveToolSecretBodySchema, { credentials: {} }),
      "Credentials are required",
    );
    assert.equal(
      firstError(saveToolSecretBodySchema, {}),
      "Credentials are required",
    );
  });

  it("connectToolBodySchema accepts a credentials object and optional name", () => {
    assert.deepEqual(
      connectToolBodySchema.parse({
        credentials: { personal_access_token: "ghp_x", nested: { a: 1 } },
        connectionName: "  Work  ",
      }),
      {
        credentials: { personal_access_token: "ghp_x", nested: { a: 1 } },
        connectionName: "Work",
      },
    );
    assert.deepEqual(
      connectToolBodySchema.parse({ credentials: { token: "x" } }),
      { credentials: { token: "x" } },
    );
    assert.equal(
      firstError(connectToolBodySchema, { credentials: [] }),
      "Credentials are required",
    );
    assert.equal(
      firstError(connectToolBodySchema, {}),
      "Credentials are required",
    );
    assert.equal(
      firstError(connectToolBodySchema, {
        credentials: { token: "x" },
        connectionName: "x".repeat(101),
      }),
      "Connection name is too long",
    );
  });

  it("updateToolBodySchema requires a credentials object", () => {
    assert.deepEqual(
      updateToolBodySchema.parse({ credentials: { api_token: "x" } }),
      { credentials: { api_token: "x" } },
    );
    assert.equal(
      firstError(updateToolBodySchema, { credentials: "x" }),
      "Credentials are required",
    );
  });
});


describe("custom tool integration schemas", () => {
  it("accepts a Grafana-style bearer connector", () => {
    const parsed = createCustomToolIntegrationBodySchema.parse({
      name: "Grafana Prod",
      description: "Grafana MCP",
      mcpUrl: "https://grafana.example.com/mcp",
      authType: "bearer",
    });

    assert.equal(parsed.name, "Grafana Prod");
    assert.equal(parsed.authType, "bearer");
  });

  it("accepts a Sentry-style custom header connector", () => {
    const parsed = createCustomToolIntegrationBodySchema.parse({
      name: "Sentry",
      mcpUrl: "https://mcp.sentry.dev/mcp",
      authType: "custom_header",
      authConfig: {
        headerName: "Authorization",
        valuePrefix: "Sentry-Bearer ",
      },
    });

    assert.deepEqual(parsed.authConfig, {
      headerName: "Authorization",
      valuePrefix: "Sentry-Bearer ",
    });
  });

  it("accepts OAuth connector config", () => {
    const parsed = createCustomToolIntegrationBodySchema.parse({
      name: "Slack MCP",
      mcpUrl: "https://mcp.slack.com/mcp",
      authType: "oauth",
      authConfig: {
        authorizeUrl: "https://slack.com/oauth/v2/authorize",
        tokenUrl: "https://slack.com/api/oauth.v2.access",
        clientId: "client-id",
        scopes: "channels:read",
      },
    });

    assert.equal(parsed.authType, "oauth");
    assert.equal(parsed.authConfig?.clientId, "client-id");
  });

  it("rejects invalid auth type and invalid id param", () => {
    const body = createCustomToolIntegrationBodySchema.safeParse({
      name: "Bad",
      mcpUrl: "https://example.com/mcp",
      authType: "oauth2",
    });
    assert.equal(body.success, false);

    const params = customToolIntegrationParamsSchema.safeParse({
      id: "not-a-uuid",
    });
    assert.equal(params.success, false);
  });
});

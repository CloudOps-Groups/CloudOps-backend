import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  buildCustomConnectionSchema,
  buildCustomProviderId,
  normalizeAuthConfig,
  normalizeCustomToolIntegrationInput,
  normalizeMcpUrl,
} from "../src/services/customToolIntegrationValidation";

describe("custom tool integration validation", () => {
  it("normalizes MCP URLs and rejects unsafe/invalid URLs", () => {
    assert.equal(
      normalizeMcpUrl("https://grafana.example.com/mcp/"),
      "https://grafana.example.com/mcp/",
    );

    assert.throws(
      () => normalizeMcpUrl("ftp://grafana.example.com/mcp"),
      /HTTP or HTTPS/,
    );

    assert.throws(
      () => normalizeMcpUrl("https://user:pass@grafana.example.com/mcp"),
      /must not include credentials/,
    );

    assert.throws(() => normalizeMcpUrl("http://localhost:8080/mcp"), /not allowed/);
    assert.throws(() => normalizeMcpUrl("http://127.0.0.1/mcp"), /not allowed/);
    assert.throws(() => normalizeMcpUrl("https://192.168.1.10/mcp"), /not allowed/);
  });

  it("builds Grafana-style bearer connector config", () => {
    const normalized = normalizeCustomToolIntegrationInput({
      name: "Grafana Prod",
      mcpUrl: "https://grafana.example.com/mcp",
      authType: "bearer",
      description: "Grafana MCP",
    });

    assert.equal(normalized.authType, "bearer");
    assert.deepEqual(normalized.authConfig, {});
    assert.deepEqual(buildCustomConnectionSchema("bearer"), {
      fields: [
        {
          key: "access_token",
          label: "Access Token",
          type: "password",
          required: true,
          secret: true,
        },
      ],
    });
  });

  it("builds Sentry-style custom header config", () => {
    const normalized = normalizeCustomToolIntegrationInput({
      name: "Sentry",
      mcpUrl: "https://mcp.sentry.dev/mcp",
      authType: "custom_header",
      authConfig: {
        headerName: "Authorization",
        valuePrefix: "Sentry-Bearer ",
      },
    });

    assert.deepEqual(normalized.authConfig, {
      headerName: "Authorization",
      valuePrefix: "Sentry-Bearer ",
    });
    assert.deepEqual(buildCustomConnectionSchema("custom_header"), {
      fields: [
        {
          key: "header_value",
          label: "Header Value / Token",
          type: "password",
          required: true,
          secret: true,
        },
      ],
    });
  });

  it("normalizes custom header defaults and rejects bad header names", () => {
    assert.deepEqual(normalizeAuthConfig("custom_header", {}), {
      headerName: "Authorization",
      valuePrefix: "",
    });

    assert.throws(
      () =>
        normalizeAuthConfig("custom_header", {
          headerName: "Bad Header",
        }),
      /letters, numbers, or hyphens/,
    );
  });

  it("builds basic auth schema for self-hosted services", () => {
    assert.deepEqual(buildCustomConnectionSchema("basic"), {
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
    });
  });

  it("creates stable custom provider ids", () => {
    assert.match(buildCustomProviderId(), /^custom_[a-f0-9]{32}$/);
    assert.equal(
      buildCustomProviderId("123e4567-e89b-12d3-a456-426614174000"),
      "custom_123e4567e89b12d3a456426614174000",
    );
  });

  it("requires OAuth config fields for oauth auth type", () => {
    assert.throws(
      () => normalizeCustomToolIntegrationInput({
        name: "Slack",
        mcpUrl: "https://mcp.slack.com/mcp",
        authType: "oauth",
        authConfig: { clientId: "x" },
      } as any),
      /authorize URL is required/i,
    );

    const normalized = normalizeCustomToolIntegrationInput({
      name: "Slack",
      mcpUrl: "https://mcp.slack.com/mcp",
      authType: "oauth",
      authConfig: {
        authorizeUrl: "https://slack.com/oauth/v2/authorize",
        tokenUrl: "https://slack.com/api/oauth.v2.access",
        clientId: "cid",
        scopes: "channels:read",
      },
    });
    assert.equal(normalized.authType, "oauth");
    assert.equal((normalized.authConfig as any).clientId, "cid");
  });
});

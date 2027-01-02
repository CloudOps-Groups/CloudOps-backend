import { Router } from "express";

import {
  requireAuth,
  AuthenticatedRequest,
} from "../middleware/auth";
import { validateBody, validateParams } from "../middleware/validate";
import {
  connectToolBodySchema,
  createCustomToolIntegrationBodySchema,
  customToolIntegrationParamsSchema,
  testCustomToolIntegrationBodySchema,
  toolProviderParamsSchema,
  updateCustomToolIntegrationBodySchema,
  updateToolBodySchema,
} from "../validation/schemas";
import { logger } from "../lib/logger";

import { query } from "../config/db";
import { TOOL_INTEGRATION_SQL } from "../sql/toolIntegrations";

import {
  createToolConnection,
  deleteToolConnection,
  getUserToolConnections,
  updateToolConnection,
  validateToolConnectionCredentials,
  type ToolConnectionCredentials,
} from "../services/toolConnectionService";
import {
  buildCustomConnectionSchema,
  createCustomToolIntegration,
  deleteCustomToolIntegration,
  getCustomToolIntegrationById,
  getCustomToolIntegrationByProvider,
  listCustomToolIntegrations,
  updateCustomToolIntegration,
} from "../services/customToolIntegrationService";
import { assertSafeMcpUrl, normalizeMcpUrl } from "../services/customToolIntegrationValidation";
import {
  createCustomToolConnection,
  deleteCustomToolConnectionByIntegrationId,
  getCustomToolConnectionByIntegrationId,
  listCustomToolConnections,
  updateCustomToolConnection,
  validateCustomToolConnectionCredentials,
} from "../services/customToolConnectionService";
import { testMCPConnection } from "../services/aiServerService";
import { authenticatedKeyGenerator, createRateLimiter } from "../middleware/rateLimit";
import { env } from "../config/env";
import { cleanupExpiredOAuthStates, clearOAuthReconnectRequired, consumeOAuthState, createOAuthState, createPkce, exchangeOAuthCode, saveOAuthTokens } from "../services/customToolOAuthService";


function normalizeAuthConfig(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}
const router = Router();

const mcpTestRateLimiter = createRateLimiter({
  windowMs: 60_000,
  limit: 10,
  message: "Too many MCP connection tests. Please try again shortly.",
  keyGenerator: authenticatedKeyGenerator,
});

/**
 * GET /api/tools/integrations
 *
 * Returns every enabled tool integration and the
 * current user's connection status.
 *
 * Credentials are never returned to the frontend.
 */
router.get(
  "/integrations",
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;

      if (!userId) {
        return res.status(401).json({
          error: "Unauthorized",
        });
      }

      const integrations = await query<{
        id: string;
        provider_id: string;
        name: string;
        description: string | null;
        source_type: string;
        connection_schema: Record<string, unknown> | null;
        is_enabled: boolean;
      }>(TOOL_INTEGRATION_SQL, "listEnabled");

      const connections =
        await getUserToolConnections(userId);

      const connectionByProvider = new Map(
        connections
          .filter(
            (connection) =>
              connection.providerId !== null,
          )
          .map((connection) => [
            connection.providerId as string,
            connection,
          ]),
      );

      const builtIn = integrations.map(
        (integration) => {
          const connection =
            connectionByProvider.get(
              integration.provider_id,
            );

          return {
            id: integration.id,
            providerId: integration.provider_id,
            name: integration.name,
            description:
              integration.description ?? "",
            sourceType: integration.source_type,
            connectionSchema:
              integration.connection_schema ?? {
                fields: [],
              },
            isEnabled: integration.is_enabled,
            isCustom: false,
            status: connection
              ? connection.status
              : "available",
            connection: connection
              ? {
                  id: connection.id,
                  integrationId:
                    connection.integrationId,
                  providerId:
                    connection.providerId,
                  connectionName:
                    connection.connectionName,
                  status: connection.status,
                  metadata: connection.metadata,
                  createdAt:
                    connection.created_at ??
                    null,
                  updatedAt:
                    connection.updated_at ??
                    null,
                }
              : null,
          };
        },
      );

      const customIntegrations =
        await listCustomToolIntegrations(userId);
      const customConnections =
        await listCustomToolConnections(userId);
      const customConnectionByProvider = new Map(
        customConnections
          .filter((connection) => connection.providerId !== null)
          .map((connection) => [
            connection.providerId as string,
            connection,
          ]),
      );

      const custom = customIntegrations.map((integration) => {
        const connection = customConnectionByProvider.get(
          integration.providerId,
        );

        return {
          id: integration.id,
          providerId: integration.providerId,
          name: integration.name,
          description: integration.description,
          sourceType: integration.sourceType,
          connectionSchema: buildCustomConnectionSchema(
            integration.authType,
          ),
          isEnabled: integration.isEnabled,
          isCustom: true,
          mcpUrl: integration.mcpUrl,
          authType: integration.authType,
          authConfig: integration.authConfig,
          lastTestedAt: (integration as any).lastTestedAt ?? null,
          lastTestStatus: (integration as any).lastTestStatus ?? "untested",
          lastTestToolCount: (integration as any).lastTestToolCount ?? null,
          lastTestError: (integration as any).lastTestError ?? null,
          status: connection ? connection.status : "available",
          connection: connection
            ? {
                id: connection.id,
                integrationId: integration.id,
                providerId: connection.providerId,
                connectionName: connection.connectionName,
                status: connection.status,
                metadata: connection.metadata,
                createdAt: connection.created_at ?? null,
                updatedAt: connection.updated_at ?? null,
              }
            : null,
        };
      });

      return res.json({
        integrations: [...builtIn, ...custom],
      });
    } catch (error) {
      logger.error(
        "Failed to get tool integrations:",
        error,
      );

      return res.status(500).json({
        error: "Failed to get tool integrations",
      });
    }
  },
);

/**
 * GET /api/tools/connections
 *
 * Returns the current user's connected integrations.
 *
 * Credentials are deliberately stripped before
 * returning the response.
 */
router.get(
  "/connections",
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;

      if (!userId) {
        return res.status(401).json({
          error: "Unauthorized",
        });
      }

      const connections =
        await getUserToolConnections(userId);
      const customConnections =
        await listCustomToolConnections(userId);

      return res.json({
        connections: [
          ...connections.map((connection) => ({
            id: connection.id,
            integrationId: connection.integrationId,
            providerId: connection.providerId,
            connectionName: connection.connectionName,
            status: connection.status,
            metadata: connection.metadata,
            isCustom: false,
          })),
          ...customConnections.map((connection) => ({
            id: connection.id,
            integrationId: connection.customIntegrationId,
            providerId: connection.providerId,
            connectionName: connection.connectionName,
            status: connection.status,
            metadata: connection.metadata,
            isCustom: true,
          })),
        ],
      });
    } catch (error) {
      logger.error(
        "Failed to get tool connections:",
        error,
      );

      return res.status(500).json({
        error: "Failed to get tool connections",
      });
    }
  },
);

/**
 * GET /api/tools/custom-integrations
 */
router.get(
  "/custom-integrations",
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const integrations = await listCustomToolIntegrations(userId);
      const connections = await listCustomToolConnections(userId);
      const connectionByProvider = new Map(
        connections
          .filter((c) => c.providerId !== null)
          .map((c) => [c.providerId as string, c]),
      );

      return res.json({
        integrations: integrations.map((integration) => {
          const connection = connectionByProvider.get(integration.providerId);
          return {
            id: integration.id,
            providerId: integration.providerId,
            name: integration.name,
            description: integration.description,
            sourceType: integration.sourceType,
            mcpUrl: integration.mcpUrl,
            authType: integration.authType,
            authConfig: integration.authConfig,
            connectionSchema: buildCustomConnectionSchema(integration.authType),
            isEnabled: integration.isEnabled,
            isCustom: true,
            lastTestedAt: (integration as any).lastTestedAt ?? null,
            lastTestStatus: (integration as any).lastTestStatus ?? "untested",
            lastTestToolCount: (integration as any).lastTestToolCount ?? null,
            lastTestError: (integration as any).lastTestError ?? null,
            status: connection ? connection.status : "available",
            connection: connection
              ? {
                  id: connection.id,
                  integrationId: integration.id,
                  providerId: connection.providerId,
                  connectionName: connection.connectionName,
                  status: connection.status,
                  metadata: connection.metadata,
                  createdAt: connection.created_at ?? null,
                  updatedAt: connection.updated_at ?? null,
                }
              : null,
            createdAt: integration.createdAt,
            updatedAt: integration.updatedAt,
          };
        }),
      });
    } catch (error) {
      logger.error("Failed to list custom tool integrations:", error);
      return res.status(500).json({ error: "Failed to list custom tool integrations" });
    }
  },
);

/**
 * POST /api/tools/custom-integrations
 */
router.post(
  "/custom-integrations",
  requireAuth,
  validateBody(createCustomToolIntegrationBodySchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const mcpUrl = normalizeMcpUrl(req.body.mcpUrl);
      await assertSafeMcpUrl(mcpUrl);
      const integration = await createCustomToolIntegration(userId, { ...req.body, mcpUrl });
      return res.status(201).json({ integration });
    } catch (error) {
      logger.error("Failed to create custom tool integration:", error);
      const message = error instanceof Error ? error.message : "Failed to create custom tool integration";
      const status = message.includes("unique") || message.includes("already exists") ? 409 : 400;
      return res.status(status).json({ error: message });
    }
  },
);

/**
 * PUT /api/tools/custom-integrations/:id
 */
router.put(
  "/custom-integrations/:id",
  requireAuth,
  validateParams(customToolIntegrationParamsSchema),
  validateBody(updateCustomToolIntegrationBodySchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const { id } = req.params as { id: string };
      const existing = await getCustomToolIntegrationById(userId, id);
      if (!existing) {
        return res.status(404).json({ error: "Custom connector not found" });
      }

      const mcpUrl = normalizeMcpUrl(req.body.mcpUrl);
      await assertSafeMcpUrl(mcpUrl);
      const integration = await updateCustomToolIntegration(userId, id, { ...req.body, mcpUrl });
      return res.json({ integration });
    } catch (error) {
      logger.error("Failed to update custom tool integration:", error);
      const message = error instanceof Error ? error.message : "Failed to update custom tool integration";
      return res.status(400).json({ error: message });
    }
  },
);

/**
 * DELETE /api/tools/custom-integrations/:id
 */
router.delete(
  "/custom-integrations/:id",
  requireAuth,
  validateParams(customToolIntegrationParamsSchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const { id } = req.params as { id: string };
      const existing = await getCustomToolIntegrationById(userId, id);
      if (!existing) {
        return res.status(404).json({ error: "Custom connector not found" });
      }

      await deleteCustomToolConnectionByIntegrationId(userId, id);
      await deleteCustomToolIntegration(userId, id);

      return res.json({ success: true });
    } catch (error) {
      logger.error("Failed to delete custom tool integration:", error);
      return res.status(500).json({ error: "Failed to delete custom tool integration" });
    }
  },
);

/**
 * POST /api/tools/custom-integrations/test
 */
router.post(
  "/custom-integrations/test",
  requireAuth,
  mcpTestRateLimiter,
  validateBody(testCustomToolIntegrationBodySchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });

      const mcpUrl = normalizeMcpUrl(req.body.mcpUrl);
      await assertSafeMcpUrl(mcpUrl);

      let credentials = (req.body.credentials ?? {}) as Record<string, unknown>;
      const hasProvidedCredentials = Object.keys(credentials).length > 0;

      if (!hasProvidedCredentials && req.body.id) {
        const existing = await getCustomToolIntegrationById(userId, req.body.id);
        if (!existing) {
          return res.status(404).json({ error: "Custom connector not found" });
        }
        const savedConnection = await getCustomToolConnectionByIntegrationId(userId, req.body.id);
        if (!savedConnection) {
          return res.status(400).json({ error: "No saved credentials found. Enter credentials to test." });
        }
        credentials = savedConnection.credentials as Record<string, unknown>;
      }

      const result = await testMCPConnection({
        mcpUrl,
        authType: req.body.authType,
        authConfig: normalizeAuthConfig(req.body.authConfig),
        credentials,
      });

      return res.json(result);
    } catch (error) {
      logger.error("Failed to test custom MCP connection:", error);
      const message = error instanceof Error ? error.message : "Failed to test MCP connection";
      return res.status(400).json({ error: message });
    }
  },
);

/**
 * POST /api/tools/custom-integrations/:id/oauth/start
 */
router.post(
  "/custom-integrations/:id/oauth/start",
  requireAuth,
  validateParams(customToolIntegrationParamsSchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      if (!userId) return res.status(401).json({ error: "Unauthorized" });
      const { id } = req.params as { id: string };
      const integration = await getCustomToolIntegrationById(userId, id);
      if (!integration) return res.status(404).json({ error: "Custom connector not found" });
      if (integration.authType !== "oauth") return res.status(400).json({ error: "Connector is not configured for OAuth" });

      const authConfig = integration.authConfig || {};
      const authorizeUrl = authConfig.authorizeUrl;
      const tokenUrl = authConfig.tokenUrl;
      const clientId = authConfig.clientId;
      const scopes = authConfig.scopes;
      if (!authorizeUrl || !tokenUrl || !clientId) {
        return res.status(400).json({ error: "OAuth config requires authorizeUrl, tokenUrl, and clientId" });
      }

      await cleanupExpiredOAuthStates().catch(() => undefined);
      const backendBase = `${req.protocol}://${req.get("host")}`;
      const redirectUri = `${backendBase}/api/tools/custom-integrations/oauth/callback`;
      const { verifier, challenge } = createPkce();
      const state = await createOAuthState({
        userId,
        integrationId: id,
        redirectUri,
        codeVerifier: verifier,
      });

      // Optionally store client secret for exchange
      const clientSecret = typeof req.body?.clientSecret === "string" ? req.body.clientSecret : undefined;
      if (clientSecret) {
        const existing = await getCustomToolConnectionByIntegrationId(userId, id);
        if (existing) {
          await updateCustomToolConnection(userId, id, { ...existing.credentials, client_secret: clientSecret } as any);
        } else {
          await createCustomToolConnection(userId, id, { client_secret: clientSecret } as any, "OAuth");
        }
      }

      const url = new URL(authorizeUrl);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("client_id", clientId);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("state", state);
      url.searchParams.set("code_challenge", challenge);
      url.searchParams.set("code_challenge_method", "S256");
      if (scopes) url.searchParams.set("scope", scopes);

      logger.info("OAuth flow started", { providerId: integration.providerId, userId });
      return res.json({ authorizationUrl: url.toString(), state });
    } catch (error) {
      logger.error("Failed to start OAuth flow:", error);
      const message = error instanceof Error ? error.message : "Failed to start OAuth flow";
      return res.status(400).json({ error: message });
    }
  },
);

/**
 * GET /api/tools/custom-integrations/oauth/callback
 */
router.get(
  "/custom-integrations/oauth/callback",
  async (req, res) => {
    try {
      const state = typeof req.query.state === "string" ? req.query.state : "";
      const code = typeof req.query.code === "string" ? req.query.code : "";
      if (!state || !code) return res.status(400).send("Missing OAuth state or code");

      const oauthState = await consumeOAuthState(state);
      if (!oauthState) return res.status(400).send("Invalid or expired OAuth state");

      const integration = await getCustomToolIntegrationById(oauthState.user_id, oauthState.integration_id);
      if (!integration) return res.status(404).send("Connector not found");
      const authConfig = integration.authConfig || {};
      if (!authConfig.tokenUrl) return res.status(400).send("OAuth token URL not configured");

      const existing = await getCustomToolConnectionByIntegrationId(oauthState.user_id, integration.id);
      const clientSecret = typeof existing?.credentials?.client_secret === "string" ? existing.credentials.client_secret : undefined;

      const token = await exchangeOAuthCode({
        tokenUrl: authConfig.tokenUrl,
        code,
        clientId: authConfig.clientId,
        clientSecret,
        redirectUri: oauthState.redirect_uri,
        codeVerifier: oauthState.code_verifier,
      });

      await saveOAuthTokens({
        userId: oauthState.user_id,
        integration,
        clientSecret,
        token,
      });
      await clearOAuthReconnectRequired(oauthState.user_id, integration.id);

      logger.info("OAuth callback success", { providerId: integration.providerId, userId: oauthState.user_id });
      const redirect = new URL(`${env.frontendUrl.replace(/\/$/, "")}/`);
      redirect.searchParams.set("oauth", "success");
      redirect.searchParams.set("provider", integration.providerId);
      return res.redirect(redirect.toString());
    } catch (error) {
      logger.error("OAuth callback failed", { error: error instanceof Error ? error.message : String(error) });
      const redirect = new URL(`${env.frontendUrl.replace(/\/$/, "")}/`);
      redirect.searchParams.set("oauth", "error");
      return res.redirect(redirect.toString());
    }
  },
);

/**
 * POST /api/tools/:providerId/connect
 *
 * Creates a connection for an integration.
 *
 * Credentials are validated against the integration
 * schema and then encrypted before being stored.
 */
router.post(
  "/:providerId/connect",
  requireAuth,
  validateParams(toolProviderParamsSchema),
  validateBody(connectToolBodySchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      const { providerId } = req.params;

      const {
        credentials,
        connectionName,
      } = req.body;

      if (!userId) {
        return res.status(401).json({
          error: "Unauthorized",
        });
      }

      if (
        !providerId ||
        typeof providerId !== "string"
      ) {
        return res.status(400).json({
          error: "Provider ID is required",
        });
      }

      let creds = (credentials && typeof credentials === "object" && !Array.isArray(credentials))
        ? (credentials as ToolConnectionCredentials)
        : null;

      const customIntegration = await getCustomToolIntegrationByProvider(userId, providerId);
      if (customIntegration) {
        const hasProvidedCreds = !!creds && Object.keys(creds).length > 0;
        if (!hasProvidedCreds) {
          const existing = await getCustomToolConnectionByIntegrationId(userId, customIntegration.id);
          if (!existing) {
            return res.status(400).json({ error: "Credentials are required" });
          }
          creds = existing.credentials as ToolConnectionCredentials;
        } else {
          validateCustomToolConnectionCredentials(
            customIntegration,
            creds!,
          );
        }

        // Validate the MCP connection before saving credentials.
        const mcpUrl = normalizeMcpUrl(customIntegration.mcpUrl);
        await assertSafeMcpUrl(mcpUrl);
        await testMCPConnection({
          mcpUrl,
          authType: customIntegration.authType,
          authConfig: normalizeAuthConfig(customIntegration.authConfig),
          credentials: creds as Record<string, unknown>,
        });

        const existing = await getCustomToolConnectionByIntegrationId(
          userId,
          customIntegration.id,
        );

        const result = existing
          ? await updateCustomToolConnection(
              userId,
              customIntegration.id,
              creds as ToolConnectionCredentials,
            )
          : await createCustomToolConnection(
              userId,
              customIntegration.id,
              creds as ToolConnectionCredentials,
              typeof connectionName === "string" && connectionName.trim()
                ? connectionName.trim()
                : "Default",
            );

        if (!result) {
          return res.status(500).json({ error: "Failed to save custom tool connection" });
        }

        return res.status(201).json({
          connection: {
            id: result.id,
            integrationId: customIntegration.id,
            providerId: customIntegration.providerId,
            connectionName: result.connection_name,
            status: result.status,
            metadata: result.metadata,
            createdAt: result.created_at,
            updatedAt: result.updated_at,
          },
        });
      }

      const [integration] = await query<{
        id: string;
        provider_id: string;
      }>(TOOL_INTEGRATION_SQL, "getByProvider", [providerId]);

      if (!integration) {
        return res.status(404).json({
          error: "Tool integration not found",
        });
      }

      if (!creds || Object.keys(creds).length === 0) {
        return res.status(400).json({ error: "Credentials are required" });
      }

      const validatedIntegration =
        await validateToolConnectionCredentials(
          integration.id,
          creds as ToolConnectionCredentials,
        );

      const result =
        await createToolConnection(
          userId,
          validatedIntegration.id,
          creds as ToolConnectionCredentials,
          typeof connectionName === "string" &&
            connectionName.trim()
            ? connectionName.trim()
            : "Default",
        );

      return res.status(201).json({
        connection: {
          id: result.id,
          integrationId:
            result.integration_id,
          providerId:
            validatedIntegration.provider_id,
          connectionName:
            result.connection_name,
          status: result.status,
          metadata: result.metadata,
          createdAt: result.created_at,
          updatedAt: result.updated_at,
        },
      });
    } catch (error) {
      logger.error(
        "Failed to connect tool:",
        error,
      );

      const message = error instanceof Error ? error.message : "Failed to connect tool";
      const status = error instanceof Error ? 400 : 500;
      return res.status(status).json({
        error: message,
      });
    }
  },
);

/**
 * PUT /api/tools/:providerId/connect
 *
 * Replaces credentials on the current user's existing
 * integration connection after validating the new values.
 */
router.put(
  "/:providerId/connect",
  requireAuth,
  validateParams(toolProviderParamsSchema),
  validateBody(updateToolBodySchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      const { providerId } = req.params;
      const { credentials } = req.body;

      if (!userId) {
        return res.status(401).json({
          error: "Unauthorized",
        });
      }

      if (!providerId || typeof providerId !== "string") {
        return res.status(400).json({
          error: "Provider ID is required",
        });
      }

      let creds = (credentials && typeof credentials === "object" && !Array.isArray(credentials))
        ? (credentials as ToolConnectionCredentials)
        : null;

      const customIntegration = await getCustomToolIntegrationByProvider(userId, providerId);
      if (customIntegration) {
        const hasProvidedCreds = !!creds && Object.keys(creds).length > 0;
        if (!hasProvidedCreds) {
          const existing = await getCustomToolConnectionByIntegrationId(userId, customIntegration.id);
          if (!existing) {
            return res.status(400).json({ error: "Credentials are required" });
          }
          creds = existing.credentials as ToolConnectionCredentials;
        } else {
          validateCustomToolConnectionCredentials(
            customIntegration,
            creds!,
          );
        }

        const mcpUrl = normalizeMcpUrl(customIntegration.mcpUrl);
        await assertSafeMcpUrl(mcpUrl);
        await testMCPConnection({
          mcpUrl,
          authType: customIntegration.authType,
          authConfig: normalizeAuthConfig(customIntegration.authConfig),
          credentials: creds as Record<string, unknown>,
        });

        const result = await updateCustomToolConnection(
          userId,
          customIntegration.id,
          creds as ToolConnectionCredentials,
        );
        if (!result) {
          return res.status(404).json({ error: "Tool connection not found" });
        }
        return res.json({
          connection: {
            id: result.id,
            integrationId: customIntegration.id,
            providerId: customIntegration.providerId,
            connectionName: result.connection_name,
            status: result.status,
            metadata: result.metadata,
            createdAt: result.created_at,
            updatedAt: result.updated_at,
          },
        });
      }

      const [integration] = await query<{
        id: string;
        provider_id: string;
      }>(TOOL_INTEGRATION_SQL, "getByProvider", [providerId]);

      if (!integration) {
        return res.status(404).json({
          error: "Tool integration not found",
        });
      }

      if (!creds || Object.keys(creds).length === 0) {
        return res.status(400).json({ error: "Credentials are required" });
      }

      const validatedIntegration =
        await validateToolConnectionCredentials(
          integration.id,
          creds as ToolConnectionCredentials,
        );

      const result = await updateToolConnection(
        userId,
        validatedIntegration.id,
        creds as ToolConnectionCredentials,
      );

      if (!result) {
        return res.status(404).json({
          error: "Tool connection not found",
        });
      }

      return res.json({
        connection: {
          id: result.id,
          integrationId: result.integration_id,
          providerId: validatedIntegration.provider_id,
          connectionName: result.connection_name,
          status: result.status,
          metadata: result.metadata,
          createdAt: result.created_at,
          updatedAt: result.updated_at,
        },
      });
    } catch (error) {
      logger.error("Failed to update tool credentials:", error);

      const message = error instanceof Error ? error.message : "Failed to update tool credentials";
      const status = error instanceof Error ? 400 : 500;
      return res.status(status).json({
        error: message,
      });
    }
  },
);

/**
 * DELETE /api/tools/:providerId/connect
 *
 * Removes the current user's connection.
 */
router.delete(
  "/:providerId/connect",
  requireAuth,
  validateParams(toolProviderParamsSchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      const { providerId } = req.params;

      if (!userId) {
        return res.status(401).json({
          error: "Unauthorized",
        });
      }

      if (
        !providerId ||
        typeof providerId !== "string"
      ) {
        return res.status(400).json({
          error: "Provider ID is required",
        });
      }

      const customIntegration = await getCustomToolIntegrationByProvider(userId, providerId);
      if (customIntegration) {
        await deleteCustomToolConnectionByIntegrationId(userId, customIntegration.id);
        return res.json({ success: true, providerId });
      }

      const [integration] = await query<{
        id: string;
      }>(TOOL_INTEGRATION_SQL, "getByProvider", [providerId]);

      if (!integration) {
        return res.status(404).json({
          error: "Tool integration not found",
        });
      }

      await deleteToolConnection(
        userId,
        integration.id,
      );

      return res.json({
        success: true,
        providerId,
      });
    } catch (error) {
      logger.error(
        "Failed to disconnect tool:",
        error,
      );

      return res.status(500).json({
        error: "Failed to disconnect tool",
      });
    }
  },
);

export default router;
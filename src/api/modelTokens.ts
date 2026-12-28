import { Router } from "express";
import { query } from "../config/db";
import { MODEL_TOKEN_SQL } from "../sql/modelTokens";

import {
  requireAuth,
  AuthenticatedRequest,
} from "../middleware/auth";
import { validateBody, validateParams } from "../middleware/validate";
import {
  modelProviderParamsSchema,
  saveModelTokenBodySchema,
} from "../validation/schemas";
import { logger } from "../lib/logger";

import { saveModelToken } from "../services/modelTokenService";
import { invalidateCachedCredential } from "../services/credentialCache";
import { invalidateCachedModels } from "../services/modelCache";
import { isIP } from "node:net";

const router = Router();

function isValidOllamaBaseUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase().replace(/\.$/, "");

    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      (!url.port || url.port === "443") &&
      (url.pathname === "/" || url.pathname === "") &&
      !url.search &&
      !url.hash &&
      !isIP(hostname) &&
      hostname.includes(".") &&
      hostname !== "localhost" &&
      !hostname.endsWith(".localhost") &&
      !hostname.endsWith(".local") &&
      !hostname.endsWith(".internal")
    );
  } catch {
    return false;
  }
}

router.get(
  "/",
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;

      if (!userId) {
        return res.status(401).json({
          error: "Unauthorized",
        });
      }

      const data = await query<{
        provider: string;
        is_configured: boolean;
      }>(MODEL_TOKEN_SQL, "listConfigured", [
        userId,
      ]);

      return res.json(
        data.map((item) => ({
          provider: item.provider,
          isConfigured: item.is_configured,
        })),
      );
    } catch (error) {
      logger.error(
        "Failed to get configured models:",
        error,
      );

      return res.status(500).json({
        error: "Failed to get configured models",
      });
    }
  },
);

router.post(
  "/:provider",
  requireAuth,
  validateParams(modelProviderParamsSchema),
  validateBody(saveModelTokenBodySchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      const { provider } = req.params;
      const { token } = req.body;

      if (!userId) {
        return res.status(401).json({
          error: "Unauthorized",
        });
      }

      if (!token || typeof token !== "string") {
        return res.status(400).json({
          error: provider === "ollama"
            ? "Ollama HTTPS base URL is required"
            : "Token is required",
        });
      }

      if (!provider || typeof provider !== "string") {
        return res.status(400).json({
          error: "Provider is required",
        });
      }

      const value = token.trim();

      if (
        provider === "ollama" &&
        !isValidOllamaBaseUrl(value)
      ) {
        return res.status(400).json({
          error:
            "Enter a public HTTPS base URL only (for example, https://your-tunnel.example.com). Localhost, IP addresses, paths, credentials, query strings, and custom ports are not allowed.",
        });
      }

      const result = await saveModelToken(
        userId,
        provider,
        value,
      );

      invalidateCachedCredential(userId, provider);
      invalidateCachedModels(userId, provider);

      return res.status(201).json({
        id: result.id,
        provider: result.provider,
        isConfigured: result.is_configured,
      });
    } catch (error) {
      logger.error("Failed to save model token:", error);

      return res.status(500).json({
        error: "Failed to save model token",
      });
    }
  },
);

router.delete(
  "/:provider",
  requireAuth,
  validateParams(modelProviderParamsSchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      const { provider } = req.params;

      if (!userId) {
        return res.status(401).json({
          error: "Unauthorized",
        });
      }

      if (!provider || typeof provider !== "string") {
        return res.status(400).json({
          error: "Provider is required",
        });
      }

      await query(MODEL_TOKEN_SQL, "delete", [
        userId,
        provider,
      ]);

      invalidateCachedCredential(userId, provider);
      invalidateCachedModels(userId, provider);

      return res.json({
        success: true,
        provider,
      });
    } catch (error) {
      logger.error(
        "Failed to delete model token:",
        error,
      );

      return res.status(500).json({
        error: "Failed to delete model token",
      });
    }
  },
);

export default router;
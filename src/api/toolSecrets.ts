import { Router } from "express";
import { query } from "../config/db";
import { TOOL_SECRET_SQL } from "../sql/toolSecrets";

import {
  requireAuth,
  AuthenticatedRequest,
} from "../middleware/auth";
import { validateBody, validateParams } from "../middleware/validate";
import {
  saveToolSecretBodySchema,
  toolSecretParamsSchema,
} from "../validation/schemas";
import { logger } from "../lib/logger";

import {
  saveToolSecret,
} from "../services/toolSecretService";

const router = Router();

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
        tool_id: string;
        is_configured: boolean;
      }>(TOOL_SECRET_SQL, "listConfigured", [
        userId,
      ]);

      return res.json({
        tools: data.map((item) => ({
          toolId: item.tool_id,
          isConfigured: item.is_configured,
        })),
      });
    } catch (error) {
      logger.error(
        "Failed to get configured tools:",
        error,
      );

      return res.status(500).json({
        error: "Failed to get configured tools",
      });
    }
  },
);

router.post(
  "/:toolId",
  requireAuth,
  validateParams(toolSecretParamsSchema),
  validateBody(saveToolSecretBodySchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      const { toolId } = req.params;
      const { credentials } = req.body;

      if (!userId) {
        return res.status(401).json({
          error: "Unauthorized",
        });
      }

      if (!toolId || typeof toolId !== "string") {
        return res.status(400).json({
          error: "Tool ID is required",
        });
      }

      if (
        !credentials ||
        typeof credentials !== "string"
      ) {
        return res.status(400).json({
          error: "Credentials are required",
        });
      }

      const result = await saveToolSecret(
        userId,
        toolId,
        credentials,
      );

      return res.status(201).json({
        id: result.id,
        toolId: result.tool_id,
        isConfigured: result.is_configured,
      });
    } catch (error) {
      logger.error(
        "Failed to save tool secret:",
        error,
      );

      return res.status(500).json({
        error: "Failed to save tool secret",
      });
    }
  },
);

router.delete(
  "/:toolId",
  requireAuth,
  validateParams(toolSecretParamsSchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      const { toolId } = req.params;

      if (!userId) {
        return res.status(401).json({
          error: "Unauthorized",
        });
      }

      if (!toolId) {
        return res.status(400).json({
          error: "Tool ID is required",
        });
      }

      await query(TOOL_SECRET_SQL, "delete", [
        userId,
        toolId,
      ]);

      return res.json({
        success: true,
        toolId,
      });
    } catch (error) {
      logger.error(
        "Failed to delete tool secret:",
        error,
      );

      return res.status(500).json({
        error: "Failed to delete tool secret",
      });
    }
  },
);

export default router;
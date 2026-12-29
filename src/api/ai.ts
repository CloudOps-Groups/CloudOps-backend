import { Router } from "express";
import { requireAuth, AuthenticatedRequest } from "../middleware/auth";
import { validateBody } from "../middleware/validate";
import { aiRateLimiter } from "../middleware/rateLimit";
import { aiChatBodySchema, rcaBodySchema } from "../validation/schemas";
import { logger } from "../lib/logger";
import {
  prepareAIChatRequest,
  prepareRCARequest,
  sendAIChat,
} from "../services/aiChatService";
import {
  AIProviderError,
  openAIChatStream,
  openRCAStream,
} from "../services/aiServerService";
import { getRequestId } from "../types/http";

const router = Router();

router.post(
  "/chat",
  requireAuth,
  aiRateLimiter,
  validateBody(aiChatBodySchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const { message, chatId, provider, model, tools } = req.body;

      const result = await sendAIChat(
        req.userId!,
        message,
        provider,
        model,
        tools,
        chatId,
      );

      return res.json(result);
    } 
    catch (error) {
      logger.error("AI chat error:", error);

      if (error instanceof AIProviderError) {
        return res.status(error.status).json({
          error: error.message,
        });
      }

      return res.status(502).json({
        error: "AI server unavailable",
      });
    }
  },
);

router.post(
  "/chat/stream",
  requireAuth,
  aiRateLimiter,
  validateBody(aiChatBodySchema),
  async (req: AuthenticatedRequest, res) => {
    const abortController = new AbortController();

    try {
      const { message, chatId, provider, model, tools } = req.body;

      const aiRequest = await prepareAIChatRequest(
        req.userId!,
        message,
        provider,
        model,
        tools,
        chatId,
      );

      // Stop the upstream request as soon as the browser disconnects.
      res.on("close", () => {
        if (!res.writableEnded) {
          abortController.abort();
        }
      });

      const upstream = await openAIChatStream(aiRequest, {
        signal: abortController.signal,
      });

      if (res.destroyed || res.writableEnded) {
        upstream.stream.destroy();
        return;
      }

      res.status(200);
      res.setHeader(
        "Content-Type",
        upstream.contentType ??
          "text/event-stream; charset=utf-8",
      );
      res.setHeader(
        "Cache-Control",
        "no-cache, no-transform",
      );
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();

      const finish = () => {
        if (!res.writableEnded) {
          res.end();
        }
      };

      upstream.stream.on("error", (error) => {
        logger.warn("AI stream interrupted", {
          requestId: getRequestId(req),
          error,
        });
        finish();
      });
      upstream.stream.on("aborted", finish);
      upstream.stream.on("close", finish);

      res.on("close", () => {
        if (!upstream.stream.destroyed) {
          upstream.stream.destroy();
        }
      });

      upstream.stream.pipe(res);
    } catch (error) {
      if (res.destroyed || res.writableEnded) {
        return;
      }

      if (res.headersSent) {
        res.end();
        return;
      }

      logger.error("AI chat stream error", error);

      if (error instanceof AIProviderError) {
        res.status(error.status).json({
          error: error.message,
        });
        return;
      }

      res.status(502).json({
        error: "AI server unavailable",
      });
    }
  },
);


router.post(
  "/rca/stream",
  requireAuth,
  aiRateLimiter,
  validateBody(rcaBodySchema),
  async (req: AuthenticatedRequest, res) => {
    const abortController = new AbortController();

    try {
      const {
        symptom,
        service,
        startedAt,
        lookbackMinutes,
        chatId,
        provider,
        model,
      } = req.body;

      const aiRequest = await prepareRCARequest(
        req.userId!,
        symptom,
        provider,
        model,
        chatId,
        service,
        startedAt,
        lookbackMinutes,
      );

      res.on("close", () => {
        if (!res.writableEnded) {
          abortController.abort();
        }
      });

      const upstream = await openRCAStream(aiRequest, {
        signal: abortController.signal,
      });

      if (res.destroyed || res.writableEnded) {
        upstream.stream.destroy();
        return;
      }

      res.status(200);
      res.setHeader(
        "Content-Type",
        upstream.contentType ?? "text/event-stream; charset=utf-8",
      );
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();

      const finish = () => {
        if (!res.writableEnded) {
          res.end();
        }
      };

      upstream.stream.on("error", (error) => {
        logger.warn("RCA stream interrupted", {
          requestId: getRequestId(req),
          error,
        });
        finish();
      });
      upstream.stream.on("aborted", finish);
      upstream.stream.on("close", finish);

      res.on("close", () => {
        if (!upstream.stream.destroyed) {
          upstream.stream.destroy();
        }
      });

      upstream.stream.pipe(res);
    } catch (error) {
      if (res.destroyed || res.writableEnded) {
        return;
      }

      if (res.headersSent) {
        res.end();
        return;
      }

      logger.error("RCA stream error", error);

      if (error instanceof AIProviderError) {
        res.status(error.status).json({
          error: error.message,
        });
        return;
      }

      res.status(502).json({
        error: "AI server unavailable",
      });
    }
  },
);

export default router;

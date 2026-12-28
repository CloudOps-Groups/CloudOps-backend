import { Router } from "express";
import { requireAuth, AuthenticatedRequest } from "../middleware/auth";
import { validateBody } from "../middleware/validate";
import { aiRateLimiter } from "../middleware/rateLimit";
import { aiChatBodySchema } from "../validation/schemas";
import { logger } from "../lib/logger";
import { sendAIChat } from "../services/aiChatService";
import { AIProviderError } from "../services/aiServerService";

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

export default router;
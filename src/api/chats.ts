import { Router } from "express";
import { query } from "../config/db";
import { CHAT_SQL } from "../sql/chats";

import {
  requireAuth,
  AuthenticatedRequest,
} from "../middleware/auth";
import { validateBody, validateParams } from "../middleware/validate";
import { aiRateLimiter } from "../middleware/rateLimit";
import {
  addMessageBodySchema,
  chatIdParamsSchema,
  createChatBodySchema,
  generateChatTitleBodySchema,
  updateChatTitleBodySchema,
} from "../validation/schemas";
import { logger } from "../lib/logger";
import { getRequestId } from "../types/http";

import {
  createChat,
  getUserChats,
  deleteChat,
  getChat,
  updateChatTitle,
} from "../services/chatService";

import {
  addMessage,
  getChatMessages,
} from "../services/messageService";

import {
  createMessageContext,
} from "../services/contextEmbeddingOrchestrator";
import { getModelToken } from "../services/modelTokenService";

import { generateAIChatTitle } from "../services/aiChatService";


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

      const chats = await getUserChats(userId);

      return res.json({ chats });
    } catch (error) {
      logger.error("Failed to get chats:", error);

      return res.status(500).json({
        error: "Failed to get chats",
      });
    }
  },
);

router.post(
  "/",
  requireAuth,
  validateBody(createChatBodySchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;

      if (!userId) {
        return res.status(401).json({
          error: "Unauthorized",
        });
      }

      const {
        title,
        provider,
        model,
      } = req.body;

      const chat = await createChat(
        userId,
        title,
        provider,
        model,
      );

      return res.status(201).json({ chat });
    } catch (error) {
      logger.error("Failed to create chat:", error);

      return res.status(500).json({
        error: "Failed to create chat",
      });
    }
  },
);


router.post(
  "/:chatId/title",
  requireAuth,
  aiRateLimiter,
  validateParams(chatIdParamsSchema),
  validateBody(generateChatTitleBodySchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      const { chatId } = req.params;
      const { message, provider, model } = req.body;

      if (!userId) {
        return res.status(401).json({
          error: "Unauthorized",
        });
      }

      if (!chatId || typeof chatId !== "string") {
        return res.status(400).json({
          error: "Chat ID is required",
        });
      }

      if (!message || typeof message !== "string") {
        return res.status(400).json({
          error: "Message is required",
        });
      }

      const chat = await getChat(userId, chatId);

      if (!chat) {
        return res.status(404).json({
          error: "Chat not found",
        });
      }

      const result = await generateAIChatTitle(
        userId,
        message,
        provider,
        model,
      );

      const title = result.title.trim();

      if (!title) {
        return res.status(502).json({
          error: "AI generated an empty chat title",
        });
      }

      const updatedChat = await updateChatTitle(
        userId,
        chatId,
        title,
      );

      return res.json({
        chat: updatedChat,
      });
    } catch (error) {
      logger.error(
        "Failed to generate chat title:",
        error,
      );

      return res.status(502).json({
        error:
          error instanceof Error
            ? error.message
            : "Failed to generate chat title",
      });
    }
  },
);


router.patch(
  "/:chatId",
  requireAuth,
  validateParams(chatIdParamsSchema),
  validateBody(updateChatTitleBodySchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      const { chatId } = req.params;
      const { title } = req.body;

      if (!userId) {
        return res.status(401).json({
          error: "Unauthorized",
        });
      }

      if (!chatId || typeof chatId !== "string") {
        return res.status(400).json({
          error: "Chat ID is required",
        });
      }

      if (
        typeof title !== "string" ||
        !title.trim()
      ) {
        return res.status(400).json({
          error: "Chat title is required",
        });
      }

      const chat = await updateChatTitle(
        userId,
        chatId,
        title,
      );

      return res.json({ chat });
    } catch (error) {
      logger.error(
        "Failed to update chat title:",
        error,
      );

      return res.status(500).json({
        error:
          error instanceof Error
            ? error.message
            : "Failed to update chat title",
      });
    }
  },
);

router.delete(
  "/:chatId",
  requireAuth,
  validateParams(chatIdParamsSchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      const { chatId } = req.params;

      if (!userId) {
        return res.status(401).json({
          error: "Unauthorized",
        });
      }

      if (!chatId || typeof chatId !== "string") {
        return res.status(400).json({
          error: "Chat ID is required",
        });
      }

      await deleteChat(userId, chatId);

      return res.json({
        success: true,
        chatId,
      });
    } catch (error) {
      logger.error(
        "Failed to delete chat:",
        error,
      );

      return res.status(500).json({
        error: "Failed to delete chat",
      });
    }
  },
);

router.get(
  "/:chatId",
  requireAuth,
  validateParams(chatIdParamsSchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      const { chatId } = req.params;

      if (!userId) {
        return res.status(401).json({
          error: "Unauthorized",
        });
      }

      if (!chatId || typeof chatId !== "string") {
        return res.status(400).json({
          error: "Chat ID is required",
        });
      }

      const chat = await getChat(userId, chatId);

      if (!chat) {
        return res.status(404).json({
          error: "Chat not found",
        });
      }

      return res.json({ chat });
    } catch (error) {
      logger.error("Failed to get chat:", error);

      return res.status(500).json({
        error: "Failed to get chat",
      });
    }
  },
);


router.get(
  "/:chatId/messages",
  requireAuth,
  validateParams(chatIdParamsSchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      const { chatId } = req.params;

      if (!userId) {
        return res.status(401).json({
          error: "Unauthorized",
        });
      }

      if (!chatId || typeof chatId !== "string") {
        return res.status(400).json({
          error: "Chat ID is required",
        });
      }

      const [chat] = await query<{ id: string }>(
        CHAT_SQL,
        "getOwnedChatId",
        [chatId, userId],
      );

      if (!chat) {
        return res.status(404).json({
          error: "Chat not found",
        });
      }

      const messages = await getChatMessages(chatId);

      return res.json({ messages });
    } catch (error) {
      logger.error(
        "Failed to get messages:",
        error,
      );

      return res.status(500).json({
        error: "Failed to get messages",
      });
    }
  },
);

router.post(
  "/:chatId/messages",
  requireAuth,
  validateParams(chatIdParamsSchema),
  validateBody(addMessageBodySchema),
  async (req: AuthenticatedRequest, res) => {
    try {
      const userId = req.userId;
      const { chatId } = req.params;
      const { role, content } = req.body;

      if (!userId) {
        return res.status(401).json({
          error: "Unauthorized",
        });
      }

      if (!chatId || typeof chatId !== "string") {
        return res.status(400).json({
          error: "Chat ID is required",
        });
      }

      if (
        !role ||
        !content ||
        typeof role !== "string" ||
        typeof content !== "string"
      ) {
        return res.status(400).json({
          error: "Role and content are required",
        });
      }

      const [chat] = await query<{ id: string }>(
        CHAT_SQL,
        "getOwnedChatId",
        [chatId, userId],
      );

      if (!chat) {
        return res.status(404).json({
          error: "Chat not found",
        });
      }

      const message = await addMessage(
        chatId,
        role,
        content,
      );

      try {
        const geminiKey = await getModelToken(userId, "gemini").catch(() => null);
        await createMessageContext(
          userId,
          chatId,
          message.id,
          content,
          geminiKey ?? undefined,
        );
      } catch (contextError) {
        // Embedding is optional context index enrichment; never
        // fail the saved message when it is unavailable.
        logger.warn("Message context embedding skipped:", {
          requestId: getRequestId(req),
          error: contextError,
        });
      }

      return res.status(201).json({ message });
    } catch (error) {
      logger.error(
        "Failed to add message:",
        error,
      );

      return res.status(500).json({
        error: "Failed to add message",
      });
    }
  },
);

export default router;
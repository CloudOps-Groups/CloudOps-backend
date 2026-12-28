import {
  searchContext,
} from "./contextService";

import {
  generateContextEmbedding,
} from "./contextEmbeddingService";

import {
  getModelToken,
} from "./modelTokenService";
import { logger } from "../lib/logger";

export async function retrieveContext(
  userId: string,
  chatId: string,
  query: string,
  limit = 5,
) {
  const geminiApiKey = await getModelToken(userId, "gemini");

  if (!geminiApiKey) {
    logger.warn("Context retrieval skipped: no Gemini API key configured", {
      userId,
      chatId,
    });
    return [];
  }

  const embedding = await generateContextEmbedding(query, geminiApiKey);

  const results = await searchContext(
    userId,
    chatId,
    embedding,
    limit,
  );

  logger.info("Context retrieved", {
    userId,
    chatId,
    embeddingLength: embedding.length,
    resultCount: results.length,
  });

  return results;
}
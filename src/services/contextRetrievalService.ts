import {
  searchContext,
} from "./contextService";

import {
  generateContextEmbedding,
} from "./contextEmbeddingService";
import { logger } from "../lib/logger";

export async function retrieveContext(
  userId: string,
  chatId: string,
  query: string,
  apiKey: string,
  limit = 5,
) {
  const embedding = await generateContextEmbedding(query, apiKey);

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
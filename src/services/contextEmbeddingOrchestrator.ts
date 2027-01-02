import {
  saveContextChunk,
} from "./contextService";

import {
  generateContextEmbedding,
} from "./contextEmbeddingService";

export async function createMessageContext(
  userId: string,
  chatId: string,
  messageId: string,
  content: string,
  apiKey?: string,
) {
  if (!apiKey) return null;
  const embedding =
    await generateContextEmbedding(content, apiKey);

  return saveContextChunk(
    userId,
    chatId,
    "message",
    messageId,
    content,
    embedding,
  );
}
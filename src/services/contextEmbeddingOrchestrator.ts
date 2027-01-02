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
) {
  const embedding =
    await generateContextEmbedding(content);

  return saveContextChunk(
    userId,
    chatId,
    "message",
    messageId,
    content,
    embedding,
  );
}
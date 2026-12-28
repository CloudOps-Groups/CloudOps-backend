import { query } from "../config/db";
import { CONTEXT_CHUNK_SQL } from "../sql/contextChunks";

export interface ContextChunk {
  id: string;
  chatId: string;
  sourceType: "message" | "file";
  sourceId: string;
  chunkIndex: number;
  content: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export async function saveContextChunk(
  userId: string,
  chatId: string,
  sourceType: "message" | "file",
  sourceId: string,
  content: string,
  embedding: number[],
  chunkIndex = 0,
  metadata: Record<string, unknown> = {},
): Promise<ContextChunk> {
  const [data] = await query<{
    id: string;
    chat_id: string;
    source_type: "message" | "file";
    source_id: string;
    chunk_index: number;
    content: string;
    metadata: Record<string, unknown> | null;
    created_at: string;
  }>(CONTEXT_CHUNK_SQL, "saveChunk", [
    userId,
    chatId,
    sourceType,
    sourceId,
    chunkIndex,
    content,
    JSON.stringify(embedding),
    JSON.stringify(metadata),
  ]);

  return {
    id: data.id,
    chatId: data.chat_id,
    sourceType: data.source_type,
    sourceId: data.source_id,
    chunkIndex: data.chunk_index,
    content: data.content,
    metadata: data.metadata ?? {},
    createdAt: data.created_at,
  };
}

export async function searchContext(
  userId: string,
  chatId: string,
  embedding: number[],
  limit = 5,
) {
  const rows = await query<{
    content: string;
    similarity: number;
  }>(CONTEXT_CHUNK_SQL, "search", [
    JSON.stringify(embedding),
    userId,
    chatId,
    limit,
  ]);

  return rows ?? [];
}

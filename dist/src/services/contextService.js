"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.saveContextChunk = saveContextChunk;
exports.searchContext = searchContext;
const supabase_1 = require("../config/supabase");
async function saveContextChunk(userId, chatId, sourceType, sourceId, content, embedding, chunkIndex = 0, metadata = {}) {
    const { data, error } = await supabase_1.supabase
        .from("context_chunks")
        .upsert({
        user_id: userId,
        chat_id: chatId,
        source_type: sourceType,
        source_id: sourceId,
        chunk_index: chunkIndex,
        content,
        embedding,
        metadata,
    }, {
        onConflict: "source_type,source_id,chunk_index",
    })
        .select(`
      id,
      chat_id,
      source_type,
      source_id,
      chunk_index,
      content,
      metadata,
      created_at
      `)
        .single();
    if (error) {
        throw new Error(`Failed to save context chunk: ${error.message}`);
    }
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
async function searchContext(userId, chatId, embedding, limit = 5) {
    const { data, error } = await supabase_1.supabase.rpc("match_context_chunks", {
        query_embedding: embedding,
        match_user_id: userId,
        match_chat_id: chatId,
        match_count: limit,
    });
    if (error) {
        throw new Error(`Failed to search context: ${error.message}`);
    }
    return data ?? [];
}

export const CONTEXT_CHUNK_SQL = new Map<string, string>([
  [
    "saveChunk",
    `
      insert into public.context_chunks
        (user_id, chat_id, source_type, source_id, chunk_index,
         content, embedding, metadata)
      values ($1, $2, $3, $4, $5, $6, $7::vector, $8::jsonb)
      on conflict (source_type, source_id, chunk_index)
      do update set
        user_id = excluded.user_id,
        chat_id = excluded.chat_id,
        content = excluded.content,
        embedding = excluded.embedding,
        metadata = excluded.metadata
      returning
        id, chat_id, source_type, source_id, chunk_index,
        content, metadata, created_at
    `,
  ],
  [
    "search",
    `
      select *
      from public.match_context_chunks(
        query_embedding => $1::vector,
        match_user_id => $2::uuid,
        match_chat_id => $3::uuid,
        match_count => $4::int
      )
    `,
  ],
]);

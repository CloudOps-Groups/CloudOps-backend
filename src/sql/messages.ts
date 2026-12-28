export const MESSAGE_SQL = new Map<string, string>([
  [
    "add",
    `
      insert into public.messages (chat_id, role, content)
      values ($1, $2, $3)
      returning id, chat_id, role, content, created_at
    `,
  ],
  [
    "listByChat",
    `
      select id, chat_id, role, content, created_at
      from public.messages
      where chat_id = $1
      order by created_at asc
    `,
  ],
]);

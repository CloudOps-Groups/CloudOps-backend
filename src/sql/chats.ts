export const CHAT_SQL = new Map<string, string>([
  [
    "create",
    `
      insert into public.chats (user_id, title, provider, model)
      values ($1, $2, $3, $4)
      returning id, title, provider, model, created_at, updated_at
    `,
  ],
  [
    "listByUser",
    `
      select id, title, provider, model, created_at, updated_at
      from public.chats
      where user_id = $1
      order by updated_at desc
    `,
  ],
  [
    "getById",
    `
      select id, title, provider, model, created_at, updated_at
      from public.chats
      where id = $1 and user_id = $2
      limit 1
    `,
  ],
  [
    "getOwnedChatId",
    `
      select id
      from public.chats
      where id = $1 and user_id = $2
      limit 1
    `,
  ],
  [
    "updateTitle",
    `
      update public.chats
      set title = $3, updated_at = $4
      where id = $1 and user_id = $2
      returning id, title, provider, model, created_at, updated_at
    `,
  ],
  [
    "delete",
    `
      delete from public.chats
      where id = $1 and user_id = $2
      returning id
    `,
  ],
]);

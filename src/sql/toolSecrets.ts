export const TOOL_SECRET_SQL = new Map<string, string>([
  [
    "save",
    `
      insert into public.tool_secrets
        (user_id, tool_id, encrypted_credentials, is_configured, updated_at)
      values ($1, $2, $3, true, $4)
      on conflict (user_id, tool_id)
      do update set
        encrypted_credentials = excluded.encrypted_credentials,
        is_configured = true,
        updated_at = excluded.updated_at
      returning id, tool_id, is_configured
    `,
  ],
  [
    "get",
    `
      select encrypted_credentials
      from public.tool_secrets
      where user_id = $1 and tool_id = $2
      limit 1
    `,
  ],
  [
    "listConfigured",
    `
      select tool_id, is_configured
      from public.tool_secrets
      where user_id = $1
    `,
  ],
  [
    "delete",
    `
      delete from public.tool_secrets
      where user_id = $1 and tool_id = $2
      returning id
    `,
  ],
]);

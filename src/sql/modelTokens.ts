export const MODEL_TOKEN_SQL = new Map<string, string>([
  [
    "save",
    `
      insert into public.model_api_tokens
        (user_id, provider, encrypted_token, is_configured, updated_at)
      values ($1, $2, $3, true, $4)
      on conflict (user_id, provider)
      do update set
        encrypted_token = excluded.encrypted_token,
        is_configured = true,
        updated_at = excluded.updated_at
      returning id, provider, is_configured
    `,
  ],
  [
    "get",
    `
      select encrypted_token
      from public.model_api_tokens
      where user_id = $1 and provider = $2
      limit 1
    `,
  ],
  [
    "listConfigured",
    `
      select provider, is_configured
      from public.model_api_tokens
      where user_id = $1
    `,
  ],
  [
    "delete",
    `
      delete from public.model_api_tokens
      where user_id = $1 and provider = $2
      returning id
    `,
  ],
]);

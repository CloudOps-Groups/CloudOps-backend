export const TOOL_CONNECTION_SQL = new Map<string, string>([
  [
    "create",
    `
      insert into public.tool_connections
        (user_id, integration_id, connection_name, encrypted_credentials, metadata)
      values ($1, $2, $3, $4, $5::jsonb)
      returning
        id, integration_id, connection_name, metadata,
        status, created_at, updated_at
    `,
  ],
  [
    "update",
    `
      update public.tool_connections
      set encrypted_credentials = $3, updated_at = $4
      where user_id = $1
        and integration_id = $2
        and status = 'connected'
      returning
        id, integration_id, connection_name, metadata,
        status, created_at, updated_at
    `,
  ],
  [
    "getOne",
    `
      select
        tc.id,
        tc.integration_id,
        tc.connection_name,
        tc.encrypted_credentials,
        tc.metadata,
        tc.status,
        tc.created_at,
        tc.updated_at,
        ti.provider_id
      from public.tool_connections tc
      left join public.tool_integrations ti
        on ti.id = tc.integration_id
      where tc.user_id = $1
        and tc.integration_id = $2
        and tc.status = 'connected'
      limit 1
    `,
  ],
  [
    "listConnected",
    `
      select
        tc.id,
        tc.integration_id,
        tc.connection_name,
        tc.encrypted_credentials,
        tc.metadata,
        tc.status,
        tc.created_at,
        tc.updated_at,
        ti.provider_id
      from public.tool_connections tc
      left join public.tool_integrations ti
        on ti.id = tc.integration_id
      where tc.user_id = $1
        and tc.status = 'connected'
      order by tc.created_at desc
    `,
  ],
  [
    "delete",
    `
      delete from public.tool_connections
      where user_id = $1 and integration_id = $2
      returning id
    `,
  ],
]);

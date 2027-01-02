export const CUSTOM_TOOL_CONNECTION_SQL = new Map<string, string>([
  [
    "create",
    `
      insert into public.custom_tool_connections
        (user_id, custom_integration_id, connection_name, encrypted_credentials, metadata)
      values ($1, $2, $3, $4, $5::jsonb)
      returning
        id, custom_integration_id, connection_name, metadata,
        status, created_at, updated_at
    `,
  ],
  [
    "update",
    `
      update public.custom_tool_connections
      set encrypted_credentials = $3, updated_at = now()
      where user_id = $1
        and custom_integration_id = $2
        and status = 'connected'
      returning
        id, custom_integration_id, connection_name, metadata,
        status, created_at, updated_at
    `,
  ],
  [
    "getOneByIntegrationId",
    `
      select
        ctc.id,
        ctc.custom_integration_id,
        ctc.connection_name,
        ctc.encrypted_credentials,
        ctc.metadata,
        ctc.status,
        ctc.created_at,
        ctc.updated_at,
        cti.provider_id
      from public.custom_tool_connections ctc
      join public.custom_tool_integrations cti
        on cti.id = ctc.custom_integration_id
      where ctc.user_id = $1
        and ctc.custom_integration_id = $2
        and ctc.status = 'connected'
      limit 1
    `,
  ],
  [
    "listConnectedByUser",
    `
      select
        ctc.id,
        ctc.custom_integration_id,
        ctc.connection_name,
        ctc.encrypted_credentials,
        ctc.metadata,
        ctc.status,
        ctc.created_at,
        ctc.updated_at,
        cti.provider_id
      from public.custom_tool_connections ctc
      join public.custom_tool_integrations cti
        on cti.id = ctc.custom_integration_id
      where ctc.user_id = $1
        and ctc.status = 'connected'
      order by ctc.created_at desc
    `,
  ],
  [
    "deleteByIntegrationId",
    `
      delete from public.custom_tool_connections
      where user_id = $1 and custom_integration_id = $2
      returning id
    `,
  ],
]);

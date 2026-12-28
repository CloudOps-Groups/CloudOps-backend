export const TOOL_INTEGRATION_SQL = new Map<string, string>([
  [
    "listEnabled",
    `
      select
        id, provider_id, name, description,
        source_type, connection_schema, is_enabled
      from public.tool_integrations
      where is_enabled = true
      order by name
    `,
  ],
  [
    "getByProvider",
    `
      select id, provider_id
      from public.tool_integrations
      where provider_id = $1
      limit 1
    `,
  ],
  [
    "getIntegrationById",
    `
      select id, provider_id, connection_schema, is_enabled
      from public.tool_integrations
      where id = $1
      limit 1
    `,
  ],
]);

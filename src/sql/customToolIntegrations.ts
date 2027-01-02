export const CUSTOM_TOOL_INTEGRATION_SQL = new Map<string, string>([
  [
    "listByUser",
    `
      select
        id, user_id, provider_id, name, description,
        source_type, mcp_url, auth_type, auth_config,
        is_enabled, last_tested_at, last_test_status, last_test_tool_count, last_test_error, last_test_tools, created_at, updated_at
      from public.custom_tool_integrations
      where user_id = $1
      order by created_at desc
    `,
  ],
  [
    "getByIdForUser",
    `
      select
        id, user_id, provider_id, name, description,
        source_type, mcp_url, auth_type, auth_config,
        is_enabled, last_tested_at, last_test_status, last_test_tool_count, last_test_error, last_test_tools, created_at, updated_at
      from public.custom_tool_integrations
      where id = $1 and user_id = $2
      limit 1
    `,
  ],
  [
    "getByProviderForUser",
    `
      select
        id, user_id, provider_id, name, description,
        source_type, mcp_url, auth_type, auth_config,
        is_enabled, last_tested_at, last_test_status, last_test_tool_count, last_test_error, last_test_tools, created_at, updated_at
      from public.custom_tool_integrations
      where provider_id = $1 and user_id = $2
      limit 1
    `,
  ],
  [
    "create",
    `
      insert into public.custom_tool_integrations
        (user_id, provider_id, name, description, source_type, mcp_url, auth_type, auth_config, is_enabled)
      values ($1, $2, $3, $4, 'mcp_custom', $5, $6, $7::jsonb, $8)
      returning
        id, user_id, provider_id, name, description,
        source_type, mcp_url, auth_type, auth_config,
        is_enabled, last_tested_at, last_test_status, last_test_tool_count, last_test_error, last_test_tools, created_at, updated_at
    `,
  ],
  [
    "update",
    `
      update public.custom_tool_integrations
      set
        name = $3,
        description = $4,
        mcp_url = $5,
        auth_type = $6,
        auth_config = $7::jsonb,
        is_enabled = $8,
        updated_at = now()
      where id = $1 and user_id = $2
      returning
        id, user_id, provider_id, name, description,
        source_type, mcp_url, auth_type, auth_config,
        is_enabled, last_tested_at, last_test_status, last_test_tool_count, last_test_error, last_test_tools, created_at, updated_at
    `,
  ],
  [
    "delete",
    `
      delete from public.custom_tool_integrations
      where id = $1 and user_id = $2
      returning id
    `,
  ],
  [
    "updateTestResult",
    `
      update public.custom_tool_integrations
      set
        last_tested_at = now(),
        last_test_status = $3,
        last_test_tool_count = $4,
        last_test_error = $5,
        last_test_tools = $6::jsonb,
        updated_at = now()
      where id = $1 and user_id = $2
      returning id
    `,
  ],
]);

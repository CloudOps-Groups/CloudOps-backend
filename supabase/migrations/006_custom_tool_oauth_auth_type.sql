-- Allow OAuth auth type for custom MCP connectors.

alter table public.custom_tool_integrations
  drop constraint if exists custom_tool_integrations_auth_type_check;

alter table public.custom_tool_integrations
  add constraint custom_tool_integrations_auth_type_check
  check (auth_type in ('none', 'bearer', 'basic', 'custom_header', 'oauth'));

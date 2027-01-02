alter table public.custom_tool_integrations
  add column if not exists last_tested_at timestamptz,
  add column if not exists last_test_status text not null default 'untested',
  add column if not exists last_test_tool_count integer,
  add column if not exists last_test_error text,
  add column if not exists last_test_tools jsonb not null default '[]'::jsonb;

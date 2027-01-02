-- Phase 2 (Custom Connectors): encrypted credentials for user-defined MCP connectors.

create table if not exists public.custom_tool_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  custom_integration_id uuid not null
    references public.custom_tool_integrations (id) on delete cascade,
  connection_name text not null default 'Default',
  encrypted_credentials text not null,
  metadata jsonb not null default '{}'::jsonb,
  status text not null default 'connected'
    check (status in ('connected', 'error', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, custom_integration_id, connection_name)
);

create index if not exists custom_tool_connections_user_idx
  on public.custom_tool_connections (user_id);

create index if not exists custom_tool_connections_integration_idx
  on public.custom_tool_connections (custom_integration_id);

alter table public.custom_tool_connections enable row level security;

drop policy if exists "Users can view their own custom tool connections"
  on public.custom_tool_connections;
drop policy if exists "Users can insert their own custom tool connections"
  on public.custom_tool_connections;
drop policy if exists "Users can update their own custom tool connections"
  on public.custom_tool_connections;
drop policy if exists "Users can delete their own custom tool connections"
  on public.custom_tool_connections;

create policy "Users can view their own custom tool connections"
  on public.custom_tool_connections
  for select
  using (auth.uid() = user_id);

create policy "Users can insert their own custom tool connections"
  on public.custom_tool_connections
  for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own custom tool connections"
  on public.custom_tool_connections
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their own custom tool connections"
  on public.custom_tool_connections
  for delete
  using (auth.uid() = user_id);

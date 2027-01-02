-- Phase 1 (Custom Connectors): user-defined MCP connector definitions.
-- Stores non-secret connector config only. Secrets remain in tool_connections.

create table if not exists public.custom_tool_integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider_id text not null,
  name text not null,
  description text,
  source_type text not null default 'mcp_custom'
    check (source_type in ('mcp_custom')),
  mcp_url text not null,
  auth_type text not null
    check (auth_type in ('none', 'bearer', 'basic', 'custom_header')),
  auth_config jsonb not null default '{}'::jsonb,
  is_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint custom_tool_integrations_user_provider_unique
    unique (user_id, provider_id),
  constraint custom_tool_integrations_user_name_unique
    unique (user_id, name)
);

create index if not exists custom_tool_integrations_user_idx
  on public.custom_tool_integrations (user_id);

create index if not exists custom_tool_integrations_provider_idx
  on public.custom_tool_integrations (provider_id);

alter table public.custom_tool_integrations enable row level security;

drop policy if exists "Users can view their own custom tool integrations"
  on public.custom_tool_integrations;
drop policy if exists "Users can insert their own custom tool integrations"
  on public.custom_tool_integrations;
drop policy if exists "Users can update their own custom tool integrations"
  on public.custom_tool_integrations;
drop policy if exists "Users can delete their own custom tool integrations"
  on public.custom_tool_integrations;

create policy "Users can view their own custom tool integrations"
  on public.custom_tool_integrations
  for select
  using (auth.uid() = user_id);

create policy "Users can insert their own custom tool integrations"
  on public.custom_tool_integrations
  for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own custom tool integrations"
  on public.custom_tool_integrations
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their own custom tool integrations"
  on public.custom_tool_integrations
  for delete
  using (auth.uid() = user_id);

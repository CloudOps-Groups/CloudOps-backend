-- Baseline schema for CloudOps backend (pre-Feature 1).
-- Idempotent: safe to run on the existing production database (no-op)
-- and on a fresh Supabase project (creates all existing tables).
-- Run before 001_service_health_checks.sql.

create extension if not exists vector;

-- ---------------------------------------------------------------------------
-- users (profile row created on auth.users insert via handle_new_user)
-- ---------------------------------------------------------------------------
create table if not exists public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.users enable row level security;

drop policy if exists "Users can view own profile" on public.users;

create policy "Users can view own profile"
  on public.users
  for select
  using (auth.uid() = id);

-- ---------------------------------------------------------------------------
-- chats
-- ---------------------------------------------------------------------------
create table if not exists public.chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  title text not null default 'New Chat',
  provider text,
  model text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_chats_user_id on public.chats (user_id);

alter table public.chats enable row level security;

drop policy if exists "Users can manage own chats" on public.chats;

create policy "Users can manage own chats"
  on public.chats
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- messages
-- ---------------------------------------------------------------------------
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.chats (id) on delete cascade,
  role text not null,
  content text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_chat_id on public.messages (chat_id);
create index if not exists idx_messages_created_at on public.messages (created_at);

alter table public.messages enable row level security;

drop policy if exists "Users can manage messages in own chats" on public.messages;

create policy "Users can manage messages in own chats"
  on public.messages
  for all
  using (
    exists (
      select 1
      from public.chats
      where public.chats.id = public.messages.chat_id
        and public.chats.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1
      from public.chats
      where public.chats.id = public.messages.chat_id
        and public.chats.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- model_api_tokens
-- ---------------------------------------------------------------------------
create table if not exists public.model_api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  provider text not null,
  encrypted_token text not null,
  is_configured boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create index if not exists idx_model_api_tokens_user_id
  on public.model_api_tokens (user_id);

alter table public.model_api_tokens enable row level security;

drop policy if exists "Users can manage own model tokens" on public.model_api_tokens;

create policy "Users can manage own model tokens"
  on public.model_api_tokens
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- tool_integrations (catalog of available MCP/custom tool providers)
-- ---------------------------------------------------------------------------
create table if not exists public.tool_integrations (
  id uuid primary key default gen_random_uuid(),
  provider_id text not null unique,
  name text not null,
  description text,
  source_type text not null check (source_type in ('custom', 'mcp')),
  connection_schema jsonb not null default '{}'::jsonb,
  is_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists tool_integrations_provider_idx
  on public.tool_integrations (provider_id);

alter table public.tool_integrations enable row level security;

insert into public.tool_integrations
  (id, provider_id, name, description, source_type, connection_schema, is_enabled)
values
  (
    '808223e0-484c-480a-82ec-943a3892ad7a',
    'github',
    'GitHub',
    'GitHub repositories, commits, pull requests, issues, and actions.',
    'mcp',
    '{"fields":[{"key":"personal_access_token","type":"password","label":"Personal Access Token","secret":true,"required":true}]}'::jsonb,
    true
  ),
  (
    '386dfcc2-f009-4d79-9830-78095c09ba0a',
    'jenkins',
    'Jenkins',
    'Jenkins CI/CD pipelines, jobs, builds, logs, and automation.',
    'mcp',
    '{"fields":[{"key":"jenkins_url","type":"text","label":"Jenkins URL","secret":false,"required":true},{"key":"username","type":"text","label":"Jenkins Username","secret":false,"required":true},{"key":"api_token","type":"password","label":"Jenkins API Token","secret":true,"required":true}]}'::jsonb,
    true
  ),
  (
    '3c83f4b3-ac8d-4b7d-b087-0ef3f6e706f1',
    'kubernetes',
    'Kubernetes',
    'Kubernetes cluster management, pods, deployments, services, namespaces, events and logs.',
    'mcp',
    '{"fields":[{"key":"mcp_server_url","type":"text","label":"Kubernetes MCP Server URL","secret":false,"required":true},{"key":"service_account_token","type":"password","label":"ServiceAccount Bearer Token","secret":true,"required":true},{"key":"namespace","type":"text","label":"Default Namespace (Optional)","secret":false,"required":false}]}'::jsonb,
    true
  )
on conflict (provider_id) do nothing;

-- ---------------------------------------------------------------------------
-- tool_connections (user-configured connections to tool integrations)
-- ---------------------------------------------------------------------------
create table if not exists public.tool_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  integration_id uuid not null
    references public.tool_integrations (id) on delete cascade,
  connection_name text not null default 'Default',
  encrypted_credentials text not null,
  metadata jsonb not null default '{}'::jsonb,
  status text not null default 'connected'
    check (status in ('connected', 'error', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, integration_id, connection_name)
);

create index if not exists tool_connections_user_idx
  on public.tool_connections (user_id);
create index if not exists tool_connections_integration_idx
  on public.tool_connections (integration_id);

alter table public.tool_connections enable row level security;

drop policy if exists "Users can view their own tool connections" on public.tool_connections;
drop policy if exists "Users can insert their own tool connections" on public.tool_connections;
drop policy if exists "Users can update their own tool connections" on public.tool_connections;
drop policy if exists "Users can delete their own tool connections" on public.tool_connections;

create policy "Users can view their own tool connections"
  on public.tool_connections
  for select
  using (auth.uid() = user_id);

create policy "Users can insert their own tool connections"
  on public.tool_connections
  for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own tool connections"
  on public.tool_connections
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their own tool connections"
  on public.tool_connections
  for delete
  using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- tool_secrets (per-user provider credentials keyed by tool_id text)
-- ---------------------------------------------------------------------------
create table if not exists public.tool_secrets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  tool_id text not null,
  encrypted_credentials text not null,
  is_configured boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, tool_id)
);

create index if not exists idx_tool_secrets_user_id
  on public.tool_secrets (user_id);

alter table public.tool_secrets enable row level security;

drop policy if exists "Users can manage own tool secrets" on public.tool_secrets;

create policy "Users can manage own tool secrets"
  on public.tool_secrets
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- context_chunks (chat/document embeddings; 768-dim embedding model)
-- ---------------------------------------------------------------------------
create table if not exists public.context_chunks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  chat_id uuid not null references public.chats (id) on delete cascade,
  source_type text not null check (source_type in ('message', 'file')),
  source_id uuid not null,
  chunk_index integer not null default 0,
  content text not null,
  embedding vector(768),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (source_type, source_id, chunk_index)
);

create index if not exists context_chunks_chat_idx
  on public.context_chunks (chat_id);
create index if not exists context_chunks_user_idx
  on public.context_chunks (user_id);
create index if not exists context_chunks_embedding_idx
  on public.context_chunks
  using hnsw (embedding vector_cosine_ops);

alter table public.context_chunks enable row level security;

drop policy if exists "Users can view their own context" on public.context_chunks;
drop policy if exists "Users can insert their own context" on public.context_chunks;
drop policy if exists "Users can delete their own context" on public.context_chunks;

create policy "Users can view their own context"
  on public.context_chunks
  for select
  using (auth.uid() = user_id);

create policy "Users can insert their own context"
  on public.context_chunks
  for insert
  with check (auth.uid() = user_id);

create policy "Users can delete their own context"
  on public.context_chunks
  for delete
  using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- Functions & triggers
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  insert into public.users (id, email)
  values (new.id, new.email);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

create or replace function public.match_context_chunks(
  query_embedding vector,
  match_user_id uuid,
  match_chat_id uuid,
  match_count integer default 5
)
returns table (
  id uuid,
  chat_id uuid,
  source_type text,
  source_id uuid,
  chunk_index integer,
  content text,
  metadata jsonb,
  similarity double precision
)
language sql
stable
as $$
    select
        cc.id,
        cc.chat_id,
        cc.source_type,
        cc.source_id,
        cc.chunk_index,
        cc.content,
        cc.metadata,
        1 - (cc.embedding <=> query_embedding) as similarity
    from public.context_chunks cc
    where cc.user_id = match_user_id
      and cc.chat_id = match_chat_id
      and cc.embedding is not null
    order by cc.embedding <=> query_embedding
    limit match_count;
$$;

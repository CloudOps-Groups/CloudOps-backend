alter table public.custom_tool_integrations
  add column if not exists oauth_authorize_url text,
  add column if not exists oauth_token_url text,
  add column if not exists oauth_scopes text,
  add column if not exists oauth_client_id text;

create table if not exists public.custom_tool_oauth_states (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  integration_id uuid not null references public.custom_tool_integrations(id) on delete cascade,
  state text not null unique,
  code_verifier text not null,
  redirect_uri text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_custom_tool_oauth_states_state
  on public.custom_tool_oauth_states(state);

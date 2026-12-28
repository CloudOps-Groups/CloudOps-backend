/**
 * Queries used by scripts/migrate.ts to track applied migrations.
 * Application DDL lives in supabase/migrations/*.sql — only the
 * migration-runner bookkeeping table is defined here.
 */
export const MIGRATION_SQL = new Map<string, string>([
  [
    "advisoryLock",
    "select pg_advisory_xact_lock(hashtext('cloudops_schema_migrations')::bigint)",
  ],
  [
    "ensureMigrationsTable",
    `create table if not exists public.schema_migrations (
  version text primary key,
  checksum text not null,
  applied_at timestamptz not null default now()
)`,
  ],
  [
    "enableMigrationsRls",
    "alter table public.schema_migrations enable row level security",
  ],
  [
    "listApplied",
    "select version, checksum from public.schema_migrations order by version",
  ],
  [
    "insertApplied",
    "insert into public.schema_migrations (version, checksum, applied_at) values ($1, $2, now())",
  ],
]);

import type postgres from "postgres";

import { env } from "./env";
import { logger } from "../lib/logger";

export type SqlParams = postgres.ParameterOrJSON<never>[];

type PostgresClient = postgres.Sql;

let client: PostgresClient | undefined;
let clientPromise: Promise<PostgresClient> | undefined;

async function createClient(): Promise<PostgresClient> {
  if (!env.databaseUrl) {
    throw new Error("DATABASE_URL is required");
  }

  // Dynamic import keeps the ESM-only `postgres` package loadable from
  // the CommonJS Vercel serverless build on older Node.js runtimes.
  const { default: createPostgres } = await import("postgres");

  client = createPostgres(env.databaseUrl, {
    max: 1,
    prepare: false,
    ssl: "require",
    idle_timeout: 20,
    connect_timeout: 10,
  });

  return client;
}

/**
 * Create the Postgres.js client once per process.
 * Transaction pooler settings from Supabase docs:
 * max: 1 connection per warm serverless instance,
 * prepare: false (pooler does not support prepared statements).
 */
export async function getSql(): Promise<PostgresClient> {
  if (client) {
    return client;
  }

  if (!clientPromise) {
    clientPromise = createClient().catch((error) => {
      clientPromise = undefined;
      throw error;
    });
  }

  return clientPromise;
}

/** Verify connectivity when the backend starts. */
export async function connectDatabase(): Promise<void> {
  const sql = await getSql();
  await sql`select 1`;
  logger.info("Postgres connection verified");
}

/** Look up a parameterized SQL statement by key from a module's Map. */
export function getQuery(
  queries: ReadonlyMap<string, string>,
  key: string,
): string {
  const query = queries.get(key);

  if (!query) {
    throw new Error(`SQL query not found: ${key}`);
  }

  return query;
}

/** Execute a SQL statement from a module's Map with bound parameters. */
export async function query<T = Record<string, unknown>>(
  queries: ReadonlyMap<string, string>,
  key: string,
  params: SqlParams = [],
): Promise<T[]> {
  const sql = await getSql();
  return sql.unsafe<T[]>(getQuery(queries, key), params);
}

export async function closeDatabase(): Promise<void> {
  clientPromise = undefined;

  if (client) {
    const activeClient = client;
    client = undefined;
    await activeClient.end();
  }
}

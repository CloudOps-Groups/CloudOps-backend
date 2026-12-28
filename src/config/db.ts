import postgres from "postgres";

import { env } from "./env";

export type SqlParams = postgres.ParameterOrJSON<never>[];

let client: postgres.Sql | undefined;

/**
 * Create the Postgres.js client once per process.
 * Transaction pooler settings from Supabase docs:
 * max: 1 connection per warm serverless instance,
 * prepare: false (pooler does not support prepared statements).
 */
export function getSql(): postgres.Sql {
  if (!client) {
    if (!env.databaseUrl) {
      throw new Error("DATABASE_URL is required");
    }

    client = postgres(env.databaseUrl, {
      max: 1,
      prepare: false,
      ssl: "require",
      idle_timeout: 20,
      connect_timeout: 10,
    });
  }

  return client;
}

/** Verify connectivity when the backend starts. */
export async function connectDatabase(): Promise<void> {
  await getSql()`select 1`;
  console.log("Postgres connection verified");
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
  return getSql().unsafe<T[]>(getQuery(queries, key), params);
}

export async function closeDatabase(): Promise<void> {
  if (client) {
    await client.end();
    client = undefined;
  }
}

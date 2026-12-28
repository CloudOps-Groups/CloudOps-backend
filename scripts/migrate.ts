import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import {
  closeDatabase,
  getQuery,
  getSql,
} from "../src/config/db";
import { logger } from "../src/lib/logger";
import { MIGRATION_SQL } from "../src/sql/migrations";

export { logger };

export interface MigrationFile {
  /** File name, e.g. "001_service_health_checks.sql". */
  version: string;
  sql: string;
  checksum: string;
}

export interface AppliedMigration {
  version: string;
  checksum: string;
}

export interface MigrationTx {
  unsafe<T = unknown>(
    query: string,
    params?: unknown[],
  ): Promise<T>;
}

export interface MigrationSqlClient {
  begin<T>(callback: (tx: MigrationTx) => Promise<T>): Promise<T>;
}

export interface MigrationLogger {
  info(message: string, meta?: unknown): void;
  error(message: string, meta?: unknown): void;
}

export interface MigrationPlan {
  pending: MigrationFile[];
  alreadyApplied: MigrationFile[];
}

export interface MigrationResult {
  applied: string[];
  pending: string[];
  total: number;
  dryRun: boolean;
}

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MigrationError";
  }
}

/** Internal signal used to roll back the transaction during a dry run. */
class DryRunComplete extends Error {
  readonly result: MigrationResult;

  constructor(result: MigrationResult) {
    super("dry-run complete");
    this.name = "DryRunComplete";
    this.result = result;
  }
}

const FILENAME_PATTERN = /^(\d{3})_[a-z0-9_]+\.sql$/;
const TRANSACTION_CONTROL_PATTERN =
  /^\s*(begin|commit|rollback|start\s+transaction)\s*;/im;

export const DEFAULT_MIGRATIONS_DIR = path.resolve(
  __dirname,
  "..",
  "supabase",
  "migrations",
);

/** Normalize CRLF so checksums are identical on every OS. */
function normalizeSql(sql: string): string {
  return sql.replace(/\r\n/g, "\n");
}

export function checksumSql(sql: string): string {
  return createHash("sha256")
    .update(sql)
    .digest("hex");
}

/**
 * Read supabase/migrations/*.sql, validate file names, sort by numeric
 * prefix, and compute a checksum for each file.
 */
export async function discoverMigrations(
  dir: string = DEFAULT_MIGRATIONS_DIR,
): Promise<MigrationFile[]> {
  let entries: string[];

  try {
    entries = await readdir(dir);
  } catch (error) {
    throw new MigrationError(
      `Cannot read migrations directory "${dir}": ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  const files = entries.filter((name) => name.endsWith(".sql")).sort();
  const seenPrefixes = new Map<string, string>();
  const migrations: MigrationFile[] = [];

  for (const file of files) {
    const match = FILENAME_PATTERN.exec(file);

    if (!match) {
      throw new MigrationError(
        `Invalid migration filename "${file}" (expected NNN_name.sql)`,
      );
    }

    const prefix = match[1];
    const existing = seenPrefixes.get(prefix);

    if (existing) {
      throw new MigrationError(
        `Duplicate migration number ${prefix}: ${existing} and ${file}`,
      );
    }

    seenPrefixes.set(prefix, file);

    const raw = await readFile(path.join(dir, file), "utf8");
    const sql = normalizeSql(raw);

    if (!sql.trim()) {
      throw new MigrationError(`Migration file is empty: ${file}`);
    }

    if (TRANSACTION_CONTROL_PATTERN.test(sql)) {
      throw new MigrationError(
        `Migration ${file} must not contain transaction control statements (BEGIN/COMMIT/ROLLBACK)`,
      );
    }

    migrations.push({
      version: file,
      sql,
      checksum: checksumSql(sql),
    });
  }

  if (migrations.length === 0) {
    throw new MigrationError(
      `No migration files found in "${dir}"`,
    );
  }

  return migrations;
}

/**
 * Compare on-disk migrations with the schema_migrations table.
 * - Applied migrations must still exist and keep the same checksum.
 * - Returns pending migrations in filename order.
 */
export function planMigrations(
  migrations: MigrationFile[],
  applied: AppliedMigration[],
): MigrationPlan {
  const appliedByVersion = new Map(
    applied.map((record) => [record.version, record]),
  );
  const diskVersions = new Set(
    migrations.map((migration) => migration.version),
  );

  for (const record of applied) {
    if (!diskVersions.has(record.version)) {
      throw new MigrationError(
        `Applied migration "${record.version}" is missing from the migrations directory`,
      );
    }
  }

  const pending: MigrationFile[] = [];
  const alreadyApplied: MigrationFile[] = [];

  for (const migration of migrations) {
    const record = appliedByVersion.get(migration.version);

    if (!record) {
      pending.push(migration);
      continue;
    }

    if (record.checksum !== migration.checksum) {
      throw new MigrationError(
        `Checksum mismatch for applied migration "${migration.version}". Do not edit applied migrations; add a new migration instead.`,
      );
    }

    alreadyApplied.push(migration);
  }

  return { pending, alreadyApplied };
}

/**
 * Apply all pending migrations inside a single transaction guarded by an
 * advisory lock. Any failure rolls back the whole run, including the
 * schema_migrations records for that run.
 *
 * With dryRun=true, nothing is applied and only the pending list is returned.
 */
export async function runMigrations(options: {
  sql: MigrationSqlClient;
  migrationsDir?: string;
  log?: MigrationLogger;
  dryRun?: boolean;
}): Promise<MigrationResult> {
  const log = options.log ?? logger;
  const dryRun = options.dryRun ?? false;
  const migrations = await discoverMigrations(options.migrationsDir);

  try {
    return await options.sql.begin(async (tx) => {
      // Serialize concurrent runners; released automatically at transaction end.
      await tx.unsafe(getQuery(MIGRATION_SQL, "advisoryLock"));
      await tx.unsafe(getQuery(MIGRATION_SQL, "ensureMigrationsTable"));
      await tx.unsafe(getQuery(MIGRATION_SQL, "enableMigrationsRls"));

      const applied = await tx.unsafe<AppliedMigration[]>(
        getQuery(MIGRATION_SQL, "listApplied"),
      );
      const plan = planMigrations(migrations, applied ?? []);
      const pendingVersions = plan.pending.map(
        (migration) => migration.version,
      );

      log.info("Migration plan", {
        total: migrations.length,
        applied: plan.alreadyApplied.length,
        pending: plan.pending.length,
      });

      if (dryRun) {
        // Throwing rolls back the transaction so --status never writes,
        // even if the schema_migrations table did not exist yet.
        throw new DryRunComplete({
          applied: [],
          pending: pendingVersions,
          total: migrations.length,
          dryRun: true,
        });
      }

      const appliedNow: string[] = [];

      for (const migration of plan.pending) {
        log.info(`Applying migration ${migration.version}`);
        await tx.unsafe(migration.sql);
        await tx.unsafe(getQuery(MIGRATION_SQL, "insertApplied"), [
          migration.version,
          migration.checksum,
        ]);
        appliedNow.push(migration.version);
      }

      return {
        applied: appliedNow,
        pending: pendingVersions,
        total: migrations.length,
        dryRun: false,
      };
    });
  } catch (error) {
    if (error instanceof DryRunComplete) {
      return error.result;
    }

    throw error;
  }
}

async function main(): Promise<void> {
  const dryRun =
    process.argv.includes("--status") ||
    process.argv.includes("--dry-run");

  const sql = await getSql();
  const result = await runMigrations({
    sql: sql as unknown as MigrationSqlClient,
    dryRun,
  });

  if (result.dryRun) {
    if (result.pending.length === 0) {
      logger.info("Database migrations are up to date", {
        total: result.total,
      });
    } else {
      logger.info("Pending migrations", {
        pending: result.pending,
      });
    }
    return;
  }

  if (result.applied.length === 0) {
    logger.info("Database migrations are up to date", {
      total: result.total,
    });
    return;
  }

  logger.info("Database migrations applied", {
    applied: result.applied,
  });
}

if (require.main === module) {
  main()
    .catch((error) => {
      logger.error("Database migration failed", error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closeDatabase();
    });
}

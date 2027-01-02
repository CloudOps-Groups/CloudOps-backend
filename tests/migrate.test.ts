import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  MigrationError,
  checksumSql,
  discoverMigrations,
  planMigrations,
  runMigrations,
  type AppliedMigration,
  type MigrationFile,
  type MigrationSqlClient,
  type MigrationTx,
} from "../scripts/migrate";
import { MIGRATION_SQL } from "../src/sql/migrations";

async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), "cloudops-migrations-"));

  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

interface RecordedCall {
  query: string;
  params: unknown[];
}

function createFakeSql(applied: AppliedMigration[] = []) {
  const calls: RecordedCall[] = [];

  const tx: MigrationTx = {
    async unsafe<T>(query: string, params: unknown[] = []): Promise<T> {
      calls.push({ query, params });

      if (query.includes("from public.schema_migrations")) {
        return applied as unknown as T;
      }

      return [] as unknown as T;
    },
  };

  const sql: MigrationSqlClient = {
    async begin<T>(callback: (tx: MigrationTx) => Promise<T>): Promise<T> {
      return callback(tx);
    },
  };

  return { sql, calls };
}

describe("discoverMigrations", () => {
  it("discovers the repository migrations in order", async () => {
    const migrations = await discoverMigrations();

    assert.deepEqual(
      migrations.map((migration) => migration.version),
      [
        "000_initial_schema.sql",
        "001_service_health_checks.sql",
        "002_custom_tool_integrations.sql",
        "003_custom_tool_connections.sql",
        "004_custom_tool_integration_test_status.sql",
        "005_custom_tool_oauth.sql",
        "006_custom_tool_oauth_auth_type.sql",
      ],
    );

    for (const migration of migrations) {
      assert.match(migration.checksum, /^[0-9a-f]{64}$/);
      assert.ok(migration.sql.trim().length > 0);
    }
  });

  it("sorts by numeric prefix, ignores non-SQL files and normalizes CRLF", async () => {
    await withTempDir(async (dir) => {
      await writeFile(path.join(dir, "002_second.sql"), "select 2;\r\n");
      await writeFile(path.join(dir, "001_first.sql"), "select 1;\n");
      await writeFile(path.join(dir, "README.md"), "docs");

      const migrations = await discoverMigrations(dir);

      assert.deepEqual(
        migrations.map((migration) => migration.version),
        ["001_first.sql", "002_second.sql"],
      );
      assert.equal(migrations[0].checksum, checksumSql("select 1;\n"));
      assert.equal(migrations[1].checksum, checksumSql("select 2;\n"));
      assert.equal(migrations[1].sql, "select 2;\n");
    });
  });

  it("rejects invalid migration filenames", async () => {
    await withTempDir(async (dir) => {
      await writeFile(path.join(dir, "init.sql"), "select 1;");

      await assert.rejects(
        () => discoverMigrations(dir),
        (error: unknown) =>
          error instanceof MigrationError &&
          /Invalid migration filename/.test(error.message),
      );
    });
  });

  it("rejects duplicate migration numbers", async () => {
    await withTempDir(async (dir) => {
      await writeFile(path.join(dir, "001_first.sql"), "select 1;");
      await writeFile(path.join(dir, "001_second.sql"), "select 2;");

      await assert.rejects(
        () => discoverMigrations(dir),
        (error: unknown) =>
          error instanceof MigrationError &&
          /Duplicate migration number 001/.test(error.message),
      );
    });
  });

  it("rejects empty migration files and directories", async () => {
    await withTempDir(async (dir) => {
      await writeFile(path.join(dir, "001_empty.sql"), "  \n");

      await assert.rejects(
        () => discoverMigrations(dir),
        (error: unknown) =>
          error instanceof MigrationError &&
          /Migration file is empty/.test(error.message),
      );
    });

    await withTempDir(async (dir) => {
      await assert.rejects(
        () => discoverMigrations(dir),
        (error: unknown) =>
          error instanceof MigrationError &&
          /No migration files found/.test(error.message),
      );
    });
  });

  it("rejects transaction control statements inside migration files", async () => {
    await withTempDir(async (dir) => {
      await writeFile(
        path.join(dir, "001_bad.sql"),
        "begin;\nselect 1;\ncommit;\n",
      );

      await assert.rejects(
        () => discoverMigrations(dir),
        (error: unknown) =>
          error instanceof MigrationError &&
          /transaction control statements/.test(error.message),
      );
    });
  });

  it("rejects a missing migrations directory", async () => {
    await assert.rejects(
      () => discoverMigrations("/tmp/opencode/does-not-exist-migrations"),
      MigrationError,
    );
  });
});

describe("planMigrations", () => {
  const migrations: MigrationFile[] = [
    {
      version: "001_first.sql",
      sql: "select 1;",
      checksum: checksumSql("select 1;"),
    },
    {
      version: "002_second.sql",
      sql: "select 2;",
      checksum: checksumSql("select 2;"),
    },
  ];

  it("returns every migration as pending when none are applied", () => {
    const plan = planMigrations(migrations, []);

    assert.deepEqual(
      plan.pending.map((migration) => migration.version),
      ["001_first.sql", "002_second.sql"],
    );
    assert.deepEqual(plan.alreadyApplied, []);
  });

  it("skips migrations that are already applied with matching checksums", () => {
    const plan = planMigrations(migrations, [
      { version: "001_first.sql", checksum: checksumSql("select 1;") },
    ]);

    assert.deepEqual(
      plan.pending.map((migration) => migration.version),
      ["002_second.sql"],
    );
    assert.deepEqual(
      plan.alreadyApplied.map((migration) => migration.version),
      ["001_first.sql"],
    );
  });

  it("returns nothing pending when all migrations are applied", () => {
    const plan = planMigrations(
      migrations,
      migrations.map((migration) => ({
        version: migration.version,
        checksum: migration.checksum,
      })),
    );

    assert.deepEqual(plan.pending, []);
    assert.equal(plan.alreadyApplied.length, 2);
  });

  it("fails when an applied migration was edited", () => {
    assert.throws(
      () =>
        planMigrations(migrations, [
          { version: "001_first.sql", checksum: "deadbeef" },
        ]),
      (error: unknown) =>
        error instanceof MigrationError &&
        /Checksum mismatch for applied migration "001_first.sql"/.test(
          error.message,
        ),
    );
  });

  it("fails when an applied migration is missing from disk", () => {
    assert.throws(
      () =>
        planMigrations(migrations, [
          { version: "000_missing.sql", checksum: "abc" },
        ]),
      (error: unknown) =>
        error instanceof MigrationError &&
        /missing from the migrations directory/.test(error.message),
    );
  });
});

describe("runMigrations", () => {
  const silentLog = { info() {}, error() {} };

  it("applies pending migrations in order and records checksums", async () => {
    await withTempDir(async (dir) => {
      await writeFile(path.join(dir, "001_first.sql"), "create table a ();\n");
      await writeFile(path.join(dir, "002_second.sql"), "create table b ();\n");
      const { sql, calls } = createFakeSql([]);

      const result = await runMigrations({
        sql,
        migrationsDir: dir,
        log: silentLog,
      });

      assert.deepEqual(result, {
        applied: ["001_first.sql", "002_second.sql"],
        pending: ["001_first.sql", "002_second.sql"],
        total: 2,
        dryRun: false,
      });

      assert.deepEqual(
        calls.map((call) => call.query),
        [
          MIGRATION_SQL.get("advisoryLock"),
          MIGRATION_SQL.get("ensureMigrationsTable"),
          MIGRATION_SQL.get("enableMigrationsRls"),
          MIGRATION_SQL.get("listApplied"),
          "create table a ();\n",
          MIGRATION_SQL.get("insertApplied"),
          "create table b ();\n",
          MIGRATION_SQL.get("insertApplied"),
        ],
      );
      assert.deepEqual(calls[5].params, [
        "001_first.sql",
        checksumSql("create table a ();\n"),
      ]);
      assert.deepEqual(calls[7].params, [
        "002_second.sql",
        checksumSql("create table b ();\n"),
      ]);
    });
  });

  it("skips already applied migrations", async () => {
    await withTempDir(async (dir) => {
      await writeFile(path.join(dir, "001_first.sql"), "create table a ();\n");
      await writeFile(path.join(dir, "002_second.sql"), "create table b ();\n");
      const { sql, calls } = createFakeSql([
        {
          version: "001_first.sql",
          checksum: checksumSql("create table a ();\n"),
        },
      ]);

      const result = await runMigrations({
        sql,
        migrationsDir: dir,
        log: silentLog,
      });

      assert.deepEqual(result.applied, ["002_second.sql"]);
      assert.equal(calls.length, 6);
      assert.equal(calls[4].query, "create table b ();\n");
      assert.deepEqual(calls[5].params, [
        "002_second.sql",
        checksumSql("create table b ();\n"),
      ]);
    });
  });

  it("reports pending migrations on dry runs without applying them", async () => {
    await withTempDir(async (dir) => {
      await writeFile(path.join(dir, "001_first.sql"), "create table a ();\n");
      const { sql, calls } = createFakeSql([]);

      const result = await runMigrations({
        sql,
        migrationsDir: dir,
        log: silentLog,
        dryRun: true,
      });

      assert.deepEqual(result, {
        applied: [],
        pending: ["001_first.sql"],
        total: 1,
        dryRun: true,
      });
      assert.equal(calls.length, 4);
    });
  });

  it("does not apply anything when checksums do not match", async () => {
    await withTempDir(async (dir) => {
      await writeFile(path.join(dir, "001_first.sql"), "create table a ();\n");
      const { sql, calls } = createFakeSql([
        { version: "001_first.sql", checksum: "tampered" },
      ]);

      await assert.rejects(
        () =>
          runMigrations({
            sql,
            migrationsDir: dir,
            log: silentLog,
          }),
        MigrationError,
      );

      assert.equal(calls.length, 4);
    });
  });

  it("stops at the first failing migration", async () => {
    await withTempDir(async (dir) => {
      await writeFile(path.join(dir, "001_bad.sql"), "broken sql;\n");
      await writeFile(path.join(dir, "002_good.sql"), "select 2;\n");
      const { calls } = createFakeSql([]);
      const failingTx: MigrationTx = {
        async unsafe<T>(query: string, params: unknown[] = []): Promise<T> {
          calls.push({ query, params });

          if (query.includes("from public.schema_migrations")) {
            return [] as unknown as T;
          }

          if (query === "broken sql;\n") {
            throw new Error("syntax error");
          }

          return [] as unknown as T;
        },
      };
      const sql: MigrationSqlClient = {
        async begin<T>(
          callback: (tx: MigrationTx) => Promise<T>,
        ): Promise<T> {
          return callback(failingTx);
        },
      };

      await assert.rejects(
        () =>
          runMigrations({
            sql,
            migrationsDir: dir,
            log: silentLog,
          }),
        /syntax error/,
      );

      assert.equal(
        calls.some((call) => call.query === "select 2;\n"),
        false,
      );
    });
  });
});

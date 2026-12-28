import { after, describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  closeDatabase,
  getQuery,
  getSql,
  query,
} from "../src/config/db";
import { HEALTH_SQL } from "../src/sql/health";

const TEST_SQL = new Map<string, string>([
  ["byId", "select id from public.chats where id = $1"],
]);

describe("database helpers", () => {
  after(async () => {
    await closeDatabase();
  });

  it("getQuery returns the SQL string for a known key", () => {
    assert.equal(
      getQuery(TEST_SQL, "byId"),
      "select id from public.chats where id = $1",
    );
  });

  it("getQuery throws for an unknown key", () => {
    assert.throws(() => getQuery(TEST_SQL, "missing"), {
      message: "SQL query not found: missing",
    });
  });

  it("getSql loads the ESM postgres package via dynamic import and reuses one client", async () => {
    const first = await getSql();
    const second = await getSql();

    assert.equal(first, second);
    assert.equal(typeof first.unsafe, "function");
  });

  it("query rejects an unknown SQL key without calling the database", async () => {
    await assert.rejects(
      () => query(HEALTH_SQL, "missing"),
      /SQL query not found: missing/,
    );
  });
});

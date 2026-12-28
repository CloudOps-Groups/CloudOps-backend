import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { CHAT_SQL } from "../src/sql/chats";
import { CONTEXT_CHUNK_SQL } from "../src/sql/contextChunks";
import { HEALTH_SQL } from "../src/sql/health";
import { HEALTH_CHECK_SQL } from "../src/sql/healthChecks";
import { MIGRATION_SQL } from "../src/sql/migrations";
import { MESSAGE_SQL } from "../src/sql/messages";
import { MODEL_TOKEN_SQL } from "../src/sql/modelTokens";
import { TOOL_CONNECTION_SQL } from "../src/sql/toolConnections";
import { TOOL_INTEGRATION_SQL } from "../src/sql/toolIntegrations";
import { TOOL_SECRET_SQL } from "../src/sql/toolSecrets";

const maps = {
  HEALTH_SQL,
  CHAT_SQL,
  MESSAGE_SQL,
  MODEL_TOKEN_SQL,
  TOOL_SECRET_SQL,
  TOOL_CONNECTION_SQL,
  TOOL_INTEGRATION_SQL,
  CONTEXT_CHUNK_SQL,
  HEALTH_CHECK_SQL,
  MIGRATION_SQL,
} as const;

const expectedKeys: Record<keyof typeof maps, string[]> = {
  HEALTH_SQL: ["healthCheck"],
  CHAT_SQL: [
    "create",
    "listByUser",
    "getById",
    "getOwnedChatId",
    "updateTitle",
    "delete",
  ],
  MESSAGE_SQL: ["add", "listByChat"],
  MODEL_TOKEN_SQL: ["save", "get", "listConfigured", "delete"],
  TOOL_SECRET_SQL: ["save", "get", "listConfigured", "delete"],
  TOOL_CONNECTION_SQL: [
    "create",
    "update",
    "getOne",
    "listConnected",
    "delete",
  ],
  TOOL_INTEGRATION_SQL: [
    "listEnabled",
    "getByProvider",
    "getIntegrationById",
  ],
  CONTEXT_CHUNK_SQL: ["saveChunk", "search"],
  HEALTH_CHECK_SQL: ["listRecent", "insert"],
  MIGRATION_SQL: [
    "advisoryLock",
    "ensureMigrationsTable",
    "enableMigrationsRls",
    "listApplied",
    "insertApplied",
  ],
};

describe("SQL query maps", () => {
  for (const [mapName, queries] of Object.entries(maps) as Array<
    [keyof typeof maps, ReadonlyMap<string, string>]
  >) {
    it(`${mapName} contains all expected query keys`, () => {
      for (const key of expectedKeys[mapName]) {
        const sql = queries.get(key);
        assert.ok(sql, `${mapName} is missing "${key}"`);
        assert.ok(sql.trim().length > 0);
      }
    });

    it(`${mapName} uses contiguous $n placeholders`, () => {
      for (const [key, sql] of queries) {
        const numbers = Array.from(sql.matchAll(/\$(\d+)/g)).map(
          (match) => Number(match[1]),
        );

        if (numbers.length === 0) {
          continue;
        }

        const unique = Array.from(new Set(numbers)).sort(
          (a, b) => a - b,
        );

        assert.deepEqual(
          unique,
          unique.map((_, index) => index + 1),
          `${mapName}.${key} has non-contiguous placeholders: ${numbers.join(", ")}`,
        );
      }
    });
  }
});

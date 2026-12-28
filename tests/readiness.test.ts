import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import {
  checkAiServerHealth,
  checkReadiness,
} from "../src/services/readiness";

const servers: Server[] = [];

async function startHealthServer(statusCode: number): Promise<string> {
  const server = createServer((_req, res) => {
    res.writeHead(statusCode, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: statusCode === 200 ? "ok" : "error" }));
  });

  servers.push(server);

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

after(async () => {
  await Promise.all(
    servers.map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections?.();
        }),
    ),
  );
});

describe("checkReadiness", () => {
  it("reports ok when both dependencies succeed", async () => {
    const result = await checkReadiness({
      checkDatabase: async () => {},
      checkAiServer: async () => {},
    });

    assert.deepEqual(result, {
      ok: true,
      checks: { database: "ok", aiServer: "ok" },
    });
  });

  it("reports database errors without failing the AI check", async () => {
    const result = await checkReadiness({
      checkDatabase: async () => {
        throw new Error("db down");
      },
      checkAiServer: async () => {},
    });

    assert.deepEqual(result, {
      ok: false,
      checks: { database: "error", aiServer: "ok" },
    });
  });

  it("reports AI server errors without failing the database check", async () => {
    const result = await checkReadiness({
      checkDatabase: async () => {},
      checkAiServer: async () => {
        throw new Error("ai down");
      },
    });

    assert.deepEqual(result, {
      ok: false,
      checks: { database: "ok", aiServer: "error" },
    });
  });

  it("reports both checks as error when both fail", async () => {
    const result = await checkReadiness({
      checkDatabase: async () => {
        throw new Error("db down");
      },
      checkAiServer: async () => {
        throw new Error("ai down");
      },
    });

    assert.deepEqual(result, {
      ok: false,
      checks: { database: "error", aiServer: "error" },
    });
  });
});

describe("checkAiServerHealth", () => {
  it("resolves when the AI server returns 200", async () => {
    const baseUrl = await startHealthServer(200);

    await checkAiServerHealth(baseUrl);
  });

  it("rejects when the AI server returns a non-2xx status", async () => {
    const baseUrl = await startHealthServer(503);

    await assert.rejects(
      () => checkAiServerHealth(baseUrl),
      /AI server health check failed with status 503/,
    );
  });

  it("rejects when the AI server is unreachable", async () => {
    await assert.rejects(() =>
      checkAiServerHealth("http://127.0.0.1:1", 1000),
    );
  });
});

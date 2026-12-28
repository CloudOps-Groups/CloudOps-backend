import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { checkTarget } from "../scripts/check-health";

const servers: Server[] = [];

async function startServer(statusCode: number): Promise<string> {
  const server = createServer((_req, res) => {
    res.writeHead(statusCode, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: statusCode === 200 ? "ok" : "error" }));
  });

  servers.push(server);

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}/health`;
}

describe("checkTarget", () => {
  after(async () => {
    await Promise.all(
      servers.map(
        (server) =>
          new Promise<void>((resolve) => server.close(() => resolve())),
      ),
    );
  });

  it("records an up result for a 2xx response", async () => {
    const url = await startServer(200);
    const result = await checkTarget({ service: "backend", url });

    assert.equal(result.service, "backend");
    assert.equal(result.status, "up");
    assert.equal(result.http_status, 200);
    assert.ok(result.latency_ms >= 0);
    assert.ok(!Number.isNaN(Date.parse(result.checked_at)));
  });

  it("records a down result for a non-2xx response", async () => {
    const url = await startServer(503);
    const result = await checkTarget({ service: "frontend", url });

    assert.equal(result.service, "frontend");
    assert.equal(result.status, "down");
    assert.equal(result.http_status, 503);
    assert.ok(result.latency_ms >= 0);
  });

  it("records a down result when the service is unreachable", async () => {
    const result = await checkTarget({
      service: "ai-server",
      url: "http://127.0.0.1:1/health",
    });

    assert.equal(result.service, "ai-server");
    assert.equal(result.status, "down");
    assert.equal(result.http_status, 0);
    assert.ok(result.latency_ms >= 0);
  });
});

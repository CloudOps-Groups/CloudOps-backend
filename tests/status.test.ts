import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  buildStatusResponse,
  type HealthCheckRow,
} from "../src/api/status";

function row(
  service: string,
  status: string,
  httpStatus: number,
  latencyMs: number,
  checkedAt: string,
): HealthCheckRow {
  return {
    service,
    status,
    http_status: httpStatus,
    latency_ms: latencyMs,
    checked_at: checkedAt,
  };
}

describe("buildStatusResponse", () => {
  it("returns all three services as unknown when there are no rows", () => {
    const now = new Date("2026-12-28T12:00:00.000Z");
    const result = buildStatusResponse([], now);

    assert.equal(result.status, "ok");
    assert.equal(result.checkedAt, now.toISOString());
    assert.deepEqual(
      result.services.map((service) => service.service),
      ["ai-server", "backend", "frontend"],
    );

    for (const service of result.services) {
      assert.equal(service.status, "unknown");
      assert.equal(service.httpStatus, 0);
      assert.equal(service.latencyMs, 0);
      assert.equal(service.checkedAt, null);
      assert.equal(service.uptime24h, null);
      assert.equal(service.avgLatencyMs, null);
      assert.deepEqual(service.history, []);
    }
  });

  it("aggregates latest status, uptime, average latency and history", () => {
    const rows: HealthCheckRow[] = [
      row(
        "ai-server",
        "up",
        200,
        50,
        "2026-12-28T03:00:00.000Z",
      ),
      row(
        "backend",
        "down",
        500,
        0,
        "2026-12-28T03:00:00.000Z",
      ),
      row(
        "backend",
        "up",
        200,
        100,
        "2026-12-28T02:00:00.000Z",
      ),
      row(
        "backend",
        "up",
        200,
        300,
        "2026-12-28T01:00:00.000Z",
      ),
    ];

    const result = buildStatusResponse(
      rows,
      new Date("2026-12-28T04:00:00.000Z"),
    );

    const ai = result.services.find((s) => s.service === "ai-server");
    assert.ok(ai);
    assert.equal(ai.status, "up");
    assert.equal(ai.httpStatus, 200);
    assert.equal(ai.latencyMs, 50);
    assert.equal(ai.uptime24h, 100);
    assert.equal(ai.avgLatencyMs, 50);

    const backend = result.services.find(
      (s) => s.service === "backend",
    );
    assert.ok(backend);
    assert.equal(backend.status, "down");
    assert.equal(backend.httpStatus, 500);
    assert.equal(backend.latencyMs, 0);
    assert.equal(backend.checkedAt, "2026-12-28T03:00:00.000Z");
    assert.equal(backend.uptime24h, 66.67);
    assert.equal(backend.avgLatencyMs, 200);
    assert.deepEqual(
      backend.history.map((check) => check.status),
      ["up", "up", "down"],
    );

    const frontend = result.services.find(
      (s) => s.service === "frontend",
    );
    assert.ok(frontend);
    assert.equal(frontend.status, "unknown");
    assert.equal(frontend.uptime24h, null);
    assert.equal(frontend.avgLatencyMs, null);
  });

  it("limits history to the 60 most recent checks in oldest-first order", () => {
    const rows: HealthCheckRow[] = Array.from(
      { length: 65 },
      (_, index) =>
        row(
          "ai-server",
          "up",
          200,
          10 + index,
          new Date(
            Date.UTC(2026, 11, 28, 0, index),
          ).toISOString(),
        ),
    );

    const result = buildStatusResponse(rows);
    const ai = result.services.find((s) => s.service === "ai-server");
    assert.ok(ai);

    assert.equal(ai.history.length, 60);
    assert.equal(ai.history[0].checkedAt, rows[59].checked_at);
    assert.equal(ai.history[59].checkedAt, rows[0].checked_at);
    assert.equal(ai.status, "up");
  });
});

import { Router } from "express";

import { query } from "../config/db";
import { HEALTH_CHECK_SQL } from "../sql/healthChecks";

const router = Router();

const SERVICES = ["ai-server", "backend", "frontend"] as const;
const HISTORY_LIMIT = 60;

interface HealthCheckRow {
  service: string;
  status: string;
  http_status: number;
  latency_ms: number;
  checked_at: Date | string;
}

/**
 * GET /api/status
 *
 * Public endpoint used by the /status page.
 * Returns the latest check, 24h uptime, average latency and recent
 * history for each CloudOps service.
 */
router.get("/", async (_req, res) => {
  try {
    const rows = await query<HealthCheckRow>(
      HEALTH_CHECK_SQL,
      "listRecent",
    );

    const rowsByService = new Map<string, HealthCheckRow[]>();

    for (const service of SERVICES) {
      rowsByService.set(service, []);
    }

    for (const row of rows) {
      const list = rowsByService.get(row.service);

      if (list) {
        list.push(row);
      } else {
        rowsByService.set(row.service, [row]);
      }
    }

    const services = Array.from(rowsByService.entries()).map(
      ([service, checks]) => {
        const latest = checks[0] ?? null;
        const total = checks.length;
        const upCount = checks.filter(
          (check) => check.status === "up",
        ).length;
        const latencies = checks
          .map((check) => Number(check.latency_ms))
          .filter(
            (value) => Number.isFinite(value) && value > 0,
          );
        const avgLatencyMs = latencies.length
          ? Math.round(
              latencies.reduce((sum, value) => sum + value, 0) /
                latencies.length,
            )
          : null;

        return {
          service,
          status: latest ? latest.status : "unknown",
          httpStatus: latest ? latest.http_status : 0,
          latencyMs: latest ? latest.latency_ms : 0,
          checkedAt: latest ? latest.checked_at : null,
          uptime24h: total
            ? Math.round((upCount / total) * 10000) / 100
            : null,
          avgLatencyMs,
          history: checks
            .slice(0, HISTORY_LIMIT)
            .reverse()
            .map((check) => ({
              status: check.status,
              httpStatus: check.http_status,
              latencyMs: check.latency_ms,
              checkedAt: check.checked_at,
            })),
        };
      },
    );

    return res.json({
      status: "ok",
      checkedAt: new Date().toISOString(),
      services,
    });
  } catch (error) {
    console.error("Failed to get service status:", error);

    return res.status(500).json({
      error: "Failed to get service status",
    });
  }
});

export default router;

import { closeDatabase, query } from "../src/config/db";
import { HEALTH_CHECK_SQL } from "../src/sql/healthChecks";

export interface HealthTarget {
  service: string;
  url: string;
}

export interface HealthCheckRow {
  service: string;
  status: string;
  http_status: number;
  latency_ms: number;
  checked_at: string;
}

const targets: HealthTarget[] = [
  {
    service: "ai-server",
    url:
      process.env.AI_SERVER_HEALTH_URL ??
      "https://cloud-ops-ai-server.vercel.app/health",
  },
  {
    service: "backend",
    url:
      process.env.BACKEND_HEALTH_URL ??
      "https://cloud-ops-backend.vercel.app/health",
  },
  {
    service: "frontend",
    url:
      process.env.FRONTEND_HEALTH_URL ??
      "https://cloud-ops-frontend-kappa.vercel.app/",
  },
];

export async function checkTarget(
  target: HealthTarget,
): Promise<HealthCheckRow> {
  const startedAt = performance.now();
  const checkedAt = new Date().toISOString();

  try {
    const response = await fetch(target.url, {
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });

    return {
      service: target.service,
      status: response.ok ? "up" : "down",
      http_status: response.status,
      latency_ms: Math.round(performance.now() - startedAt),
      checked_at: checkedAt,
    };
  } catch (error) {
    console.error(
      `Health check failed for ${target.service}:`,
      error,
    );

    return {
      service: target.service,
      status: "down",
      http_status: 0,
      latency_ms: Math.round(performance.now() - startedAt),
      checked_at: checkedAt,
    };
  }
}

async function main() {
  const rows = await Promise.all(targets.map(checkTarget));

  for (const row of rows) {
    await query(HEALTH_CHECK_SQL, "insert", [
      row.service,
      row.status,
      row.http_status,
      row.latency_ms,
      row.checked_at,
    ]);
  }

  console.log(
    `Recorded ${rows.length} health checks: ${rows
      .map((row) => `${row.service}=${row.status}`)
      .join(", ")}`,
  );
}

if (require.main === module) {
  main()
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closeDatabase();
    });
}

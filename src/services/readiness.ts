import { query } from "../config/db";
import { env } from "../config/env";
import { HEALTH_SQL } from "../sql/health";

const AI_SERVER_TIMEOUT_MS = 3000;

export interface ReadinessChecks {
  database: "ok" | "error";
  aiServer: "ok" | "error";
}

export interface ReadinessResult {
  ok: boolean;
  checks: ReadinessChecks;
}

export interface ReadinessDeps {
  checkDatabase: () => Promise<void>;
  checkAiServer: () => Promise<void>;
}

async function checkDatabaseConnection(): Promise<void> {
  await query(HEALTH_SQL, "healthCheck");
}

export async function checkAiServerHealth(
  baseUrl: string = env.aiServerUrl,
  timeoutMs: number = AI_SERVER_TIMEOUT_MS,
): Promise<void> {
  const response = await fetch(`${baseUrl}/health`, {
    signal: AbortSignal.timeout(timeoutMs),
  });

  // Release the response body/socket whether the probe passed or failed.
  await response.body?.cancel().catch(() => {});

  if (!response.ok) {
    throw new Error(
      `AI server health check failed with status ${response.status}`,
    );
  }
}

/**
 * Readiness probe: verifies the database and AI server are reachable.
 * Never throws — each dependency reports "ok" or "error" independently.
 */
export async function checkReadiness(
  deps: ReadinessDeps = {
    checkDatabase: checkDatabaseConnection,
    checkAiServer: () => checkAiServerHealth(),
  },
): Promise<ReadinessResult> {
  const [database, aiServer] = await Promise.allSettled([
    deps.checkDatabase(),
    deps.checkAiServer(),
  ]);

  const checks: ReadinessChecks = {
    database: database.status === "fulfilled" ? "ok" : "error",
    aiServer: aiServer.status === "fulfilled" ? "ok" : "error",
  };

  return {
    ok: checks.database === "ok" && checks.aiServer === "ok",
    checks,
  };
}

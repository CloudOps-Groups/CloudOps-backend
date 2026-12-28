import express from "express";
import cors from "cors";
import helmet from "helmet";

import { env } from "./config/env";
import { query } from "./config/db";
import { HEALTH_SQL } from "./sql/health";
import { logger } from "./lib/logger";

import {
  requestIdMiddleware,
  requestLogger,
} from "./middleware/requestContext";
import {
  errorHandler,
  notFoundHandler,
} from "./middleware/errorHandler";
import {
  apiRateLimiter,
  statusRateLimiter,
} from "./middleware/rateLimit";

import { checkReadiness } from "./services/readiness";
import { getRequestId } from "./types/http";

import authRouter from "./api/auth";
import modelsRouter from "./api/models";
import modelTokensRouter from "./api/modelTokens";
import toolSecretsRouter from "./api/toolSecrets";
import chatsRouter from "./api/chats";
import aiRouter from "./api/ai";
import toolsRouter from "./api/tools";
import statusRouter from "./api/status";

const app = express();

// Behind Vercel's proxy, trust one hop so req.ip is the real client address
// (needed for accurate rate limiting).
app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use(requestIdMiddleware);
app.use(requestLogger);
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);
app.use(
  cors({
    origin: env.frontendUrl,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Request-Id",
    ],
    exposedHeaders: ["X-Request-Id"],
    maxAge: 86400,
  }),
);
app.use(express.json({ limit: "1mb" }));

/** Liveness probe: process is up and the database answers. */
app.get("/health", async (_req, res) => {
  try {
    await query(HEALTH_SQL, "healthCheck");
  } catch (error) {
    logger.error("Health check failed", error);

    return res.status(500).json({
      status: "error",
      supabase: false,
    });
  }

  return res.json({
    status: "ok",
    supabase: true,
  });
});

/** Readiness probe: database + AI server are reachable. */
app.get("/ready", async (req, res) => {
  const requestId = getRequestId(req);
  const result = await checkReadiness();

  if (!result.ok) {
    logger.warn("Readiness check failed", {
      requestId,
      checks: result.checks,
    });
  }

  return res.status(result.ok ? 200 : 503).json({
    status: result.ok ? "ok" : "error",
    checks: result.checks,
    requestId,
  });
});

app.use("/api", apiRateLimiter);
app.use("/api/status", statusRateLimiter, statusRouter);
app.use("/api/auth", authRouter);
app.use("/api/models", modelsRouter);
app.use("/api/model-tokens", modelTokensRouter);
app.use("/api/tool-secrets", toolSecretsRouter);
app.use("/api/chats", chatsRouter);
app.use("/api", aiRouter);
app.use("/api/tools", toolsRouter);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;

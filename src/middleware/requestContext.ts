import { randomUUID } from "node:crypto";
import type {
  NextFunction,
  Request,
  Response,
} from "express";

import { logger } from "../lib/logger";
import { getRequestId, setRequestId } from "../types/http";

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

/**
 * Assign a request ID (reusing a valid incoming X-Request-Id or generating
 * a new UUID) and echo it back on the response.
 */
export function requestIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const incoming = req.headers["x-request-id"];
  const candidate = Array.isArray(incoming) ? incoming[0] : incoming;

  const requestId =
    candidate && REQUEST_ID_PATTERN.test(candidate)
      ? candidate
      : randomUUID();

  setRequestId(req, requestId);
  res.setHeader("X-Request-Id", requestId);
  next();
}

/** Log every completed request as a structured JSON line. */
export function requestLogger(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const startedAt = process.hrtime.bigint();

  res.on("finish", () => {
    if (req.path === "/health") {
      return;
    }

    const durationMs =
      Number(process.hrtime.bigint() - startedAt) / 1e6;

    const meta = {
      requestId: getRequestId(req),
      method: req.method,
      path: req.originalUrl.split("?")[0],
      status: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
    };

    if (res.statusCode >= 500) {
      logger.error("Request completed", meta);
    } else if (res.statusCode >= 400) {
      logger.warn("Request completed", meta);
    } else {
      logger.info("Request completed", meta);
    }
  });

  next();
}

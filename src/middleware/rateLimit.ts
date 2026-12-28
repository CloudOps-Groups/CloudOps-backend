import {
  rateLimit,
  ipKeyGenerator,
  type RateLimitRequestHandler,
} from "express-rate-limit";
import type { Request, Response } from "express";

import type { AuthenticatedRequest } from "./auth";
import { getRequestId } from "../types/http";

interface LimiterOptions {
  windowMs: number;
  limit: number;
  message: string;
  keyGenerator?: (req: Request) => string;
}

/**
 * In-memory fixed-window limiter. Each serverless instance keeps its own
 * counters, which still blunts bursts and brute-force traffic.
 */
export function createRateLimiter(
  options: LimiterOptions,
): RateLimitRequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: options.keyGenerator,
    handler: (req: Request, res: Response) => {
      res.status(429).json({
        error: options.message,
        requestId: getRequestId(req),
      });
    },
  });
}

/** Prefer the authenticated user ID; fall back to the client IP. */
export function authenticatedKeyGenerator(req: Request): string {
  const userId = (req as AuthenticatedRequest).userId;

  if (userId) {
    return `user:${userId}`;
  }

  return `ip:${ipKeyGenerator(req.ip ?? "unknown")}`;
}

/** Broad protection for every /api route. */
export const apiRateLimiter = createRateLimiter({
  windowMs: 60_000,
  limit: 120,
  message: "Too many requests. Please try again later.",
});

/** Public /api/status polling (the dashboard refreshes every 30s). */
export const statusRateLimiter = createRateLimiter({
  windowMs: 60_000,
  limit: 60,
  message: "Too many status requests. Please try again later.",
});

/** Expensive AI endpoints: /api/chat and chat title generation. */
export const aiRateLimiter = createRateLimiter({
  windowMs: 60_000,
  limit: 30,
  message: "Too many AI requests. Please try again shortly.",
  keyGenerator: authenticatedKeyGenerator,
});

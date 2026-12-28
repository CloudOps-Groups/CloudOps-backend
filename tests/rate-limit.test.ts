process.env.LOG_LEVEL = "silent";

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import type { Request } from "express";

import {
  authenticatedKeyGenerator,
  createRateLimiter,
} from "../src/middleware/rateLimit";
import { requestIdMiddleware } from "../src/middleware/requestContext";
import { withServer } from "./helpers";

describe("createRateLimiter", () => {
  it("allows requests up to the limit, then returns 429 JSON", async () => {
    const app = express();
    app.set("trust proxy", 1);
    app.use(requestIdMiddleware);
    app.use(
      "/limited",
      createRateLimiter({
        windowMs: 60_000,
        limit: 2,
        message: "Slow down",
      }),
    );
    app.get("/limited", (_req, res) => {
      res.json({ ok: true });
    });

    await withServer(app, async (baseUrl) => {
      const first = await fetch(`${baseUrl}/limited`);
      const second = await fetch(`${baseUrl}/limited`);
      const third = await fetch(`${baseUrl}/limited`);

      assert.equal(first.status, 200);
      assert.equal(second.status, 200);
      assert.equal(third.status, 429);

      const body = (await third.json()) as {
        error: string;
        requestId: string;
      };
      assert.equal(body.error, "Slow down");
      assert.ok(body.requestId);
      assert.equal(
        third.headers.get("x-request-id"),
        body.requestId,
      );
      assert.ok(third.headers.get("ratelimit-policy"));
    });
  });

  it("tracks separate clients by IP and supports user-based keys", async () => {
    const app = express();
    app.set("trust proxy", 1);
    app.use(requestIdMiddleware);
    app.use(
      "/limited",
      createRateLimiter({
        windowMs: 60_000,
        limit: 1,
        message: "Slow down",
      }),
    );
    app.get("/limited", (_req, res) => {
      res.json({ ok: true });
    });

    await withServer(app, async (baseUrl) => {
      const clientA = { "X-Forwarded-For": "203.0.113.10" };
      const clientB = { "X-Forwarded-For": "203.0.113.20" };

      assert.equal(
        (await fetch(`${baseUrl}/limited`, { headers: clientA })).status,
        200,
      );
      assert.equal(
        (await fetch(`${baseUrl}/limited`, { headers: clientA })).status,
        429,
      );
      assert.equal(
        (await fetch(`${baseUrl}/limited`, { headers: clientB })).status,
        200,
      );
    });
  });

  it("builds per-user keys with an IP fallback", () => {
    const userReq = {
      userId: "user-123",
      ip: "203.0.113.10",
    } as unknown as Request;
    const anonymousReq = {
      ip: "203.0.113.10",
    } as unknown as Request;

    assert.equal(authenticatedKeyGenerator(userReq), "user:user-123");
    assert.ok(authenticatedKeyGenerator(anonymousReq).startsWith("ip:"));
  });
});

process.env.LOG_LEVEL = "silent";

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { NextFunction, Request, Response } from "express";
import { z, ZodError } from "zod";

import app from "../src/app";
import { env } from "../src/config/env";
import {
  errorHandler,
  notFoundHandler,
} from "../src/middleware/errorHandler";
import { withServer } from "./helpers";

interface MockResponse {
  res: Response;
  statusCode: number;
  body: unknown;
  headers: Record<string, string | number | string[]>;
}

function mockResponse(): MockResponse {
  const mock: MockResponse = {
    statusCode: 200,
    body: undefined,
    headers: {},
    res: {} as Response,
  };

  const res = {
    headersSent: false,
    status(code: number) {
      mock.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      mock.body = payload;
      return res;
    },
    setHeader(name: string, value: string | number | string[]) {
      mock.headers[name.toLowerCase()] = value;
      return res;
    },
  };

  mock.res = res as unknown as Response;
  return mock;
}

function runErrorHandler(error: unknown, reqId = "req-test"): MockResponse {
  const mock = mockResponse();
  let nextCalled = false;

  errorHandler(
    error,
    { id: reqId, method: "POST", originalUrl: "/api/test" } as Request,
    mock.res,
    (() => {
      nextCalled = true;
    }) as NextFunction,
  );

  assert.equal(nextCalled, false);
  return mock;
}

describe("error handling middleware (unit)", () => {
  it("notFoundHandler returns JSON 404 with requestId", () => {
    const mock = mockResponse();

    notFoundHandler({ id: "req-404" } as Request, mock.res, (() => {}) as NextFunction);

    assert.equal(mock.statusCode, 404);
    assert.deepEqual(mock.body, {
      error: "Not found",
      requestId: "req-404",
    });
  });

  it("turns ZodError into a 400 with first message and details", () => {
    const result = z
      .object({ title: z.string().min(1, "Chat title is required") })
      .safeParse({ title: "" });
    assert.equal(result.success, false);

    const mock = runErrorHandler(result.error!, "req-zod");

    assert.equal(mock.statusCode, 400);
    assert.deepEqual(mock.body, {
      error: "Chat title is required",
      details: [{ path: "title", message: "Chat title is required" }],
      requestId: "req-zod",
    });
  });

  it("maps malformed JSON body-parser errors to 400", () => {
    const error = Object.assign(new SyntaxError("Unexpected token"), {
      status: 400,
      type: "entity.parse.failed",
    });

    const mock = runErrorHandler(error, "req-json");

    assert.equal(mock.statusCode, 400);
    assert.deepEqual(mock.body, {
      error: "Invalid JSON body",
      requestId: "req-json",
    });
  });

  it("maps oversized payload errors to 413", () => {
    const error = Object.assign(new Error("too large"), {
      status: 413,
      type: "entity.too.large",
    });

    const mock = runErrorHandler(error, "req-large");

    assert.equal(mock.statusCode, 413);
    assert.deepEqual(mock.body, {
      error: "Request body is too large",
      requestId: "req-large",
    });
  });

  it("hides internal details for unexpected errors", () => {
    const mock = runErrorHandler(
      new Error("database password leaked here"),
      "req-500",
    );

    assert.equal(mock.statusCode, 500);
    assert.deepEqual(mock.body, {
      error: "Internal server error",
      requestId: "req-500",
    });
    assert.equal(
      JSON.stringify(mock.body).includes("password"),
      false,
    );
  });

  it("delegates to next when headers were already sent", () => {
    const mock = mockResponse();
    mock.res.headersSent = true;
    const error = new Error("late failure");
    let forwarded: unknown;

    errorHandler(
      error,
      { id: "req-late" } as Request,
      mock.res,
      ((err?: unknown) => {
        forwarded = err;
      }) as NextFunction,
    );

    assert.equal(forwarded, error);
  });
});

describe("HTTP hardening (integration)", () => {
  it("returns JSON 404 with a generated request ID", async () => {
    await withServer(app, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/does-not-exist`);
      const body = (await response.json()) as {
        error: string;
        requestId: string;
      };

      assert.equal(response.status, 404);
      assert.equal(body.error, "Not found");
      assert.match(
        body.requestId,
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
      assert.equal(
        response.headers.get("x-request-id"),
        body.requestId,
      );
    });
  });

  it("reuses a valid incoming X-Request-Id and replaces invalid ones", async () => {
    await withServer(app, async (baseUrl) => {
      const reused = await fetch(`${baseUrl}/missing`, {
        headers: { "X-Request-Id": "client-req-123" },
      });
      assert.equal(
        reused.headers.get("x-request-id"),
        "client-req-123",
      );
      assert.equal(
        ((await reused.json()) as { requestId: string }).requestId,
        "client-req-123",
      );

      const replaced = await fetch(`${baseUrl}/missing`, {
        headers: { "X-Request-Id": "invalid request id!" },
      });
      const replacedId = replaced.headers.get("x-request-id");
      assert.ok(replacedId);
      assert.notEqual(replacedId, "invalid request id!");
      assert.match(
        replacedId,
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
    });
  });

  it("sets security headers and removes X-Powered-By", async () => {
    await withServer(app, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/missing`);

      assert.equal(response.headers.get("x-powered-by"), null);
      assert.equal(
        response.headers.get("x-content-type-options"),
        "nosniff",
      );
      assert.ok(response.headers.get("strict-transport-security"));
    });
  });

  it("adds CORS headers for the configured frontend origin", async () => {
    await withServer(app, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/missing`, {
        headers: { Origin: env.frontendUrl },
      });

      assert.equal(
        response.headers.get("access-control-allow-origin"),
        env.frontendUrl,
      );

      const preflight = await fetch(`${baseUrl}/api/auth/me`, {
        method: "OPTIONS",
        headers: {
          Origin: env.frontendUrl,
          "Access-Control-Request-Method": "GET",
          "Access-Control-Request-Headers": "authorization",
        },
      });

      assert.equal(preflight.status, 204);
      assert.equal(
        preflight.headers.get("access-control-allow-origin"),
        env.frontendUrl,
      );
    });
  });

  it("returns 400 for malformed JSON bodies", async () => {
    await withServer(app, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/auth/me`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{invalid",
      });
      const body = (await response.json()) as {
        error: string;
        requestId: string;
      };

      assert.equal(response.status, 400);
      assert.equal(body.error, "Invalid JSON body");
      assert.ok(body.requestId);
    });
  });

  it("returns 413 when the JSON body exceeds 1mb", async () => {
    await withServer(app, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "a".repeat(1_100_000) }),
      });
      const body = (await response.json()) as { error: string };

      assert.equal(response.status, 413);
      assert.equal(body.error, "Request body is too large");
    });
  });

  it("returns 401 JSON with rate-limit and request headers for protected routes", async () => {
    await withServer(app, async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/auth/me`);
      const body = (await response.json()) as {
        error: string;
        requestId: string;
      };

      assert.equal(response.status, 401);
      assert.equal(body.error, "Missing authorization token");
      assert.ok(body.requestId);
      assert.ok(response.headers.get("x-request-id"));
      assert.ok(
        response.headers.get("ratelimit") ||
          response.headers.get("ratelimit-policy"),
      );
    });
  });
});

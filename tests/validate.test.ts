import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ZodError } from "zod";

import { validateBody, validateParams } from "../src/middleware/validate";
import {
  chatIdParamsSchema,
  updateChatTitleBodySchema,
} from "../src/validation/schemas";

function runMiddleware(
  middleware: RequestHandler,
  req: Record<string, unknown>,
): unknown {
  let nextArg: unknown = "NOT_CALLED";

  middleware(
    req as unknown as Request,
    {} as Response,
    ((error?: unknown) => {
      nextArg = error;
    }) as NextFunction,
  );

  return nextArg;
}

describe("validateBody", () => {
  it("replaces req.body with the parsed output", () => {
    const req: Record<string, unknown> = {
      body: { title: "  Renamed  ", extra: true },
    };

    const nextArg = runMiddleware(
      validateBody(updateChatTitleBodySchema),
      req,
    );

    assert.equal(nextArg, undefined);
    assert.deepEqual(req.body, { title: "Renamed" });
  });

  it("forwards a ZodError and leaves req.body untouched on failure", () => {
    const req: Record<string, unknown> = { body: { title: " " } };

    const nextArg = runMiddleware(
      validateBody(updateChatTitleBodySchema),
      req,
    );

    assert.ok(nextArg instanceof ZodError);
    assert.deepEqual(req.body, { title: " " });
  });
});

describe("validateParams", () => {
  it("replaces req.params with the parsed output", () => {
    const req: Record<string, unknown> = {
      params: {
        chatId: "3f1e5d4c-9a7b-4c2d-8e1f-1234567890ab",
      },
    };

    const nextArg = runMiddleware(
      validateParams(chatIdParamsSchema),
      req,
    );

    assert.equal(nextArg, undefined);
    assert.deepEqual(req.params, {
      chatId: "3f1e5d4c-9a7b-4c2d-8e1f-1234567890ab",
    });
  });

  it("forwards a ZodError on invalid params", () => {
    const req: Record<string, unknown> = {
      params: { chatId: "invalid" },
    };

    const nextArg = runMiddleware(
      validateParams(chatIdParamsSchema),
      req,
    );

    assert.ok(nextArg instanceof ZodError);
  });
});

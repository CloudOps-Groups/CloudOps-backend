import type { RequestHandler } from "express";
import type { ZodType } from "zod";

/**
 * Parse and replace req.body with the schema output.
 * Validation failures are forwarded to the central error handler
 * (which turns ZodError into a 400 response).
 */
export function validateBody<T>(schema: ZodType<T>): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);

    if (!result.success) {
      next(result.error);
      return;
    }

    req.body = result.data;
    next();
  };
}

/** Parse and replace req.params with the schema output. */
export function validateParams<T>(schema: ZodType<T>): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.params);

    if (!result.success) {
      next(result.error);
      return;
    }

    req.params = result.data as unknown as typeof req.params;
    next();
  };
}

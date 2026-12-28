import type {
  ErrorRequestHandler,
  Request,
  RequestHandler,
  Response,
} from "express";
import { ZodError } from "zod";

import { logger } from "../lib/logger";
import { getRequestId } from "../types/http";

export interface ValidationIssue {
  path: string;
  message: string;
}

export function firstZodMessage(error: ZodError): string {
  const issue = error.issues[0];

  if (!issue) {
    return "Invalid request";
  }

  return issue.message || "Invalid request";
}

export function formatZodIssues(error: ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));
}

interface HttpLikeError extends Error {
  status?: number;
  statusCode?: number;
  type?: string;
}

function clientErrorMessage(error: HttpLikeError): string {
  if (error.type === "entity.parse.failed") {
    return "Invalid JSON body";
  }

  if (error.type === "entity.too.large") {
    return "Request body is too large";
  }

  return "Bad request";
}

export const notFoundHandler: RequestHandler = (
  req: Request,
  res: Response,
) => {
  res.status(404).json({
    error: "Not found",
    requestId: getRequestId(req),
  });
};

/**
 * Central error handler.
 * - Zod errors become 400 with the first issue message + details.
 * - Body-parser client errors (malformed JSON, payload too large) keep
 *   their 4xx status with a safe message.
 * - Anything else is logged (with request ID) and returned as a generic
 *   500 so internal details never leak to clients.
 */
export const errorHandler: ErrorRequestHandler = (
  error,
  req,
  res,
  next,
) => {
  const requestId = getRequestId(req);

  if (res.headersSent) {
    next(error);
    return;
  }

  if (error instanceof ZodError) {
    res.status(400).json({
      error: firstZodMessage(error),
      details: formatZodIssues(error),
      requestId,
    });
    return;
  }

  const status =
    typeof error?.status === "number"
      ? error.status
      : typeof error?.statusCode === "number"
        ? error.statusCode
        : 500;

  if (status >= 400 && status < 500) {
    res.status(status).json({
      error: clientErrorMessage(error as HttpLikeError),
      requestId,
    });
    return;
  }

  logger.error("Unhandled request error", {
    requestId,
    method: req.method,
    path: req.originalUrl.split("?")[0],
    error,
  });

  res.status(500).json({
    error: "Internal server error",
    requestId,
  });
};

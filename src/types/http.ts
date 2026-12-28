import type { Request } from "express";

export interface RequestWithId extends Request {
  id: string;
}

/** Return the request ID assigned by requestIdMiddleware (or "unknown"). */
export function getRequestId(req: Request): string {
  const id = (req as Partial<RequestWithId>).id;

  return typeof id === "string" && id.length > 0 ? id : "unknown";
}

/** Assign the request ID (used only by requestIdMiddleware). */
export function setRequestId(req: Request, id: string): void {
  (req as RequestWithId).id = id;
}

import { Request, Response, NextFunction } from "express";
import { supabase } from "../config/supabase";
import { logger } from "../lib/logger";
import { getRequestId } from "../types/http";

export interface AuthenticatedRequest extends Request {
  userId?: string;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  const requestId = getRequestId(req);
  const authorization = req.headers.authorization;

  if (!authorization?.startsWith("Bearer ")) {
    return res.status(401).json({
      error: "Missing authorization token",
      requestId,
    });
  }

  const token = authorization.substring(7).trim();

  if (!token) {
    return res.status(401).json({
      error: "Missing authorization token",
      requestId,
    });
  }

  try {
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser(token);

    if (error || !user) {
      return res.status(401).json({
        error: "Invalid or expired token",
        requestId,
      });
    }

    req.userId = user.id;

    next();
  } catch (error) {
    logger.error("Failed to verify auth token", {
      requestId,
      error,
    });

    return res.status(503).json({
      error: "Authentication service unavailable",
      requestId,
    });
  }
}

import { randomUUID } from "node:crypto";

import type { NextFunction, Request, Response } from "express";

const HEADER = "x-request-id";
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Keeps a caller's X-Request-Id if it is safe to log, otherwise creates one.
 * Runs before body parsing so that even malformed requests have an ID.
 */
export function assignRequestId(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.get(HEADER);
  req.id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader(HEADER, req.id);
  next();
}

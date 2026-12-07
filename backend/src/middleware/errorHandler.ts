import type { NextFunction, Request, Response } from 'express';
import { Sentry } from '../config/sentry.js';
import { env } from '../config/env.js';

export class AppError extends Error {
  statusCode: number;
  details?: unknown;

  constructor(message: string, statusCode = 400, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function errorHandler(
  err: Error & { statusCode?: number; details?: unknown },
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const statusCode = err.statusCode ?? 500;
  if (statusCode >= 500) {
    Sentry.captureException(err, { extra: { path: req.path, method: req.method } });
    console.error(`[ERROR] ${req.method} ${req.path}:`, err);
  }

  res.status(statusCode).json({
    error: statusCode >= 500 && env.NODE_ENV === 'production'
      ? 'Internal server error'
      : err.message || 'Unexpected error',
    ...(err.details ? { details: err.details } : {}),
  });
}

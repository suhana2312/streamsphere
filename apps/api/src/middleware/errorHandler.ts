import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    requestId: res.locals.requestId,
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `No route matches ${req.method} ${req.path}`,
    },
  });
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = res.locals.requestId;

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      requestId,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    });
    return;
  }

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error({ requestId, code: err.code, err: err.message }, 'Operational server error');
    }
    res.status(err.statusCode).json({
      success: false,
      requestId,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
    return;
  }

  // Handle PostgreSQL unique/constraint violations safely without leaking schema SQL
  const pgCode = (err as { code?: string })?.code;
  if (pgCode === '23505') {
    res.status(409).json({
      success: false,
      requestId,
      error: { code: 'DUPLICATE_RESOURCE', message: 'A resource with the same unique key already exists' },
    });
    return;
  }
  if (pgCode === '22P02' || pgCode === '23503' || pgCode === '23514') {
    res.status(400).json({
      success: false,
      requestId,
      error: { code: 'INVALID_REFERENCE_OR_FORMAT', message: 'Invalid identifier or constraint violation' },
    });
    return;
  }

  logger.error(
    {
      requestId,
      method: req.method,
      path: req.path,
      err: err instanceof Error ? err.message : String(err),
    },
    'Unhandled error',
  );

  // Never expose stack traces or internal details to clients
  res.status(500).json({
    success: false,
    requestId,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected server error occurred',
    },
  });
}

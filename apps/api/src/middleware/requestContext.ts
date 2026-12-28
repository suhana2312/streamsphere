import type { Request, Response, NextFunction } from 'express';
import { generateUuid } from '../utils/crypto.js';
import { logger } from '../utils/logger.js';
import { metrics } from '../utils/metrics.js';

export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const incomingId = req.header('x-request-id');
  const requestId =
    incomingId && /^[a-zA-Z0-9._-]{8,100}$/.test(incomingId) ? incomingId : generateUuid();

  res.locals.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const start = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - start;
    const routePath = req.route?.path ? `${req.baseUrl}${req.route.path}` : req.path;
    metrics.recordRequest(req.method, routePath, res.statusCode, durationMs);
    logger.info(
      {
        requestId,
        method: req.method,
        path: req.originalUrl,
        statusCode: res.statusCode,
        durationMs,
        userId: res.locals.user?.id,
      },
      'HTTP request completed',
    );
  });

  next();
}

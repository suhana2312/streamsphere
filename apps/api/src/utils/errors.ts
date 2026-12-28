export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: unknown,
    isOperational = true,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = isOperational;
    Error.captureStackTrace?.(this, AppError);
  }
}

export const Errors = {
  badRequest: (code: string, message: string, details?: unknown) =>
    new AppError(400, code, message, details),
  unauthorized: (code = 'UNAUTHORIZED', message = 'Authentication required') =>
    new AppError(401, code, message),
  forbidden: (code = 'FORBIDDEN', message = 'Insufficient permissions', details?: unknown) =>
    new AppError(403, code, message, details),
  notFound: (code = 'NOT_FOUND', message = 'Resource not found') =>
    new AppError(404, code, message),
  conflict: (code = 'CONFLICT', message = 'Resource conflict', details?: unknown) =>
    new AppError(409, code, message, details),
  tooManyRequests: (code = 'CONCURRENCY_LIMIT_EXCEEDED', message = 'Too many requests', details?: unknown) =>
    new AppError(429, code, message, details),
  serviceUnavailable: (code = 'DEPENDENCY_UNAVAILABLE', message = 'Upstream service unavailable') =>
    new AppError(503, code, message),
  internal: (message = 'An unexpected error occurred') =>
    new AppError(500, 'INTERNAL_ERROR', message, undefined, false),
};

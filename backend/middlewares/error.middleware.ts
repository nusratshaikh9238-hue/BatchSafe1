import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { logger } from '../config/logger.ts';
import { AppError } from '../utils/errors.ts';

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

export function requestLoggerMiddleware(req: Request, res: Response, next: NextFunction): void {
  const suppliedRequestId = req.header('x-request-id') ?? '';
  const requestId = /^[A-Za-z0-9._-]{1,64}$/.test(suppliedRequestId)
    ? suppliedRequestId
    : crypto.randomUUID().slice(0, 12);
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const startedAt = Date.now();
  res.on('finish', () => {
    if (!req.path.startsWith('/api')) return;
    logger.info('http_request', {
      requestId,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs: Date.now() - startedAt,
      workspaceId: req.auth?.workspace.id,
      actorId: req.auth?.user.id,
    });
  });

  next();
}

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    error: `Endpoint not found: ${req.method} ${req.path}`,
    message: `Endpoint not found: ${req.method} ${req.path}`,
    code: 'NOT_FOUND',
    errors: [],
  });
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error('app_error', {
        requestId: req.requestId,
        method: req.method,
        path: req.path,
        code: err.code,
        message: err.message,
      });
    }
    res.status(err.statusCode).json({
      success: false,
      error: err.message,
      message: err.message,
      code: err.code,
      errors: err.errors,
    });
    return;
  }

  // Handle malformed JSON payloads cleanly
  if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
    res.status(400).json({
      success: false,
      error: 'Malformed JSON request body.',
      message: 'Malformed JSON request body.',
      code: 'INVALID_JSON',
      errors: [],
    });
    return;
  }

  logger.error('unhandled_error', {
    requestId: req.requestId,
    method: req.method,
    path: req.path,
    errorType: err instanceof Error ? err.name : 'UnknownError',
  });

  res.status(500).json({
    success: false,
    error: 'An unexpected internal server error occurred.',
    message: 'An unexpected internal server error occurred.',
    code: 'INTERNAL_ERROR',
    errors: [],
  });
}

import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getDataStore } from '../config/database.ts';
import { RateLimitError } from '../utils/errors.ts';

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: () => number;
  keyPrefix: string;
}) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const now = Date.now();
    const ip = req.ip || 'local';
    const ipDigest = crypto.createHash('sha256').update(ip).digest('hex');
    const key = `${options.keyPrefix}:${ipDigest}`;
    const max = options.maxRequests();
    void getDataStore()
      .then((store) => store.rateLimits.consume(key, options.windowMs, max, now))
      .then((result) => {
        if (!result.allowed) {
          next(new RateLimitError('Too many requests. Please wait a minute and try again.'));
          return;
        }
        next();
      })
      .catch(next);
  };
}

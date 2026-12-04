import type { NextFunction, Request, Response } from 'express';

export function validateBody<T>(parser: (body: unknown) => T) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      req.body = parser(req.body);
      next();
    } catch (err) {
      next(err);
    }
  };
}

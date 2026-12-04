import type { NextFunction, Request, Response } from 'express';
import { getDataStore } from '../config/database.ts';
import { getConfig } from '../config/env.ts';
import type { Role } from '../models/schemas.ts';
import { resolveAuthContext, type AuthContext } from '../services/auth.service.ts';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.ts';
import { parseCookies } from '../utils/sanitize.ts';

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

function extractToken(req: Request): string | null {
  const header = req.header('authorization') ?? '';
  if (header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookies(req.header('cookie'));
  const cookieToken = cookies[getConfig().cookieName];
  return cookieToken?.trim() || null;
}

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawToken = extractToken(req);
    if (!rawToken) {
      throw new UnauthorizedError('Authentication required. Please sign in to continue.');
    }
    const store = await getDataStore();
    req.auth = await resolveAuthContext(store, rawToken);
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(allowedRoles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new UnauthorizedError('Authentication required.'));
      return;
    }
    if (!allowedRoles.includes(req.auth.membership.role)) {
      next(
        new ForbiddenError(
          `Permission denied: ${req.auth.membership.role} role cannot perform this action.`,
        ),
      );
      return;
    }
    next();
  };
}

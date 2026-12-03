import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import type { Role, Workspace } from '../src/types/batchsafe.ts';
import { getDb, saveDb, type StoredMembership, type StoredUser } from './store.ts';

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

export interface AuthContext {
  user: StoredUser;
  membership: StoredMembership;
  workspace: Workspace;
  tokenId: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  if (!salt || !storedHash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const storedBuf = Buffer.from(storedHash, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

export function verifyEnvPasscode(password: string, envPasscode: string): boolean {
  const a = Buffer.from(password, 'utf8');
  const b = Buffer.from(envPasscode, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function signToken(tokenId: string, userId: string, workspaceId: string): string {
  const payload = Buffer.from(JSON.stringify({ tokenId, userId, workspaceId }), 'utf8').toString(
    'base64url',
  );
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySignedToken(
  token: string,
): { tokenId: string; userId: string; workspaceId: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      tokenId?: string;
      userId?: string;
      workspaceId?: string;
    };
    if (!decoded.tokenId || !decoded.userId || !decoded.workspaceId) return null;
    return {
      tokenId: decoded.tokenId,
      userId: decoded.userId,
      workspaceId: decoded.workspaceId,
    };
  } catch {
    return null;
  }
}

export function createSessionForUser(userId: string, workspaceId: string): string {
  const db = getDb();
  const tokenId = `ses_${crypto.randomUUID()}`;
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  db.sessions.push({
    tokenId,
    userId,
    workspaceId,
    expiresAt,
  });
  saveDb(db);
  return signToken(tokenId, userId, workspaceId);
}

export function needsSeedWorkspaceClaim(): boolean {
  const envPass = process.env.BATCHSAFE_WORKSPACE_PASSCODE?.trim();
  if (envPass) return false;
  const db = getDb();
  const seedMembers = db.memberships.filter((m) => m.workspaceId === 'ws_freshbasket');
  const seedUsers = seedMembers
    .map((m) => db.users.find((u) => u.id === m.userId))
    .filter((u): u is StoredUser => Boolean(u));
  return seedUsers.length > 0 && seedUsers.every((u) => !u.passwordHash);
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.header('authorization') ?? '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in to continue.' });
    return;
  }
  const rawToken = header.slice(7).trim();
  const decoded = verifySignedToken(rawToken);
  if (!decoded) {
    res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
    return;
  }

  const db = getDb();
  const session = db.sessions.find((s) => s.tokenId === decoded.tokenId);
  if (!session || session.revokedAt || new Date(session.expiresAt).getTime() < Date.now()) {
    res.status(401).json({ error: 'Session expired or signed out. Please sign in again.' });
    return;
  }

  const user = db.users.find((u) => u.id === session.userId);
  const membership = db.memberships.find(
    (m) => m.userId === session.userId && m.workspaceId === session.workspaceId,
  );
  const workspace = db.workspaces.find((w) => w.id === session.workspaceId);

  if (!user || !membership || !workspace) {
    res.status(401).json({ error: 'Workspace membership not found.' });
    return;
  }
  if (user.status === 'Suspended' || membership.status === 'Suspended') {
    res.status(403).json({ error: 'This account is suspended. Contact a workspace administrator.' });
    return;
  }

  req.auth = {
    user,
    membership,
    workspace,
    tokenId: session.tokenId,
  };
  next();
}

export function requireRole(allowedRoles: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.auth.membership.role)) {
      res.status(403).json({
        error: `Permission denied: ${req.auth.membership.role} role cannot perform this action.`,
      });
      return;
    }
    next();
  };
}

import crypto from 'crypto';
import { getConfig } from '../config/env.ts';
import type { StoredMembership, StoredUser, Workspace } from '../models/schemas.ts';
import type { DataStore } from '../repositories/interfaces.ts';
import {
  ConflictError,
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
} from '../utils/errors.ts';
import type { LoginDto, RegisterWorkspaceDto } from '../validators/auth.validator.ts';
import { recordAuditEvent } from './audit.service.ts';

export interface AuthContext {
  user: StoredUser;
  membership: StoredMembership;
  workspace: Workspace;
  tokenId: string;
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
  const { sessionSecret } = getConfig();
  const payload = Buffer.from(JSON.stringify({ tokenId, userId, workspaceId }), 'utf8').toString(
    'base64url',
  );
  const sig = crypto.createHmac('sha256', sessionSecret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySignedToken(
  token: string,
): { tokenId: string; userId: string; workspaceId: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const { sessionSecret } = getConfig();
  const expectedSig = crypto
    .createHmac('sha256', sessionSecret)
    .update(payload)
    .digest('base64url');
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

export async function createSessionForUser(
  store: DataStore,
  userId: string,
  workspaceId: string,
): Promise<string> {
  const { sessionTtlMs } = getConfig();
  const tokenId = `ses_${crypto.randomUUID()}`;
  const expiresAt = new Date(Date.now() + sessionTtlMs).toISOString();
  await store.sessions.insert({
    tokenId,
    userId,
    workspaceId,
    expiresAt,
  });
  return signToken(tokenId, userId, workspaceId);
}

export async function needsSeedWorkspaceClaim(store: DataStore): Promise<boolean> {
  if (getConfig().workspacePasscode) return false;
  const seedMembers = await store.memberships.listByWorkspace('ws_freshbasket');
  if (seedMembers.length === 0) return false;
  const seedUsers = await store.users.findByIds(seedMembers.map((m) => m.userId));
  return seedUsers.length > 0 && seedUsers.every((u) => !u.passwordHash);
}

async function loginUserInTransaction(store: DataStore, dto: LoginDto): Promise<{ token: string }> {
  const user = await store.users.findByEmail(dto.email);
  if (!user) {
    throw new UnauthorizedError('Invalid email or password.');
  }
  const membership = await store.memberships.findFirstByUser(user.id);
  if (!membership) {
    throw new UnauthorizedError('Invalid email or password.');
  }
  if (user.status === 'Suspended' || membership.status === 'Suspended') {
    throw new ForbiddenError('Account is suspended. Contact your workspace administrator.');
  }

  const envPasscode = getConfig().workspacePasscode;
  const isSeedWorkspace = membership.workspaceId === 'ws_freshbasket';
  const claimNeeded = isSeedWorkspace && (await needsSeedWorkspaceClaim(store));

  if (envPasscode && isSeedWorkspace) {
    if (!verifyEnvPasscode(dto.password, envPasscode)) {
      throw new UnauthorizedError('Invalid email or password.');
    }
  } else if (claimNeeded) {
    if (dto.password.length < 4) {
      throw new ValidationError('Choose a workspace passcode of at least 4 characters to activate.');
    }
    const seedMembers = await store.memberships.listByWorkspace('ws_freshbasket');
    const seedUsers = await store.users.findByIds(seedMembers.map((m) => m.userId));
    for (const seedUser of seedUsers) {
      if (!seedUser.passwordHash) {
        const { salt, hash } = hashPassword(dto.password);
        await store.users.update(seedUser.id, { salt, passwordHash: hash });
      }
    }
  } else {
    if (!verifyPassword(dto.password, user.salt, user.passwordHash)) {
      throw new UnauthorizedError('Invalid email or password.');
    }
  }

  await recordAuditEvent(store, {
    workspaceId: membership.workspaceId,
    actorId: user.id,
    actorName: user.name,
    actorRole: membership.role,
    action: 'USER_LOGIN',
    affectedEntity: `User ${user.email}`,
    beforeAfter: `Signed in as ${membership.role}`,
    outcome: 'success',
  });

  const token = await createSessionForUser(store, user.id, membership.workspaceId);
  return { token };
}

export async function loginUser(store: DataStore, dto: LoginDto): Promise<{ token: string }> {
  return store.transaction((transactionStore) => loginUserInTransaction(transactionStore, dto));
}

async function registerWorkspaceAccountInTransaction(
  store: DataStore,
  dto: RegisterWorkspaceDto,
): Promise<{ token: string }> {
  const existing = await store.users.findByEmail(dto.email);
  if (existing) {
    throw new ConflictError('An account with this email already exists.');
  }

  const wsId = `ws_${crypto.randomUUID().slice(0, 8)}`;
  const userId = `usr_${crypto.randomUUID().slice(0, 8)}`;
  const { salt, hash } = hashPassword(dto.password);
  const now = new Date().toISOString();

  await store.workspaces.insert({
    id: wsId,
    name: dto.businessName,
    location: 'India',
    timezone: 'Asia/Kolkata (IST)',
    expiryAlertWindowDays: dto.expiryAlertWindowDays,
    status: 'active',
    createdAt: now,
  });

  await store.users.insert({
    id: userId,
    name: dto.adminName,
    email: dto.email,
    passwordHash: hash,
    salt,
    status: 'Active',
    createdAt: now,
  });

  await store.memberships.insert({
    id: `mem_${crypto.randomUUID().slice(0, 8)}`,
    workspaceId: wsId,
    userId,
    role: 'Admin',
    isOwner: true,
    status: 'Active',
  });

  await recordAuditEvent(store, {
    workspaceId: wsId,
    actorId: userId,
    actorName: dto.adminName,
    actorRole: 'Admin',
    action: 'WORKSPACE_CREATED',
    affectedEntity: dto.businessName,
    beforeAfter: `Alert window: ${dto.expiryAlertWindowDays} days`,
    outcome: 'success',
  });

  const token = await createSessionForUser(store, userId, wsId);
  return { token };
}

export async function registerWorkspaceAccount(
  store: DataStore,
  dto: RegisterWorkspaceDto,
): ReturnType<typeof registerWorkspaceAccountInTransaction> {
  return store.transaction((transactionStore) =>
    registerWorkspaceAccountInTransaction(transactionStore, dto),
  );
}

async function logoutSessionInTransaction(store: DataStore, auth: AuthContext): Promise<void> {
  await store.sessions.revoke(auth.tokenId, new Date().toISOString());
  await recordAuditEvent(store, {
    workspaceId: auth.workspace.id,
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    action: 'USER_LOGOUT',
    affectedEntity: `User ${auth.user.email}`,
    beforeAfter: 'Session invalidated',
    outcome: 'success',
  });
}

export async function logoutSession(store: DataStore, auth: AuthContext): Promise<void> {
  return store.transaction((transactionStore) => logoutSessionInTransaction(transactionStore, auth));
}

export async function resolveAuthContext(store: DataStore, rawToken: string): Promise<AuthContext> {
  const decoded = verifySignedToken(rawToken);
  if (!decoded) {
    throw new UnauthorizedError('Invalid or expired session. Please sign in again.');
  }
  const session = await store.sessions.findByTokenId(decoded.tokenId);
  if (!session || session.revokedAt || new Date(session.expiresAt).getTime() < Date.now()) {
    throw new UnauthorizedError('Session expired or signed out. Please sign in again.');
  }

  const [user, membership, workspace] = await Promise.all([
    store.users.findById(session.userId),
    store.memberships.findByUserAndWorkspace(session.userId, session.workspaceId),
    store.workspaces.findById(session.workspaceId),
  ]);

  if (!user || !membership || !workspace) {
    throw new UnauthorizedError('Workspace membership not found.');
  }
  if (user.status === 'Suspended' || membership.status === 'Suspended') {
    throw new ForbiddenError('This account is suspended. Contact a workspace administrator.');
  }

  return {
    user,
    membership,
    workspace,
    tokenId: session.tokenId,
  };
}

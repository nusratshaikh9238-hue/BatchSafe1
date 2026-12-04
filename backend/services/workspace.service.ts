import crypto from 'crypto';
import type { WorkspaceBootstrap } from '../../frontend/types/batchsafe.ts';
import type { Role } from '../models/schemas.ts';
import type { DataStore } from '../repositories/interfaces.ts';
import { getBusinessDate } from '../utils/date.ts';
import { ConflictError, NotFoundError, ValidationError } from '../utils/errors.ts';
import { recordAuditEvent } from './audit.service.ts';
import { hashPassword, type AuthContext } from './auth.service.ts';
import {
  computeDashboardSummary,
  enrichWorkspaceBatches,
  syncWorkspaceExpiryNotifications,
} from './expiry.service.ts';

export async function getWorkspaceBootstrap(
  store: DataStore,
  auth: AuthContext,
): Promise<WorkspaceBootstrap> {
  const wsId = auth.workspace.id;
  await store.transaction((transactionStore) =>
    syncWorkspaceExpiryNotifications(transactionStore, wsId),
  );

  const [
    products,
    suppliers,
    batches,
    recalls,
    movements,
    wastage,
    rawNotifications,
    rawAuditEvents,
    memberships,
  ] = await Promise.all([
    store.products.listByWorkspace(wsId),
    store.suppliers.listByWorkspace(wsId),
    store.batches.listByWorkspace(wsId),
    store.recalls.listByWorkspace(wsId),
    store.movements.listByWorkspace(wsId),
    store.wastage.listByWorkspace(wsId),
    store.notifications.listByWorkspace(wsId),
    auth.membership.role === 'Staff'
      ? Promise.resolve([])
      : store.auditEvents.listByWorkspace(wsId),
    auth.membership.role === 'Admin'
      ? store.memberships.listByWorkspace(wsId)
      : Promise.resolve([]),
  ]);

  const businessDate = getBusinessDate(auth.workspace.timezone);
  const enrichedBatches = enrichWorkspaceBatches(
    auth.workspace,
    batches,
    products,
    suppliers,
    recalls,
    businessDate,
  );

  const notifications = rawNotifications.map((n) => ({
    id: n.id,
    workspaceId: n.workspaceId,
    dedupeKey: n.dedupeKey,
    type: n.type,
    sourceType: n.sourceType,
    title: n.title,
    detail: n.detail,
    batchId: n.batchId,
    recallId: n.recallId,
    actionRoute: n.actionRoute,
    actionLabel: n.actionLabel,
    isRead: n.readByUserIds.includes(auth.user.id),
    createdAt: n.createdAt,
  }));

  const unreadNotificationsCount = notifications.filter((n) => !n.isRead).length;
  const summary = computeDashboardSummary(
    auth.workspace,
    products,
    suppliers,
    enrichedBatches,
    recalls,
    wastage,
    unreadNotificationsCount,
    businessDate,
  );

  let users: WorkspaceBootstrap['users'] = [];
  if (auth.membership.role === 'Admin' && memberships.length > 0) {
    const memberUsers = await store.users.findByIds(memberships.map((m) => m.userId));
    const userMap = new Map(memberUsers.map((u) => [u.id, u]));
    users = memberships
      .map((m) => {
        const u = userMap.get(m.userId);
        return u
          ? {
              id: u.id,
              name: u.name,
              email: u.email,
              role: m.role,
              status: m.status,
              isOwner: m.isOwner,
              createdAt: u.createdAt,
            }
          : null;
      })
      .filter((u): u is NonNullable<typeof u> => Boolean(u));
  }

  return {
    workspace: auth.workspace,
    currentUser: {
      id: auth.user.id,
      name: auth.user.name,
      email: auth.user.email,
      role: auth.membership.role,
      status: auth.membership.status,
      isOwner: auth.membership.isOwner,
      createdAt: auth.user.createdAt,
    },
    summary,
    products,
    suppliers,
    batches: enrichedBatches,
    movements,
    recalls,
    wastage,
    notifications,
    auditEvents: rawAuditEvents,
    users,
  };
}

async function updateWorkspaceSettingsInTransaction(
  store: DataStore,
  auth: AuthContext,
  input: { name: string; location: string; expiryAlertWindowDays: number },
) {
  const prevName = auth.workspace.name;
  const prevWindow = auth.workspace.expiryAlertWindowDays;
  const updated = await store.workspaces.update(auth.workspace.id, {
    name: input.name,
    location: input.location || auth.workspace.location,
    expiryAlertWindowDays: input.expiryAlertWindowDays,
  });
  if (!updated) throw new NotFoundError('Workspace not found.');

  await syncWorkspaceExpiryNotifications(store, updated.id);
  await recordAuditEvent(store, {
    workspaceId: updated.id,
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    action: 'WORKSPACE_SETTINGS_UPDATED',
    affectedEntity: updated.name,
    beforeAfter: `Name: ${prevName} → ${updated.name}; Alert window: ${prevWindow}d → ${updated.expiryAlertWindowDays}d`,
    outcome: 'success',
  });
  return updated;
}

export async function updateWorkspaceSettings(
  store: DataStore,
  auth: AuthContext,
  input: Parameters<typeof updateWorkspaceSettingsInTransaction>[2],
): ReturnType<typeof updateWorkspaceSettingsInTransaction> {
  return store.transaction((transactionStore) =>
    updateWorkspaceSettingsInTransaction(transactionStore, auth, input),
  );
}

async function provisionWorkspaceUserInTransaction(
  store: DataStore,
  auth: AuthContext,
  input: { name: string; email: string; role: Role; password: string },
): Promise<string> {
  const existing = await store.users.findByEmail(input.email);
  if (existing) {
    throw new ConflictError('A user with this email already exists.');
  }

  const userId = `usr_${crypto.randomUUID().slice(0, 8)}`;
  const { salt, hash } = hashPassword(input.password);
  const now = new Date().toISOString();

  await store.users.insert({
    id: userId,
    name: input.name,
    email: input.email,
    passwordHash: hash,
    salt,
    status: 'Active',
    createdAt: now,
  });

  await store.memberships.insert({
    id: `mem_${crypto.randomUUID().slice(0, 8)}`,
    workspaceId: auth.workspace.id,
    userId,
    role: input.role,
    isOwner: false,
    status: 'Active',
  });

  await recordAuditEvent(store, {
    workspaceId: auth.workspace.id,
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    action: 'USER_PROVISIONED',
    affectedEntity: `${input.name} (${input.email})`,
    beforeAfter: `Role assigned: ${input.role}`,
    outcome: 'success',
  });

  return userId;
}

export async function provisionWorkspaceUser(
  store: DataStore,
  auth: AuthContext,
  input: Parameters<typeof provisionWorkspaceUserInTransaction>[2],
): ReturnType<typeof provisionWorkspaceUserInTransaction> {
  return store.transaction((transactionStore) =>
    provisionWorkspaceUserInTransaction(transactionStore, auth, input),
  );
}

async function changeWorkspaceUserStatusInTransaction(
  store: DataStore,
  auth: AuthContext,
  targetUserId: string,
  status: 'Active' | 'Suspended',
): Promise<void> {
  const membership = await store.memberships.findByUserAndWorkspace(targetUserId, auth.workspace.id);
  const user = await store.users.findById(targetUserId);
  if (!membership || !user) {
    throw new NotFoundError('Workspace user not found.');
  }
  if (membership.isOwner) {
    throw new ValidationError('Workspace owner cannot be suspended.');
  }
  if (targetUserId === auth.user.id && status === 'Suspended') {
    throw new ValidationError('You cannot suspend your own active administrator account.');
  }

  const prevStatus = membership.status;
  await store.memberships.update(membership.id, { status });
  await store.users.update(user.id, { status });

  if (status === 'Suspended') {
    await store.sessions.revokeUserWorkspaceSessions(
      targetUserId,
      auth.workspace.id,
      new Date().toISOString(),
    );
  }

  await recordAuditEvent(store, {
    workspaceId: auth.workspace.id,
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    action: status === 'Suspended' ? 'USER_SUSPENDED' : 'USER_ACTIVATED',
    affectedEntity: `${user.name} (${user.email})`,
    beforeAfter: `Status: ${prevStatus} → ${status}`,
    outcome: 'success',
  });
}

export async function changeWorkspaceUserStatus(
  store: DataStore,
  auth: AuthContext,
  targetUserId: string,
  status: 'Active' | 'Suspended',
): ReturnType<typeof changeWorkspaceUserStatusInTransaction> {
  return store.transaction((transactionStore) =>
    changeWorkspaceUserStatusInTransaction(transactionStore, auth, targetUserId, status),
  );
}

async function changeWorkspaceUserRoleInTransaction(
  store: DataStore,
  auth: AuthContext,
  targetUserId: string,
  role: Role,
): Promise<void> {
  const membership = await store.memberships.findByUserAndWorkspace(targetUserId, auth.workspace.id);
  const user = await store.users.findById(targetUserId);
  if (!membership || !user) {
    throw new NotFoundError('Workspace user not found.');
  }
  if (membership.isOwner) {
    throw new ValidationError('Workspace owner role cannot be changed.');
  }

  const prevRole = membership.role;
  await store.memberships.update(membership.id, { role });

  await recordAuditEvent(store, {
    workspaceId: auth.workspace.id,
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    action: 'USER_ROLE_CHANGED',
    affectedEntity: `${user.name} (${user.email})`,
    beforeAfter: `Role: ${prevRole} → ${role}`,
    outcome: 'success',
  });
}

export async function changeWorkspaceUserRole(
  store: DataStore,
  auth: AuthContext,
  targetUserId: string,
  role: Role,
): ReturnType<typeof changeWorkspaceUserRoleInTransaction> {
  return store.transaction((transactionStore) =>
    changeWorkspaceUserRoleInTransaction(transactionStore, auth, targetUserId, role),
  );
}

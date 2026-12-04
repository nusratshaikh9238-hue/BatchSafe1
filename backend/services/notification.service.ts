import type { NotificationItem } from '../../frontend/types/batchsafe.ts';
import type { DataStore } from '../repositories/interfaces.ts';
import type { PageRequest } from '../repositories/interfaces.ts';
import { NotFoundError } from '../utils/errors.ts';

export async function listNotifications(
  store: DataStore,
  workspaceId: string,
  userId: string,
): Promise<{ notifications: NotificationItem[]; unreadCount: number }> {
  const records = await store.notifications.listByWorkspace(workspaceId);
  const notifications = records.map((record) => ({
    id: record.id,
    workspaceId: record.workspaceId,
    dedupeKey: record.dedupeKey,
    type: record.type,
    sourceType: record.sourceType,
    title: record.title,
    detail: record.detail,
    batchId: record.batchId,
    recallId: record.recallId,
    actionRoute: record.actionRoute,
    actionLabel: record.actionLabel,
    isRead: record.readByUserIds.includes(userId),
    createdAt: record.createdAt,
  }));
  return { notifications, unreadCount: notifications.filter((notification) => !notification.isRead).length };
}

export async function listNotificationsPage(
  store: DataStore,
  workspaceId: string,
  userId: string,
  page: PageRequest,
) {
  const result = await store.notifications.listPageByWorkspace(workspaceId, userId, page);
  return {
    notifications: result.items.map((record) => ({
      id: record.id,
      workspaceId: record.workspaceId,
      dedupeKey: record.dedupeKey,
      type: record.type,
      sourceType: record.sourceType,
      title: record.title,
      detail: record.detail,
      batchId: record.batchId,
      recallId: record.recallId,
      actionRoute: record.actionRoute,
      actionLabel: record.actionLabel,
      isRead: record.readByUserIds.includes(userId),
      createdAt: record.createdAt,
    })),
    unreadCount: result.unreadCount,
    total: result.total,
  };
}

async function markNotificationReadInTransaction(
  store: DataStore,
  workspaceId: string,
  userId: string,
  notificationId: string,
): Promise<void> {
  const exists = await store.notifications.findByIdAndWorkspace(notificationId, workspaceId);
  if (!exists) throw new NotFoundError('Notification not found.');
  await store.notifications.markRead(notificationId, workspaceId, userId);
}

export async function markNotificationRead(
  store: DataStore,
  workspaceId: string,
  userId: string,
  notificationId: string,
): Promise<void> {
  return store.transaction((transactionStore) =>
    markNotificationReadInTransaction(transactionStore, workspaceId, userId, notificationId),
  );
}

async function markAllNotificationsReadInTransaction(
  store: DataStore,
  workspaceId: string,
  userId: string,
): Promise<void> {
  await store.notifications.markAllRead(workspaceId, userId);
}

export async function markAllNotificationsRead(
  store: DataStore,
  workspaceId: string,
  userId: string,
): Promise<void> {
  return store.transaction((transactionStore) =>
    markAllNotificationsReadInTransaction(transactionStore, workspaceId, userId),
  );
}

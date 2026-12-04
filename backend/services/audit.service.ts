import crypto from 'crypto';
import type { AuditEvent } from '../models/schemas.ts';
import type { DataStore } from '../repositories/interfaces.ts';
import type { PageRequest } from '../repositories/interfaces.ts';

export async function recordAuditEvent(
  store: DataStore,
  input: Omit<AuditEvent, 'id' | 'createdAt'>,
): Promise<AuditEvent> {
  const evt: AuditEvent = {
    id: `aud_${crypto.randomUUID().slice(0, 10)}`,
    createdAt: new Date().toISOString(),
    ...input,
  };
  await store.auditEvents.insert(evt);
  return evt;
}

export async function listAuditEvents(
  store: DataStore,
  workspaceId: string,
  filters: {
    action?: string;
    actorId?: string;
    entity?: string;
    from?: string;
    to?: string;
  } = {},
): Promise<AuditEvent[]> {
  const events = await store.auditEvents.listByWorkspace(workspaceId);
  return events.filter((e) => {
    if (filters.action && e.action.toLowerCase() !== filters.action.toLowerCase()) return false;
    if (filters.actorId && e.actorId !== filters.actorId) return false;
    if (
      filters.entity &&
      !e.affectedEntity.toLowerCase().includes(filters.entity.toLowerCase())
    ) {
      return false;
    }
    const day = e.createdAt.slice(0, 10);
    if (filters.from && day < filters.from) return false;
    if (filters.to && day > filters.to) return false;
    return true;
  });
}

export async function listAuditEventsPage(
  store: DataStore,
  workspaceId: string,
  filters: { action?: string; actorId?: string; entity?: string; from?: string; to?: string },
  page: PageRequest,
) {
  return store.auditEvents.listPageByWorkspace(workspaceId, filters, page);
}

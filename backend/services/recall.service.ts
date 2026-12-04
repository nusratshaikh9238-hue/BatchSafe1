import crypto from 'crypto';
import type { RecallRecord } from '../models/schemas.ts';
import type { DataStore } from '../repositories/interfaces.ts';
import type { PageRequest } from '../repositories/interfaces.ts';
import { ConflictError, NotFoundError, ValidationError } from '../utils/errors.ts';
import { recordAuditEvent } from './audit.service.ts';
import type { AuthContext } from './auth.service.ts';

export async function listRecalls(
  store: DataStore,
  workspaceId: string,
  status?: string,
): Promise<RecallRecord[]> {
  const recalls = await store.recalls.listByWorkspace(workspaceId);
  if (!status) return recalls;
  return recalls.filter((r) => r.status.toLowerCase() === status.toLowerCase());
}

export async function listRecallsPage(
  store: DataStore,
  workspaceId: string,
  filters: { status?: string; from?: string; to?: string },
  page: PageRequest,
) {
  return store.recalls.listPageByWorkspace(workspaceId, filters, page);
}

export async function getRecallDetail(store: DataStore, workspaceId: string, recallId: string) {
  const recall = await store.recalls.findByIdAndWorkspace(recallId, workspaceId);
  if (!recall) throw new NotFoundError('Recall record not found.');
  const affectedBatches = await store.batches.findByIdsAndWorkspace(
    recall.affectedBatchIds,
    workspaceId,
  );
  return { recall, affectedBatches };
}

async function createRecallInTransaction(
  store: DataStore,
  auth: AuthContext,
  input: {
    reference: string;
    noticeDate: string;
    description: string;
    affectedBatchIds: string[];
  },
): Promise<RecallRecord> {
  const wsId = auth.workspace.id;
  const matchedBatches = await store.batches.findByIdsAndWorkspace(input.affectedBatchIds, wsId);
  if (matchedBatches.length === 0) {
    throw new NotFoundError('Selected affected batch was not found in this workspace.');
  }

  const recallId = `rec_${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const recall: RecallRecord = {
    id: recallId,
    workspaceId: wsId,
    reference: input.reference,
    noticeDate: input.noticeDate,
    description: input.description || 'User-entered recall notice requiring quarantine.',
    affectedBatchIds: matchedBatches.map((b) => b.id),
    status: 'Active',
    createdById: auth.user.id,
    createdByName: auth.user.name,
    createdAt: now,
  };

  await store.recalls.insert(recall);
  const products = await store.products.listByWorkspace(wsId);
  const productMap = new Map(products.map((p) => [p.id, p]));

  for (const batch of matchedBatches) {
    const nextRecallIds = batch.recallIds.includes(recallId)
      ? batch.recallIds
      : [...batch.recallIds, recallId];

    const updatedBatch = await store.batches.updateWithVersion(batch.id, wsId, batch.version, {
      recallIds: nextRecallIds,
      quarantined: true,
    });
    if (!updatedBatch) {
      throw new ConflictError(`Batch ${batch.batchNumber} changed while the recall was being applied.`);
    }

    const product = productMap.get(batch.productId);
    await store.notifications.insertIfAbsent({
      id: `ntf_${crypto.randomUUID().slice(0, 8)}`,
      workspaceId: wsId,
      dedupeKey: `${wsId}:${recallId}:${batch.id}:recall`,
      type: 'recall',
      sourceType: 'user_entered',
      title: `User-Entered Recall: ${product?.name ?? 'Product'} (${batch.batchNumber})`,
      detail: `Ref: ${input.reference} · ${batch.quantity} ${batch.unit} quarantined · ${input.noticeDate}`,
      batchId: batch.id,
      recallId,
      actionRoute: '/recalls',
      actionLabel: 'Open recall',
      readByUserIds: [],
      createdAt: now,
    });

    await recordAuditEvent(store, {
      workspaceId: wsId,
      actorId: auth.user.id,
      actorName: auth.user.name,
      actorRole: auth.membership.role,
      action: 'RECALL_CREATED',
      affectedEntity: `Batch ${batch.batchNumber}`,
      beforeAfter: 'Status: Eligible → Quarantined',
      reason: `Ref ${input.reference}`,
      outcome: 'success',
      correlationRef: recallId,
    });
  }

  return recall;
}

export async function createRecall(
  store: DataStore,
  auth: AuthContext,
  input: Parameters<typeof createRecallInTransaction>[2],
): ReturnType<typeof createRecallInTransaction> {
  return store.transaction((transactionStore) =>
    createRecallInTransaction(transactionStore, auth, input),
  );
}

async function resolveRecallInTransaction(
  store: DataStore,
  auth: AuthContext,
  recallId: string,
  resolutionNote: string,
): Promise<RecallRecord> {
  const wsId = auth.workspace.id;
  const recall = await store.recalls.findByIdAndWorkspace(recallId, wsId);
  if (!recall) {
    throw new NotFoundError('Recall record not found.');
  }
  if (recall.status === 'Resolved') {
    throw new ValidationError('This recall is already resolved and closed.');
  }

  const closedAt = new Date().toISOString();
  const updated = await store.recalls.update(recall.id, wsId, {
    status: 'Resolved',
    resolutionNote,
    closedByName: auth.user.name,
    closedAt,
  });
  if (!updated) throw new NotFoundError('Recall record not found.');

  // Re-evaluate quarantine only if no other active recall affects those batches
  const batches = await store.batches.findByIdsAndWorkspace(recall.affectedBatchIds, wsId);
  const allRecalls = await store.recalls.listByWorkspace(wsId);
  const activeRecallIds = new Set(
    allRecalls.filter((r) => r.status === 'Active' && r.id !== recall.id).map((r) => r.id),
  );

  for (const batch of batches) {
    const otherActive = batch.recallIds.some((rid) => activeRecallIds.has(rid));
    const updatedBatch = await store.batches.updateWithVersion(batch.id, wsId, batch.version, {
      quarantined: otherActive,
    });
    if (!updatedBatch) {
      throw new ConflictError(`Batch ${batch.batchNumber} changed while the recall was being resolved.`);
    }
  }

  await recordAuditEvent(store, {
    workspaceId: wsId,
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    action: 'RECALL_CLOSED',
    affectedEntity: `Recall ${recall.reference}`,
    beforeAfter: 'Status: Active → Resolved',
    reason: resolutionNote,
    outcome: 'success',
    correlationRef: recall.id,
  });

  return updated;
}

export async function resolveRecall(
  store: DataStore,
  auth: AuthContext,
  recallId: string,
  resolutionNote: string,
): ReturnType<typeof resolveRecallInTransaction> {
  return store.transaction((transactionStore) =>
    resolveRecallInTransaction(transactionStore, auth, recallId, resolutionNote),
  );
}

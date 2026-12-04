import crypto from 'crypto';
import type { WastageReason, WastageRecord } from '../models/schemas.ts';
import type { DataStore } from '../repositories/interfaces.ts';
import type { PageRequest } from '../repositories/interfaces.ts';
import { getBusinessDate } from '../utils/date.ts';
import { ConflictError, NotFoundError, ValidationError } from '../utils/errors.ts';
import { recordAuditEvent } from './audit.service.ts';
import type { AuthContext } from './auth.service.ts';
import { syncWorkspaceExpiryNotifications } from './expiry.service.ts';

export async function listWastage(
  store: DataStore,
  workspaceId: string,
  filters: { reason?: string; from?: string; to?: string; productId?: string } = {},
): Promise<{ wastage: WastageRecord[]; totals: { quantity: number; estimatedLoss: number; partialCost: boolean } }> {
  const [records, batches] = await Promise.all([
    store.wastage.listByWorkspace(workspaceId),
    store.batches.listByWorkspace(workspaceId),
  ]);
  const productIds = new Map(batches.map((batch) => [batch.id, batch.productId]));
  const wastage = records.filter((record) =>
    (!filters.reason || record.reason.toLowerCase() === filters.reason.toLowerCase()) &&
    (!filters.from || record.date >= filters.from) && (!filters.to || record.date <= filters.to) &&
    (!filters.productId || productIds.get(record.batchId) === filters.productId),
  );
  return {
    wastage,
    totals: {
      quantity: wastage.reduce((sum, record) => sum + record.quantity, 0),
      estimatedLoss: wastage.reduce((sum, record) => sum + (record.estimatedLoss ?? 0), 0),
      partialCost: wastage.some((record) => !record.unitCostAvailable),
    },
  };
}

export async function listWastagePage(
  store: DataStore,
  workspaceId: string,
  filters: { reason?: string; from?: string; to?: string; productId?: string },
  page: PageRequest,
) {
  return store.wastage.listPageByWorkspace(workspaceId, filters, page);
}

async function recordWastageInTransaction(
  store: DataStore,
  auth: AuthContext,
  input: { batchId: string; quantity: number; reason: WastageReason; notes?: string; idempotencyKey?: string },
): Promise<{ wastageRecord: WastageRecord; batch: NonNullable<Awaited<ReturnType<DataStore['batches']['findByIdAndWorkspace']>>>; deduplicated?: boolean }> {
  const workspaceId = auth.workspace.id;
  if (input.idempotencyKey) {
    const existingMovement = await store.movements.findByIdempotencyKey(workspaceId, input.idempotencyKey);
    if (existingMovement) {
      const existingRecord = (await store.wastage.listByWorkspace(workspaceId)).find((record) => record.movementId === existingMovement.id);
      const existingBatch = await store.batches.findByIdAndWorkspace(existingMovement.batchId, workspaceId);
      if (existingRecord && existingBatch) return { wastageRecord: existingRecord, batch: existingBatch, deduplicated: true };
      throw new ConflictError('The idempotency key is already used by another stock operation.');
    }
  }

  const batch = await store.batches.findByIdAndWorkspace(input.batchId, workspaceId);
  if (!batch) throw new NotFoundError('Batch not found in this workspace.');
  if (input.quantity > batch.quantity) {
    throw new ValidationError(`Disposed quantity (${input.quantity}) exceeds on-hand stock (${batch.quantity} ${batch.unit}).`);
  }
  const product = await store.products.findByIdAndWorkspace(batch.productId, workspaceId);
  const nextQuantity = batch.quantity - input.quantity;
  const updatedBatch = await store.batches.updateWithVersion(batch.id, workspaceId, batch.version, {
    quantity: nextQuantity,
    status: nextQuantity === 0 ? 'depleted' : 'active',
  });
  if (!updatedBatch) throw new ConflictError('Batch was updated concurrently. Review current stock and retry.');

  const now = new Date().toISOString();
  const movementId = `mov_${crypto.randomUUID().slice(0, 8)}`;
  const wastageRecord: WastageRecord = {
    id: `wst_${crypto.randomUUID().slice(0, 8)}`,
    workspaceId,
    batchId: batch.id,
    productName: product?.name ?? 'Unknown Product',
    batchNumber: batch.batchNumber,
    unit: batch.unit,
    quantity: input.quantity,
    reason: input.reason,
    date: getBusinessDate(auth.workspace.timezone),
    estimatedLoss: batch.unitCost === undefined ? undefined : Math.round(batch.unitCost * input.quantity),
    unitCostAvailable: batch.unitCost !== undefined,
    actorId: auth.user.id,
    actorName: auth.user.name,
    movementId,
    createdAt: now,
  };
  await store.movements.insert({
    id: movementId,
    workspaceId,
    batchId: batch.id,
    productName: wastageRecord.productName,
    batchNumber: batch.batchNumber,
    movementType: 'wastage',
    quantityDelta: -input.quantity,
    resultingQuantity: nextQuantity,
    reason: input.notes ? `${input.reason} — ${input.notes}` : input.reason,
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    idempotencyKey: input.idempotencyKey,
    createdAt: now,
  });
  await store.wastage.insert(wastageRecord);
  await syncWorkspaceExpiryNotifications(store, workspaceId);
  await recordAuditEvent(store, {
    workspaceId,
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    action: 'WASTAGE_RECORDED',
    affectedEntity: `Batch ${batch.batchNumber}`,
    beforeAfter: `Qty: ${batch.quantity} → ${nextQuantity} ${batch.unit}`,
    reason: wastageRecord.reason,
    outcome: 'success',
    correlationRef: wastageRecord.id,
  });
  return { wastageRecord, batch: updatedBatch };
}

export async function recordWastage(
  store: DataStore,
  auth: AuthContext,
  input: Parameters<typeof recordWastageInTransaction>[2],
): ReturnType<typeof recordWastageInTransaction> {
  return store.transaction((transactionStore) =>
    recordWastageInTransaction(transactionStore, auth, input),
  );
}

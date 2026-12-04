import crypto from 'crypto';
import type { Batch, StockMovement } from '../models/schemas.ts';
import type { DataStore } from '../repositories/interfaces.ts';
import type { PageRequest } from '../repositories/interfaces.ts';
import { getBusinessDate } from '../utils/date.ts';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../utils/errors.ts';
import { recordAuditEvent } from './audit.service.ts';
import type { AuthContext } from './auth.service.ts';
import { enrichWorkspaceBatches, syncWorkspaceExpiryNotifications } from './expiry.service.ts';

export async function listMovements(
  store: DataStore,
  workspaceId: string,
  filters: { batchId?: string; movementType?: string; search?: string } = {},
): Promise<StockMovement[]> {
  const movements = await store.movements.listByWorkspace(workspaceId);
  const q = filters.search?.trim().toLowerCase() ?? '';
  return movements.filter((m) => {
    if (filters.batchId && m.batchId !== filters.batchId) return false;
    if (filters.movementType && m.movementType !== filters.movementType) return false;
    if (!q) return true;
    return (
      m.productName.toLowerCase().includes(q) ||
      m.batchNumber.toLowerCase().includes(q) ||
      m.actorName.toLowerCase().includes(q) ||
      m.reason.toLowerCase().includes(q)
    );
  });
}

export async function listMovementsPage(
  store: DataStore,
  workspaceId: string,
  filters: { batchId?: string; movementType?: string; search?: string; from?: string; to?: string },
  page: PageRequest,
) {
  return store.movements.listPageByWorkspace(workspaceId, filters, page);
}

async function recordStockMovementInTransaction(
  store: DataStore,
  auth: AuthContext,
  input: {
    batchId: string;
    movementType: 'receipt' | 'issue' | 'adjustment';
    quantity: number;
    direction: 'increase' | 'decrease';
    reason: string;
    idempotencyKey?: string;
    expectedVersion?: number;
  },
): Promise<{ movement: StockMovement; batch?: Batch; deduplicated?: boolean }> {
  const wsId = auth.workspace.id;

  // Staff cannot perform privileged manual adjustments (PRD Section 15)
  if (input.movementType === 'adjustment' && auth.membership.role === 'Staff') {
    throw new ForbiddenError(
      'Permission denied: Staff cannot submit manual stock adjustments. Contact a Manager or Admin.',
    );
  }

  if (input.movementType === 'adjustment' && !input.reason) {
    throw new ValidationError(
      'Validation error: A reason is required for manual stock adjustments (FR-STOCK-04).',
    );
  }

  if (input.idempotencyKey) {
    const existing = await store.movements.findByIdempotencyKey(wsId, input.idempotencyKey);
    if (existing) {
      return { movement: existing, deduplicated: true };
    }
  }

  const batch = await store.batches.findByIdAndWorkspace(input.batchId, wsId);
  if (!batch) {
    throw new NotFoundError('Batch not found in this workspace.');
  }

  if (input.expectedVersion !== undefined && batch.version !== input.expectedVersion) {
    throw new ConflictError(
      `Batch ${batch.batchNumber} was updated concurrently (current on-hand: ${batch.quantity} ${batch.unit}). Please review latest stock and retry.`,
    );
  }

  if (batch.status === 'archived') {
    throw new ValidationError(`Blocked: Batch ${batch.batchNumber} is archived.`);
  }

  const product = await store.products.findByIdAndWorkspace(batch.productId, wsId);
  const recalls = await store.recalls.listByWorkspace(wsId);
  const businessDate = getBusinessDate(auth.workspace.timezone);
  const [enriched] = enrichWorkspaceBatches(
    auth.workspace,
    [batch],
    product ? [product] : [],
    [],
    recalls,
    businessDate,
  );

  // Block normal issue for recalled, quarantined, expired, or incomplete-date batches (FR-STOCK-05)
  if (input.movementType === 'issue') {
    if (enriched.isRecalled) {
      throw new ValidationError(
        `Blocked: Normal issue is not permitted for recalled/quarantined batch ${batch.batchNumber} (FR-STOCK-05).`,
      );
    }
    if (enriched.expiryStatus === 'expired') {
      throw new ValidationError(
        `Blocked: Normal issue is not permitted for expired batch ${batch.batchNumber} (FR-STOCK-05). Use Wastage to record disposal.`,
      );
    }
    if (enriched.expiryStatus === 'incomplete_data') {
      throw new ValidationError(
        `Blocked: Batch ${batch.batchNumber} has a missing/invalid expiry date and cannot be issued until corrected.`,
      );
    }
  }

  const delta =
    input.movementType === 'receipt'
      ? input.quantity
      : input.movementType === 'issue'
        ? -input.quantity
        : input.direction === 'decrease'
          ? -input.quantity
          : input.quantity;

  const nextQty = batch.quantity + delta;
  if (nextQty < 0) {
    throw new ValidationError(
      `Rejected: Requested reduction (${Math.abs(delta)}) exceeds on-hand stock (${batch.quantity} ${batch.unit}).`,
    );
  }

  const prevQty = batch.quantity;
  const updatedBatch = await store.batches.updateWithVersion(batch.id, wsId, batch.version, {
    quantity: nextQty,
    status: nextQty === 0 ? 'depleted' : 'active',
  });
  if (!updatedBatch) {
    throw new ConflictError(
      `Batch ${batch.batchNumber} was updated concurrently. Please review latest stock and retry.`,
    );
  }

  const movement: StockMovement = {
    id: `mov_${crypto.randomUUID().slice(0, 8)}`,
    workspaceId: wsId,
    batchId: batch.id,
    productName: product?.name ?? 'Unknown Product',
    batchNumber: batch.batchNumber,
    movementType: input.movementType,
    quantityDelta: delta,
    resultingQuantity: nextQty,
    reason:
      input.reason ||
      (input.movementType === 'receipt' ? 'Stock receipt' : 'FEFO counter/shelf issue'),
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    idempotencyKey: input.idempotencyKey,
    createdAt: new Date().toISOString(),
  };

  await store.movements.insert(movement);
  await syncWorkspaceExpiryNotifications(store, wsId);

  const actionName =
    input.movementType === 'receipt'
      ? 'STOCK_RECEIPT'
      : input.movementType === 'issue'
        ? 'STOCK_ISSUED'
        : 'STOCK_ADJUSTED';

  await recordAuditEvent(store, {
    workspaceId: wsId,
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    action: actionName,
    affectedEntity: `Batch ${batch.batchNumber}`,
    beforeAfter: `Qty: ${prevQty} → ${nextQty} ${batch.unit}`,
    reason: movement.reason,
    outcome: 'success',
    correlationRef: movement.id,
  });

  return { movement, batch: updatedBatch };
}

export async function recordStockMovement(
  store: DataStore,
  auth: AuthContext,
  input: Parameters<typeof recordStockMovementInTransaction>[2],
): ReturnType<typeof recordStockMovementInTransaction> {
  return store.transaction((transactionStore) =>
    recordStockMovementInTransaction(transactionStore, auth, input),
  );
}

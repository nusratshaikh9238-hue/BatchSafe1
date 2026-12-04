import crypto from 'crypto';
import type { EnrichedBatch } from '../../frontend/types/batchsafe.ts';
import type { Batch, StockMovement } from '../models/schemas.ts';
import type { DataStore } from '../repositories/interfaces.ts';
import type { PageRequest, PageResult } from '../repositories/interfaces.ts';
import { getBusinessDate } from '../utils/date.ts';
import { ConflictError, NotFoundError, ValidationError } from '../utils/errors.ts';
import { recordAuditEvent } from './audit.service.ts';
import type { AuthContext } from './auth.service.ts';
import { enrichBatchPage, enrichWorkspaceBatches, syncWorkspaceExpiryNotifications } from './expiry.service.ts';

export async function listBatches(
  store: DataStore,
  auth: AuthContext,
  filters: {
    search?: string;
    productId?: string;
    supplierId?: string;
    status?: string;
    expiryStatus?: string;
  } = {},
): Promise<EnrichedBatch[]> {
  const wsId = auth.workspace.id;
  const [batches, products, suppliers, recalls] = await Promise.all([
    store.batches.listByWorkspace(wsId),
    store.products.listByWorkspace(wsId),
    store.suppliers.listByWorkspace(wsId),
    store.recalls.listByWorkspace(wsId),
  ]);
  const businessDate = getBusinessDate(auth.workspace.timezone);
  const enriched = enrichWorkspaceBatches(
    auth.workspace,
    batches,
    products,
    suppliers,
    recalls,
    businessDate,
  );
  const q = filters.search?.trim().toLowerCase() ?? '';
  return enriched.filter((b) => {
    if (filters.productId && b.productId !== filters.productId) return false;
    if (filters.supplierId && b.supplierId !== filters.supplierId) return false;
    if (filters.status && b.status !== filters.status) return false;
    if (filters.expiryStatus && b.expiryStatus !== filters.expiryStatus) return false;
    if (!q) return true;
    return (
      b.batchNumber.toLowerCase().includes(q) ||
      b.productName.toLowerCase().includes(q) ||
      b.supplierName.toLowerCase().includes(q)
    );
  });
}

export async function listBatchesPage(
  store: DataStore,
  auth: AuthContext,
  filters: { search?: string; productId?: string; supplierId?: string; status?: string; expiryStatus?: string; category?: string; expiryFrom?: string; expiryTo?: string; sort?: 'expiry_asc' | 'expiry_desc'; includeSummary?: boolean; activeRecallIds?: string[] },
  page: PageRequest,
): Promise<PageResult<EnrichedBatch> & { summary?: { units: number; eligible: number } }> {
  const wsId = auth.workspace.id;
  const businessDate = getBusinessDate(auth.workspace.timezone);
  const result = await store.batches.listPageByWorkspace(wsId, {
    ...filters,
    businessDate,
    alertWindowDays: auth.workspace.expiryAlertWindowDays,
  }, page);
  return {
    items: await enrichBatchPage(store, auth.workspace, result.items, businessDate),
    total: result.total,
    ...(result.summary ? { summary: result.summary } : {}),
  };
}

export async function getBatchDetail(store: DataStore, auth: AuthContext, batchId: string) {
  const wsId = auth.workspace.id;
  const batch = await store.batches.findByIdAndWorkspace(batchId, wsId);
  if (!batch) throw new NotFoundError('Batch not found in this workspace.');

  const [products, suppliers, recalls, movements] = await Promise.all([
    store.products.listByWorkspace(wsId),
    store.suppliers.listByWorkspace(wsId),
    store.recalls.listByWorkspace(wsId),
    store.movements.listByWorkspace(wsId),
  ]);
  const businessDate = getBusinessDate(auth.workspace.timezone);
  const [enriched] = enrichWorkspaceBatches(
    auth.workspace,
    [batch],
    products,
    suppliers,
    recalls,
    businessDate,
  );
  return {
    batch: enriched,
    movements: movements.filter((m) => m.batchId === batch.id),
    recalls: recalls.filter((r) => batch.recallIds.includes(r.id)),
  };
}

async function receiveBatchInTransaction(
  store: DataStore,
  auth: AuthContext,
  input: {
    productId: string;
    supplierId?: string;
    batchNumber: string;
    quantity: number;
    expiryDate: string;
    mfgDate?: string;
    receivedDate?: string;
    unitCost?: number;
  },
): Promise<Batch> {
  const wsId = auth.workspace.id;
  const product = await store.products.findByIdAndWorkspace(input.productId, wsId);
  if (!product) {
    throw new NotFoundError('Selected product was not found in this workspace.');
  }
  if (input.supplierId) {
    const supplier = await store.suppliers.findByIdAndWorkspace(input.supplierId, wsId);
    if (!supplier) {
      throw new NotFoundError('Selected supplier was not found in this workspace.');
    }
  }

  const duplicate = await store.batches.findDuplicateInWorkspace(
    wsId,
    input.productId,
    input.batchNumber.toLowerCase(),
  );
  if (duplicate) {
    throw new ConflictError(
      `Batch ${input.batchNumber} already exists for ${product.name}. Use Stock Movements to receive additional stock into an existing lot or enter a distinct lot number.`,
    );
  }

  const now = new Date().toISOString();
  const receivedDate = input.receivedDate || getBusinessDate(auth.workspace.timezone);
  const batchId = `bat_${crypto.randomUUID().slice(0, 8)}`;
  const movementId = `mov_${crypto.randomUUID().slice(0, 8)}`;

  const batch: Batch = {
    id: batchId,
    workspaceId: wsId,
    productId: input.productId,
    supplierId: input.supplierId,
    batchNumber: input.batchNumber,
    quantity: input.quantity,
    initialQuantity: input.quantity,
    unit: product.unit,
    unitCost: input.unitCost,
    receivedDate,
    mfgDate: input.mfgDate,
    expiryDate: input.expiryDate,
    recallIds: [],
    quarantined: false,
    status: 'active',
    version: 1,
    createdAt: now,
  };

  const movement: StockMovement = {
    id: movementId,
    workspaceId: wsId,
    batchId,
    productName: product.name,
    batchNumber: input.batchNumber,
    movementType: 'receipt',
    quantityDelta: input.quantity,
    resultingQuantity: input.quantity,
    reason: 'Initial batch receipt',
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    createdAt: now,
  };

  await store.batches.insert(batch);
  await store.movements.insert(movement);
  await syncWorkspaceExpiryNotifications(store, wsId);

  await recordAuditEvent(store, {
    workspaceId: wsId,
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    action: 'STOCK_RECEIPT',
    affectedEntity: `Batch ${input.batchNumber}`,
    beforeAfter: `Qty: 0 → ${input.quantity} ${product.unit}; Expiry: ${input.expiryDate}`,
    reason: 'Initial batch receipt',
    outcome: 'success',
    correlationRef: movementId,
  });

  return batch;
}

export async function receiveBatch(
  store: DataStore,
  auth: AuthContext,
  input: Parameters<typeof receiveBatchInTransaction>[2],
): ReturnType<typeof receiveBatchInTransaction> {
  return store.transaction((transactionStore) =>
    receiveBatchInTransaction(transactionStore, auth, input),
  );
}

async function correctBatchInTransaction(
  store: DataStore,
  auth: AuthContext,
  batchId: string,
  input: { expiryDate?: string; mfgDate?: string; reason: string },
): Promise<Batch> {
  const wsId = auth.workspace.id;
  const batch = await store.batches.findByIdAndWorkspace(batchId, wsId);
  if (!batch) {
    throw new NotFoundError('Batch not found in this workspace.');
  }

  const effectiveExpiry = input.expiryDate ?? batch.expiryDate;
  const effectiveMfg = input.mfgDate !== undefined ? input.mfgDate || undefined : batch.mfgDate;
  if (effectiveMfg && effectiveExpiry && effectiveMfg > effectiveExpiry) {
    throw new ValidationError('Manufacturing date cannot be later than expiry date.');
  }

  const prevExpiry = batch.expiryDate ?? 'Absent';
  const prevMfg = batch.mfgDate ?? 'Absent';

  const updated = await store.batches.updateWithVersion(batch.id, wsId, batch.version, {
    expiryDate: effectiveExpiry,
    mfgDate: effectiveMfg,
  });
  if (!updated) {
    throw new ConflictError('Batch was modified concurrently. Please refresh and retry.');
  }

  await syncWorkspaceExpiryNotifications(store, wsId);
  await recordAuditEvent(store, {
    workspaceId: wsId,
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    action: 'BATCH_CORRECTED',
    affectedEntity: `Batch ${updated.batchNumber}`,
    beforeAfter: `Expiry: ${prevExpiry} → ${updated.expiryDate ?? 'Absent'}; Mfg: ${prevMfg} → ${updated.mfgDate ?? 'Absent'}`,
    reason: input.reason,
    outcome: 'success',
  });

  return updated;
}

export async function correctBatch(
  store: DataStore,
  auth: AuthContext,
  batchId: string,
  input: Parameters<typeof correctBatchInTransaction>[3],
): ReturnType<typeof correctBatchInTransaction> {
  return store.transaction((transactionStore) =>
    correctBatchInTransaction(transactionStore, auth, batchId, input),
  );
}

async function archiveBatchInTransaction(
  store: DataStore,
  auth: AuthContext,
  batchId: string,
  reason: string,
): Promise<Batch> {
  const wsId = auth.workspace.id;
  const batch = await store.batches.findByIdAndWorkspace(batchId, wsId);
  if (!batch) {
    throw new NotFoundError('Batch not found in this workspace.');
  }
  if (batch.status === 'archived') {
    return batch;
  }
  if (batch.quantity > 0) {
    throw new ValidationError(
      `Cannot archive batch ${batch.batchNumber} while ${batch.quantity} ${batch.unit} remain on hand. Issue or dispose stock first.`,
    );
  }
  if (batch.quarantined) {
    const recalls = await store.recalls.findByIdsAndWorkspace(batch.recallIds, wsId);
    if (recalls.some((r) => r.status === 'Active')) {
      throw new ValidationError(
        `Cannot archive batch ${batch.batchNumber} while linked to an active recall.`,
      );
    }
  }

  const prevStatus = batch.status;
  const updated = await store.batches.updateWithVersion(batch.id, wsId, batch.version, {
    status: 'archived',
  });
  if (!updated) {
    throw new ConflictError('Batch was modified concurrently. Please refresh and retry.');
  }

  await recordAuditEvent(store, {
    workspaceId: wsId,
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    action: 'BATCH_ARCHIVED',
    affectedEntity: `Batch ${updated.batchNumber}`,
    beforeAfter: `Status: ${prevStatus} → archived`,
    reason,
    outcome: 'success',
  });

  return updated;
}

export async function archiveBatch(
  store: DataStore,
  auth: AuthContext,
  batchId: string,
  reason: string,
): ReturnType<typeof archiveBatchInTransaction> {
  return store.transaction((transactionStore) =>
    archiveBatchInTransaction(transactionStore, auth, batchId, reason),
  );
}

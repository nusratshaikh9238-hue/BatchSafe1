import crypto from 'crypto';
import type {
  DashboardSummary,
  EnrichedBatch,
} from '../../frontend/types/batchsafe.ts';
import type {
  Batch,
  Product,
  RecallRecord,
  Supplier,
  Workspace,
} from '../models/schemas.ts';
import type { DataStore } from '../repositories/interfaces.ts';
import type { PageRequest, PageResult } from '../repositories/interfaces.ts';
import {
  computeExpiryStatus,
  diffDaysDateOnly,
  getBusinessDate,
  isValidIsoDate,
} from '../utils/date.ts';

export function enrichWorkspaceBatches(
  workspace: Workspace,
  batches: Batch[],
  products: Product[],
  suppliers: Supplier[],
  recalls: RecallRecord[],
  businessDate: string,
): EnrichedBatch[] {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const supplierMap = new Map(suppliers.map((s) => [s.id, s]));
  const recallMap = new Map(recalls.map((r) => [r.id, r]));

  const baseEnriched: EnrichedBatch[] = batches.map((b) => {
    const prod = productMap.get(b.productId);
    const sup = b.supplierId ? supplierMap.get(b.supplierId) : undefined;
    const { expiryStatus, daysRemaining } = computeExpiryStatus(
      b.expiryDate,
      workspace.expiryAlertWindowDays,
      businessDate,
    );

    const activeRecalls = b.recallIds
      .map((rid) => recallMap.get(rid))
      .filter((r): r is RecallRecord => Boolean(r && r.status === 'Active'));
    const isRecalled = activeRecalls.length > 0 || b.quarantined;
    const activeRecallRefs = activeRecalls.map((r) => r.reference);

    let eligibleForFefo = true;
    let eligibilityReason = '';

    if (b.status === 'archived') {
      eligibleForFefo = false;
      eligibilityReason = 'Excluded: Batch archived.';
    } else if (b.quantity <= 0) {
      eligibleForFefo = false;
      eligibilityReason = 'Excluded: Zero on-hand stock remaining.';
    } else if (isRecalled) {
      eligibleForFefo = false;
      eligibilityReason =
        activeRecallRefs.length > 0
          ? `Excluded: User-entered recall Ref ${activeRecallRefs.join(', ')}. Quarantined.`
          : 'Excluded: Batch quarantined.';
    } else if (expiryStatus === 'expired') {
      eligibleForFefo = false;
      eligibilityReason = 'Excluded: Past expiry date. Record disposal.';
    } else if (expiryStatus === 'incomplete_data') {
      eligibleForFefo = false;
      eligibilityReason = 'Excluded: Missing or invalid expiry date.';
    } else if (!b.mfgDate) {
      eligibilityReason = 'FEFO eligible via expiry date; optional mfg date absent.';
    } else if (expiryStatus === 'expires_today') {
      eligibilityReason = 'Eligible — expires today; prioritize immediate issue or disposal review.';
    } else if (expiryStatus === 'expiring_soon') {
      eligibilityReason = 'Eligible; within upcoming expiry alert window.';
    } else {
      eligibilityReason = 'Eligible; non-recalled, non-expired lot.';
    }

    return {
      ...b,
      productName: prod?.name ?? 'Unknown Product',
      productSku: prod?.sku ?? '—',
      productCategory: prod?.category ?? 'Uncategorized',
      supplierName: sup?.name ?? 'Unavailable',
      expiryStatus,
      daysRemaining,
      isRecalled,
      activeRecallRefs,
      eligibleForFefo,
      eligibilityReason,
      fefoRank: null,
    };
  });

  // Deterministic FEFO rank per product: earliest expiryDate, then receivedDate, then createdAt
  const byProduct = new Map<string, EnrichedBatch[]>();
  for (const b of baseEnriched) {
    if (!b.eligibleForFefo) continue;
    const arr = byProduct.get(b.productId) ?? [];
    arr.push(b);
    byProduct.set(b.productId, arr);
  }

  for (const [, list] of byProduct) {
    list.sort((a, b) => {
      const expCmp = (a.expiryDate ?? '').localeCompare(b.expiryDate ?? '');
      if (expCmp !== 0) return expCmp;
      const recCmp = a.receivedDate.localeCompare(b.receivedDate);
      if (recCmp !== 0) return recCmp;
      return a.createdAt.localeCompare(b.createdAt);
    });
    list.forEach((item, index) => {
      item.fefoRank = index + 1;
      if (index === 0) {
        if (!item.mfgDate) {
          item.eligibilityReason = 'FEFO eligible via expiry date; optional mfg date absent.';
        } else if (list.length > 1) {
          item.eligibilityReason = `Earliest eligible lot; ${list.length - 1} newer lot${list.length - 1 > 1 ? 's' : ''} held for later.`;
        } else {
          item.eligibilityReason = 'Earliest eligible expiry — prioritize for counter issue.';
        }
      } else {
        const firstLot = list[0];
        item.eligibilityReason = `Eligible #${index + 1}; hold until ${firstLot.batchNumber} is depleted.`;
      }
    });
  }

  return baseEnriched;
}

export function computeDashboardSummary(
  _workspace: Workspace,
  products: Product[],
  suppliers: Supplier[],
  enrichedBatches: EnrichedBatch[],
  recalls: RecallRecord[],
  wastage: { date: string; quantity: number; estimatedLoss?: number; unitCostAvailable: boolean }[],
  unreadNotificationsCount: number,
  businessDate: string,
): DashboardSummary {
  const activeBatches = enrichedBatches.filter((b) => b.status === 'active' && b.quantity > 0);
  const activeProducts = products.filter((p) => p.status === 'active');
  const activeSuppliers = suppliers.filter((s) => s.status === 'active');

  const expiringBatches = activeBatches.filter(
    (b) => !b.isRecalled && (b.expiryStatus === 'expiring_soon' || b.expiryStatus === 'expires_today'),
  );
  const expiringSoon7dCount = expiringBatches.filter(
    (b) => b.daysRemaining !== null && b.daysRemaining >= 0 && b.daysRemaining <= 7,
  ).length;

  const expiredBatches = activeBatches.filter((b) => b.expiryStatus === 'expired');
  const expiredUnitsCount = expiredBatches.reduce((sum, b) => sum + b.quantity, 0);

  const recalledBatches = activeBatches.filter((b) => b.isRecalled);
  const recalledUnitsCount = recalledBatches.reduce((sum, b) => sum + b.quantity, 0);

  const recentWastage = wastage.filter((w) => {
    const d = diffDaysDateOnly(w.date, businessDate);
    return d <= 0 && d >= -30;
  });
  const wastage30dUnits = recentWastage.reduce((sum, w) => sum + w.quantity, 0);
  const wastage30dEstimatedLoss = recentWastage.reduce((sum, w) => sum + (w.estimatedLoss ?? 0), 0);
  const wastageCostPartial = recentWastage.some((w) => !w.unitCostAvailable);

  const completeBatches = activeBatches.filter(
    (b) => Boolean(b.batchNumber && b.productId && b.receivedDate && isValidIsoDate(b.expiryDate)),
  );
  const batchDataCompletenessPct =
    activeBatches.length === 0
      ? 100
      : Math.round((completeBatches.length / activeBatches.length) * 1000) / 10;

  return {
    businessDate,
    activeBatchesCount: activeBatches.length,
    activeProductsCount: activeProducts.length,
    activeSuppliersCount: activeSuppliers.length,
    expiringCount: expiringBatches.length,
    expiringSoon7dCount,
    expiredBatchesCount: expiredBatches.length,
    expiredUnitsCount,
    recalledBatchesCount: recalledBatches.length,
    recalledUnitsCount,
    wastage30dUnits,
    wastage30dEstimatedLoss,
    wastageCostPartial,
    batchDataCompletenessPct,
    activeRecallsBadgeCount: recalls.filter((r) => r.status === 'Active').length,
    unreadNotificationsCount,
  };
}

export async function syncWorkspaceExpiryNotifications(
  store: DataStore,
  workspaceId: string,
): Promise<number> {
  const workspace = await store.workspaces.findById(workspaceId);
  if (!workspace) return 0;

  const businessDate = getBusinessDate(workspace.timezone);
  const products = await store.products.listByWorkspace(workspaceId);
  const suppliers = await store.suppliers.listByWorkspace(workspaceId);
  const recalls = await store.recalls.listByWorkspace(workspaceId);
  const batches = await store.batches.listByWorkspace(workspaceId);

  const enriched = enrichWorkspaceBatches(
    workspace,
    batches,
    products,
    suppliers,
    recalls,
    businessDate,
  );

  let createdCount = 0;

  for (const b of enriched) {
    if (b.quantity <= 0 || b.status === 'archived') continue;

    if (b.expiryStatus === 'expired') {
      const inserted = await store.notifications.insertIfAbsent({
        id: `ntf_${crypto.randomUUID().slice(0, 8)}`,
        workspaceId,
        dedupeKey: `${workspaceId}:${b.id}:expired:${b.expiryDate ?? 'none'}`,
        type: 'expired',
        sourceType: 'system_generated',
        title: `System Alert: ${b.productName} (${b.batchNumber}) expired`,
        detail: `Expired ${b.expiryDate} · ${b.quantity} ${b.unit} blocked from FEFO · ${businessDate}`,
        batchId: b.id,
        actionRoute: '/wastage',
        actionLabel: 'Record wastage',
        readByUserIds: [],
        createdAt: new Date().toISOString(),
      });
      if (inserted) createdCount += 1;
    } else if (
      b.expiryStatus === 'expires_today' ||
      (b.expiryStatus === 'expiring_soon' && (b.daysRemaining ?? 99) <= 7)
    ) {
      const when =
        b.daysRemaining === 0
          ? 'expires today'
          : `expires in ${b.daysRemaining} day${b.daysRemaining === 1 ? '' : 's'}`;
      const inserted = await store.notifications.insertIfAbsent({
        id: `ntf_${crypto.randomUUID().slice(0, 8)}`,
        workspaceId,
        dedupeKey: `${workspaceId}:${b.id}:expiring_soon:${workspace.expiryAlertWindowDays}`,
        type: 'expiring_soon',
        sourceType: 'system_generated',
        title: `System Alert: ${b.productName} (${b.batchNumber}) ${when}`,
        detail: `Within ${workspace.expiryAlertWindowDays}-day alert window · ${b.quantity} ${b.unit} remaining`,
        batchId: b.id,
        actionRoute: '/expiry-fefo',
        actionLabel: 'View FEFO',
        readByUserIds: [],
        createdAt: new Date().toISOString(),
      });
      if (inserted) createdCount += 1;
    } else if (b.expiryStatus === 'incomplete_data') {
      const inserted = await store.notifications.insertIfAbsent({
        id: `ntf_${crypto.randomUUID().slice(0, 8)}`,
        workspaceId,
        dedupeKey: `${workspaceId}:${b.id}:incomplete_data`,
        type: 'incomplete_data',
        sourceType: 'system_generated',
        title: `Data Quality Alert: ${b.productName} (${b.batchNumber}) missing expiry date`,
        detail: 'Excluded from normal FEFO recommendations until expiry date is corrected.',
        batchId: b.id,
        actionRoute: '/batches',
        actionLabel: 'Correct date',
        readByUserIds: [],
        createdAt: new Date().toISOString(),
      });
      if (inserted) createdCount += 1;
    }
  }

  return createdCount;
}

export async function getExpiryAndFefoData(
  store: DataStore,
  workspace: Workspace,
  filters: { productId?: string; category?: string; status?: string; sort?: string } = {},
) {
  const businessDate = getBusinessDate(workspace.timezone);
  const [products, suppliers, recalls, batches] = await Promise.all([
    store.products.listByWorkspace(workspace.id),
    store.suppliers.listByWorkspace(workspace.id),
    store.recalls.listByWorkspace(workspace.id),
    store.batches.listByWorkspace(workspace.id),
  ]);

  let enriched = enrichWorkspaceBatches(
    workspace,
    batches,
    products,
    suppliers,
    recalls,
    businessDate,
  );

  if (filters.productId) {
    enriched = enriched.filter((b) => b.productId === filters.productId);
  }
  if (filters.category) {
    enriched = enriched.filter(
      (b) => b.productCategory.toLowerCase() === filters.category!.toLowerCase(),
    );
  }
  if (filters.status) {
    enriched = enriched.filter((b) => b.expiryStatus === filters.status);
  }

  if (filters.sort === 'expiry_desc') {
    enriched.sort((a, b) => (b.expiryDate ?? '9999-12-31').localeCompare(a.expiryDate ?? '9999-12-31'));
  } else {
    enriched.sort((a, b) => (a.expiryDate ?? '9999-12-31').localeCompare(b.expiryDate ?? '9999-12-31'));
  }

  const eligible = enriched
    .filter((b) => b.eligibleForFefo)
    .sort((a, b) => (a.fefoRank ?? 999) - (b.fefoRank ?? 999));
  const excluded = enriched.filter((b) => !b.eligibleForFefo);

  return { businessDate, batches: enriched, eligible, excluded };
}

export async function enrichBatchPage(
  store: DataStore,
  workspace: Workspace,
  pageBatches: Batch[],
  businessDate = getBusinessDate(workspace.timezone),
): Promise<EnrichedBatch[]> {
  if (pageBatches.length === 0) return [];
  const productIds = [...new Set(pageBatches.map((batch) => batch.productId))];
  const supplierIds = [...new Set(pageBatches.flatMap((batch) => batch.supplierId ? [batch.supplierId] : []))];
  const rankingBatches = await store.batches.listByProductIds(workspace.id, productIds);
  const recallIds = [...new Set(rankingBatches.flatMap((batch) => batch.recallIds))];
  const [products, suppliers, recalls] = await Promise.all([
    store.products.findByIdsAndWorkspace(productIds, workspace.id),
    store.suppliers.findByIdsAndWorkspace(supplierIds, workspace.id),
    store.recalls.findByIdsAndWorkspace(recallIds, workspace.id),
  ]);
  const enriched = enrichWorkspaceBatches(workspace, rankingBatches, products, suppliers, recalls, businessDate);
  const enrichedById = new Map(enriched.map((batch) => [batch.id, batch]));
  return pageBatches.map((batch) => enrichedById.get(batch.id)!).filter(Boolean);
}

export async function listExpiryBatchesPage(
  store: DataStore,
  workspace: Workspace,
  filters: { productId?: string; category?: string; expiryStatus?: string; expiryFrom?: string; expiryTo?: string; sort?: 'expiry_asc' | 'expiry_desc'; includeSummary?: boolean; activeRecallIds?: string[] },
  page: PageRequest,
): Promise<PageResult<EnrichedBatch> & { businessDate: string; summary?: { units: number; eligible: number } }> {
  const businessDate = getBusinessDate(workspace.timezone);
  const result = await store.batches.listPageByWorkspace(workspace.id, {
    ...filters,
    businessDate,
    alertWindowDays: workspace.expiryAlertWindowDays,
  }, page);
  if (result.items.length === 0) return { items: [], total: result.total, businessDate, ...(result.summary ? { summary: result.summary } : {}) };
  return {
    items: await enrichBatchPage(store, workspace, result.items, businessDate),
    total: result.total,
    businessDate,
    ...(result.summary ? { summary: result.summary } : {}),
  };
}

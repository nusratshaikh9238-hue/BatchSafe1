import crypto from 'crypto';
import type {
  AuditEvent,
  Batch,
  DashboardSummary,
  EnrichedBatch,
  ExpiryStatus,
  Product,
  RecallRecord,
  Role,
  Supplier,
  Workspace,
} from '../src/types/batchsafe.ts';
import type { BatchSafeDatabase } from './store.ts';

export function getBusinessDate(timezoneLabel: string): string {
  const tz = timezoneLabel.includes('Kolkata') ? 'Asia/Kolkata' : 'UTC';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function isValidIsoDate(dateStr?: string): dateStr is string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateStr;
}

export function diffDaysDateOnly(targetDate: string, businessDate: string): number {
  const a = Date.UTC(
    Number(targetDate.slice(0, 4)),
    Number(targetDate.slice(5, 7)) - 1,
    Number(targetDate.slice(8, 10)),
  );
  const b = Date.UTC(
    Number(businessDate.slice(0, 4)),
    Number(businessDate.slice(5, 7)) - 1,
    Number(businessDate.slice(8, 10)),
  );
  return Math.round((a - b) / 86_400_000);
}

export function computeExpiryStatus(
  expiryDate: string | undefined,
  alertWindowDays: number,
  businessDate: string,
): { expiryStatus: ExpiryStatus; daysRemaining: number | null } {
  if (!isValidIsoDate(expiryDate)) {
    return { expiryStatus: 'incomplete_data', daysRemaining: null };
  }
  const daysRemaining = diffDaysDateOnly(expiryDate, businessDate);
  if (daysRemaining < 0) return { expiryStatus: 'expired', daysRemaining };
  if (daysRemaining === 0) return { expiryStatus: 'expires_today', daysRemaining };
  if (daysRemaining <= alertWindowDays) return { expiryStatus: 'expiring_soon', daysRemaining };
  return { expiryStatus: 'safe', daysRemaining };
}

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

  // Compute deterministic FEFO rank per product (earliest expiryDate, then receivedDate, then createdAt)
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

export function syncExpiryNotifications(db: BatchSafeDatabase, workspaceId: string): boolean {
  const workspace = db.workspaces.find((w) => w.id === workspaceId);
  if (!workspace) return false;
  const businessDate = getBusinessDate(workspace.timezone);
  const products = db.products.filter((p) => p.workspaceId === workspaceId);
  const suppliers = db.suppliers.filter((s) => s.workspaceId === workspaceId);
  const recalls = db.recalls.filter((r) => r.workspaceId === workspaceId);
  const batches = db.batches.filter((b) => b.workspaceId === workspaceId);
  const enriched = enrichWorkspaceBatches(workspace, batches, products, suppliers, recalls, businessDate);

  let changed = false;
  const existingKeys = new Set(
    db.notifications.filter((n) => n.workspaceId === workspaceId).map((n) => n.dedupeKey),
  );

  for (const b of enriched) {
    if (b.quantity <= 0 || b.status === 'archived') continue;

    if (b.expiryStatus === 'expired') {
      const dedupeKey = `${workspaceId}:${b.id}:expired:${b.expiryDate ?? 'none'}`;
      if (!existingKeys.has(dedupeKey)) {
        existingKeys.add(dedupeKey);
        db.notifications.unshift({
          id: `ntf_${crypto.randomUUID().slice(0, 8)}`,
          workspaceId,
          dedupeKey,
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
        changed = true;
      }
    } else if (b.expiryStatus === 'expires_today' || (b.expiryStatus === 'expiring_soon' && (b.daysRemaining ?? 99) <= 7)) {
      const dedupeKey = `${workspaceId}:${b.id}:expiring_soon:${workspace.expiryAlertWindowDays}`;
      if (!existingKeys.has(dedupeKey)) {
        existingKeys.add(dedupeKey);
        const when =
          b.daysRemaining === 0
            ? 'expires today'
            : `expires in ${b.daysRemaining} day${b.daysRemaining === 1 ? '' : 's'}`;
        db.notifications.unshift({
          id: `ntf_${crypto.randomUUID().slice(0, 8)}`,
          workspaceId,
          dedupeKey,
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
        changed = true;
      }
    } else if (b.expiryStatus === 'incomplete_data') {
      const dedupeKey = `${workspaceId}:${b.id}:incomplete_data`;
      if (!existingKeys.has(dedupeKey)) {
        existingKeys.add(dedupeKey);
        db.notifications.unshift({
          id: `ntf_${crypto.randomUUID().slice(0, 8)}`,
          workspaceId,
          dedupeKey,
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
        changed = true;
      }
    }
  }
  return changed;
}

export function computeDashboardSummary(
  workspace: Workspace,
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

export function appendAuditEvent(
  db: BatchSafeDatabase,
  input: Omit<AuditEvent, 'id' | 'createdAt'>,
): AuditEvent {
  const evt: AuditEvent = {
    id: `aud_${crypto.randomUUID().slice(0, 10)}`,
    createdAt: new Date().toISOString(),
    ...input,
  };
  db.auditEvents.unshift(evt);
  return evt;
}

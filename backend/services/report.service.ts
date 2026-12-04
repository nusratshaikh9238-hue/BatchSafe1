import type { EnrichedBatch } from '../../frontend/types/batchsafe.ts';
import type { DataStore, PageRequest } from '../repositories/interfaces.ts';
import type { Workspace } from '../models/schemas.ts';
import { getBusinessDate } from '../utils/date.ts';
import { enrichBatchPage, enrichWorkspaceBatches, listExpiryBatchesPage } from './expiry.service.ts';

export type ReportType = 'expiry' | 'inventory' | 'recalls' | 'wastage' | 'movements';

export async function buildReport(
  store: DataStore,
  workspace: Workspace,
  type: ReportType,
  filters: { from?: string; to?: string; category?: string; status?: string } = {},
) {
  const workspaceId = workspace.id;
  const businessDate = getBusinessDate(workspace.timezone);
  const [products, suppliers, batches, recalls, wastageRecords, movements] = await Promise.all([
    store.products.listByWorkspace(workspaceId),
    store.suppliers.listByWorkspace(workspaceId),
    store.batches.listByWorkspace(workspaceId),
    store.recalls.listByWorkspace(workspaceId),
    store.wastage.listByWorkspace(workspaceId),
    store.movements.listByWorkspace(workspaceId),
  ]);
  const enriched = enrichWorkspaceBatches(
    workspace, batches, products, suppliers, recalls, businessDate,
  );
  let rows: unknown[];
  if (type === 'recalls') {
    rows = recalls.filter((record) => dateRangeMatch(record.noticeDate, filters) && (!filters.status || record.status.toLowerCase() === filters.status.toLowerCase()));
  } else if (type === 'wastage') {
    rows = wastageRecords.filter((record) => dateRangeMatch(record.date, filters));
  } else if (type === 'movements') {
    rows = movements.filter((record) => dateRangeMatch(record.createdAt.slice(0, 10), filters));
  } else {
    rows = enriched.filter((batch) =>
      (!filters.category || batch.productCategory.toLowerCase() === filters.category.toLowerCase()) &&
      (!filters.status || (type === 'inventory' ? batch.status : batch.expiryStatus).toLowerCase() === filters.status.toLowerCase()) &&
      (type !== 'expiry' || dateRangeMatch(batch.expiryDate ?? '', filters)),
    );
  }
  const totals = type === 'wastage'
    ? {
        records: rows.length,
        quantity: (rows as typeof wastageRecords).reduce((sum, record) => sum + record.quantity, 0),
        estimatedLoss: (rows as typeof wastageRecords).reduce((sum, record) => sum + (record.estimatedLoss ?? 0), 0),
      }
    : type === 'inventory' || type === 'expiry'
      ? {
          batches: rows.length,
          units: (rows as EnrichedBatch[]).reduce((sum, batch) => sum + batch.quantity, 0),
          eligible: (rows as EnrichedBatch[]).filter((batch) => batch.eligibleForFefo).length,
        }
      : { records: rows.length };
  return { reportType: type, generatedAt: new Date().toISOString(), totals, rows };
}

export async function buildReportPage(
  store: DataStore,
  workspace: Workspace,
  type: ReportType,
  filters: { from?: string; to?: string; category?: string; status?: string },
  page: PageRequest,
) {
  const generatedAt = new Date().toISOString();
  if (type === 'recalls') {
    const result = await store.recalls.listPageByWorkspace(workspace.id, {
      status: filters.status, from: filters.from, to: filters.to,
    }, page);
    return { reportType: type, generatedAt, totals: { records: result.total }, rows: result.items, total: result.total };
  }
  if (type === 'wastage') {
    const result = await store.wastage.listPageByWorkspace(workspace.id, {
      from: filters.from, to: filters.to,
    }, page);
    return {
      reportType: type, generatedAt,
      totals: { records: result.total, quantity: result.totals.quantity, estimatedLoss: result.totals.estimatedLoss },
      rows: result.items, total: result.total,
    };
  }
  if (type === 'movements') {
    const result = await store.movements.listPageByWorkspace(workspace.id, {
      from: filters.from, to: filters.to,
    }, page);
    return { reportType: type, generatedAt, totals: { records: result.total }, rows: result.items, total: result.total };
  }
  const activeRecallIds = (await store.recalls.listByWorkspace(workspace.id))
    .filter((recall) => recall.status === 'Active').map((recall) => recall.id);
  if (type === 'expiry') {
    const result = await listExpiryBatchesPage(store, workspace, {
      category: filters.category,
      expiryStatus: filters.status,
      expiryFrom: filters.from,
      expiryTo: filters.to,
      sort: 'expiry_asc',
      includeSummary: true,
      activeRecallIds,
    }, page);
    return {
      reportType: type,
      generatedAt,
      totals: { batches: result.total, units: result.summary?.units ?? 0, eligible: result.summary?.eligible ?? 0 },
      rows: result.items,
      total: result.total,
    };
  }
  const businessDate = getBusinessDate(workspace.timezone);
  const result = await store.batches.listPageByWorkspace(workspace.id, {
    category: filters.category,
    status: filters.status,
    businessDate,
    alertWindowDays: workspace.expiryAlertWindowDays,
    includeSummary: true,
    activeRecallIds,
  }, page);
  const rows = await enrichBatchPage(store, workspace, result.items, businessDate);
  return {
    reportType: type,
    generatedAt,
    totals: { batches: result.total, units: result.summary?.units ?? 0, eligible: result.summary?.eligible ?? 0 },
    rows,
    total: result.total,
  };
}

function dateRangeMatch(date: string, filters: { from?: string; to?: string }): boolean {
  return Boolean(date) && (!filters.from || date >= filters.from) && (!filters.to || date <= filters.to);
}

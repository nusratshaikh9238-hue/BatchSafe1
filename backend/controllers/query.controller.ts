import type { RequestHandler } from 'express';
import { getDataStore } from '../config/database.ts';
import { asyncHandler, ValidationError } from '../utils/errors.ts';
import { getBatchDetail, listBatches, listBatchesPage } from '../services/batch.service.ts';
import { listMovements, listMovementsPage } from '../services/movement.service.ts';
import { getExpiryAndFefoData, listExpiryBatchesPage } from '../services/expiry.service.ts';
import { getRecallDetail, listRecalls, listRecallsPage } from '../services/recall.service.ts';
import { listProducts, listProductsPage } from '../services/product.service.ts';
import { listSuppliers, listSuppliersPage } from '../services/supplier.service.ts';
import { listWastage, listWastagePage } from '../services/wastage.service.ts';
import { listNotifications, listNotificationsPage } from '../services/notification.service.ts';
import { listAuditEvents, listAuditEventsPage } from '../services/audit.service.ts';
import { getWorkspaceBootstrap } from '../services/workspace.service.ts';
import { buildReport, buildReportPage, type ReportType } from '../services/report.service.ts';
import { isValidIsoDate } from '../utils/date.ts';

function text(value: unknown, field: string, maxLength = 160): string {
  if (value === undefined) return '';
  if (typeof value !== 'string') throw new ValidationError(`Query parameter '${field}' must be a single string.`);
  return value.trim().slice(0, maxLength);
}

interface PageInfo { offset: number; limit: number; total: number }

function pagination(req: Parameters<RequestHandler>[0]): { offset: number; limit: number } | undefined {
  const hasLimit = req.query.limit !== undefined;
  const hasOffset = req.query.offset !== undefined;
  const rawLimit = text(req.query.limit, 'limit', 10);
  const rawOffset = text(req.query.offset, 'offset', 12);
  if (!hasLimit && !hasOffset) return undefined;
  if ((hasLimit && !rawLimit) || (hasOffset && !rawOffset)) {
    throw new ValidationError('Pagination parameters must not be empty.');
  }
  const limit = hasLimit ? Number(rawLimit) : 100;
  const offset = hasOffset ? Number(rawOffset) : 0;
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw new ValidationError('Query parameter limit must be a whole number from 1 to 200.');
  }
  if (!Number.isInteger(offset) || offset < 0 || offset > 1_000_000) {
    throw new ValidationError('Query parameter offset must be a whole number from 0 to 1000000.');
  }
  return { offset, limit };
}

function pageItems<T>(items: T[], page: { offset: number; limit: number } | undefined): { items: T[]; pageInfo?: PageInfo } {
  if (!page) return { items };
  return {
    items: items.slice(page.offset, page.offset + page.limit),
    pageInfo: { ...page, total: items.length },
  };
}

function pageMetadata(pageInfo: PageInfo | undefined): { pagination?: PageInfo } {
  return pageInfo ? { pagination: pageInfo } : {};
}

function dateFilters(req: Parameters<RequestHandler>[0]) {
  const from = text(req.query.from, 'from', 10);
  const to = text(req.query.to, 'to', 10);
  if ((from && !isValidIsoDate(from)) || (to && !isValidIsoDate(to)) || (from && to && from > to)) {
    throw new ValidationError('Date filters must be valid YYYY-MM-DD values and from must not exceed to.');
  }
  return { from: from || undefined, to: to || undefined };
}

function enumValue(value: string, field: string, choices: readonly string[]): string {
  if (value && !choices.includes(value.toLowerCase())) {
    throw new ValidationError(`Invalid ${field} filter.`);
  }
  return value.toLowerCase();
}

function handler(fn: (req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1]) => Promise<void>): RequestHandler {
  return asyncHandler(fn);
}

export const listProductsRoute = handler(async (req, res) => {
  const auth = req.auth!;
  const store = await getDataStore();
  const status = enumValue(text(req.query.status, 'status'), 'product status', ['active', 'archived']);
  const filters = {
    search: text(req.query.search, 'search'), category: text(req.query.category, 'category', 80), status,
  };
  const requestedPage = pagination(req);
  if (!requestedPage) {
    res.json({ products: await listProducts(store, auth.workspace.id, filters) });
    return;
  }
  const result = await listProductsPage(store, auth.workspace.id, filters, requestedPage);
  res.json({ products: result.items, pagination: { ...requestedPage, total: result.total } });
});

export const listSuppliersRoute = handler(async (req, res) => {
  const auth = req.auth!;
  const store = await getDataStore();
  const status = enumValue(text(req.query.status, 'status'), 'supplier status', ['active', 'archived']);
  const filters = {
    search: text(req.query.search, 'search'), categoryTag: text(req.query.categoryTag, 'categoryTag', 40), status,
  };
  const requestedPage = pagination(req);
  if (!requestedPage) {
    res.json({ suppliers: await listSuppliers(store, auth.workspace.id, filters) });
    return;
  }
  const result = await listSuppliersPage(store, auth.workspace.id, filters, requestedPage);
  res.json({ suppliers: result.items, pagination: { ...requestedPage, total: result.total } });
});

export const listBatchesRoute = handler(async (req, res) => {
  const auth = req.auth!;
  const store = await getDataStore();
  const status = enumValue(text(req.query.status, 'status'), 'batch status', ['active', 'depleted', 'archived']);
  const expiryStatus = enumValue(text(req.query.expiryStatus, 'expiryStatus'), 'expiry status', ['safe', 'expiring_soon', 'expires_today', 'expired', 'incomplete_data']);
  const filters = {
    search: text(req.query.search, 'search'), productId: text(req.query.productId, 'productId', 80) || undefined,
    supplierId: text(req.query.supplierId, 'supplierId', 80) || undefined,
    status: status || undefined, expiryStatus: expiryStatus || undefined,
  };
  const requestedPage = pagination(req);
  if (!requestedPage) {
    res.json({ batches: await listBatches(store, auth, filters) });
    return;
  }
  const result = await listBatchesPage(store, auth, filters, requestedPage);
  res.json({ batches: result.items, pagination: { ...requestedPage, total: result.total } });
});

export const getBatchRoute = handler(async (req, res) => {
  const result = await getBatchDetail(await getDataStore(), req.auth!, req.params.id);
  res.json(result);
});

export const getDashboardSummaryRoute = handler(async (req, res) => {
  const bootstrap = await getWorkspaceBootstrap(await getDataStore(), req.auth!);
  res.json({ summary: bootstrap.summary });
});

export const listExpiryRoute = handler(async (req, res) => {
  const auth = req.auth!;
  const status = enumValue(text(req.query.status, 'status'), 'expiry status', ['safe', 'expiring_soon', 'expires_today', 'expired', 'incomplete_data']);
  const sort = enumValue(text(req.query.sort, 'sort'), 'sort', ['expiry_asc', 'expiry_desc']);
  const store = await getDataStore();
  const productId = text(req.query.productId, 'productId', 80) || undefined;
  const category = text(req.query.category, 'category', 80) || undefined;
  const requestedPage = pagination(req);
  if (requestedPage) {
    const result = await listExpiryBatchesPage(store, auth.workspace, {
      productId, category, expiryStatus: status || undefined,
      sort: sort === 'expiry_desc' ? 'expiry_desc' : 'expiry_asc',
    }, requestedPage);
    res.json({ businessDate: result.businessDate, batches: result.items, pagination: { ...requestedPage, total: result.total } });
    return;
  }
  const result = await getExpiryAndFefoData(store, auth.workspace, {
    productId,
    category,
    status: status || undefined,
    sort: sort === 'expiry_desc' ? sort : undefined,
  });
  const page = pageItems(result.batches, pagination(req));
  res.json({ businessDate: result.businessDate, batches: page.items, ...pageMetadata(page.pageInfo) });
});

export const listFefoRoute = handler(async (req, res) => {
  const auth = req.auth!;
  const result = await getExpiryAndFefoData(await getDataStore(), auth.workspace, {
    productId: text(req.query.productId, 'productId', 80) || undefined,
  });
  res.json({ businessDate: result.businessDate, eligible: result.eligible, excluded: result.excluded });
});

export const listMovementsRoute = handler(async (req, res) => {
  const auth = req.auth!;
  const movementType = enumValue(text(req.query.movementType, 'movementType'), 'movement type', ['receipt', 'issue', 'adjustment', 'wastage']);
  const store = await getDataStore();
  const filters = {
    batchId: text(req.query.batchId, 'batchId', 80) || undefined,
    movementType: movementType || undefined,
    search: text(req.query.search, 'search'),
  };
  const requestedPage = pagination(req);
  if (!requestedPage) {
    res.json({ movements: await listMovements(store, auth.workspace.id, filters) });
    return;
  }
  const result = await listMovementsPage(store, auth.workspace.id, filters, requestedPage);
  res.json({ movements: result.items, pagination: { ...requestedPage, total: result.total } });
});

export const listRecallsRoute = handler(async (req, res) => {
  const auth = req.auth!;
  const status = enumValue(text(req.query.status, 'status'), 'recall status', ['active', 'resolved']);
  const store = await getDataStore();
  const requestedPage = pagination(req);
  if (!requestedPage) {
    res.json({ recalls: await listRecalls(store, auth.workspace.id, status || undefined) });
    return;
  }
  const result = await listRecallsPage(store, auth.workspace.id, { status: status || undefined }, requestedPage);
  res.json({ recalls: result.items, pagination: { ...requestedPage, total: result.total } });
});

export const getRecallRoute = handler(async (req, res) => {
  res.json(await getRecallDetail(await getDataStore(), req.auth!.workspace.id, req.params.id));
});

export const listWastageRoute = handler(async (req, res) => {
  const auth = req.auth!;
  const reason = enumValue(text(req.query.reason, 'reason'), 'wastage reason', ['expired', 'damaged / spoiled', 'recall disposal']);
  const store = await getDataStore();
  const filters = {
    ...dateFilters(req), reason: reason || undefined,
    productId: text(req.query.productId, 'productId', 80) || undefined,
  };
  const requestedPage = pagination(req);
  if (!requestedPage) {
    res.json(await listWastage(store, auth.workspace.id, filters));
    return;
  }
  const result = await listWastagePage(store, auth.workspace.id, filters, requestedPage);
  res.json({ wastage: result.items, totals: result.totals, pagination: { ...requestedPage, total: result.total } });
});

export const listNotificationsRoute = handler(async (req, res) => {
  const auth = req.auth!;
  const store = await getDataStore();
  const requestedPage = pagination(req);
  if (!requestedPage) {
    res.json(await listNotifications(store, auth.workspace.id, auth.user.id));
    return;
  }
  const result = await listNotificationsPage(store, auth.workspace.id, auth.user.id, requestedPage);
  const { total, ...body } = result;
  res.json({ ...body, pagination: { ...requestedPage, total } });
});

export const listAuditEventsRoute = handler(async (req, res) => {
  const auth = req.auth!;
  const store = await getDataStore();
  const filters = {
    ...dateFilters(req), action: text(req.query.action, 'action', 100) || undefined,
    actorId: text(req.query.actorId, 'actorId', 80) || undefined,
    entity: text(req.query.entity, 'entity') || undefined,
  };
  const requestedPage = pagination(req);
  if (!requestedPage) {
    res.json({ auditEvents: await listAuditEvents(store, auth.workspace.id, filters) });
    return;
  }
  const result = await listAuditEventsPage(store, auth.workspace.id, filters, requestedPage);
  res.json({ auditEvents: result.items, pagination: { ...requestedPage, total: result.total } });
});

export const getReportRoute = handler(async (req, res) => {
  const type = text(req.query.type, 'type', 40) || 'expiry';
  if (!['expiry', 'inventory', 'recalls', 'wastage', 'movements'].includes(type)) {
    throw new ValidationError('Report type must be expiry, inventory, recalls, wastage, or movements.');
  }
  const status = text(req.query.status, 'status').toLowerCase();
  const statusChoices: Record<ReportType, readonly string[]> = {
    expiry: ['safe', 'expiring_soon', 'expires_today', 'expired', 'incomplete_data'],
    inventory: ['active', 'depleted', 'archived'], recalls: ['active', 'resolved'], wastage: [], movements: [],
  };
  if (status && !statusChoices[type as ReportType].includes(status)) throw new ValidationError(`Invalid status for ${type} report.`);
  const category = text(req.query.category, 'category', 80);
  if (category && !['expiry', 'inventory'].includes(type)) throw new ValidationError('Category is only supported for expiry and inventory reports.');
  const filters = {
    ...dateFilters(req), status: status || undefined, category: category || undefined,
  };
  const store = await getDataStore();
  const requestedPage = pagination(req);
  if (!requestedPage) {
    res.json(await buildReport(store, req.auth!.workspace, type as ReportType, filters));
    return;
  }
  const report = await buildReportPage(store, req.auth!.workspace, type as ReportType, filters, requestedPage);
  const { total, ...body } = report;
  res.json({ ...body, pagination: { ...requestedPage, total } });
});

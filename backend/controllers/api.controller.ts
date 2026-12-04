import type { RequestHandler } from 'express';
import { getConfig } from '../config/env.ts';
import { getDataStore } from '../config/database.ts';
import { asyncHandler, ValidationError } from '../utils/errors.ts';
import { escapeCsvCell } from '../utils/sanitize.ts';
import { loginUser, logoutSession, needsSeedWorkspaceClaim, registerWorkspaceAccount } from '../services/auth.service.ts';
import { getWorkspaceBootstrap, updateWorkspaceSettings, provisionWorkspaceUser, changeWorkspaceUserStatus, changeWorkspaceUserRole } from '../services/workspace.service.ts';
import { createProduct, deleteProduct, updateProduct } from '../services/product.service.ts';
import { createSupplier, updateSupplier } from '../services/supplier.service.ts';
import { archiveBatch, correctBatch, receiveBatch } from '../services/batch.service.ts';
import { recordStockMovement } from '../services/movement.service.ts';
import { createRecall, resolveRecall } from '../services/recall.service.ts';
import { recordWastage } from '../services/wastage.service.ts';
import { markAllNotificationsRead, markNotificationRead } from '../services/notification.service.ts';
import { recordAuditEvent } from '../services/audit.service.ts';
import { buildReport, type ReportType } from '../services/report.service.ts';
import { parseLoginBody, parseRegisterBody } from '../validators/auth.validator.ts';
import { parseCreateProductBody, parseUpdateProductBody, parseCreateSupplierBody, parseUpdateSupplierBody, parseCreateBatchBody, parseCorrectBatchBody, parseArchiveBatchBody, parseCreateMovementBody } from '../validators/inventory.validator.ts';
import { parseCreateRecallBody, parseResolveRecallBody, parseCreateWastageBody } from '../validators/safety.validator.ts';
import { parseProvisionUserBody, parseUserStatusBody, parseUserRoleBody, parseWorkspaceSettingsBody } from '../validators/workspace.validator.ts';
import { getBusinessDate } from '../utils/date.ts';

function handler(fn: (req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1]) => Promise<void>): RequestHandler {
  return asyncHandler(fn);
}

function setSessionCookie(res: Parameters<RequestHandler>[1], token: string): void {
  const config = getConfig();
  res.cookie(config.cookieName, token, {
    httpOnly: true, sameSite: 'lax', secure: config.nodeEnv === 'production',
    path: '/', maxAge: config.sessionTtlMs,
  });
}

function clearSessionCookie(res: Parameters<RequestHandler>[1]): void {
  const config = getConfig();
  res.clearCookie(config.cookieName, {
    httpOnly: true, sameSite: 'lax', secure: config.nodeEnv === 'production', path: '/',
  });
}

function queryText(value: unknown, field: string, maxLength = 160): string {
  if (value === undefined) return '';
  if (typeof value !== 'string') throw new ValidationError(`Query parameter '${field}' must be a single value.`);
  return value.trim().slice(0, maxLength);
}

export const authStatus: RequestHandler = handler(async (_req, res) => {
  res.json({ needsWorkspaceClaim: await needsSeedWorkspaceClaim(await getDataStore()) });
});

export const login: RequestHandler = handler(async (req, res) => {
  const result = await loginUser(await getDataStore(), parseLoginBody(req.body));
  setSessionCookie(res, result.token);
  res.json(result);
});

export const register: RequestHandler = handler(async (req, res) => {
  const result = await registerWorkspaceAccount(await getDataStore(), parseRegisterBody(req.body));
  setSessionCookie(res, result.token);
  res.status(201).json(result);
});

export const logout: RequestHandler = handler(async (req, res) => {
  await logoutSession(await getDataStore(), req.auth!);
  clearSessionCookie(res);
  res.json({ ok: true });
});

export const workspaceBootstrap: RequestHandler = handler(async (req, res) => {
  res.json(await getWorkspaceBootstrap(await getDataStore(), req.auth!));
});

export const workspaceSettings: RequestHandler = handler(async (req, res) => {
  const workspace = await updateWorkspaceSettings(await getDataStore(), req.auth!, parseWorkspaceSettingsBody(req.body));
  res.json({ workspace });
});

export const createWorkspaceUser: RequestHandler = handler(async (req, res) => {
  const userId = await provisionWorkspaceUser(await getDataStore(), req.auth!, parseProvisionUserBody(req.body));
  res.status(201).json({ ok: true, userId });
});

export const updateWorkspaceUserStatus: RequestHandler = handler(async (req, res) => {
  await changeWorkspaceUserStatus(await getDataStore(), req.auth!, req.params.id, parseUserStatusBody(req.body).status);
  res.json({ ok: true });
});

export const updateWorkspaceUserRole: RequestHandler = handler(async (req, res) => {
  await changeWorkspaceUserRole(await getDataStore(), req.auth!, req.params.id, parseUserRoleBody(req.body).role);
  res.json({ ok: true });
});

export const createProductRoute: RequestHandler = handler(async (req, res) => {
  const product = await createProduct(await getDataStore(), req.auth!, parseCreateProductBody(req.body));
  res.status(201).json({ product });
});

export const updateProductRoute: RequestHandler = handler(async (req, res) => {
  const product = await updateProduct(await getDataStore(), req.auth!, req.params.id, parseUpdateProductBody(req.body));
  res.json({ product });
});

export const deleteProductRoute: RequestHandler = handler(async (req, res) => {
  await deleteProduct(await getDataStore(), req.auth!, req.params.id);
  res.json({ ok: true });
});

export const createSupplierRoute: RequestHandler = handler(async (req, res) => {
  const supplier = await createSupplier(await getDataStore(), req.auth!, parseCreateSupplierBody(req.body));
  res.status(201).json({ supplier });
});

export const updateSupplierRoute: RequestHandler = handler(async (req, res) => {
  const supplier = await updateSupplier(await getDataStore(), req.auth!, req.params.id, parseUpdateSupplierBody(req.body));
  res.json({ supplier });
});

export const receiveBatchRoute: RequestHandler = handler(async (req, res) => {
  const batch = await receiveBatch(await getDataStore(), req.auth!, parseCreateBatchBody(req.body));
  res.status(201).json({ batch });
});

export const correctBatchRoute: RequestHandler = handler(async (req, res) => {
  const batch = await correctBatch(await getDataStore(), req.auth!, req.params.id, parseCorrectBatchBody(req.body));
  res.json({ batch });
});

export const archiveBatchRoute: RequestHandler = handler(async (req, res) => {
  const { reason } = parseArchiveBatchBody(req.body);
  const batch = await archiveBatch(await getDataStore(), req.auth!, req.params.id, reason);
  res.json({ batch });
});

export const recordMovementRoute: RequestHandler = handler(async (req, res) => {
  const movementInput = parseCreateMovementBody(req.body);
  const result = await recordStockMovement(await getDataStore(), req.auth!, movementInput);
  res.status(result.deduplicated ? 200 : 201).json(result);
});

export const createRecallRoute: RequestHandler = handler(async (req, res) => {
  const recall = await createRecall(await getDataStore(), req.auth!, parseCreateRecallBody(req.body));
  res.status(201).json({ recall });
});

export const resolveRecallRoute: RequestHandler = handler(async (req, res) => {
  const { resolutionNote } = parseResolveRecallBody(req.body);
  const recall = await resolveRecall(await getDataStore(), req.auth!, req.params.id, resolutionNote);
  res.json({ recall });
});

export const recordWastageRoute: RequestHandler = handler(async (req, res) => {
  const result = await recordWastage(await getDataStore(), req.auth!, parseCreateWastageBody(req.body));
  res.status(result.deduplicated ? 200 : 201).json(result);
});

export const markNotificationReadRoute: RequestHandler = handler(async (req, res) => {
  const auth = req.auth!;
  await markNotificationRead(await getDataStore(), auth.workspace.id, auth.user.id, req.params.id);
  res.json({ ok: true });
});

export const markAllNotificationsReadRoute: RequestHandler = handler(async (req, res) => {
  const auth = req.auth!;
  await markAllNotificationsRead(await getDataStore(), auth.workspace.id, auth.user.id);
  res.json({ ok: true });
});

export const exportReportRoute: RequestHandler = handler(async (req, res) => {
  const auth = req.auth!;
  const type = queryText(req.query.type, 'type', 40) || 'expiry';
  if (!['expiry', 'inventory', 'recalls', 'wastage'].includes(type)) {
    throw new ValidationError('Report type must be expiry, inventory, recalls, or wastage.');
  }
  const report = await buildReport(await getDataStore(), auth.workspace, type as ReportType, {});
  const rows = csvRows(type as ReportType, report.rows);
  const csv = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
  const store = await getDataStore();
  await store.transaction((transactionStore) => recordAuditEvent(transactionStore, {
    workspaceId: auth.workspace.id, actorId: auth.user.id, actorName: auth.user.name,
    actorRole: auth.membership.role, action: 'CSV_EXPORTED',
    affectedEntity: `Report (${type})`, beforeAfter: `Exported ${Math.max(0, rows.length - 1)} rows`, outcome: 'success',
  }));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="batchsafe-${type}-${getBusinessDate(auth.workspace.timezone)}.csv"`);
  res.send(csv);
});

function csvRows(type: ReportType, rows: unknown[]): string[][] {
  if (type === 'wastage') {
    return [['Date', 'Product', 'Batch', 'Reason', 'Quantity', 'Unit', 'Est Loss (INR)', 'Actor'],
      ...rows.map((row) => { const w = row as Record<string, unknown>; return [w.date, w.productName, w.batchNumber, w.reason, w.quantity, w.unit, w.unitCostAvailable ? w.estimatedLoss : 'Cost unavailable', w.actorName].map(String); })];
  }
  if (type === 'recalls') {
    return [['Reference', 'Notice Date', 'Status', 'Affected Batches', 'Description', 'Logged By'],
      ...rows.map((row) => { const r = row as Record<string, unknown>; return [r.reference, r.noticeDate, r.status, Array.isArray(r.affectedBatchIds) ? r.affectedBatchIds.length : 0, r.description, r.createdByName].map(String); })];
  }
  return [['Batch Number', 'Product', 'Category', 'Supplier', 'On-Hand', 'Unit', 'Expiry Date', 'Expiry Status', 'FEFO Eligible', 'Eligibility Reason'],
    ...rows.map((row) => { const b = row as Record<string, unknown>; return [b.batchNumber, b.productName, b.productCategory, b.supplierName, b.quantity, b.unit, b.expiryDate ?? 'Missing', b.expiryStatus, b.eligibleForFefo ? 'Yes' : 'No', b.eligibilityReason].map(String); })];
}

import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import test from 'node:test';

const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'batchsafe-api-'));
process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'integration-test-secret-2026';
process.env.METRICS_TOKEN = 'integration-metrics-token-2026-is-long-enough';
process.env.CORS_ORIGIN = 'https://batch-safe1.vercel.app,https://batch-safe1-git-main-nusrat14.vercel.app';
process.env.BATCHSAFE_DB_FILE = path.join(tempDirectory, 'batchsafe.json');
process.env.EXPIRY_WORKER_INTERVAL_MS = '0';

const { createApp } = await import('../../server.ts');
const app = await createApp();
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

async function request(pathname: string, init: RequestInit = {}) {
  return fetch(`${baseUrl}${pathname}`, init);
}

async function register(email: string, businessName: string) {
  const response = await request('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      businessName, adminName: 'Test Admin', email, password: 'secure-password-2026', expiryAlertWindowDays: 30,
    }),
  });
  assert.equal(response.status, 201);
  assert.match(response.headers.get('set-cookie') ?? '', /HttpOnly/i);
  assert.match(response.headers.get('set-cookie') ?? '', /SameSite=Lax/i);
  return (await response.json() as { token: string }).token;
}

test('CORS allows the configured Vercel production origin and rejects other origins', async () => {
  const allowed = await request('/api/health', { headers: { Origin: 'https://batch-safe1.vercel.app' } });
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://batch-safe1.vercel.app');
  assert.equal(allowed.headers.get('vary'), 'Origin');

  const rejected = await request('/api/health', { headers: { Origin: 'https://unapproved.example' } });
  assert.equal(rejected.headers.get('access-control-allow-origin'), null);

  const preflight = await request('/api/auth/register', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://batch-safe1.vercel.app',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type',
    },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://batch-safe1.vercel.app');
  assert.match(preflight.headers.get('access-control-allow-methods') ?? '', /POST/);
});

test('API requires auth, isolates workspaces, and enforces role permissions', async () => {
  const denied = await request('/api/products');
  assert.equal(denied.status, 401);

  const tokenA = await register('admin-a@example.test', 'Workspace A');
  const tokenB = await register('admin-b@example.test', 'Workspace B');
  const cookieAuth = await request('/api/v1/workspace/bootstrap', {
    headers: { Cookie: `batchsafe_session=${tokenB}` },
  });
  assert.equal(cookieAuth.status, 200);
  const createProduct = await request('/api/products', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Oats', category: 'Grocery', unit: 'bag' }),
  });
  assert.equal(createProduct.status, 201);

  const listA = await request('/api/v1/products?search=oat', { headers: { Authorization: `Bearer ${tokenA}` } });
  const productsA = (await listA.json() as { products: { name: string }[] }).products;
  assert.equal(listA.status, 200);
  assert.deepEqual(productsA.map((product) => product.name), ['Oats']);

  const listB = await request('/api/products', { headers: { Authorization: `Bearer ${tokenB}` } });
  assert.deepEqual((await listB.json() as { products: unknown[] }).products, []);
  const cookieLogout = await request('/api/auth/logout', {
    method: 'POST', headers: { Cookie: `batchsafe_session=${tokenB}` },
  });
  assert.equal(cookieLogout.status, 200);
  const revokedCookie = await request('/api/workspace/bootstrap', {
    headers: { Cookie: `batchsafe_session=${tokenB}` },
  });
  assert.equal(revokedCookie.status, 401);

  const addStaff = await request('/api/workspace/users', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Staff User', email: 'staff-a@example.test', role: 'Staff', password: 'staff-password' }),
  });
  assert.equal(addStaff.status, 201);
  const loginStaff = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'staff-a@example.test', password: 'staff-password' }),
  });
  const staffToken = (await loginStaff.json() as { token: string }).token;
  const forbidden = await request('/api/audit-events', { headers: { Authorization: `Bearer ${staffToken}` } });
  assert.equal(forbidden.status, 403);
});

test('API normalizes malformed JSON errors and rejects invalid report types', async () => {
  const health = await request('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
  const readiness = await request('/api/health/ready');
  assert.equal(readiness.status, 200);
  const hiddenMetrics = await request('/api/metrics');
  assert.equal(hiddenMetrics.status, 404);
  const metrics = await request('/api/metrics', {
    headers: { Authorization: `Bearer ${process.env.METRICS_TOKEN}` },
  });
  assert.equal(metrics.status, 200);
  assert.match(metrics.headers.get('content-type') ?? '', /text\/plain/);
  assert.match(await metrics.text(), /batchsafe_database_up 1/);
  const notFound = await request('/api/unknown-endpoint');
  assert.equal(notFound.status, 404);
  assert.match(notFound.headers.get('content-type') ?? '', /application\/json/);

  const malformed = await request('/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad-json',
  });
  const error = await malformed.json() as { code: string; success: boolean };
  assert.equal(malformed.status, 400);
  assert.equal(error.code, 'INVALID_JSON');
  assert.equal(error.success, false);

  const token = await register('report-a@example.test', 'Report Workspace');
  const invalidReport = await request('/api/reports?type=unknown', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(invalidReport.status, 400);
});

test('stock, recall, FEFO, and wastage APIs preserve inventory rules', async () => {
  const token = await register('operations@example.test', 'Operations Workspace');
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const productResponse = await request('/api/products', {
    method: 'POST', headers,
    body: JSON.stringify({ name: 'Lentils', category: 'Grocery', unit: 'bag' }),
  });
  const product = (await productResponse.json() as { product: { id: string } }).product;
  const batchResponse = await request('/api/batches', {
    method: 'POST', headers,
    body: JSON.stringify({ productId: product.id, batchNumber: 'LOT-42', quantity: 5, expiryDate: '2099-01-01', unitCost: 7.5 }),
  });
  assert.equal(batchResponse.status, 201);
  const batch = (await batchResponse.json() as { batch: { id: string; version: number } }).batch;

  const movementBody = JSON.stringify({ batchId: batch.id, movementType: 'issue', quantity: 2, idempotencyKey: 'issue-once', expectedVersion: 1 });
  const issue = await request('/api/movements', { method: 'POST', headers, body: movementBody });
  assert.equal(issue.status, 201);
  const duplicate = await request('/api/movements', { method: 'POST', headers, body: movementBody });
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json() as { deduplicated: boolean }).deduplicated, true);

  const overIssue = await request('/api/movements', {
    method: 'POST', headers,
    body: JSON.stringify({ batchId: batch.id, movementType: 'issue', quantity: 4, expectedVersion: 2 }),
  });
  assert.equal(overIssue.status, 400);

  const recallResponse = await request('/api/recalls', {
    method: 'POST', headers,
    body: JSON.stringify({ reference: 'RECALL-42', noticeDate: '2026-12-04', description: 'Supplier notice', affectedBatchIds: [batch.id] }),
  });
  assert.equal(recallResponse.status, 201);
  const recall = (await recallResponse.json() as { recall: { id: string } }).recall;
  const fefoDuringRecall = await request('/api/fefo', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal((await fefoDuringRecall.json() as { eligible: unknown[] }).eligible.length, 0);

  const resolve = await request(`/api/recalls/${recall.id}/resolve`, {
    method: 'POST', headers, body: JSON.stringify({ resolutionNote: 'Supplier confirmed replacement lot' }),
  });
  assert.equal(resolve.status, 200);
  const fefoAfterRecall = await request('/api/fefo', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal((await fefoAfterRecall.json() as { eligible: { id: string }[] }).eligible[0]?.id, batch.id);

  const wastageResponse = await request('/api/wastage', {
    method: 'POST', headers,
    body: JSON.stringify({ batchId: batch.id, quantity: 1, reason: 'Damaged / Spoiled', idempotencyKey: 'waste-once' }),
  });
  const wastage = (await wastageResponse.json() as { wastageRecord: { estimatedLoss: number } }).wastageRecord;
  assert.equal(wastageResponse.status, 201);
  assert.equal(wastage.estimatedLoss, 8);
});

test('workspace, supplier, audit, and report operations are available to the intended roles', async () => {
  const token = await register('managerial@example.test', 'Retail Workspace');
  const adminHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const settings = await request('/api/workspace/settings', {
    method: 'PATCH', headers: adminHeaders,
    body: JSON.stringify({ name: 'Retail Workspace Updated', location: 'Pune', expiryAlertWindowDays: 45 }),
  });
  assert.equal(settings.status, 200);
  const fractionalAlertWindow = await request('/api/workspace/settings', {
    method: 'PATCH', headers: adminHeaders,
    body: JSON.stringify({ name: 'Retail Workspace Updated', expiryAlertWindowDays: 45.5 }),
  });
  assert.equal(fractionalAlertWindow.status, 400);

  const supplierResponse = await request('/api/suppliers', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({ name: 'Fresh Supply', categoryTag: 'Grocery', contactName: 'Alex' }),
  });
  assert.equal(supplierResponse.status, 201);
  const supplier = (await supplierResponse.json() as { supplier: { id: string } }).supplier;
  const supplierUpdate = await request(`/api/suppliers/${supplier.id}`, {
    method: 'PATCH', headers: adminHeaders,
    body: JSON.stringify({ contactName: 'Taylor' }),
  });
  assert.equal(supplierUpdate.status, 200);
  const invalidSupplierStatus = await request(`/api/suppliers/${supplier.id}`, {
    method: 'PATCH', headers: adminHeaders,
    body: JSON.stringify({ status: 'deleted' }),
  });
  assert.equal(invalidSupplierStatus.status, 400);

  const report = await request('/api/reports?type=inventory', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(report.status, 200);
  assert.equal((await report.json() as { reportType: string }).reportType, 'inventory');
  const exportResponse = await request('/api/reports/export?type=inventory', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(exportResponse.status, 200);
  assert.match(exportResponse.headers.get('content-type') ?? '', /text\/csv/);

  const audit = await request('/api/audit-events?action=CSV_EXPORTED', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(audit.status, 200);
  assert.ok((await audit.json() as { auditEvents: unknown[] }).auditEvents.length >= 1);

  const provisioned = await request('/api/workspace/users', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({ name: 'Read Only', email: 'auditor-retail@example.test', role: 'Auditor', password: 'auditor-password' }),
  });
  assert.equal(provisioned.status, 201);
  const auditorLogin = await request('/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'auditor-retail@example.test', password: 'auditor-password' }),
  });
  const auditorToken = (await auditorLogin.json() as { token: string }).token;
  const auditorExport = await request('/api/reports/export?type=inventory', { headers: { Authorization: `Bearer ${auditorToken}` } });
  assert.equal(auditorExport.status, 200);
  const auditorMutation = await request('/api/suppliers', {
    method: 'POST', headers: { Authorization: `Bearer ${auditorToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Forbidden Supplier' }),
  });
  assert.equal(auditorMutation.status, 403);

  const managerProvisioned = await request('/api/workspace/users', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({ name: 'Manager User', email: 'manager-retail@example.test', role: 'Manager', password: 'manager-password' }),
  });
  assert.equal(managerProvisioned.status, 201);
  const managerUserId = (await managerProvisioned.json() as { userId: string }).userId;
  const invalidRoleChange = await request(`/api/workspace/users/${managerUserId}/role`, {
    method: 'PATCH', headers: adminHeaders,
    body: JSON.stringify({ role: 'Owner' }),
  });
  assert.equal(invalidRoleChange.status, 400);
  const managerLogin = await request('/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'manager-retail@example.test', password: 'manager-password' }),
  });
  const managerToken = (await managerLogin.json() as { token: string }).token;
  const managerHeaders = { Authorization: `Bearer ${managerToken}`, 'Content-Type': 'application/json' };
  const managerProduct = await request('/api/products', {
    method: 'POST', headers: managerHeaders,
    body: JSON.stringify({ name: 'Manager Catalogue Item', category: 'Grocery' }),
  });
  assert.equal(managerProduct.status, 201);
  const managerSettings = await request('/api/workspace/settings', {
    method: 'PATCH', headers: managerHeaders,
    body: JSON.stringify({ name: 'Manager Cannot Change This', expiryAlertWindowDays: 20 }),
  });
  assert.equal(managerSettings.status, 403);
  const roleChange = await request(`/api/workspace/users/${managerUserId}/role`, {
    method: 'PATCH', headers: adminHeaders,
    body: JSON.stringify({ role: 'Staff' }),
  });
  assert.equal(roleChange.status, 200);
  const roleRevokedMutation = await request('/api/products', {
    method: 'POST', headers: managerHeaders,
    body: JSON.stringify({ name: 'Manager Permission Revoked', category: 'Grocery' }),
  });
  assert.equal(roleRevokedMutation.status, 403);
});

test('Staff inventory access is scoped to permitted actions and suspension revokes sessions', async () => {
  const token = await register('staff-flow@example.test', 'Staff Flow Workspace');
  const adminHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const productResponse = await request('/api/products', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({ name: 'Rice', category: 'Grocery', unit: 'kg' }),
  });
  const product = (await productResponse.json() as { product: { id: string } }).product;
  const invalidProductStatus = await request(`/api/products/${product.id}`, {
    method: 'PATCH', headers: adminHeaders,
    body: JSON.stringify({ status: 'deleted' }),
  });
  assert.equal(invalidProductStatus.status, 400);
  const userResponse = await request('/api/workspace/users', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({ name: 'Receiving Staff', email: 'receiving@example.test', role: 'Staff', password: 'receiving-password' }),
  });
  const userId = (await userResponse.json() as { userId: string }).userId;
  const login = await request('/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'receiving@example.test', password: 'receiving-password' }),
  });
  assert.equal(login.status, 200);
  const staffToken = (await login.json() as { token: string }).token;
  const staffHeaders = { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' };

  const received = await request('/api/batches', {
    method: 'POST', headers: staffHeaders,
    body: JSON.stringify({ productId: product.id, batchNumber: 'RICE-STAFF-1', quantity: 3, expiryDate: '2099-01-01' }),
  });
  assert.equal(received.status, 201);
  const batchId = (await received.json() as { batch: { id: string } }).batch.id;
  const adjustment = await request('/api/movements', {
    method: 'POST', headers: staffHeaders,
    body: JSON.stringify({ batchId, movementType: 'adjustment', quantity: 1, direction: 'increase', reason: 'Count correction' }),
  });
  assert.equal(adjustment.status, 403);
  const staffSettings = await request('/api/workspace/settings', {
    method: 'PATCH', headers: staffHeaders,
    body: JSON.stringify({ name: 'Unauthorized Change', expiryAlertWindowDays: 15 }),
  });
  assert.equal(staffSettings.status, 403);

  const suspended = await request(`/api/workspace/users/${userId}/status`, {
    method: 'PATCH', headers: adminHeaders, body: JSON.stringify({ status: 'Suspended' }),
  });
  assert.equal(suspended.status, 200);
  const revoked = await request('/api/products', { headers: { Authorization: `Bearer ${staffToken}` } });
  assert.equal(revoked.status, 401);
});

test('batch corrections, archival, product lifecycle, and duplicate guards preserve history', async () => {
  const token = await register('batch-lifecycle@example.test', 'Batch Lifecycle Workspace');
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const productResponse = await request('/api/products', {
    method: 'POST', headers,
    body: JSON.stringify({ name: 'Tea', category: 'Grocery', sku: 'TEA-1', unit: 'box' }),
  });
  const product = (await productResponse.json() as { product: { id: string } }).product;
  const duplicateProduct = await request('/api/products', {
    method: 'POST', headers,
    body: JSON.stringify({ name: 'TEA', category: 'Grocery', sku: 'TEA-2', unit: 'box' }),
  });
  assert.equal(duplicateProduct.status, 409);
  const otherProductResponse = await request('/api/products', {
    method: 'POST', headers,
    body: JSON.stringify({ name: 'Coffee', category: 'Grocery', sku: 'COFFEE-1', unit: 'box' }),
  });
  const otherProduct = (await otherProductResponse.json() as { product: { id: string } }).product;
  const duplicateRename = await request(`/api/products/${product.id}`, {
    method: 'PATCH', headers, body: JSON.stringify({ name: 'Coffee' }),
  });
  assert.equal(duplicateRename.status, 409);
  await request(`/api/products/${otherProduct.id}`, { method: 'DELETE', headers });
  const archivedProduct = await request(`/api/products/${product.id}`, {
    method: 'PATCH', headers, body: JSON.stringify({ status: 'archived' }),
  });
  assert.equal(archivedProduct.status, 200);
  const updatedProduct = await request(`/api/products/${product.id}`, {
    method: 'PATCH', headers, body: JSON.stringify({ category: 'Beverages' }),
  });
  const productState = (await updatedProduct.json() as { product: { status: string; category: string } }).product;
  assert.equal(productState.status, 'archived');
  assert.equal(productState.category, 'Beverages');
  const restoredProduct = await request(`/api/products/${product.id}`, {
    method: 'PATCH', headers, body: JSON.stringify({ status: 'active' }),
  });
  assert.equal((await restoredProduct.json() as { product: { status: string } }).product.status, 'active');

  const batchResponse = await request('/api/batches', {
    method: 'POST', headers,
    body: JSON.stringify({ productId: product.id, batchNumber: 'TEA-LOT-1', quantity: 2, expiryDate: '2099-01-01' }),
  });
  assert.equal(batchResponse.status, 201);
  const batch = (await batchResponse.json() as { batch: { id: string } }).batch;
  const duplicateBatch = await request('/api/batches', {
    method: 'POST', headers,
    body: JSON.stringify({ productId: product.id, batchNumber: 'tea-lot-1', quantity: 1, expiryDate: '2099-01-01' }),
  });
  assert.equal(duplicateBatch.status, 409);

  const invalidCorrection = await request(`/api/batches/${batch.id}`, {
    method: 'PATCH', headers,
    body: JSON.stringify({ mfgDate: '2099-02-01', expiryDate: '2099-01-01', reason: 'Correct entry' }),
  });
  assert.equal(invalidCorrection.status, 400);
  const correction = await request(`/api/batches/${batch.id}`, {
    method: 'PATCH', headers,
    body: JSON.stringify({ mfgDate: '2026-01-01', expiryDate: '2099-02-01', reason: 'Supplier label confirmed' }),
  });
  assert.equal(correction.status, 200);
  const movement = await request('/api/movements', {
    method: 'POST', headers,
    body: JSON.stringify({ batchId: batch.id, movementType: 'issue', quantity: 2, expectedVersion: 2 }),
  });
  assert.equal(movement.status, 201);
  const archive = await request(`/api/batches/${batch.id}/archive`, {
    method: 'PATCH', headers, body: JSON.stringify({ reason: 'Empty lot closed' }),
  });
  assert.equal(archive.status, 200);
  const deleteWithHistory = await request(`/api/products/${product.id}`, {
    method: 'DELETE', headers,
  });
  assert.equal(deleteWithHistory.status, 409);
});

test('concurrent stock requests honor idempotency and optimistic versions', async () => {
  const token = await register('concurrency@example.test', 'Concurrency Workspace');
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const productResponse = await request('/api/products', {
    method: 'POST', headers,
    body: JSON.stringify({ name: 'Flour', category: 'Grocery', unit: 'kg' }),
  });
  const product = (await productResponse.json() as { product: { id: string } }).product;
  const batchResponse = await request('/api/batches', {
    method: 'POST', headers,
    body: JSON.stringify({ productId: product.id, batchNumber: 'FLOUR-RACE-1', quantity: 3, expiryDate: '2099-01-01' }),
  });
  const batch = (await batchResponse.json() as { batch: { id: string } }).batch;

  const duplicateBody = JSON.stringify({ batchId: batch.id, movementType: 'issue', quantity: 2, idempotencyKey: 'same-concurrent-issue' });
  const duplicateAttempts = await Promise.all([
    request('/api/movements', { method: 'POST', headers, body: duplicateBody }),
    request('/api/movements', { method: 'POST', headers, body: duplicateBody }),
  ]);
  assert.deepEqual(duplicateAttempts.map((response) => response.status).sort(), [200, 201]);
  const duplicateResults = await Promise.all(duplicateAttempts.map((response) => response.json() as Promise<{ deduplicated?: boolean }>));
  assert.equal(duplicateResults.filter((result) => result.deduplicated).length, 1);

  const staleBody = JSON.stringify({ batchId: batch.id, movementType: 'issue', quantity: 1, expectedVersion: 2 });
  const staleAttempts = await Promise.all([
    request('/api/movements', { method: 'POST', headers, body: staleBody }),
    request('/api/movements', { method: 'POST', headers, body: staleBody }),
  ]);
  assert.deepEqual(staleAttempts.map((response) => response.status).sort(), [201, 409]);
  const batchDetail = await request(`/api/batches/${batch.id}`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal((await batchDetail.json() as { batch: { quantity: number } }).batch.quantity, 0);
});

test('list and report pagination is bounded and backward-compatible by default', async () => {
  const token = await register('pagination@example.test', 'Pagination Workspace');
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  for (const name of ['Apples', 'Bananas', 'Carrots']) {
    const response = await request('/api/products', {
      method: 'POST', headers,
      body: JSON.stringify({ name, category: 'Produce' }),
    });
    assert.equal(response.status, 201);
  }

  const defaultList = await request('/api/products', { headers: { Authorization: `Bearer ${token}` } });
  const defaultBody = await defaultList.json() as { products: unknown[]; pagination?: unknown };
  assert.equal(defaultBody.products.length, 3);
  assert.equal(defaultBody.pagination, undefined);

  const page = await request('/api/products?limit=1&offset=1', { headers: { Authorization: `Bearer ${token}` } });
  const pageBody = await page.json() as { products: unknown[]; pagination: { limit: number; offset: number; total: number } };
  assert.equal(pageBody.products.length, 1);
  assert.deepEqual(pageBody.pagination, { limit: 1, offset: 1, total: 3 });

  const invalid = await request('/api/products?limit=201', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(invalid.status, 400);
  const report = await request('/api/reports?type=inventory&limit=1', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(report.status, 200);
  assert.deepEqual((await report.json() as { pagination: { limit: number; total: number } }).pagination, { limit: 1, offset: 0, total: 0 });
});

test('documented list filters and invalid query values behave consistently', async () => {
  const token = await register('filters@example.test', 'Filter Workspace');
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const productResponse = await request('/api/products', {
    method: 'POST', headers,
    body: JSON.stringify({ name: 'Filter Apple', category: 'Produce', sku: 'FILTER-APPLE', unit: 'kg' }),
  });
  const product = (await productResponse.json() as { product: { id: string } }).product;
  const supplierResponse = await request('/api/suppliers', {
    method: 'POST', headers,
    body: JSON.stringify({ name: 'Filter Farm', categoryTag: 'Produce', contactName: 'Sam Orchard' }),
  });
  const supplier = (await supplierResponse.json() as { supplier: { id: string } }).supplier;
  const batchResponse = await request('/api/batches', {
    method: 'POST', headers,
    body: JSON.stringify({ productId: product.id, supplierId: supplier.id, batchNumber: 'FILTER-LOT', quantity: 4, expiryDate: '2099-01-01' }),
  });
  const batch = (await batchResponse.json() as { batch: { id: string } }).batch;
  await request('/api/movements', {
    method: 'POST', headers,
    body: JSON.stringify({ batchId: batch.id, movementType: 'issue', quantity: 1, expectedVersion: 1, reason: 'Filter movement' }),
  });
  const recallResponse = await request('/api/recalls', {
    method: 'POST', headers,
    body: JSON.stringify({ reference: 'FILTER-RECALL', noticeDate: '2026-12-04', affectedBatchIds: [batch.id] }),
  });
  const recall = (await recallResponse.json() as { recall: { id: string } }).recall;
  const wastageResponse = await request('/api/wastage', {
    method: 'POST', headers,
    body: JSON.stringify({ batchId: batch.id, quantity: 1, reason: 'Damaged / Spoiled' }),
  });
  assert.equal(wastageResponse.status, 201);

  const filteredProducts = await request('/api/products?search=filter-apple&category=Produce&status=active&limit=1', { headers });
  const productPage = await filteredProducts.json() as { products: { id: string }[]; pagination: { total: number } };
  assert.equal(productPage.products[0]?.id, product.id);
  assert.equal(productPage.pagination.total, 1);
  const filteredSuppliers = await request('/api/suppliers?search=orchard&categoryTag=Produce&status=active&limit=1', { headers });
  const supplierPage = await filteredSuppliers.json() as { suppliers: { id: string }[]; pagination: { total: number } };
  assert.equal(supplierPage.suppliers[0]?.id, supplier.id);
  assert.equal(supplierPage.pagination.total, 1);
  const filteredBatches = await request(`/api/batches?productId=${product.id}&supplierId=${supplier.id}&status=active&search=filter&limit=1`, { headers });
  const batchPage = await filteredBatches.json() as { batches: { id: string }[]; pagination: { total: number } };
  assert.equal(batchPage.batches[0]?.id, batch.id);
  assert.equal(batchPage.pagination.total, 1);
  const filteredExpiry = await request('/api/expiry?status=safe&productId=' + product.id + '&category=Produce&sort=expiry_asc&limit=1', { headers });
  const expiryPage = await filteredExpiry.json() as { batches: { id: string }[]; pagination: { total: number } };
  assert.equal(expiryPage.batches[0]?.id, batch.id);
  assert.equal(expiryPage.pagination.total, 1);
  const filteredMovements = await request(`/api/movements?batchId=${batch.id}&movementType=issue&search=filter&limit=1`, { headers });
  const movementPage = await filteredMovements.json() as { movements: { batchId: string }[]; pagination: { total: number } };
  assert.equal(movementPage.movements[0]?.batchId, batch.id);
  assert.equal(movementPage.pagination.total, 1);
  const activeRecalls = await request('/api/recalls?status=active&limit=1', { headers });
  const recallBody = await activeRecalls.json() as { recalls: { id: string }[]; pagination: { total: number } };
  assert.equal(recallBody.recalls[0]?.id, recall.id);
  assert.equal(recallBody.pagination.total, 1);
  const filteredWastage = await request('/api/wastage?reason=Damaged%20%2F%20Spoiled&productId=' + product.id + '&from=2000-01-01&to=2100-01-01&limit=1', { headers });
  const wastagePage = await filteredWastage.json() as { wastage: { batchId: string }[]; pagination: { total: number }; totals: { quantity: number } };
  assert.equal(wastagePage.wastage[0]?.batchId, batch.id);
  assert.equal(wastagePage.pagination.total, 1);
  assert.equal(wastagePage.totals.quantity, 1);
  const wastageReportResponse = await request('/api/reports?type=wastage&from=2000-01-01&to=2100-01-01&limit=1', { headers });
  const wastageReport = await wastageReportResponse.json() as { pagination: { total: number }; totals: { records: number; quantity: number } };
  assert.equal(wastageReportResponse.status, 200);
  assert.equal(wastageReport.pagination.total, 1);
  assert.equal(wastageReport.totals.records, 1);
  assert.equal(wastageReport.totals.quantity, 1);
  const movementReport = await request('/api/reports?type=movements&from=2000-01-01&to=2100-01-01&limit=1', { headers });
  const movementReportBody = await movementReport.json() as { pagination: { total: number }; totals: { records: number } };
  assert.equal(movementReport.status, 200);
  assert.ok(movementReportBody.pagination.total >= 2);
  assert.equal(movementReportBody.totals.records, movementReportBody.pagination.total);
  const recallReport = await request('/api/reports?type=recalls&status=active&from=2000-01-01&to=2100-01-01&limit=1', { headers });
  const recallReportBody = await recallReport.json() as { pagination: { total: number }; totals: { records: number } };
  assert.equal(recallReportBody.pagination.total, 1);
  assert.equal(recallReportBody.totals.records, 1);
  const inventoryReport = await request('/api/reports?type=inventory&category=Produce&status=active&limit=1', { headers });
  const inventoryReportBody = await inventoryReport.json() as { pagination: { total: number }; totals: { batches: number; units: number; eligible: number } };
  assert.equal(inventoryReportBody.pagination.total, 1);
  assert.equal(inventoryReportBody.totals.batches, 1);
  assert.equal(inventoryReportBody.totals.units, 2);
  assert.equal(inventoryReportBody.totals.eligible, 0);
  const expiryReport = await request('/api/reports?type=expiry&category=Produce&status=safe&from=2000-01-01&to=2100-01-01&limit=1', { headers });
  const expiryReportBody = await expiryReport.json() as { pagination: { total: number }; totals: { batches: number; units: number; eligible: number } };
  assert.equal(expiryReportBody.pagination.total, 1);
  assert.equal(expiryReportBody.totals.units, 2);
  assert.equal(expiryReportBody.totals.eligible, 0);
  const filteredAudit = await request('/api/audit-events?action=RECALL_CREATED&entity=FILTER-LOT&from=2000-01-01&to=2100-01-01&limit=1', { headers });
  assert.equal(filteredAudit.status, 200);
  const auditPage = await filteredAudit.json() as { auditEvents: { action: string }[]; pagination: { total: number } };
  const auditEvents = auditPage.auditEvents;
  assert.equal(auditEvents[0]?.action, 'RECALL_CREATED');
  assert.equal(auditPage.pagination.total, 1);
  const notifications = await request('/api/notifications?limit=1', { headers });
  const notificationBody = await notifications.json() as { notifications: { id: string; isRead: boolean }[]; unreadCount: number; pagination: { total: number } };
  assert.equal(notificationBody.notifications.length, 1);
  assert.ok(notificationBody.unreadCount >= 1);
  assert.ok(notificationBody.pagination.total >= 1);
  const readAll = await request('/api/notifications/read-all', { method: 'POST', headers });
  assert.equal(readAll.status, 200);
  assert.equal((await (await request('/api/notifications', { headers })).json() as { unreadCount: number }).unreadCount, 0);

  const invalidFilters = await Promise.all([
    request('/api/products?status=deleted', { headers }),
    request('/api/batches?expiryStatus=never', { headers }),
    request('/api/expiry?sort=random', { headers }),
    request('/api/movements?movementType=transfer', { headers }),
    request('/api/recalls?status=pending', { headers }),
    request('/api/wastage?from=2026-02-30', { headers }),
    request('/api/audit-events?from=2027-01-01&to=2026-01-01', { headers }),
    request('/api/reports?type=inventory&status=unknown', { headers }),
    request('/api/products?limit=', { headers }),
    request('/api/products?offset=', { headers }),
  ]);
  assert.deepEqual(invalidFilters.map((response) => response.status), Array(10).fill(400));
});

test.after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  fs.rmSync(tempDirectory, { recursive: true, force: true });
});

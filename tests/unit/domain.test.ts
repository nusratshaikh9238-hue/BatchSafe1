import assert from 'node:assert/strict';
import test from 'node:test';
import { computeExpiryStatus, getBusinessDate, isValidIsoDate } from '../../backend/utils/date.ts';
import { hashPassword, verifyPassword } from '../../backend/services/auth.service.ts';
import { parseCreateBatchBody } from '../../backend/validators/inventory.validator.ts';
import { ValidationError } from '../../backend/utils/errors.ts';
import { enrichWorkspaceBatches } from '../../backend/services/expiry.service.ts';

test('business date respects the workspace timezone at UTC midnight boundaries', () => {
  const instant = new Date('2026-12-03T20:00:00.000Z');
  assert.equal(getBusinessDate('Asia/Kolkata (IST)', instant), '2026-12-04');
  assert.equal(getBusinessDate('UTC', instant), '2026-12-03');
});

test('date-only expiry classification handles all boundaries and malformed dates', () => {
  const today = '2026-12-04';
  assert.deepEqual(computeExpiryStatus('2026-12-03', 30, today), {
    expiryStatus: 'expired', daysRemaining: -1,
  });
  assert.deepEqual(computeExpiryStatus(today, 30, today), {
    expiryStatus: 'expires_today', daysRemaining: 0,
  });
  assert.deepEqual(computeExpiryStatus('2026-12-11', 30, today), {
    expiryStatus: 'expiring_soon', daysRemaining: 7,
  });
  assert.deepEqual(computeExpiryStatus('2027-01-04', 30, today), {
    expiryStatus: 'safe', daysRemaining: 31,
  });
  assert.deepEqual(computeExpiryStatus('2026-02-30', 30, today), {
    expiryStatus: 'incomplete_data', daysRemaining: null,
  });
  assert.equal(isValidIsoDate('2024-02-29'), true);
  assert.equal(isValidIsoDate('2025-02-29'), false);
});

test('batch validation rejects manufacturing dates after expiry', () => {
  assert.throws(
    () => parseCreateBatchBody({
      productId: 'prod_1', batchNumber: 'lot-1', quantity: 3,
      expiryDate: '2026-12-04', mfgDate: '2026-12-05',
    }),
    (error: unknown) => error instanceof ValidationError && error.code === 'VALIDATION_ERROR',
  );
});

test('password hashes verify only the original password', () => {
  const { salt, hash } = hashPassword('correct horse battery staple');
  assert.equal(verifyPassword('correct horse battery staple', salt, hash), true);
  assert.equal(verifyPassword('incorrect password', salt, hash), false);
});

test('FEFO ranks only issue-eligible lots and prioritizes the nearest valid expiry', () => {
  const workspace = {
    id: 'ws_a', name: 'A', location: 'India', timezone: 'UTC',
    expiryAlertWindowDays: 30, status: 'active' as const, createdAt: '',
  };
  const product = {
    id: 'p_a', workspaceId: 'ws_a', name: 'Rice', sku: 'RICE', category: 'Grocery',
    unit: 'bag', status: 'active' as const, createdAt: '',
  };
  const makeBatch = (id: string, expiryDate?: string, overrides: Record<string, unknown> = {}) => ({
    id, workspaceId: 'ws_a', productId: 'p_a', batchNumber: id, quantity: 5,
    initialQuantity: 5, unit: 'bag', receivedDate: '2026-12-01', expiryDate,
    recallIds: [], quarantined: false, status: 'active' as const, version: 1, createdAt: '',
    ...overrides,
  });
  const batches = [
    makeBatch('later', '2026-12-20'),
    makeBatch('soon', '2026-12-08'),
    makeBatch('zero', '2026-12-05', { quantity: 0 }),
    makeBatch('recalled', '2026-12-05', { recallIds: ['r_a'], quarantined: true }),
    makeBatch('expired', '2026-12-03'),
    makeBatch('missing'),
  ];
  const recalls = [{
    id: 'r_a', workspaceId: 'ws_a', reference: 'R-1', noticeDate: '2026-12-01',
    description: 'Recall', affectedBatchIds: ['recalled'], status: 'Active' as const,
    createdById: 'u_a', createdByName: 'User', createdAt: '',
  }];

  const enriched = enrichWorkspaceBatches(workspace, batches, [product], [], recalls, '2026-12-04');
  const eligible = enriched.filter((batch) => batch.eligibleForFefo).sort((a, b) => (a.fefoRank ?? 999) - (b.fefoRank ?? 999));
  assert.deepEqual(eligible.map((batch) => batch.id), ['soon', 'later']);
  assert.deepEqual(enriched.filter((batch) => !batch.eligibleForFefo).map((batch) => batch.id), ['zero', 'recalled', 'expired', 'missing']);
});

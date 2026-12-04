import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { JsonDataStore } from '../../backend/repositories/json/jsonDataStore.ts';

test('JSON DataStore transaction rolls back every write when the operation fails', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'batchsafe-transaction-'));
  const store = new JsonDataStore(path.join(directory, 'db.json'));
  await store.ping();
  const workspace = {
    id: 'ws_txn_test', name: 'Transaction test', location: 'Test', timezone: 'UTC',
    expiryAlertWindowDays: 30, status: 'active' as const, createdAt: new Date().toISOString(),
  };

  await assert.rejects(store.transaction(async (transactionStore) => {
    await transactionStore.workspaces.insert(workspace);
    throw new Error('simulated audit persistence failure');
  }), /simulated audit persistence failure/);

  assert.equal(await store.workspaces.findById(workspace.id), null);
  await store.close();
  fs.rmSync(directory, { recursive: true, force: true });
});

test('JSON DataStore refuses to overwrite a corrupt database file', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'batchsafe-corrupt-db-'));
  const file = path.join(directory, 'db.json');
  fs.writeFileSync(file, '{broken', 'utf8');
  const store = new JsonDataStore(file);

  await assert.rejects(store.ping(), /refusing to replace it/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{broken');
  fs.rmSync(directory, { recursive: true, force: true });
});

test('JSON DataStore does not expose uncommitted transaction writes to reads', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'batchsafe-isolation-'));
  const store = new JsonDataStore(path.join(directory, 'db.json'));
  await store.ping();
  const workspace = {
    id: 'ws_isolation_test', name: 'Isolation test', location: 'Test', timezone: 'UTC',
    expiryAlertWindowDays: 30, status: 'active' as const, createdAt: new Date().toISOString(),
  };
  let markStarted!: () => void;
  let finishTransaction!: () => void;
  const started = new Promise<void>((resolve) => { markStarted = resolve; });
  const gate = new Promise<void>((resolve) => { finishTransaction = resolve; });
  const transaction = store.transaction(async (transactionStore) => {
    await transactionStore.workspaces.insert(workspace);
    markStarted();
    await gate;
  });

  await started;
  assert.equal(await store.workspaces.findById(workspace.id), null);
  finishTransaction();
  await transaction;
  assert.equal((await store.workspaces.findById(workspace.id))?.name, workspace.name);
  await store.close();
  fs.rmSync(directory, { recursive: true, force: true });
});

test('JSON rate limits enforce fixed windows, caps, and independent keys', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'batchsafe-rate-limit-'));
  const store = new JsonDataStore(path.join(directory, 'db.json'));
  const first = await store.rateLimits.consume('auth:client-a', 1_000, 2, 10_000);
  const second = await store.rateLimits.consume('auth:client-a', 1_000, 2, 10_100);
  const blocked = await store.rateLimits.consume('auth:client-a', 1_000, 2, 10_200);
  const separateClient = await store.rateLimits.consume('auth:client-b', 1_000, 2, 10_200);
  const afterReset = await store.rateLimits.consume('auth:client-a', 1_000, 2, 11_000);

  assert.equal(first.allowed, true);
  assert.equal(second.allowed, true);
  assert.equal(blocked.allowed, false);
  assert.equal(separateClient.allowed, true);
  assert.equal(afterReset.allowed, true);
  assert.equal(first.resetAt, 11_000);
  await store.close();
  fs.rmSync(directory, { recursive: true, force: true });
});

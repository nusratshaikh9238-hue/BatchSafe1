import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import test from 'node:test';

const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'batchsafe-rate-api-'));
process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'rate-limit-integration-secret';
process.env.BATCHSAFE_DB_FILE = path.join(tempDirectory, 'batchsafe.json');
process.env.EXPIRY_WORKER_INTERVAL_MS = '0';
process.env.RATE_LIMIT_AUTH_MAX = '1';
process.env.RATE_LIMIT_WRITE_MAX = '2';
process.env.TRUST_PROXY_HOPS = '1';

const { createApp } = await import('../../server.ts');
const { closeDatabase } = await import('../../backend/config/database.ts');
const app = await createApp();
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

function request(pathname: string, forwardedFor: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('X-Forwarded-For', forwardedFor);
  return fetch(`${baseUrl}${pathname}`, { ...init, headers });
}

test('HTTP auth and write limiters enforce configured per-IP limits', async () => {
  const registerBody = (email: string) => JSON.stringify({
    businessName: 'Limited Workspace', adminName: 'Limited Admin', email,
    password: 'limited-password-2026', expiryAlertWindowDays: 30,
  });
  const firstRegister = await request('/api/auth/register', '198.51.100.10', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: registerBody('first-limit@example.test'),
  });
  assert.equal(firstRegister.status, 201);
  const token = (await firstRegister.json() as { token: string }).token;
  const throttledRegister = await request('/api/auth/register', '198.51.100.10', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: registerBody('second-limit@example.test'),
  });
  assert.equal(throttledRegister.status, 429);
  assert.equal((await throttledRegister.json() as { code: string }).code, 'RATE_LIMITED');

  let writeNumber = 0;
  const write = () => request('/api/products', '198.51.100.11', {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: `Rate Limited Product ${++writeNumber}`, category: 'Test' }),
  });
  assert.equal((await write()).status, 201);
  assert.equal((await write()).status, 201);
  const throttledWrite = await write();
  assert.equal(throttledWrite.status, 429);
  assert.equal((await throttledWrite.json() as { code: string }).code, 'RATE_LIMITED');
});

test.after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await closeDatabase();
  fs.rmSync(tempDirectory, { recursive: true, force: true });
});

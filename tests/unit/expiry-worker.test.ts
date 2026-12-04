import assert from 'node:assert/strict';
import test from 'node:test';
import { startExpiryWorker } from '../../backend/jobs/expiryWorker.ts';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('expiry worker avoids overlapping scans and stops cleanly', async () => {
  let activeScans = 0;
  let maximumOverlap = 0;
  let completedScans = 0;
  const worker = startExpiryWorker(async () => {
    activeScans += 1;
    maximumOverlap = Math.max(maximumOverlap, activeScans);
    await delay(18);
    activeScans -= 1;
    completedScans += 1;
  }, 4);

  await delay(65);
  await worker.stop();
  assert.ok(completedScans >= 2);
  assert.equal(maximumOverlap, 1);
  const countAtStop = completedScans;
  await delay(30);
  assert.equal(completedScans, countAtStop);
});

test('expiry worker stays disabled for zero or negative intervals', async () => {
  let scans = 0;
  const worker = startExpiryWorker(() => { scans += 1; }, 0);
  await delay(12);
  await worker.stop();
  assert.equal(scans, 0);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Trilateration } from '../src/core/trilateration.ts';

test('trilateration with insufficient samples reports insufficient', () => {
  const t = new Trilateration();
  t.add(0, 0, 5, 0.5, 1000);
  t.add(1, 0, 4.5, 0.5, 1200);
  const out = t.estimate(0, 0, 1300);
  assert.equal(out.status, 'insufficient');
  assert.equal(out.n, 2);
  assert.equal(out.distance, NaN);
});

test('trilateration converges on a synthetic device position', () => {
  const t = new Trilateration();
  const device = { x: 3.2, z: -1.7 };           // north = -Z
  const phoneX = [0, 0.8, 2.1, 3.4, 4.6];
  const now = 1000;
  for (let i = 0; i < phoneX.length; i++) {
    const d = Math.hypot(phoneX[i] - device.x, 0 - device.z);
    // small RSSI-ish noise
    const noisy = d + Math.sin(i * 3.1) * 0.12;
    t.add(phoneX[i], 0, noisy, 0.35, now + i * 1000);
  }
  const out = t.estimate(phoneX[phoneX.length - 1], 0, now + 5000);
  assert.equal(out.status, 'ok');
  assert.ok(out.n >= 4);
  const err = Math.hypot(out.x - device.x, out.z - device.z);
  assert.ok(err < 0.8, `expected position within 0.8m, got err ${err.toFixed(3)} (x=${out.x.toFixed(2)}, z=${out.z.toFixed(2)})`);
  assert.ok(out.confidence > 0.3, `expected confidence > 0.3, got ${out.confidence}`);
});

test('trilateration: stale samples are dropped by time window', () => {
  const t = new Trilateration();
  const device = { x: 2, z: -2 };
  // samples created 61–65s ago (should be dropped)
  for (let i = 0; i < 5; i++) {
    const d = Math.hypot(i * 0.9 - device.x, 0 - device.z);
    t.add(i * 0.9, 0, d, 0.3, 1_000 + i * 1000);
  }
  assert.ok(t.count >= 3);
  const out = t.estimate(0, 0, 70_000);
  assert.equal(t.count, 0);
  assert.equal(out.status, 'insufficient');
});

test('trilateration: singular geometry does not crash', () => {
  const t = new Trilateration();
  // all samples nearly along one line with distance == distance along it
  for (let i = 0; i < 6; i++) {
    t.add(i * 0.5, 0, i * 0.5, 0.2, 1000 + i * 100);
  }
  const out = t.estimate(2.5, 0, 2000);
  // either failed or ok — must not throw
  assert.ok(['failed', 'ok', 'insufficient'].includes(out.status));
});

test('trilateration: multi-init converges for a device on the SOUTH side', () => {
  // Regression: the old single-init assumed the device sits NORTH of the phone
  // centroid and could converge to the wrong hemisphere. Device is south (+Z).
  const t = new Trilateration();
  const device = { x: 2.0, z: 2.1 };
  const phones = [[0, 0], [0.8, 0.5], [1.6, 0.9], [2.3, 0.3], [2.9, 1.8]];
  for (let i = 0; i < phones.length; i++) {
    const d = Math.hypot(phones[i][0] - device.x, phones[i][1] - device.z);
    const noisy = d + Math.sin(i * 2.3) * 0.1;
    t.add(phones[i][0], phones[i][1], noisy, 0.3, 1000 + i * 1000);
  }
  const out = t.estimate(phones[phones.length - 1][0], phones[phones.length - 1][1], 5000);
  assert.equal(out.status, 'ok');
  assert.ok(out.n >= 4);
  const err = Math.hypot(out.x - device.x, out.z - device.z);
  assert.ok(err < 0.8, `position error too high: ${err.toFixed(3)} (x=${out.x.toFixed(2)}, z=${out.z.toFixed(2)})`);
});

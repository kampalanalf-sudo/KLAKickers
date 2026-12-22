import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  distanceFromRss,
  distanceSigmaFromRssStd,
  median,
  stdDev,
  RssEstimator,
  TX_POWER_DEFAULT_DBM,
  DEFAULT_PATH_LOSS_EXPONENT,
} from '../src/core/signal.ts';

test('distanceFromRss: the free-space-ish BLE path-loss model', () => {
  // txPower 0 dBm, rssi -60, n=3 → d = 10^(60/30) = 100m
  const d = distanceFromRss(-60, 0, 3);
  assert.ok(Math.abs(d - 100) < 0.001, `expected 100m, got ${d}`);
  // txPower -6 dBm, rssi -66 → (-6 - -66) = 60 → 100m (same loss)
  const d2 = distanceFromRss(-66, -6, 3);
  assert.ok(Math.abs(d2 - 100) < 0.001, `expected 100m, got ${d2}`);
  // txPower reported -8 dBm, rssi -48 → (-8 - -48) = 40 → 10^(40/30) ≈ 21.5m
  const d3 = distanceFromRss(-48, -8, 3);
  assert.ok(Math.abs(d3 - 10 ** (40 / 30)) < 0.01, `expected ~${10 ** (40 / 30)}m, got ${d3}`);
});

test('distanceFromRss clamps to sensible range and handles null', () => {
  assert.equal(distanceFromRss(null, 0), null);
  const far = distanceFromRss(-95, 0, 3);
  assert.ok(far === 200, `expected clamp 200m, got ${far}`);
  const near = distanceFromRss(20, 0, 3);
  assert.ok(near === 0.25, `expected clamp 0.25m, got ${near}`);
});

test('distanceSigmaFromRssStd scales with RSSI noise', () => {
  const d = distanceFromRss(-60, 0, 3);
  const s = distanceSigmaFromRssStd(d, 5, 3);
  assert.ok(s > 5, `expected sigma > 5m, got ${s}`);
  assert.equal(distanceSigmaFromRssStd(d, 0), 0);
});

test('median handles empty/odd/even', () => {
  assert.equal(median([]), null);
  assert.equal(median([3]), 3);
  assert.equal(median([4, 2, 1]), 2);
  assert.equal(median([4, 2]), 3);
  assert.equal(median([1, 2, 3, 4]), 2.5);
});

test('stdDev', () => {
  assert.equal(stdDev([]), null);
  assert.equal(stdDev([1]), null);
  assert.ok(Math.abs(stdDev([1, 2, 3]) - Math.sqrt(2 / 3)) < 1e-9);
});

test('RssEstimator: smooths and reports confidence/uncertainty', () => {
  const est = new RssEstimator(48);
  for (let i = 0; i < 20; i++) {
    // realistic-ish RSSI jitter around -60 with consistent tx power
    est.add(-60 + Math.sin(i * 1.7) * 2.5, 0, Date.now());
  }
  const out = est.estimate();
  assert.ok(out.distance !== null && out.distance > 10 && out.distance < 200);
  assert.ok(out.sigma > 0 && out.sigma < out.distance, `sigma sane: ${out.sigma}`);
  assert.ok(out.confidence > 0.3, `confidence sane: ${out.confidence}`);
  assert.equal(out.samples, 20);
});

test('RssEstimator: empty window → null distance, zero confidence', () => {
  const est = new RssEstimator();
  const out = est.estimate();
  assert.equal(out.distance, null);
  assert.equal(out.confidence, 0);
  assert.equal(out.txAssumed, true);
});

test('RssEstimator: no reported txPower → labelled assumed, uses default', () => {
  const est = new RssEstimator();
  est.add(-72, null, Date.now());
  const out = est.estimate();
  assert.equal(out.txAssumed, true);
  assert.ok(out.distance !== null);
  const expected = distanceFromRss(-72, TX_POWER_DEFAULT_DBM, DEFAULT_PATH_LOSS_EXPONENT);
  assert.ok(Math.abs((out.distance ?? 0) - expected) < 0.001);
});

test('RssEstimator: reported txPower is preferred over default', () => {
  const est = new RssEstimator();
  est.add(-72, -8, Date.now());
  const out = est.estimate();
  assert.equal(out.txAssumed, false);
  const expected = distanceFromRss(-72, -8, DEFAULT_PATH_LOSS_EXPONENT);
  assert.ok(Math.abs((out.distance ?? 0) - expected) < 0.001);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  getSyncConfig,
  buildSyncPayload,
  makeSessionId,
  sendSyncResult,
  SYNC_ROUTE,
} from '../src/cloud/sync.ts';

const valid = {
  installId: 'inst-a1b2c3d4e5f6',
  sessionId: 'lx7qk2-ab12cd',
  durationSec: 125,
  discovered: 5,
  captured: 2,
  score: 250,
  classifications: { spiro: 1, watch: 2 },
  appVersion: '1.0.0',
  source: 'web',
};

test('getSyncConfig is null when nothing is configured (off by default)', () => {
  assert.equal(getSyncConfig(() => undefined), null);
  assert.equal(getSyncConfig(() => null), null);
  assert.equal(getSyncConfig(() => ({})), null);
});

test('getSyncConfig requires explicit syncEnabled: true', () => {
  assert.equal(getSyncConfig(() => ({ apiUrl: 'https://sync.example.org' })), null);
  assert.equal(getSyncConfig(() => ({ apiUrl: 'https://sync.example.org', syncEnabled: false })), null);
  assert.equal(getSyncConfig(() => ({ apiUrl: 'https://sync.example.org', syncEnabled: true, installId: 'inst-test-install-123' })) !== null, true);
});

test('getSyncConfig rejects non-HTTPS endpoints', () => {
  assert.equal(getSyncConfig(() => ({ apiUrl: 'http://sync.example.org', syncEnabled: true, installId: 'inst-test-install-123' })), null);
});

test('buildSyncPayload validates mandatory installId and shapes the record', () => {
  const p = buildSyncPayload(valid);
  assert.equal(p.installId, 'inst-a1b2c3d4e5f6');
  assert.equal(p.sessionId, 'lx7qk2-ab12cd');
  assert.equal(p.source, 'web');
  // extras never leave the client
  const withExtra = buildSyncPayload({ ...valid, deviceName: 'Secret', gps: { lat: 1 }, timing: 'now' });
  assert.deepEqual(withExtra.deviceName, undefined);
  assert.deepEqual(withExtra.gps, undefined);
  assert.deepEqual(withExtra.timing, undefined);
  assert.deepEqual(Object.keys(withExtra).sort(), [
    'appVersion', 'captured', 'classifications', 'discovered', 'durationSec',
    'installId', 'score', 'sessionId', 'source',
  ].sort());
});

test('buildSyncPayload rejects bad installId and unknown classifications are dropped', () => {
  assert.equal(buildSyncPayload({ ...valid, installId: 'x' }), null);
  const p = buildSyncPayload({ ...valid, classifications: { unknownKind: 1, spiro: 2, watch: 1 } });
  assert.deepEqual(p.classifications, { spiro: 2, watch: 1 });
});

test('buildSyncPayload clamps numeric ranges to a sane envelope', () => {
  const p = buildSyncPayload({ ...valid, durationSec: 0, durationSec2: 1, score: 99999999, discovered: 99999 });
  assert.equal(p.durationSec, 1);                 // floored to the declared minimum
  assert.equal(p.score, 1_000_000);               // capped
  assert.equal(p.discovered, 1000);               // capped
});

test('sessionId generation is unique and sortable-ish', () => {
  assert.notEqual(makeSessionId(1), makeSessionId(2));
  const id = makeSessionId(1_800_000_000_000);
  assert.equal(/^[A-Za-z0-9_-]{8,128}$/.test(id), true);
});

test('sendSyncResult posts the payload, returns true on 2xx and never throws', async () => {
  const calls = [];
  const okFetch = async (url, opts) => { calls.push({ url, opts }); return { ok: true }; };
  const ok = await sendSyncResult('https://sync.example.org/sync/result', buildSyncPayload(valid), okFetch);
  assert.equal(ok, true);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/sync\/result$/);
  assert.equal(calls[0].opts.method, 'POST');
  assert.equal(JSON.parse(calls[0].opts.body).sessionId, 'lx7qk2-ab12cd');

  const noFetch = async () => { throw new Error('network down'); };
  const fail = await sendSyncResult('https://sync.example.org/sync/result', buildSyncPayload(valid), noFetch);
  assert.equal(fail, false);

  const partialFetch = async () => ({ ok: false });
  const rejected = await sendSyncResult('https://sync.example.org/sync/result', buildSyncPayload(valid), partialFetch);
  assert.equal(rejected, false);
});

test('SYNC_ROUTE matches the server-side route', () => {
  assert.equal(SYNC_ROUTE, '/sync/result');
});

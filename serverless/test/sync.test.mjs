import { test } from 'node:test';
import assert from 'node:assert/strict';

import { validatePayload } from '../src/validation.mjs';
import { createHandler, ROUTE, TTL_SECONDS } from '../src/handler.mjs';

const validPayload = {
  installId: 'inst-a1b2c3d4e5f6',
  sessionId: 'lx7qk2-ab12cd',
  durationSec: 125,
  discovered: 5,
  captured: 2,
  score: 250,
  classifications: { spiro: 1, watch: 2, generic: 1 },
  appVersion: '1.0.0',
  source: 'web',
};

function memoryDocClient(store) {
  return {
    async putItem({ TableName, Item }) {
      store.push({ TableName, Item });
    },
  };
}

test('validation accepts a well-formed session payload', () => {
  const v = validatePayload(validPayload);
  assert.equal(v.ok, true);
  assert.deepEqual(v.payload, validPayload);
});

test('validation rejects malformed or missing mandatory fields', () => {
  assert.equal(validatePayload(null).ok, false);
  assert.equal(validatePayload('nope').ok, false);
  assert.equal(validatePayload({}).ok, false);
  // missing / wrong-type installId or sessionId
  assert.equal(validatePayload({ ...validPayload, installId: 'x' }).ok, false);
  assert.equal(validatePayload({ ...validPayload, sessionId: 'x' }).ok, false);
  // out-of-range numerics
  assert.equal(validatePayload({ ...validPayload, durationSec: 0 }).ok, false);
  assert.equal(validatePayload({ ...validPayload, durationSec: 90000 }).ok, false);
  assert.equal(validatePayload({ ...validPayload, score: -1 }).ok, false);
  assert.equal(validatePayload({ ...validPayload, captured: 1.5 }).ok, false);
});

test('validation drops unknown classification kinds and extras', () => {
  const v = validatePayload({
    ...validPayload,
    classifications: { spiro: 1, notAKind: 3, watch: 2 },
    deviceName: 'Secret',
    gps: { lat: 1, lng: 2 },
  });
  assert.equal(v.ok, false); // unknown kind flags an error
  const v2 = validatePayload({ ...validPayload, gps: { lat: 1, lng: 2 }, heartbeats: 99 });
  assert.equal(v2.ok, true);
  assert.equal(v2.payload.gps, undefined);          // extras stripped
  assert.equal(v2.payload.heartbeats, undefined);
  assert.deepEqual(Object.keys(v2.payload).sort(), [
    'appVersion', 'captured', 'classifications', 'discovered', 'durationSec',
    'installId', 'score', 'sessionId', 'source',
  ].sort());
});

test('handler rejects wrong methods and paths with 405/404', async () => {
  const handler = createHandler({ docClient: memoryDocClient([]), tableName: 'klakickers-sessions' });
  const wrongMethod = await handler({ httpMethod: 'GET', rawPath: ROUTE });
  assert.equal(wrongMethod.statusCode, 405);
  const wrongPath = await handler({ httpMethod: 'POST', rawPath: '/sync/other', body: '{}' });
  assert.equal(wrongPath.statusCode, 404);
});

test('handler returns 400 on invalid JSON and on invalid payload, without writing', async () => {
  const store = [];
  const handler = createHandler({ docClient: memoryDocClient(store), tableName: 't' });
  const badJson = await handler({ httpMethod: 'POST', rawPath: ROUTE, body: '{nope' });
  assert.equal(badJson.statusCode, 400);
  const badPayload = await handler({ httpMethod: 'POST', rawPath: ROUTE, body: JSON.stringify({ installId: 'x' }) });
  assert.equal(badPayload.statusCode, 400);
  assert.equal(store.length, 0);
});

test('handler writes the redacted item with TTL and returns 202', async () => {
  const store = [];
  const handler = createHandler({ docClient: memoryDocClient(store), tableName: 't', now: () => 1_800_000_000_000 });
  const res = await handler({ httpMethod: 'POST', rawPath: ROUTE, body: JSON.stringify(validPayload) });
  assert.equal(res.statusCode, 202);
  assert.equal(store.length, 1);
  const item = store[0].Item;
  assert.equal(item.pk, 'session#inst-a1b2c3d4e5f6');
  assert.equal(item.sk, 'session#lx7qk2-ab12cd');
  assert.equal(item.installId, 'inst-a1b2c3d4e5f6');
  assert.equal(item.score, 250);
  assert.deepEqual(item.classifications, { spiro: 1, watch: 2, generic: 1 });
  assert.equal(item.startedAt, new Date(1_800_000_000_000).toISOString());
  assert.equal(item.ttl, Math.floor(1_800_000_000_000 / 1000) + TTL_SECONDS);
  assert.equal('deviceName' in item, false); // never persisted
});

test('handler returns 500 if the writer fails (no crash)', async () => {
  const handler = createHandler({
    docClient: { async putItem() { throw new Error('throttle 1'); } },
    tableName: 't',
  });
  const res = await handler({ httpMethod: 'POST', rawPath: ROUTE, body: JSON.stringify(validPayload) });
  assert.equal(res.statusCode, 500);
});

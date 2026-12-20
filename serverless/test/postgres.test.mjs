import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createPostgresWriter } from '../src/postgres-writer.mjs';

function makeClientStub() {
  const queries = [];
  const client = {
    connected: false,
    ended: false,
    async connect() { this.connected = true; },
    async query(sql, params) { queries.push({ sql, params }); },
    async end() { this.ended = true; },
    _queries: queries,
  };
  return client;
}

const item = {
  installId: 'inst-a1b2c3d4e5f6',
  sessionId: 'lx7qk2-ab12cd',
  durationSec: 125,
  discovered: 5,
  captured: 2,
  score: 250,
  classifications: { spiro: 1, watch: 2 },
  appVersion: '1.0.0',
  source: 'web',
  startedAt: '2027-01-15T08:00:00.000Z',
  ttl: 1_807_776_000,
};

test('writer inserts the redacted item (single call, cached token)', async () => {
  const stubs = [];
  let tokenCalls = 0;
  const writer = createPostgresWriter({
    tokenProvider: async () => { tokenCalls += 1; return 'SHORT-LIVED-TOKEN'; },
    clientFactory: ({ password }) => {
      assert.equal(password, 'SHORT-LIVED-TOKEN'); // token not cached wrongly
      const c = makeClientStub();
      stubs.push(c);
      return c;
    },
    table: 'klakickers_sessions',
  });

  await writer.putItem({ Item: item });
  await writer.putItem({ Item: item });

  assert.equal(tokenCalls, 1); // minted once per writer (Lambda invocation)
  assert.equal(stubs.length, 2);
  for (const c of stubs) {
    assert.equal(c.connected, true);
    assert.equal(c.ended, true);
    assert.equal(c._queries.length, 1);
    const [{ sql, params }] = c._queries;
    assert.match(sql, /INSERT INTO klakickers_sessions/);
    assert.match(sql, /ON CONFLICT \(install_id, session_id\)/);
    assert.equal(params.length, 11);
    assert.equal(params[0], item.installId);
    assert.equal(params[1], item.sessionId);
    assert.equal(params[2], item.durationSec);
    assert.equal(params[3], item.discovered);
    assert.equal(params[4], item.captured);
    assert.equal(params[5], item.score);
    assert.equal(JSON.parse(params[6]).spiro, 1); // classifications JSON-serialized
    assert.equal(params[7], item.appVersion);
    assert.equal(params[8], item.source);
    assert.equal(params[9], item.startedAt);
    assert.equal(params[10], item.ttl);
  }
});

test('writer still closes the connection when the query fails', async () => {
  const c = makeClientStub();
  c.query = async () => { throw new Error('database unavailable'); };
  const writer = createPostgresWriter({
    tokenProvider: async () => 'tok',
    clientFactory: () => c,
  });
  await assert.rejects(() => writer.putItem({ Item: item }), /database unavailable/);
  assert.equal(c.ended, true);
});

test('writer rejects an invalid table name', () => {
  assert.throws(
    () => createPostgresWriter({ tokenProvider: async () => 't', clientFactory: () => makeClientStub(), table: 'x; DROP TABLE users' }),
    /invalid table name/,
  );
});

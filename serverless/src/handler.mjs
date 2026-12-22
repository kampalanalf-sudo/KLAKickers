/**
 * POST /sync/result — validate and persist one session record.
 *
 * Pure logic, no AWS SDK imports. The Lambda entry (src/index.mjs) wires
 * this to DynamoDB; tests wire it to an in-memory stub. Behavior:
 *   - 405 anything not POST (the route is the only supported method)
 *   - 404 any path not ending in /sync/result
 *   - 400 on malformed JSON or invalid payload (the writer is not called)
 *   - 202 on success — the item is keyed by installId + sessionId so a
 *     duplicate POST overwrites the previous one (idempotent)
 *
 * PK:  `session#<installId>`  (sorts all sessions of one install together)
 * SK:  `session#<sessionId>`  (unique per session)
 */

import { validatePayload } from './validation.mjs';

export const ROUTE = '/sync/result';
export const TTL_SECONDS = 90 * 24 * 60 * 60; // 90-day retention
const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*', // kiosk/PWA use from any origin; no credentials
  'Access-Control-Allow-Methods': 'POST,OPTIONS',
  'Access-Control-Allow-Headers': 'content-type',
};

function json(statusCode, body) {
  return { statusCode, headers: CORS_HEADERS, body: JSON.stringify(body) };
}

export function createHandler({ docClient, tableName, now = () => Date.now(), ttlSeconds = TTL_SECONDS }) {
  return async (event) => {
    if (!event || typeof event !== 'object') return json(400, { ok: false, error: 'bad_request' });

    const method = String(event.httpMethod ?? event.requestContext?.http?.method ?? '').toUpperCase();
    if (method === 'OPTIONS') return json(204, {});
    if (method !== 'POST') return json(405, { ok: false, error: 'method_not_allowed' });

    const rawPath = String(event.rawPath ?? event.requestContext?.http?.path ?? event.path ?? '');
    if (!rawPath.endsWith(ROUTE)) return json(404, { ok: false, error: 'not_found' });

    let raw;
    try {
      raw = JSON.parse(event.body ?? '{}');
    } catch {
      return json(400, { ok: false, error: 'invalid_json' });
    }

    const v = validatePayload(raw);
    if (!v.ok) return json(400, { ok: false, error: 'invalid_payload', errors: v.errors });

    const nowMs = now();
    const startedAt = new Date(nowMs).toISOString();
    const item = {
      pk: `session#${v.payload.installId}`,
      sk: `session#${v.payload.sessionId}`,
      installId: v.payload.installId,
      sessionId: v.payload.sessionId,
      durationSec: v.payload.durationSec,
      discovered: v.payload.discovered,
      captured: v.payload.captured,
      score: v.payload.score,
      classifications: v.payload.classifications,
      appVersion: v.payload.appVersion,
      source: v.payload.source,
      startedAt,
      ttl: Math.floor(nowMs / 1000) + ttlSeconds,
    };

    try {
      await docClient.putItem({ TableName: tableName, Item: item });
    } catch (err) {
      return json(500, { ok: false, error: 'write_failed', detail: String(err?.message ?? err).slice(0, 200) });
    }

    return json(202, { ok: true, sessionId: v.payload.sessionId });
  };
}

/**
 * Strict payload validation for POST /sync/result.
 *
 * Deliberately dependency-free so the Lambda bundle stays tiny and the
 * logic is unit-testable without AWS credentials. Mirrors the client-side
 * validator in src/cloud/sync.ts — the client is untrusted, so the server
 * re-derives every field from scratch. Any extra caller fields are dropped.
 */

export const KNOWN_CLASSIFICATIONS = [
  'watch', 'earbuds', 'phone', 'tracker', 'keyfob',
  'camera', 'speaker', 'generic', 'spiro',
];

const MAX_DURATION_SEC = 24 * 3600;
const MAX_SCORE = 1_000_000;
const MAX_CAPTURED = 1000;
const MAX_DISCOVERED = 1000;
const MAX_CLASS_COUNT = 500;
const MAX_APP_VERSION = 32;

const SESSION_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const INSTALL_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Returns { ok: true, payload } | { ok: false, errors: string[] }. */
export function validatePayload(raw) {
  const errors = [];
  if (!isPlainObject(raw)) return { ok: false, errors: ['body must be a JSON object'] };

  const installId = typeof raw.installId === 'string' ? raw.installId.trim() : '';
  if (!INSTALL_ID_RE.test(installId)) errors.push('installId: required, 8-64 chars of [A-Za-z0-9_-]');

  const sessionId = typeof raw.sessionId === 'string' ? raw.sessionId.trim() : '';
  if (!SESSION_ID_RE.test(sessionId)) errors.push('sessionId: required, 8-128 chars of [A-Za-z0-9_-]');

  const durationSec = Number(raw.durationSec);
  if (!Number.isFinite(durationSec) || durationSec < 1 || durationSec > MAX_DURATION_SEC) {
    errors.push('durationSec: number from 1 to 86400');
  }

  const discovered = Number(raw.discovered);
  if (!Number.isInteger(discovered) || discovered < 0 || discovered > MAX_DISCOVERED) {
    errors.push('discovered: integer 0..1000');
  }
  const captured = Number(raw.captured);
  if (!Number.isInteger(captured) || captured < 0 || captured > MAX_CAPTURED) {
    errors.push('captured: integer 0..1000');
  }
  const score = Number(raw.score);
  if (!Number.isInteger(score) || score < 0 || score > MAX_SCORE) {
    errors.push('score: integer 0..1000000');
  }

  const rawClass = raw.classifications;
  const classifications = {};
  if (!isPlainObject(rawClass)) {
    errors.push('classifications: object of device-kind → count');
  } else {
    for (const [kind, count] of Object.entries(rawClass)) {
      if (!KNOWN_CLASSIFICATIONS.includes(kind)) { errors.push(`classifications.${kind}: unknown device kind`); continue; }
      if (!Number.isInteger(count) || count < 0 || count > MAX_CLASS_COUNT) { errors.push(`classifications.${kind}: integer 0..500`); continue; }
      if (count > 0) classifications[kind] = count;
    }
  }

  const appVersion = typeof raw.appVersion === 'string' && raw.appVersion.trim()
    ? raw.appVersion.trim().slice(0, MAX_APP_VERSION)
    : 'unknown';

  const source = ['web', 'android', 'ios', 'unknown'].includes(raw.source) ? raw.source : 'unknown';

  if (errors.length) return { ok: false, errors };

  return {
    ok: true,
    payload: {
      installId,
      sessionId,
      durationSec: Math.floor(durationSec),
      discovered: Math.floor(discovered),
      captured: Math.floor(captured),
      score: Math.floor(score),
      classifications,
      appVersion,
      source,
    },
  };
}

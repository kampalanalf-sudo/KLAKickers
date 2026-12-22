/**
 * Opt-in cloud sync of the session result (POST /sync/result).
 *
 * PRIVACY CONTRACT — this is a redaction-first module:
 *   - Nothing is sent unless the operator explicitly configures
 *     `window.KLA_CLOUD = { apiUrl: 'https://…', syncEnabled: true }`
 *     in `public/local.config.js` (gitignored, never committed).
 *   - The payload contains anonymous aggregate stats ONLY: session id,
 *     install id (a random per-install id), duration, score, captures,
 *     discovered count, classification counts (device-kind histogram),
 *     app version and app source.
 *   - No BLE device names, no positions, no coordinates, no contacts,
 *     no location data of any kind ever leaves the device.
 *   - The endpoint is treated as untrusted: the payload is redacted
 *     before send (every field is re-derived from a strict schema).
 *
 * Off by default: no config, no sync. Failures never block the UI.
 */

export interface SyncConfig {
  apiUrl: string;
  installId: string;
}

export const SYNC_ROUTE = '/sync/result';
export const APP_VERSION = '1.0.0';

export const KNOWN_CLASSIFICATIONS = [
  'watch', 'earbuds', 'phone', 'tracker', 'keyfob',
  'camera', 'speaker', 'generic', 'spiro',
] as const;
export type ClassificationKind = (typeof KNOWN_CLASSIFICATIONS)[number];

/** Known ranges (mirror the server-side validator). */
const MAX_DURATION_SEC = 24 * 3600;
const MAX_SCORE = 1_000_000;
const MAX_CAPTURED = 1000;
const MAX_DISCOVERED = 1000;
const MAX_CLASS_COUNT = 500;

const INSTALL_ID_KEY = 'kla-install-id';

interface RawConfig {
  apiUrl?: unknown;
  syncEnabled?: unknown;
  installId?: unknown;
}

/**
 * Read and validate the operator config from window (set in local.config.js).
 * Returns null when sync is not configured — this is the default state.
 */
export function getSyncConfig(
  getRaw: () => unknown = () => (typeof window !== 'undefined' ? (window as { KLA_CLOUD?: unknown }).KLA_CLOUD : undefined),
): SyncConfig | null {
  const raw = getRaw() as RawConfig | undefined;
  if (raw === null || typeof raw !== 'object') return null;
  // Explicit opt-in — the mere presence of a config does not start sync.
  if (raw.syncEnabled !== true) return null;

  const apiUrl = typeof raw.apiUrl === 'string' ? raw.apiUrl.trim() : '';
  if (!/^https:\/\//i.test(apiUrl)) return null; // HTTPS only — no insecure endpoints

  const installId = getOrCreateInstallId(raw.installId, () => {
    try { return typeof localStorage !== 'undefined' ? localStorage.getItem(INSTALL_ID_KEY) : null; }
    catch { return null; }
  }, (id) => {
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(INSTALL_ID_KEY, id); }
    catch { /* storage blocked — selection will fail safely */ }
  });
  if (!installId) return null;

  return { apiUrl: apiUrl.replace(/\/+$/, ''), installId };
}

function getOrCreateInstallId(
  explicit: unknown,
  read: () => string | null,
  write: (id: string) => void,
): string | null {
  // An explicit install id from the operator config is honoured when well-formed.
  if (typeof explicit === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(explicit.trim())) {
    return explicit.trim();
  }
  try {
    const existing = read();
    if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return existing;
    const created = 'inst-' + crypto.randomUUID().replace(/-/g, '').slice(0, 24);
    write(created);
    return created;
  } catch {
    return null; // private mode / storage blocked — no sync
  }
}

function isValidSessionId(s: unknown): s is string {
  return typeof s === 'string' && s.length >= 8 && s.length <= 128 && /^[A-Za-z0-9_-]+$/.test(s);
}

function clampInt(n: unknown, min: number, max: number): number {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.floor(n) : 0;
  return Math.max(min, Math.min(max, v));
}

export interface SyncPayload {
  installId: string;
  sessionId: string;
  durationSec: number;
  discovered: number;
  captured: number;
  score: number;
  classifications: Record<string, number>;
  appVersion: string;
  source: 'web' | 'android' | 'ios' | 'unknown';
}

/**
 * Build the redacted payload. Returns null when mandatory fields are not
 * valid (caller simply does not sync). Only the validated keys leave this
 * function — extra caller fields never reach the wire.
 */
export function buildSyncPayload(input: {
  installId: string;
  sessionId?: string;
  durationSec: number;
  discovered: number;
  captured: number;
  score: number;
  classifications: Record<string, number>;
  appVersion?: string;
  source?: string;
}): SyncPayload | null {
  if (!input || typeof input !== 'object') return null;
  if (typeof input.installId !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(input.installId)) return null;

  const sessionId = input.sessionId ?? makeSessionId();
  if (!isValidSessionId(sessionId)) return null;

  const durationSec = clampInt(input.durationSec, 1, MAX_DURATION_SEC);
  const discovered = clampInt(input.discovered, 0, MAX_DISCOVERED);
  const captured = clampInt(input.captured, 0, MAX_CAPTURED);
  const score = clampInt(input.score, 0, MAX_SCORE);

  // Keep only known classifications, drop unknown kinds entirely.
  const classifications: Record<string, number> = {};
  for (const [k, v] of Object.entries(input.classifications ?? {})) {
    if (!KNOWN_CLASSIFICATIONS.includes(k as ClassificationKind)) continue;
    const n = clampInt(v, 0, MAX_CLASS_COUNT);
    if (n > 0) classifications[k] = n;
  }

  const appVersion = typeof input.appVersion === 'string' && input.appVersion.trim().length > 0
    ? input.appVersion.trim().slice(0, 32)
    : 'unknown';
  const source = input.source === 'android' || input.source === 'ios' || input.source === 'web' ? input.source : 'unknown';

  return { installId: input.installId, sessionId, durationSec, discovered, captured, score, classifications, appVersion, source };
}

/** Random-ish, non-sequential session id. Not secrecy — just sortable entropy. */
export function makeSessionId(now = Date.now()): string {
  return `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Best-effort POST. Returns true iff the server accepted the payload.
 * Never throws — a failed sync must never disturb the game.
 */
export async function sendSyncResult(
  url: string,
  payload: SyncPayload,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 8000);
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: ac.signal,
      });
      return res.ok;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return false;
  }
}

/** One-shot: build + send the session payload. Fire-and-forget by caller. */
export async function maybeSyncSession(input: {
  durationSec: number;
  discovered: number;
  captured: number;
  score: number;
  classifications: Record<string, number>;
  source: string;
  appVersion?: string;
}): Promise<boolean> {
  const cfg = getSyncConfig();
  if (!cfg) return false;
  const payload = buildSyncPayload({
    ...input,
    installId: cfg.installId,
    appVersion: input.appVersion ?? APP_VERSION,
  });
  if (!payload) return false;
  return sendSyncResult(cfg.apiUrl + SYNC_ROUTE, payload);
}

/** Local-first profile (display name, accent), persisted in localStorage. */

export interface Profile { displayName: string; accent: string }
export const DEFAULT_PROFILE: Profile = { displayName: 'Visitor', accent: '#6ee7ff' };

export function validateDisplayName(raw: unknown): { ok: boolean; reason?: string; value?: string } {
  if (typeof raw !== 'string') return { ok: false, reason: 'Name must be text' };
  const value = raw.trim();
  if (value.length < 1) return { ok: false, reason: 'Name cannot be empty' };
  if (value.length > 30) return { ok: false, reason: 'Max 30 characters' };
  if (/[\u0000-\u001f]/.test(value)) return { ok: false, reason: 'No control characters' };
  return { ok: true, value };
}

export function normalizeAccent(raw: unknown): string {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.trim())) return raw.trim().toLowerCase();
  return DEFAULT_PROFILE.accent;
}

export function loadProfile(): Profile {
  try {
    const raw = localStorage.getItem('kla:profile');
    if (raw) {
      const p = JSON.parse(raw);
      const v = validateDisplayName(p.displayName);
      return { displayName: v.ok && v.value ? v.value : DEFAULT_PROFILE.displayName, accent: normalizeAccent(p.accent) };
    }
  } catch { /* ignore */ }
  return { ...DEFAULT_PROFILE };
}

export function saveProfile(p: Profile): void {
  try { localStorage.setItem('kla:profile', JSON.stringify(p)); } catch { /* ignore */ }
}

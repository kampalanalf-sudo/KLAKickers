/** Social (Supabase) configuration read from local.config.js — publishable keys only. */

export interface SocialConfig { url: string; anonKey: string }

export function getSocialConfig(): SocialConfig | null {
  const cfg = (window as any)?.KLA_SUPABASE;
  if (!cfg || typeof cfg.url !== 'string' || typeof cfg.anonKey !== 'string') return null;
  const url = cfg.url.trim();
  const anonKey = cfg.anonKey.trim();
  if (!/^https:\/\//.test(url) || anonKey.length < 20) return null;   // publishable key, never service-role
  return { url, anonKey };
}

/** Supabase client — publishable anon key only (service-role never in the app). */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getSocialConfig } from './config.ts';

let client: SupabaseClient | null = null;

export function getSocialClient(): SupabaseClient | null {
  const cfg = getSocialConfig();
  if (!cfg) return null;
  if (!client) client = createClient(cfg.url, cfg.anonKey);
  return client;
}

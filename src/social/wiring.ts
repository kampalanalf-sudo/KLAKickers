/**
 * Tier B wiring — sign-in + local-first profile + friends/DM/presence.
 *
 * Honest behavior:
 *  - No Supabase config: social layer OFF; app works fully local-only.
 *  - Configured, signed out: profile edit + sign-in button.
 *  - Signed in: identity synced to profiles (consent-before-upload), friends list, DM composer.
 *
 * Privacy: only the user's own display identity (name, accent) is shared,
 * only with accepted friends. No BLE device data, positions, GPS, or beacon info.
 * Presence is online status only via Realtime — never location.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { getSocialClient } from './supabase.ts';
import {
  type Profile, loadProfile, saveProfile, validateDisplayName, normalizeAccent,
} from './profile.ts';
import { validateMessage } from './messages.ts';
import { normalizeFriendRequest } from './friends.ts';
import { presenceChannelName, isPresenceStatusVisible } from './presence.ts';

export type SocialMode = 'local' | 'signed-in';

export interface SocialState {
  mode: SocialMode;
  signedIn: boolean;
  userId: string | null;
  profile: Profile;
  status: 'idle' | 'signing' | 'error' | 'ready';
  error: string | null;
}

export class SocialWiring {
  private client: SupabaseClient | null = null;
  state: SocialState = {
    mode: 'local',
    signedIn: false,
    userId: null,
    profile: loadProfile(),
    status: 'idle',
    error: null,
  };

  constructor() {
    this.client = getSocialClient();
    this.state.mode = this.client ? 'signed-in' : 'local';
  }

  /** Sign in. Returns null on success, error message on failure. */
  async signIn(email: string, password: string): Promise<string | null> {
    if (!this.client) return 'Social is not configured in this build.';
    this.state.status = 'signing';
    try {
      const res = await this.client.auth.signInWithPassword({ email, password });
      if (res.error) throw res.error;
      this.state.userId = res.data.user?.id ?? null;
      this.state.signedIn = true;
      this.state.status = 'ready';
      this.state.error = null;
      return null;
    } catch (e: any) {
      this.state.status = 'error';
      this.state.error = e?.message ?? 'Sign-in failed';
      return this.state.error;
    }
  }

  /** Sign up (email + password). Returns null on success, error message on failure. */
  async signUp(email: string, password: string): Promise<string | null> {
    if (!this.client) return 'Social is not configured in this build.';
    this.state.status = 'signing';
    try {
      const res = await this.client.auth.signUp({ email, password });
      if (res.error) throw res.error;
      this.state.userId = res.data.user?.id ?? null;
      this.state.signedIn = true;
      this.state.status = 'ready';
      this.state.error = null;
      return null;
    } catch (e: any) {
      this.state.status = 'error';
      this.state.error = e?.message ?? 'Sign-up failed';
      return this.state.error;
    }
  }

  async signOut(): Promise<void> {
    if (!this.client) return;
    try { await this.client.auth.signOut(); } catch { /* ignore */ }
    this.state.signedIn = false;
    this.state.userId = null;
    this.state.status = 'ready';
  }

  /** Sync local profile → profiles row. Returns null on success (or when local-only), error string on failure. */
  async syncProfile(displayName: string, accent?: string): Promise<string | null> {
    const v = validateDisplayName(displayName);
    if (!v.ok) return v.reason ?? 'Invalid name';
    const accentUsed = normalizeAccent(accent ?? this.state.profile.accent);
    const profile: Profile = { displayName: v.value as string, accent: accentUsed };
    saveProfile(profile);
    this.state.profile = profile;
    if (!this.client || !this.state.userId) return null;   // local-only mode — saved locally only
    try {
      const res = await this.client.from('profiles').upsert({
        id: this.state.userId,
        display_name: profile.displayName,
        accent: profile.accent,
      });
      if (res.error) throw res.error;
      return null;
    } catch (e: any) {
      return e?.message ?? 'Profile sync failed';
    }
  }

  /** Insert a pending friendship request. Accepted status is set by the other user via the friendships table. */
  async sendFriendRequest(addresseeId: string): Promise<string | null> {
    if (!this.client || !this.state.userId) return 'Sign in first';
    const v = normalizeFriendRequest(this.state.userId, addresseeId);
    if (!v.ok) return v.reason ?? 'Cannot send request';
    try {
      const res = await this.client.from('friendships').insert(v.value as any);
      if (res.error) throw res.error;
      return null;
    } catch (e: any) {
      return e?.message ?? 'Request failed';
    }
  }

  /** Send a DM to an accepted friend (RLS enforces accepted-friends-only). */
  async sendDm(recipientId: string, body: string): Promise<string | null> {
    if (!this.client || !this.state.userId) return 'Sign in first';
    const v = validateMessage(body);
    if (!v.ok) return v.reason ?? 'Message rejected';
    try {
      const res = await this.client.from('messages').insert({
        sender_id: this.state.userId,
        recipient_id: recipientId,
        body: v.value as string,
      });
      if (res.error) throw res.error;
      return null;
    } catch (e: any) {
      return e?.message ?? 'Send failed';
    }
  }

  /** Accept a pending request addressed to me. */
  async acceptRequest(friendshipId: string): Promise<string | null> {
    if (!this.client) return 'Social is not configured in this build.';
    try {
      const res = await this.client.from('friendships')
        .update({ status: 'accepted' })
        .eq('id', friendshipId);
      if (res.error) throw res.error;
      return null;
    } catch (e: any) {
      return e?.message ?? 'Accept failed';
    }
  }

  /** List my accepted friends (profiles rows). Returns profiles or null. */
  async listFriends(): Promise<any[] | null> {
    if (!this.client || !this.state.userId) return null;
    try {
      const mine = await this.client.from('friendships')
        .select('addressee_id, requester_id, status')
        .or(`requester_id.eq.${this.state.userId},addressee_id.eq.${this.state.userId}`)
        .eq('status', 'accepted');
      if (mine.error) throw mine.error;
      const otherIds = (mine.data ?? []).map((r: any) =>
        r.requester_id === this.state.userId ? r.addressee_id : r.requester_id);
      if (otherIds.length === 0) return [];
      const profs = await this.client.from('profiles').select('*').in('id', otherIds);
      if (profs.error) throw profs.error;
      return profs.data ?? [];
    } catch {
      return null;
    }
  }

  /** Unread DM envelope for the panel — last few message rows to me. */
  async listDms(): Promise<any[] | null> {
    if (!this.client || !this.state.userId) return null;
    try {
      const res = await this.client.from('messages')
        .select('id, sender_id, body, created_at')
        .eq('recipient_id', this.state.userId)
        .order('created_at', { ascending: false })
        .limit(20);
      if (res.error) throw res.error;
      return res.data ?? [];
    } catch {
      return null;
    }
  }

  /** Status + identity summary for the panel (pure, no I/O). */
  renderSummary(): { mode: SocialMode; signedIn: boolean; profile: Profile; status: SocialState['status']; error: string | null } {
    return {
      mode: this.state.mode,
      signedIn: this.state.signedIn,
      profile: this.state.profile,
      status: this.state.status,
      error: this.state.error,
    };
  }
}

/** Friendship helpers — pure validation only (I/O via the supabase client). */

export function normalizeFriendRequest(
  requesterId: string, addresseeId: string
): { ok: boolean; reason?: string; value?: { requester_id: string; addressee_id: string } } {
  if (!requesterId || !addresseeId) return { ok: false, reason: 'Missing user' };
  if (requesterId === addresseeId) return { ok: false, reason: 'Cannot friend yourself' };
  return { ok: true, value: { requester_id: requesterId, addressee_id: addresseeId } };
}

export function friendHasAccess(statuses: string[]): boolean {
  return statuses.includes('accepted');   // accepted friendship required to chat
}

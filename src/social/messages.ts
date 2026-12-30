/** Pure validation for chat messages. */

export const MESSAGE_MAX_LEN = 1000;

export function validateMessage(raw: unknown): { ok: boolean; reason?: string; value?: string } {
  if (typeof raw !== 'string') return { ok: false, reason: 'Message must be text' };
  const value = raw.trim();
  if (value.length < 1) return { ok: false, reason: 'Message cannot be empty' };
  if (value.length > MESSAGE_MAX_LEN) return { ok: false, reason: `Max ${MESSAGE_MAX_LEN} characters` };
  return { ok: true, value };
}

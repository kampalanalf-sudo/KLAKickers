/** Presence — display name + online status only. No location, no device data. */

export function presenceChannelName(profileId: string): string {
  return `world:presence:${profileId}`;
}

export function isPresenceStatusVisible(status: string): boolean {
  return status === 'online';   // honest allowlist — never expose anything else
}

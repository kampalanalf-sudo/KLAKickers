/**
 * Classifies a BLE device into a rendered image key.
 *
 * Images are AI-rendered representative renders of typical devices of that
 * class (see public/devices/) — they are NOT scans of the exact SKU and must
 * never be presented as the real device. The first match wins.
 */

export type DeviceKind =
  | 'watch'
  | 'earbuds'
  | 'phone'
  | 'tracker'
  | 'keyfob'
  | 'camera'
  | 'speaker'
  | 'generic';

const KEYWORDS: Array<[DeviceKind, RegExp]> = [
  ['watch', /watch|watchface|smartwatch|gear\b/i],
  ['earbuds', /earbud|airpod|earphone|headphone|headset|ear?buds?/i],
  ['tracker', /tracker|fitbit|band|wearable|activity|health|step(s|counter)?|ring/i],
  ['keyfob', /key|fob|vehicle|valet/i],
  ['camera', /camera|doorbell|security|dome|cam\b/i],
  ['speaker', /speaker|sound|sonos|homepod/i],
  ['phone', /phone|iphone|galaxy|smartphone|pixel/i],
];

/**
 * Map a device (by name / appearance) to its rendered image key.
 * Falls back to 'generic' — home/far from any known device type.
 */
export function classifyDevice(name: string | null, appearance: number | null): DeviceKind {
  const n = (name ?? '').toLowerCase();
  for (const [kind, re] of KEYWORDS) {
    if (re.test(n)) return kind;
  }
  // BLE appearance codes are class-level, not model-level; not a safe mapping.
  return 'generic';
}

/** Human-readable label for the rendered image key (+ 'avatar' special case). */
export function deviceImageUrl(kind: DeviceKind | 'avatar'): string {
  if (kind === 'avatar') return 'devices/avatar-human.png';
  if (kind === 'generic') return 'devices/generic.png';
  return `devices/${kind}.png`;
}

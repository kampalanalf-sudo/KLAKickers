/**
 * Classifies a BLE device into a rendered image key.
 *
 * Images are AI-rendered representative renders of typical devices of that
 * class (see public/devices/) — they are NOT scans of the exact SKU and must
 * never be presented as the real device. The first match wins.
 *
 * Special case (requested by the user): any device whose name begins with
 * "T" is displayed as a SPIRO EV BIKE with a Spiro motorbike icon.
 */

export type DeviceKind =
  | 'watch'
  | 'earbuds'
  | 'phone'
  | 'tracker'
  | 'keyfob'
  | 'camera'
  | 'speaker'
  | 'generic'
  | 'spiro';

const KEYWORDS: Array<[DeviceKind, RegExp]> = [
  ['watch', /watch|watchface|smartwatch|gear\b/i],
  ['earbuds', /earbud|airpod|earphone|headphone|headset|ear?buds?/i],
  ['tracker', /tracker|fitbit|band|wearable|activity|health|step(s|counter)?|ring/i],
  ['keyfob', /key|fob|vehicle|valet/i],
  ['camera', /camera|doorbell|security|dome|cam\b/i],
  ['speaker', /speaker|sound|sonos|homepod/i],
  ['phone', /phone|iphone|galaxy|smartphone|pixel/i],
];

const T_PREFIX = /^\s*T/i;

/** True when the raw BLE name begins with "T" — renders as SPIRO EV BIKE. */
export function isSpiroBike(name: string | null): boolean {
  return !!name && T_PREFIX.test(name);
}

/**
 * Map a device (by name / appearance) to its rendered image key.
 * Falls back to 'generic' — home/far from any known device type.
 */
export function classifyDevice(name: string | null, appearance: number | null): DeviceKind {
  const n = (name ?? '').trim();
  if (n && T_PREFIX.test(n)) return 'spiro';
  for (const [kind, re] of KEYWORDS) {
    if (re.test(n)) return kind;
  }
  // BLE appearance codes are class-level, not model-level; not a safe mapping.
  return 'generic';
}

/** Human-readable label for the rendered image key (+ 'avatar' special case). */
export function deviceImageUrl(kind: DeviceKind | 'avatar'): string {
  if (kind === 'avatar') return 'devices/avatar-human.png';
  if (kind === 'spiro') return 'devices/spiro-bike.png';
  if (kind === 'generic') return 'devices/generic.png';
  return `devices/${kind}.png`;
}

/**
 * Display name for a device: anything whose raw name begins with "T" is
 * shown as "SPIRO EV BIKE". Otherwise the raw name passes through unchanged.
 */
export function displayNameFor(name: string | null): string {
  if (name && T_PREFIX.test(name)) return 'SPIRO EV BIKE';
  return name ?? 'Unknown';
}

/**
 * Local ground frame (meters, right-handed):
 *   x = East, z = SOUTH of north (North == -Z), y = Up.
 * The phone camera looks along -Z at heading 0 (North).
 *
 * Compass heading h: 0 = North, 90 = East, clockwise, degrees.
 */

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export interface Vec2 { x: number; z: number }

export function wrapDeg(deg: number): number {
  let d = deg % 360;
  if (d < 0) d += 360;
  return d;
}

/** Wrap angle to [0, 360) */
export function bearingDeg(east: number, north: number): number {
  return wrapDeg(Math.atan2(east, north) * RAD2DEG);
}

/**
 * Bearing from the phone to a device, given world-frame positions.
 * Device position: (px, pz). North is -Z, so north component = -(device.z - phone.z).
 */
export function bearingTo(deviceX: number, deviceZ: number, phoneX: number, phoneZ: number): number {
  const dx = deviceX - phoneX;                 // east
  const dzNorth = -(deviceZ - phoneZ);         // north
  return bearingDeg(dx, dzNorth);
}

/** Relative bearing (device - heading), wrapped to [-180, 180). 0 = straight ahead. */
export function relativeBearing(bearing: number, heading: number): number {
  let r = wrapDeg(bearing - heading);
  if (r >= 180) r -= 360;
  return r;
}

/** Unit forward vector of a compass heading, in world frame (x=east, z=south). */
export function forwardVector(headingDeg: number): Vec2 {
  const h = headingDeg * DEG2RAD;
  return { x: Math.sin(h), z: -Math.cos(h) };
}

/** Cardinal label for a compass bearing. */
export function cardinal(bearingDeg: number): string {
  const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return names[Math.round(wrapDeg(bearingDeg) / 45) % 8];
}

/**
 * True distance between two ground-plane points (meters).
 */
export function distance2D(ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  return Math.sqrt(dx * dx + dz * dz);
}

/** Exponential moving average. alpha in [0,1]. */
export function ema(value: number, previous: number | null, alpha: number): number {
  if (previous === null || previous === undefined || Number.isNaN(previous)) return value;
  return previous + alpha * (value - previous);
}

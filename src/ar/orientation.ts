/**
 * Device orientation → camera yaw/pitch/roll.
 *
 * Best-effort cross-browser approach (Chrome Android / iOS Safari):
 *   - yaw from webkitCompassHeading (iOS) or alpha (Chrome), in compass degrees
 *   - pitch from `beta` (0° when the screen is flat, 90° when upright →
 *     camera.rotation.x = (beta - 90)° clamped)
 *   - roll from gamma, clamped
 *
 * Note: real AR alignment in the browser is approximate; this is a best-effort
 * implementation honestly labelled as such. Demo pose (desktop) overrides it.
 */

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export interface OrientationState {
  /** Compass heading in degrees [0, 360) — 0 = North. */
  heading: number;
  /** Camera pitch in radians (0 = horizon, negative = looking up). */
  pitch: number;
  /** Camera roll in radians (positive = tilt right). */
  roll: number;
  /** Whether the absolute heading is sourced from a real sensor. */
  realSensor: boolean;
}

export class OrientationTracker {
  private heading = 0;
  private pitch = -0.22;                 // slight look-down default
  private roll = 0;
  private realSensor = false;

  private readonly flipPitch: boolean;
  private readonly flipRoll: boolean;

  constructor(flipPitch = false, flipRoll = false) {
    this.flipPitch = flipPitch;
    this.flipRoll = flipRoll;
  }

  private onOrient = (e: DeviceOrientationEvent) => {
    const yawHeap = e as DeviceOrientationEvent & { webkitCompassHeading?: number | null };
    if (typeof yawHeap.webkitCompassHeading === 'number' && yawHeap.webkitCompassHeading !== null) {
      this.heading = ((yawHeap.webkitCompassHeading % 360) + 360) % 360;
    } else if (typeof e.alpha === 'number' && e.alpha !== null) {
      // Chrome Android: alpha is absolute heading relative to North (with magnetometer).
      this.heading = ((e.alpha % 360) + 360) % 360;
    }

    // Pitch: beta is 0° when the device lies flat, 90° when upright/vertical.
    // camera.rotation.x is negative to look up.
    if (typeof e.beta === 'number' && e.beta !== null) {
      const p = (90 - e.beta) * DEG2RAD; // upright (beta≈90) → 0
      this.pitch = this.flipPitch ? -clamp(p, -1.25, 1.25) : clamp(p, -1.25, 1.25);
    }

    // Roll: gamma — 0° upright, tilts the screen sideways.
    if (typeof e.gamma === 'number' && e.gamma !== null) {
      const r = e.gamma * DEG2RAD;
      this.roll = this.flipRoll ? -clamp(r, -0.85, 0.85) : clamp(r, -0.85, 0.85);
    }

    this.realSensor = typeof e.alpha === 'number' || typeof yawHeap.webkitCompassHeading === 'number';
  };

  attach(): void {
    window.addEventListener('deviceorientation', this.onOrient, true);
  }

  detach(): void {
    window.removeEventListener('deviceorientation', this.onOrient, true);
  }

  getState(): OrientationState {
    return { heading: this.heading, pitch: this.pitch, roll: this.roll, realSensor: this.realSensor };
  }

  /** Override with demo pose values (desktop testing). */
  setDemoPose(heading: number, pitch: number, roll: number): void {
    this.heading = heading;
    this.pitch = pitch;
    this.roll = roll;
    this.realSensor = false;
  }

  /** True when deviceorientation delivered at least one usable sample. */
  get hasRealData(): boolean { return this.realSensor; }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

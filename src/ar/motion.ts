/**
 * Device motion tracker — step counting + dead reckoning.
 *
 * Position is integrated from step events along the phone's heading.
 * The phone's position is smoothly lerped toward its pending position so the
 * camera glides instead of jumping.
 */

import { StepDetector } from '../core/steps';
import { forwardVector } from '../core/coordinate';

export class MotionTracker {
  private detector = new StepDetector();
  private x = 0;
  private z = 0;
  private targetX = 0;
  private targetZ = 0;
  private pendingSteps = 0;
  private bob = 0;
  private phase = 0;
  private hasMotion = false;
  private lastStepMs = 0;
  private readonly stepLength = 0.72;


  /** Whether a real device motion event was seen. */
  get hasRealData(): boolean { return this.hasMotion; }

  reset(): void {
    this.detector.reset();
    this.x = 0; this.z = 0;
    this.targetX = 0; this.targetZ = 0;
    this.pendingSteps = 0;
    this.bob = 0;
    this.phase = 0;
    this.hasMotion = false;
    this.lastStepMs = 0;
  }

  onStep(cb: (x: number, z: number) => void): void {
    this.stepCb = cb;
  }
  private stepCb: ((x: number, z: number) => void) | null = null;

  /** Feed an acceleration sample; motion integration happens here. */
  update(ax: number, ay: number, az: number, nowMs: number, heading: number): void {
    this.hasMotion = true;
    const r = this.detector.update(ax, ay, az, nowMs);
    this.phase = r.phase;

    if (r.step) {
      this.lastStepMs = nowMs;
      this.pendingSteps++;
      // Advance the target position one step along the phone's heading.
      const v = forwardVector(heading);
      this.targetX += v.x * this.stepLength;
      this.targetZ += v.z * this.stepLength;
      const bx = this.targetX;
      const bz = this.targetZ;
      this.stepCb?.(bx, bz);
    }

    // Smoothly lerp toward the target (rolls the camera forward between steps).
    this.x += (this.targetX - this.x) * 0.14;
    this.z += (this.targetZ - this.z) * 0.14;

    // Head bob: gentle vertical oscillation while walking.
    this.bob = Math.sin(this.phase * Math.PI * 2) * 0.028;
  }

  get position(): { x: number; z: number } {
    return { x: this.x, z: this.z };
  }

  get targetPosition(): { x: number; z: number } {
    return { x: this.targetX, z: this.targetZ };
  }

  get bobAmount(): number { return this.bob; }

  get stepCount(): number { return this.detector.steps; }

  get stepIntervalSec(): number { return this.detector.intervalSec; }
}

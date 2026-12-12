/**
 * Step detection from device motion (accelerometer).
 *
 * A simple, robust algorithm:
 *   1. compute |a| from the acceleration vector
 *   2. high-pass filter against a slow running mean (captures walking impacts)
 *   3. a peak above threshold after a minimum interval = a step
 *
 * Steps drive dead-reckoning position updates and a subtle head-bob.
 */

export interface StepEvent {
  step: boolean;
  /** Seconds since the last detected step. */
  phase: number;
}

export class StepDetector {
  private mean = 0;
  private lastT = 0;
  private lastStepT = 0;
  private stepCount = 0;
  private intervalEMA = 0.8; // seconds between steps (running estimate)
  private hasMean = false;

  private readonly minIntervalMs: number;
  private readonly threshold: number;
  private readonly meanAlphaPerSec: number;

  constructor(minIntervalMs = 300, threshold = 0.55, meanAlphaPerSec = 4) {
    this.minIntervalMs = minIntervalMs;
    this.threshold = threshold;
    this.meanAlphaPerSec = meanAlphaPerSec;
  }

  reset(): void {
    this.mean = 0;
    this.lastT = 0;
    this.lastStepT = 0;
    this.stepCount = 0;
    this.intervalEMA = 0.8;
    this.hasMean = false;
  }

  get steps(): number { return this.stepCount; }
  get intervalSec(): number { return this.intervalEMA; }

  /**
   * Feed an acceleration sample. `acc` is (x, y, z) in m/s² (linear when available,
   * otherwise including gravity — the relative high-pass behaviour is identical).
   */
  update(ax: number, ay: number, az: number, nowMs: number): StepEvent {
    const t = nowMs;
    const a = Math.sqrt(ax * ax + ay * ay + az * az);
    const dt = this.lastT ? (t - this.lastT) / 1000 : 0.016;
    this.lastT = t;

    if (!this.hasMean) {
      this.mean = a;
      this.hasMean = true;
      return { step: false, phase: 0 };
    }

    // Slow running mean of magnitude (high-pass reference).
    const alpha = 1 - Math.exp(-dt * this.meanAlphaPerSec * 0.25);
    this.mean = this.mean + alpha * (a - this.mean);

    const highpass = a - this.mean;
    let step = false;

    if (t - this.lastStepT > this.minIntervalMs && highpass > this.threshold) {
      step = true;
      if (this.lastStepT > 0) {
        const interval = (t - this.lastStepT) / 1000;
        if (interval > 0.25 && interval < 2.5) {
          this.intervalEMA = this.intervalEMA + 0.35 * (interval - this.intervalEMA);
        }
      }
      this.stepCount++;
      this.lastStepT = t;
    }

    const phase = this.lastStepT > 0 ? Math.min(1, (t - this.lastStepT) / 1000 / this.intervalEMA) : 0;
    return { step, phase };
  }
}

/** Bowing-like head-bob for a walking phone, derived from step phase. */
export function headBob(phase: number): number {
  return Math.sin(phase * Math.PI * 2) * 0.02;
}

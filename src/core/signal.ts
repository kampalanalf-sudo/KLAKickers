/**
 * RSSI → distance estimation and signal smoothing/uncertainty.
 *
 * Model: d = 10^((txPower - rssi)/(10 * n)) with path-loss exponent n.
 * Constants:
 *   n  : path-loss exponent (default 2.9 — proxicore.site methodology (see tuning.ts);
 *        values ≈2.0 free space, 3.0–3.5 indoor rooms; see signal.test.mjs)
 *   uncertainty via delta method: σ_d = d * ln(10)/(10 * n) * σ_rssi
 * TX power: when the advertisement does not report it, the BLE industry-standard
 * default of -59 dBm (SIG/Google-ish 1 m reference) is used and the estimate is labelled as such.
 */

import { DEFAULT_PATH_LOSS_EXPONENT, MIN_PATH_LOSS_EXPONENT, MAX_PATH_LOSS_EXPONENT, DEFAULT_REFERENCE_RSSI_1M } from './tuning.ts';
export const MIN_DISTANCE_M = 0.25;
export const MAX_DISTANCE_M = 200; export { DEFAULT_PATH_LOSS_EXPONENT };
export const TX_POWER_DEFAULT_DBM = 0;

/** Path-loss estimate; returns meters, or null when rssi is unknown. */
export function distanceFromRss(
  rssiDbm: number | null,
  txPowerDbm: number | null,
  exponent = DEFAULT_PATH_LOSS_EXPONENT,
): number | null {
  if (rssiDbm === null || rssiDbm === undefined || Number.isNaN(rssiDbm)) return null;
  const tp = (txPowerDbm === null || txPowerDbm === undefined || Number.isNaN(txPowerDbm))
    ? DEFAULT_REFERENCE_RSSI_1M
    : txPowerDbm;
  const n = Math.min(Math.max(exponent, MIN_PATH_LOSS_EXPONENT), MAX_PATH_LOSS_EXPONENT); const d = Math.pow(10, (tp - rssiDbm) / (10 * n));
  return Math.min(Math.max(d, MIN_DISTANCE_M), MAX_DISTANCE_M);
}

/** Delta-method distance uncertainty in meters, given σ_rssi (dBm). */
export function distanceSigmaFromRssStd(
  distance: number,
  sigmaRss: number,
  exponent = DEFAULT_PATH_LOSS_EXPONENT,
): number {
  return Math.abs(distance * (Math.LN10 / (10 * exponent)) * sigmaRss);
}

/** Median of a number array. Returns null when empty. */
export function median(values: number[]): number | null {
  const arr = values.filter(v => Number.isFinite(v)).sort((a, b) => a - b);
  if (arr.length === 0) return null;
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 === 1 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
}

/** Population standard deviation; null for <2 samples. */
export function stdDev(values: number[]): number | null {
  if (values.length < 2) return null;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) * (v - mean), 0) / values.length;
  return Math.sqrt(variance);
}

export interface DistanceEstimate {
  /** Smoothed distance in meters, or null when no RSSI available. */
  distance: number | null;
  /** ± uncertainty band in meters (1σ). Infinity when no data. */
  sigma: number;
  /** 0..1 confidence. */
  confidence: number;
  /** True when the window contained no reported txPower (estimate used 0 dBm default). */
  txAssumed: boolean;
  /** Number of RSSI samples currently in the window. */
  samples: number;
}

/**
 * Sliding-window RSSI + distance estimator for one BLE device.
 * Feed each advertisement; call estimate() for the current smoothed result.
 */
export class RssEstimator {
  private window: Array<{ rssi: number; tx: number | null; t: number }> = [];
  readonly maxSamples: number;
  readonly exponent: number;

  constructor(maxSamples = 48, exponent = DEFAULT_PATH_LOSS_EXPONENT) {
    this.maxSamples = maxSamples;
    this.exponent = exponent;
  }

  add(rssi: number | null, txPower: number | null, nowMs: number): void {
    if (rssi === null || rssi === undefined || Number.isNaN(rssi)) return;
    this.window.push({ rssi, tx: txPower ?? null, t: nowMs });
    if (this.window.length > this.maxSamples) this.window.shift();
  }

  get count(): number { return this.window.length; }

  reset(): void { this.window = []; }

  estimate(): DistanceEstimate {
    if (this.window.length === 0) {
      return { distance: null, sigma: Infinity, confidence: 0, txAssumed: true, samples: 0 };
    }
    const samples = this.window;
    const medianRssi = median(samples.map(s => s.rssi));
    const reported = samples.filter(s => s.tx !== null);
    const txAssumed = reported.length === 0;
    const txUsed = txAssumed ? null : (median(reported.map(s => s.tx as number)) ?? null);
    const rssiStd = stdDev(samples.map(s => s.rssi)) ?? 0;

    if (medianRssi === null) {
      return { distance: null, sigma: Infinity, confidence: 0, txAssumed: true, samples: 0 };
    }

    const d = distanceFromRss(medianRssi, txUsed, this.exponent) ?? 0;
    // Floor uncertainty at 6% of d: RSSI-derived distances are inherently noisy.
    const sigma = Math.max(distanceSigmaFromRssStd(d, rssiStd, this.exponent), d * 0.06, 0.3);

    // Confidence: sample depth + RSSI stability.
    const sampleScore = Math.min(1, samples.length / 12);
    const noiseScore = Math.max(0, 1 - rssiStd / 12); // 0σ→1, 12σ→0
    const confidence = Number((0.85 * sampleScore * noiseScore).toFixed(3));

    return { distance: d, sigma, confidence, txAssumed, samples: samples.length };
  }
}

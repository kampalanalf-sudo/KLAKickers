/**
 * Incremental trilateration for one BLE device.
 *
 * Each sample is: (phone ground position (x, z), estimated distance d meters, 1σ, timestamp).
 * The device ground position is the least-squares solution of
 *
 *     minimize_D  sum_i  w_i * (|D - p_i| - d_i)^2 ,   w_i = 1/sigma_i^2
 *
 * solved by Gauss–Newton over 2D unknowns. This is how DIRECTION is recovered
 * without any AR depth sensor — the best achievable in a browser.
 */

export interface TrilaterationSample {
  x: number;
  z: number;
  d: number;
  sigma: number;
  t: number; // ms timestamp
}

export interface TrilaterationEstimate {
  status: 'insufficient' | 'ok' | 'failed';
  n: number;
  /** Estimated device ground position (meters) — NaN when insufficient. */
  x: number;
  z: number;
  /** Distance from device to the current phone position (meters) — NaN when insufficient. */
  distance: number;
  /** 1σ radial uncertainty in meters — Infinity when insufficient. */
  sigma: number;
  /** 0..1 confidence. */
  confidence: number;
  /** Mean residual magnitude in meters. */
  residual: number;
}

const MIN_SAMPLES = 3;
const MIN_SAMPLES_OK = 4;
const MAX_SAMPLES = 140;
const MAX_AGE_MS = 60_000;

export class Trilateration {
  private samples: TrilaterationSample[] = [];

  readonly maxSamples: number;
  readonly maxAgeMs: number;

  constructor(maxSamples = MAX_SAMPLES, maxAgeMs = MAX_AGE_MS) {
    this.maxSamples = maxSamples;
    this.maxAgeMs = maxAgeMs;
  }

  add(phoneX: number, phoneZ: number, distance: number, sigma: number, nowMs: number): void {
    if (!Number.isFinite(distance) || distance < 0.2) return;
    const s: TrilaterationSample = {
      x: phoneX,
      z: phoneZ,
      d: distance,
      sigma: Number.isFinite(sigma) && sigma > 0.05 ? sigma : 0.5,
      t: nowMs,
    };
    this.samples.push(s);
    this.ageDrop(nowMs);
    if (this.samples.length > this.maxSamples) {
      this.samples.splice(0, this.samples.length - this.maxSamples);
    }
  }

  get count(): number { return this.samples.length; }

  reset(): void { this.samples = []; }

  private ageDrop(nowMs: number): void {
    const cutoff = nowMs - this.maxAgeMs;
    this.samples = this.samples.filter(s => s.t >= cutoff);
  }

  estimate(currentPhoneX: number, currentPhoneZ: number, nowMs: number): TrilaterationEstimate {
    this.ageDrop(nowMs);

    const insufficient: TrilaterationEstimate = {
      status: 'insufficient',
      n: this.samples.length,
      x: NaN, z: NaN, distance: NaN, sigma: Infinity, confidence: 0, residual: NaN,
    };
    if (this.samples.length < MIN_SAMPLES) return insufficient;

    // Honest geometry guard: a stationary phone cannot localise a device.
    // Require meaningful lateral spread in at least two axes.
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const s of this.samples) {
      if (s.x < minX) minX = s.x; if (s.x > maxX) maxX = s.x;
      if (s.z < minZ) minZ = s.z; if (s.z > maxZ) maxZ = s.z;
    }
    const spreadX = maxX - minX;
    const spreadZ = maxZ - minZ;
    if (spreadX < 0.35 && spreadZ < 0.35) {
      return {
        status: 'insufficient',
        n: this.samples.length, x: NaN, z: NaN, distance: NaN,
        sigma: Infinity, confidence: 0, residual: NaN,
      };
    }

    const n = this.samples.length;
    let meanD = 0, meanPx = 0, meanPz = 0;
    for (const s of this.samples) {
      meanD += s.d; meanPx += s.x; meanPz += s.z;
    }
    meanD /= n; meanPx /= n; meanPz /= n;

    // Best-effort init: mean phone position + mean distance toward the mean phone's forward guess.
    // (Gauss–Newton converges from here in practice for nearby, non-empty samples.)
    let Dx = meanPx;
    let Dz = meanPz - meanD; // assume device is ~mean distance to the North (-Z) of centroid

    let residual0 = Infinity;

    for (let iter = 0; iter < 40; iter++) {
      let a11 = 0, a12 = 0, a22 = 0;
      let b1 = 0, b2 = 0;
      let resTotal = 0;

      for (const s of this.samples) {
        const rx = Dx - s.x;
        const rz = Dz - s.z;
        const R = Math.sqrt(rx * rx + rz * rz);
        if (R < 1e-6) continue;

        const e = R - s.d;
        resTotal += Math.abs(e);

        const j1 = rx / R;
        const j2 = rz / R;
        const w = 1 / (s.sigma * s.sigma);

        a11 += w * j1 * j1;
        a22 += w * j2 * j2;
        a12 += w * j1 * j2;

        b1 += w * e * j1;
        b2 += w * e * j2;
      }

      const residualMean = resTotal / n;
      if (Math.abs(residualMean - residual0) < 1e-4) {
        // converged
        residual0 = residualMean;
        break;
      }
      residual0 = residualMean;

      const det = a11 * a22 - a12 * a12;
      if (Math.abs(det) < 1e-9) {
        return {
          status: 'failed', n,
          x: Dx, z: Dz, distance: NaN, sigma: Infinity, confidence: 0, residual: residualMean,
        };
      }
      const deltaX = (b1 * a22 - a12 * b2) / det;
      const deltaZ = (a11 * b2 - b1 * a12) / det;

      Dx -= deltaX;
      Dz -= deltaZ;

      if (Math.sqrt(deltaX * deltaX + deltaZ * deltaZ) < 1e-3) break;
    }

    // Covariance from the final normal equations (2×2 inverse) — an honest lower bound.
    let sigmaX = NaN, sigmaZ = NaN;
    {
      let a11 = 0, a12 = 0, a22 = 0;
      for (const s of this.samples) {
        const rx = Dx - s.x;
        const rz = Dz - s.z;
        const R = Math.sqrt(rx * rx + rz * rz);
        if (R < 1e-6) continue;
        const j1 = rx / R;
        const j2 = rz / R;
        const w = 1 / (s.sigma * s.sigma);
        a11 += w * j1 * j1;
        a22 += w * j2 * j2;
        a12 += w * j1 * j2;
      }
      const det = a11 * a22 - a12 * a12;
      if (Math.abs(det) > 1e-9) {
        const inv11 = a22 / det;
        const inv22 = a11 / det;
        if (inv11 > 0 && isFinite(inv11)) sigmaX = Math.sqrt(inv11);
        if (inv22 > 0 && isFinite(inv22)) sigmaZ = Math.sqrt(inv22);
      }
    }

    const sigmaRad = Number.isFinite(sigmaX) && Number.isFinite(sigmaZ)
      ? Math.sqrt((sigmaX * sigmaX + sigmaZ * sigmaZ) / 2)
      : NaN;

    const distanceNow = Math.hypot(Dx - currentPhoneX, Dz - currentPhoneZ);

    const sigmaClamped = Number.isFinite(sigmaRad) ? Math.min(sigmaRad, 12) : 99;
    const fitScore = sigmaClamped >= 12 ? 0 : Math.max(0, 1 - sigmaClamped / 6);
    const nScore = Math.min(1, this.samples.length / 10);
    const confidence = Number((0.9 * fitScore * nScore).toFixed(3));

    return {
      status: this.samples.length >= MIN_SAMPLES_OK ? 'ok' : 'insufficient',
      n: this.samples.length,
      x: Dx,
      z: Dz,
      distance: distanceNow,
      sigma: sigmaRad,
      confidence,
      residual: residual0 === Infinity ? NaN : residual0,
    };
  }
}

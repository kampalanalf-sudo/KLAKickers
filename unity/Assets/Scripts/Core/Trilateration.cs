///////////////////////////////////////////////////////////////////////////////
// KLAKickers — incremental trilateration for one BLE device.
// A straight port of the web app's core/trilateration.ts (incl. the honest
// stationary-phone guard): each sample = (phone x, phone z, distance, 1σ, t);
// the device position is the weighted least-squares solution
//
//     minimize_D  sum_i  w_i * (|D - p_i| - d_i)^2,   w_i = 1/sigma_i^2
//
// solved by Gauss–Newton over 2D unknowns. No AR depth sensor needed.
// No UnityEngine dependency.
///////////////////////////////////////////////////////////////////////////////

using System;
using System.Collections.Generic;

namespace KLAKickers.Core
{
    public readonly struct TrilaterationSample
    {
        public float X;
        public float Z;
        public float D;
        public float Sigma;
        public float T; // ms timestamp

        public TrilaterationSample(float x, float z, float d, float sigma, float t)
        {
            X = x; Z = z; D = d; Sigma = sigma; T = t;
        }
    }

    /// <summary>Status and result of a trilateration estimate.</summary>
    public readonly struct TrilaterationEstimate
    {
        public enum Status
        {
            Insufficient,
            Ok,
            Failed,
        }

        public Status Status;
        public int N;
        public float X;
        public float Z;
        /// <summary>Distance from device to current phone (NaN when insufficient).</summary>
        public float Distance;
        /// <summary>1σ radial uncertainty (Infinity when insufficient).</summary>
        public float Sigma;
        public float Confidence;
        public float Residual;

        public TrilaterationEstimate(Status status, int n, float x, float z, float distance, float sigma,
            float confidence, float residual)
        {
            Status = status; N = n; X = x; Z = z; Distance = distance; Sigma = sigma;
            Confidence = confidence; Residual = residual;
        }
    }

    public class Trilateration
    {
        private readonly List<TrilaterationSample> samples = new List<TrilaterationSample>();

        private const int MIN_SAMPLES = 3;
        private const int MIN_SAMPLES_OK = 4;
        private const int MAX_SAMPLES = 140;
        private const float MAX_AGE_MS = 60000f;

        public readonly int MaxSamples;
        public readonly float MaxAgeMs;

        public Trilateration(int maxSamples = MAX_SAMPLES, float maxAgeMs = MAX_AGE_MS)
        {
            MaxSamples = maxSamples;
            MaxAgeMs = maxAgeMs;
        }

        public void Add(float phoneX, float phoneZ, float distance, float sigma, float nowMs)
        {
            if (!float.IsFinite(distance) || distance < 0.2f) return;
            float s = float.IsFinite(sigma) && sigma > 0.05f ? sigma : 0.5f;
            samples.Add(new TrilaterationSample(phoneX, phoneZ, distance, s, nowMs));
            AgeDrop(nowMs);
            if (samples.Count > MaxSamples)
                samples.RemoveRange(0, samples.Count - MaxSamples);
        }

        public int Count => samples.Count;

        public void Reset() => samples.Clear();

        private void AgeDrop(float nowMs)
        {
            float cutoff = nowMs - MaxAgeMs;
            samples.RemoveAll(s => s.T < cutoff);
        }

        public TrilaterationEstimate Estimate(float currentPhoneX, float currentPhoneZ, float nowMs)
        {
            AgeDrop(nowMs);

            TrilaterationEstimate Insufficient() => new TrilaterationEstimate(
                TrilaterationEstimate.Status.Insufficient, samples.Count, float.NaN, float.NaN, float.NaN,
                float.PositiveInfinity, 0f, float.NaN);

            if (samples.Count < MIN_SAMPLES) return Insufficient();

            // Honest geometry guard: a stationary phone cannot localise a device.
            // Require meaningful lateral spread in at least one axis.
            float minX = float.PositiveInfinity, maxX = float.NegativeInfinity;
            float minZ = float.PositiveInfinity, maxZ = float.NegativeInfinity;
            foreach (var s in samples)
            {
                if (s.X < minX) minX = s.X;
                if (s.X > maxX) maxX = s.X;
                if (s.Z < minZ) minZ = s.Z;
                if (s.Z > maxZ) maxZ = s.Z;
            }
            float spreadX = maxX - minX;
            float spreadZ = maxZ - minZ;
            if (spreadX < 0.35f && spreadZ < 0.35f) return Insufficient();

            int n = samples.Count;
            float meanD = 0f, meanPx = 0f, meanPz = 0f;
            foreach (var s in samples)
            {
                meanD += s.D; meanPx += s.X; meanPz += s.Z;
            }
            meanD /= n; meanPx /= n; meanPz /= n;

            // Best-effort init (Gauss-Newton converges well from this).
            float Dx = meanPx;
            float Dz = meanPz - meanD; // assume device ~mean distance North (-Z) of centroid

            float residual0 = float.PositiveInfinity;

            for (int iter = 0; iter < 40; iter++)
            {
                float a11 = 0f, a12 = 0f, a22 = 0f, b1 = 0f, b2 = 0f, resTotal = 0f;

                foreach (var s in samples)
                {
                    float rx = Dx - s.X;
                    float rz = Dz - s.Z;
                    float R = Math.Sqrt(rx * rx + rz * rz);
                    if (R < 1e-6f) continue;

                    float e = R - s.D;
                    resTotal += Math.Abs(e);

                    float j1 = rx / R;
                    float j2 = rz / R;
                    float w = 1f / (s.Sigma * s.Sigma);

                    a11 += w * j1 * j1;
                    a22 += w * j2 * j2;
                    a12 += w * j1 * j2;

                    b1 += w * e * j1;
                    b2 += w * e * j2;
                }

                float residualMean = resTotal / n;
                if (Math.Abs(residualMean - residual0) < 1e-4f)
                {
                    residual0 = residualMean;
                    break; // converged
                }
                residual0 = residualMean;

                float det = a11 * a22 - a12 * a12;
                if (Math.Abs(det) < 1e-9f)
                {
                    return new TrilaterationEstimate(TrilaterationEstimate.Status.Failed, n, Dx, Dz,
                        float.NaN, float.PositiveInfinity, 0f, residualMean);
                }
                float deltaX = (b1 * a22 - a12 * b2) / det;
                float deltaZ = (a11 * b2 - b1 * a12) / det;

                Dx -= deltaX;
                Dz -= deltaZ;

                if (Math.Sqrt(deltaX * deltaX + deltaZ * deltaZ) < 1e-3f) break;
            }

            // Covariance from the final normal equations (2×2 inverse) — an honest lower bound.
            float sigmaX = float.NaN, sigmaZ = float.NaN;
            {
                float a11 = 0f, a12 = 0f, a22 = 0f;
                foreach (var s in samples)
                {
                    float rx = Dx - s.X;
                    float rz = Dz - s.Z;
                    float R = Math.Sqrt(rx * rx + rz * rz);
                    if (R < 1e-6f) continue;
                    float j1 = rx / R;
                    float j2 = rz / R;
                    float w = 1f / (s.Sigma * s.Sigma);
                    a11 += w * j1 * j1;
                    a22 += w * j2 * j2;
                    a12 += w * j1 * j2;
                }
                float det = a11 * a22 - a12 * a12;
                if (Math.Abs(det) > 1e-9f)
                {
                    float inv11 = a22 / det;
                    float inv22 = a11 / det;
                    if (inv11 > 0f && float.IsFinite(inv11)) sigmaX = Math.Sqrt(inv11);
                    if (inv22 > 0f && float.IsFinite(inv22)) sigmaZ = Math.Sqrt(inv22);
                }
            }

            float sigmaRad = float.IsFinite(sigmaX) && float.IsFinite(sigmaZ)
                ? Math.Sqrt((sigmaX * sigmaX + sigmaZ * sigmaZ) / 2f)
                : float.NaN;

            float distanceNow = Math.Sqrt((Dx - currentPhoneX) * (Dx - currentPhoneX) + (Dz - currentPhoneZ) * (Dz - currentPhoneZ));

            float sigmaClamped = float.IsFinite(sigmaRad) ? Math.Min(sigmaRad, 12f) : 99f;
            float fitScore = sigmaClamped >= 12f ? 0f : Math.Max(0f, 1f - sigmaClamped / 6f);
            float nScore = Math.Min(1f, samples.Count / 10f);
            float confidence = Math.Round(0.9f * fitScore * nScore, 3);

            return new TrilaterationEstimate(
                samples.Count >= MIN_SAMPLES_OK ? TrilaterationEstimate.Status.Ok : TrilaterationEstimate.Status.Insufficient,
                samples.Count, Dx, Dz, distanceNow, sigmaRad, confidence,
                residual0 == float.PositiveInfinity ? float.NaN : residual0);
        }
    }
}

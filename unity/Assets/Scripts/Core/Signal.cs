///////////////////////////////////////////////////////////////////////////////
// KLAKickers — RSSI → distance estimation and signal smoothing.
// A straight port of the web app's core/signal.ts.
//   d = 10^((txPower - rssi)/(10 * n))   (path-loss model, n default 3.0)
//   uncertainty via delta method: sigma_d = d * ln(10)/(10 * n) * sigma_rssi
//   TX power default when not reported: 0 dBm (labeled in the estimate).
// No UnityEngine dependency.
///////////////////////////////////////////////////////////////////////////////

using System;
using System.Collections.Generic;

namespace KLAKickers.Core
{
    public static class PathLoss
    {
        public const float DEFAULT_PATH_LOSS_EXPONENT = 3.0f;
        public const float MIN_DISTANCE_M = 0.25f;
        public const float MAX_DISTANCE_M = 200f;
        public const float TX_POWER_DEFAULT_DBM = 0f;

        /// <summary>Path-loss estimate in meters, or null when rssi is unknown.</summary>
        public static float? DistanceFromRss(float? rssiDbm, float? txPowerDbm,
            float exponent = DEFAULT_PATH_LOSS_EXPONENT)
        {
            if (!rssiDbm.HasValue || float.IsNaN(rssiDbm.Value)) return null;
            float tp = txPowerDbm.HasValue && !float.IsNaN(txPowerDbm.Value)
                ? txPowerDbm.Value
                : TX_POWER_DEFAULT_DBM;
            float d = Math.Pow(10.0, (tp - rssiDbm.Value) / (10.0 * exponent));
            return Math.Min(Math.Max(d, MIN_DISTANCE_M), MAX_DISTANCE_M);
        }

        /// <summary>Delta-method distance uncertainty in meters given sigma_rssi (dBm).</summary>
        public static float DistanceSigmaFromRssStd(float distance, float sigmaRss,
            float exponent = DEFAULT_PATH_LOSS_EXPONENT)
        {
            return Math.Abs(distance * (Math.Log(10.0) / (10.0 * exponent)) * sigmaRss);
        }

        /// <summary>Median of a number array (null when empty / no finite values).</summary>
        public static float? Median(IEnumerable<float> values)
        {
            var arr = new List<float>();
            foreach (var v in values)
                if (float.IsFinite(v)) arr.Add(v);
            if (arr.Count == 0) return null;
            arr.Sort();
            int mid = arr.Count / 2;
            return arr.Count % 2 == 1 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2f;
        }

        /// <summary>Population standard deviation (null for <2 samples).</summary>
        public static float? StdDev(IEnumerable<float> values)
        {
            var arr = new List<float>();
            foreach (var v in values) if (float.IsFinite(v)) arr.Add(v);
            if (arr.Count < 2) return null;
            float mean = 0f;
            foreach (var v in arr) mean += v;
            mean /= arr.Count;
            float variance = 0f;
            foreach (var v in arr) variance += (v - mean) * (v - mean);
            variance /= arr.Count;
            return Math.Sqrt(variance);
        }
    }

    /// <summary>Distance estimate for one device.</summary>
    public readonly struct DistanceEstimate
    {
        public float? Distance;
        public float Sigma;
        public float Confidence;
        public bool TxAssumed;
        public int Samples;

        public DistanceEstimate(float? distance, float sigma, float confidence, bool txAssumed, int samples)
        {
            Distance = distance;
            Sigma = sigma;
            Confidence = confidence;
            TxAssumed = txAssumed;
            Samples = samples;
        }
    }

    /// <summary>
    /// Sliding-window RSSI + distance estimator for one BLE device.
    /// Feed each advertisement; call Estimate() for the current smoothed result.
    /// </summary>
    public class RssEstimator
    {
        private readonly List<(float Rssi, float? Tx, float T)> window = new List<(float, float?, float)>();
        public readonly int MaxSamples;
        public readonly float Exponent;

        public RssEstimator(int maxSamples = 48, float exponent = PathLoss.DEFAULT_PATH_LOSS_EXPONENT)
        {
            MaxSamples = maxSamples;
            Exponent = exponent;
        }

        public void Add(float? rssi, float? txPower, float nowMs)
        {
            if (!rssi.HasValue || float.IsNaN(rssi.Value)) return;
            window.Add((rssi.Value, txPower.HasValue && !float.IsNaN(txPower.Value) ? txPower : null, nowMs));
            if (window.Count > MaxSamples) window.RemoveAt(0);
        }

        public int Count => window.Count;

        public void Reset() => window.Clear();

        public DistanceEstimate Estimate()
        {
            if (window.Count == 0)
                return new DistanceEstimate(null, float.PositiveInfinity, 0f, true, 0);

            var samples = window;
            float? medianRssi = PathLoss.Median(samples.ConvertAll(s => s.Rssi));
            var reported = new List<float>();
            foreach (var s in samples)
                if (s.Tx.HasValue) reported.Add(s.Tx.Value);
            bool txAssumed = reported.Count == 0;
            float txUsed = txAssumed ? PathLoss.TX_POWER_DEFAULT_DBM : (PathLoss.Median(reported) ?? 0f);
            float rssiStd = (PathLoss.StdDev(samples.ConvertAll(s => s.Rssi)) ?? 0f);

            if (!medianRssi.HasValue)
                return new DistanceEstimate(null, float.PositiveInfinity, 0f, true, 0);

            float d = PathLoss.DistanceFromRss(medianRssi, txUsed, Exponent) ?? 0f;
            // Floor uncertainty at 6% of d: RSSI distances are inherently noisy.
            float sigma = Math.Max(PathLoss.DistanceSigmaFromRssStd(d, rssiStd, Exponent), d * 0.06f, 0.3f);

            // Confidence: sample depth + RSSI stability.
            float sampleScore = Math.Min(1f, samples.Count / 12f);
            float noiseScore = Math.Max(0f, 1f - rssiStd / 12f); // 0σ→1, 12σ→0
            float confidence = Math.Round(0.85f * sampleScore * noiseScore, 3);

            return new DistanceEstimate(d, sigma, confidence, txAssumed, samples.Count);
        }
    }
}

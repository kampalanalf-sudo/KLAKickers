///////////////////////////////////////////////////////////////////////////////
// KLAKickers — step detection from device motion (accelerometer).
// Straight port of the web app's core/steps.ts, so it behaves identically.
//   |a| → high-pass vs slow running mean → peak above threshold + min interval.
// No UnityEngine dependency.
///////////////////////////////////////////////////////////////////////////////

using System;

namespace KLAKickers.Core
{
    public readonly struct StepEvent
    {
        public readonly bool Step;
        /// <summary>Seconds since the last detected step.</summary>
        public readonly float Phase;

        public StepEvent(bool step, float phase)
        {
            Step = step;
            Phase = phase;
        }
    }

    public static class HeadBob
    {
        /// <summary>Head-bob vertical offset (meters) derived from step phase.</summary>
        public static float At(float phase) => Math.Sin(phase * Math.PI * 2f) * 0.02f;
    }

    public class StepDetector
    {
        private float mean;
        private float lastT;
        private float lastStepT;
        private int stepCount;
        private float intervalEma = 0.8f; // seconds between steps (running estimate)
        private bool hasMean;

        private readonly float minIntervalMs;
        private readonly float threshold;
        private readonly float meanAlphaPerSec;

        public StepDetector(float minIntervalMs = 300f, float threshold = 0.55f, float meanAlphaPerSec = 4f)
        {
            this.minIntervalMs = minIntervalMs;
            this.threshold = threshold;
            this.meanAlphaPerSec = meanAlphaPerSec;
        }

        public void Reset()
        {
            mean = 0f;
            lastT = 0f;
            lastStepT = 0f;
            stepCount = 0;
            intervalEma = 0.8f;
            hasMean = false;
        }

        public int Steps => stepCount;
        public float IntervalSec => intervalEma;

        /// <summary>
        /// Feed an acceleration sample. acc = (x, y, z) in m/s² (linear when available,
        /// otherwise including gravity — relative high-pass behaviour is identical).
        /// </summary>
        public StepEvent Update(float ax, float ay, float az, float nowMs)
        {
            float t = nowMs;
            float a = Math.Sqrt(ax * ax + ay * ay + az * az);
            float dt = lastT > 0f ? (t - lastT) / 1000f : 0.016f;
            lastT = t;

            if (!hasMean)
            {
                mean = a;
                hasMean = true;
                return new StepEvent(false, 0f);
            }

            // Slow running mean of magnitude (high-pass reference).
            float alpha = 1f - Math.Exp(-dt * meanAlphaPerSec * 0.25f);
            mean = mean + alpha * (a - mean);

            float highpass = a - mean;
            bool step = false;

            if (t - lastStepT > minIntervalMs && highpass > threshold)
            {
                step = true;
                if (lastStepT > 0f)
                {
                    float interval = (t - lastStepT) / 1000f;
                    if (interval > 0.25f && interval < 2.5f)
                        intervalEma = intervalEma + 0.35f * (interval - intervalEma);
                }
                stepCount++;
                lastStepT = t;
            }

            float phase = lastStepT > 0f ? Math.Min(1f, (t - lastStepT) / 1000f / intervalEma) : 0f;
            return new StepEvent(step, phase);
        }
    }
}

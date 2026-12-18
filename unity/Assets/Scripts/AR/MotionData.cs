///////////////////////////////////////////////////////////////////////////////
// KLAKickers — sensor wiring helpers for the mobile-skeleton (Android/iOS).
//
// Unity exposes device motion and orientation through the InputSystem / AR
// Foundation. This scaffold keeps the binding deliberately explicit: wire your
// sensor callback into FeedSample(accX, accY, accZ, heading) — see README.
// Nothing here synthesizes accelerometer or orientation data.
///////////////////////////////////////////////////////////////////////////////

using System;
using UnityEngine;

namespace KLAKickers.AR
{
    public static class DeviceSensors
    {
        /// <summary>A single sensor sample envelope the game consumes.</summary>
        public readonly struct Sample
        {
            public float Ax; public float Ay; public float Az; // acceleration, m/s²
            public float HeadingDeg;                           // compass degrees
            public float PitchRad;
            public float RollRad;
            public float TimestampMs;

            public Sample(float ax, float ay, float az, float headingDeg, float pitchRad, float rollRad, float timestampMs)
            {
                Ax = ax; Ay = ay; Az = az;
                HeadingDeg = headingDeg; PitchRad = pitchRad; RollRad = rollRad;
                TimestampMs = timestampMs;
            }
        }

        /// <summary>Optional callback used by platform plugin layers.</summary>
        public static Action<Sample> OnSample;

        /// <summary>
        /// Helper the platform glue calls when it has a real sample.
        /// The game never calls this itself — the platform's native glue does.
        /// </summary>
        public static void FeedSample(Sample sample)
        {
            OnSample?.Invoke(sample);
        }
    }
}

///////////////////////////////////////////////////////////////////////////////
// KLAKickers — device-motion tracker (dead reckoning from steps).
// Straight port of the web app's motion.ts. Never fabricates anything:
// only real accelerometer samples move the phone.
///////////////////////////////////////////////////////////////////////////////

using UnityEngine;
using KLAKickers.Core;

namespace KLAKickers.AR
{
    public sealed class MotionTracker
    {
        private readonly StepDetector detector = new StepDetector();
        private float x, z;
        private float targetX, targetZ;
        private float bob;
        private float phase;
        private bool hasMotion;
        private float lastStepMs;
        private readonly float stepLength = Settings.StepLengthM;

        public bool HasRealData => hasMotion;
        public float BobAmount => bob;
        public Vector3 Position => new Vector3(x, 0f, z);
        public int StepCount => detector.Steps;

        public void Reset()
        {
            detector.Reset();
            x = 0f; z = 0f; targetX = 0f; targetZ = 0f;
            phase = 0f; bob = 0f; hasMotion = false; lastStepMs = 0f;
        }

        /// <summary>Feed an acceleration sample (m/s²); advances dead reckoning.</summary>
        public void Update(float ax, float ay, float az, float nowMs, float heading)
        {
            hasMotion = true;
            var r = detector.Update(ax, ay, az, nowMs);
            phase = r.Phase;

            if (r.Step)
            {
                lastStepMs = nowMs;
                var v = Coordinate.ForwardVector(heading);
                targetX += v.X * stepLength;
                targetZ += v.Z * stepLength;
            }

            x += (targetX - x) * 0.14f;
            z += (targetZ - z) * 0.14f;

            bob = HeadBob.At(phase);
        }
    }
}

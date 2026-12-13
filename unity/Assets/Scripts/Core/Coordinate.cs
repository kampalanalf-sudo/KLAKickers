///////////////////////////////////////////////////////////////////////////////
// KLAKickers — coordinate math.
// A straight port of the web app's core/coordinate.ts (identical conventions):
//   local ground frame (meters, right-handed): x = East, z = South of North, y = Up.
//   North == -Z (heading 0 looks along -Z). Compass heading: 0 = North, clockwise.
// No UnityEngine dependency — pure C# so it is unit-testable anywhere.
///////////////////////////////////////////////////////////////////////////////

using System;

namespace KLAKickers.Core
{
    public static class Coordinate
    {
        public const float Deg2Rad = (float)(Math.PI / 180.0);
        public const float Rad2Deg = (float)(180.0 / Math.PI);

        public struct Vec2
        {
            public float X;
            public float Z;
            public Vec2(float x, float z) { X = x; Z = z; }
        }

        /// <summary>Normalize an angle to [0, 360).</summary>
        public static float WrapDeg(float deg)
        {
            float d = deg % 360f;
            if (d < 0f) d += 360f;
            return d;
        }

        /// <summary>Compass bearing from east/north components, in degrees [0, 360).</summary>
        public static float BearingDeg(float east, float north)
        {
            return WrapDeg((float)(Math.Atan2(east, north) * Rad2Deg));
        }

        /// <summary>Bearing from the phone to a device (ground-plane, north = -Z).</summary>
        public static float BearingTo(float deviceX, float deviceZ, float phoneX, float phoneZ)
        {
            float dx = deviceX - phoneX;                 // east
            float dzNorth = -(deviceZ - phoneZ);         // north
            return BearingDeg(dx, dzNorth);
        }

        /// <summary>Relative bearing (device − heading), wrapped to [-180, 180).</summary>
        public static float RelativeBearing(float bearing, float heading)
        {
            float r = WrapDeg(bearing - heading);
            if (r >= 180f) r -= 360f;
            return r;
        }

        /// <summary>Unit forward vector of a compass heading, world frame (x=east, z=south).</summary>
        public static Vec2 ForwardVector(float headingDeg)
        {
            float h = headingDeg * Deg2Rad;
            return new Vec2(Math.Sin(h), -Math.Cos(h));
        }

        /// <summary>Cardinal label for a compass bearing.</summary>
        public static string Cardinal(float bearingDeg)
        {
            string[] names = { "N", "NE", "E", "SE", "S", "SW", "W", "NW" };
            return names[(int)Math.Round(WrapDeg(bearingDeg) / 45f) % 8];
        }

        /// <summary>True distance between two ground-plane points (meters).</summary>
        public static float Distance2D(float ax, float az, float bx, float bz)
        {
            float dx = bx - ax;
            float dz = bz - az;
            return Math.Sqrt(dx * dx + dz * dz);
        }

        /// <summary>Exponential moving average; null previous ⇒ previous value.</summary>
        public static float Ema(float value, float previous, float alpha)
        {
            if (float.IsNaN(previous)) return value;
            return previous + alpha * (value - previous);
        }
    }
}

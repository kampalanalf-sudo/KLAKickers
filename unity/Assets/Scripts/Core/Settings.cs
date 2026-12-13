///////////////////////////////////////////////////////////////////////////////
// KLAKickers — game constants (kept identical to the web app).
///////////////////////////////////////////////////////////////////////////////

namespace KLAKickers.Core
{
    public static class Settings
    {
        /// <summary>Distance inside which a device is captured (meters).</summary>
        public const float CaptureRadiusM = 2.5f;
        /// <summary>Maximum points for a device captured inside 1.5 m.</summary>
        public const int CapturePoints = 100;
        public const int CaptureBonusPoints = 50;
        /// <summary>Session cap (seconds).</summary>
        public const float SessionCapSec = 300f;
        /// <summary>Eye height of the "phone" (meters, standing/seated eye height).</summary>
        public const float EyeHeightM = 1.45f;
        /// <summary>Step-length used for dead reckoning (meters).</summary>
        public const float StepLengthM = 0.72f;
    }
}

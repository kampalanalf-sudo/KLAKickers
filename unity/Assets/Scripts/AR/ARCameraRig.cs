///////////////////////////////////////////////////////////////////////////////
// KLAKickers — camera rig.
//
// Convention (Unity world, same idea as the web app):
//   x = East, z = South of North, y = Up. Camera forward is -Z. Heading 0 = North.
//
// The rig drives the main camera from a pose source each frame. Device-sensor
// wiring lives in DevicePoseSource (mobile) and TestPoseSource (offline checks).
// This file is authored without a Unity editor in the sandbox — verify against
// a real build; see README for the exact sensor-access approach.
///////////////////////////////////////////////////////////////////////////////

using UnityEngine;

namespace KLAKickers.AR
{
    /// <summary>A minimal orientation/position source (real sensors or test rig).</summary>
    public interface IPoseSource
    {
        bool HasRealData { get; }
        float Heading { get; }          // compass degrees, 0 = North
        float Pitch { get; }            // radians (YXZ convention, on the camera)
        float Roll { get; }             // radians
        Vector3 Position { get; }       // ground plane (x = east, z = south)
    }

    /// <summary>
    /// Device-sensor pose source (Android/iOS).
    ///
    /// Honest behaviour: reports HasRealData=true only after at least one real
    /// orientation sample arrives. It never synthesizes poses.
    ///
    /// Sensor access: Unity exposes device orientation via ARFoundation/InputSystem
    /// (XRInput / InputSystem.DeviceIDs). This scaffold keeps the wiring minimal
    /// so the desktop and build targets always compile; the mobile-only sensor
    /// wiring must be confirmed on a device — see README §"AR & sensors".
    /// </summary>
    public sealed class DevicePoseSource : MonoBehaviour, IPoseSource
    {
        private float heading;
        private float pitch = -0.22f;  // slight look-down default
        private float roll;
        private bool hasRealData;

        public bool HasRealData => hasRealData;
        public float Heading => heading;
        public float Pitch => pitch;
        public float Roll => roll;
        private Vector3 position; // ground position — fed by the motion tracker each frame
        public Vector3 Position => position;

        /// <summary>Update the ground position (meters: x = east, z = south).</summary>
        public void SetPosition(Vector3 p) => position = p;

        /// <summary>Pass in real sensor values; called by the platform glue on each sample.</summary>
        public void UpdateSensor(float headingDeg, float pitchRad, float rollRad, bool realData)
        {
            if (headingDeg >= 0f) // -1 = "no new yaw sample"
                heading = ((headingDeg % 360f) + 360f) % 360f;
            pitch = Mathf.Clamp(pitchRad, -1.25f, 1.25f);
            roll = Mathf.Clamp(rollRad, -0.85f, 0.85f);
            hasRealData = hasRealData || realData;
        }

        public void Rotate(float headingDeltaDeg, float pitchDelta, float rollDelta)
        {
            heading = ((heading + headingDeltaDeg) % 360f + 360f) % 360f;
            pitch = Mathf.Clamp(pitch + pitchDelta, -1.25f, 1.25f);
            roll = Mathf.Clamp(roll + rollDelta, -0.85f, 0.85f);
        }

        private void Update()
        {
            // Device orientation wiring intentionally NOT enabled here.
            // Wire your real device-orientation callback into UpdateSensor() — see README.
        }
    }

    /// <summary>
    /// Drives the main camera each frame from a pose source.
    /// Mirrors the web app: eye height ~1.45 m, head bob while walking.
    /// </summary>
    public sealed class ARCameraRig : MonoBehaviour
    {
        public Transform CameraTarget;
        public float EyeHeightM = 1.45f;

        private IPoseSource pose;
        private float bob;

        public void Attach(IPoseSource poseSource) => pose = poseSource;

        public void SetHeadBob(float bobAmount) => bob = bobAmount;

        /// <summary>Camera transform for a pose (see README §"Coordinate frame").</summary>
        private void LateUpdate()
        {
            if (pose == null || CameraTarget == null) return;
            Vector3 p = pose.Position;
            CameraTarget.position = new Vector3(p.x, EyeHeightM + bob, p.z);
            // Unity camera forward = -Z; heading 0 = North (-Z).
            // Compass heading increases clockwise from North; Unity's +Y rotation is
            // counter-clockwise, so the yaw is -heading. A single Euler rotation with
            // Unity's default ZXY order gives exactly the AR convention:
            // yaw(-heading) * pitch(pitch, radians) * roll(roll, radians).
            CameraTarget.rotation = Quaternion.Euler(
                pose.Pitch * Mathf.Rad2Deg,
                -pose.Heading,
                pose.Roll * Mathf.Rad2Deg);
        }
    }
}

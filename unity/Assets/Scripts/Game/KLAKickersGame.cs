///////////////////////////////////////////////////////////////////////////////
// KLAKickers — game orchestrator (Unity scaffold).
//
// Full state machine: idle → arming → scanning → results (→ restart).
// Real BLE only — no synthetic device data, no simulated signal.
// On mobile, live BLE + motion/orientation drive the world; on desktop, the
// world renders and scanning reports honestly what the platform supports.
// NOT VERIFIED: authored without Unity in the sandbox.
///////////////////////////////////////////////////////////////////////////////

using System;
using System.Collections.Generic;
using UnityEngine;
using KLAKickers.Core;
using KLAKickers.Ble;
using KLAKickers.AR;
using KLAKickers.World;
using KLAKickers.UI;

namespace KLAKickers.Game
{
    public enum GameState { Idle, Arming, Scanning, Results }

    public sealed class BeaconState
    {
        public string Id;
        public string Name = "Unknown";
        public string Badge;
        public RssEstimator Estimator = new RssEstimator(48);
        public Trilateration Trilat = new Trilateration();
        public float LastSeen;
        public float? LastRssi;
        public float? LastTx;
        public BeaconVisual Visual;
        public UnknownRing UnknownRing;
        public bool Captured;
        public float CapturedAt;
        public float? CapturedDistance;
        public int Points;
        // smoothed display values
        public float? Distance;
        public float DistanceSigma = float.PositiveInfinity;
        public float Confidence;
        public Vector2? Position; // x,z in meters
        public float? Bearing;
        public float? RelBearing;
        public bool Selected;
    }

    public sealed class EditorPoseSource : IPoseSource   // desktop/editor preview (no BLE data)
    {
        private float heading;
        private float pitch = -0.22f;
        private float roll;
        private float x, z;
        public bool HasRealData => false;
        public float Heading => heading;
        public float Pitch => pitch;
        public float Roll => roll;
        public Vector3 Position => new Vector3(x, 0f, z);

        public void Update(float dt)
        {
            float speed = (Input.GetKey(KeyCode.LeftShift) || Input.GetKey(KeyCode.RightShift)) ? 5.2f : 2.8f;
            float fwd = 0f, strafe = 0f;
            if (Input.GetKey(KeyCode.W) || Input.GetKey(KeyCode.UpArrow)) fwd += 1f;
            if (Input.GetKey(KeyCode.S) || Input.GetKey(KeyCode.DownArrow)) fwd -= 1f;
            if (Input.GetKey(KeyCode.A) || Input.GetKey(KeyCode.LeftArrow)) strafe -= 1f;
            if (Input.GetKey(KeyCode.D) || Input.GetKey(KeyCode.RightArrow)) strafe += 1f;
            if (Input.GetKey(KeyCode.Q)) heading = (heading - 95f * dt + 360f) % 360f;
            if (Input.GetKey(KeyCode.E)) heading = (heading + 95f * dt) % 360f;
            if (Input.GetKey(KeyCode.X)) roll = Mathf.Clamp(roll + 1.2f * dt, -0.6f, 0.6f);
            if (Input.GetKey(KeyCode.C)) roll = Mathf.Clamp(roll - 1.2f * dt, -0.6f, 0.6f);

            // forward: (sin h, -cos h) in (x=east, z=south); right: (cos h, sin h)
            var h = Coordinate.ForwardVector(heading);
            float hRad = heading * Mathf.Deg2Rad;
            float rightX = Mathf.Cos(hRad);
            float rightZ = Mathf.Sin(hRad);
            x += (fwd * h.X + strafe * rightX) * speed * dt;
            z += (fwd * h.Z + strafe * rightZ) * speed * dt;
        }

        public void Reset()
        {
            x = 0f; z = 0f; heading = 0f; pitch = -0.22f; roll = 0f;
        }

        public void Rotate(float deltaHeading, float deltaPitch)
        {
            heading = (heading + deltaHeading + 360f) % 360f;
            pitch = Mathf.Clamp(pitch + deltaPitch, -1.25f, 1.25f);
        }
    }

    public sealed class KLAKickersGame : MonoBehaviour
    {
        // ---------------- references ----------------
        public GameState State { get; private set; } = GameState.Idle;

        private Transform worldRootTr;
        private Camera mainCamera;
        private ARCameraRig cameraRig;
        private HudView hud;
        private BleScanner scanner;
        private MotionTracker motion = new MotionTracker();
        private readonly Dictionary<string, BeaconState> beacons = new Dictionary<string, BeaconState>();

        private readonly Dictionary<string, Vector3> smoothedPositions = new Dictionary<string, Vector3>();

        private EditorPoseSource editorPose;
        private DevicePoseSource devicePose;
        private string selectedId;

        private float lastDevicesUpdate;
        private float lastHudUpdate;
        private float startedAt;
        private float sessionTimer;
        private int score;
        private int captured;
        private bool demoActive;

        private const float DotsTickMs = 150f;
        private const float HudTickMs = 200f;

        // ---------------- lifecycle ----------------

        private void Start()
        {
            mainCamera = Camera.main ?? CreateCamera();
            cameraRig = mainCamera.GetComponent<ARCameraRig>() ?? mainCamera.gameObject.AddComponent<ARCameraRig>();
            cameraRig.CameraTarget = mainCamera.transform;

            // World
            var root = new GameObject("WorldRootHost");
            root.transform.SetParent(transform, false);
            worldRootTr = root.transform;
            WorldBuilder.Build(worldRootTr);

            // Demo pose only on desktop/editor (never fabricates BLE data)
            bool desktopPlatform = !(Application.platform == RuntimePlatform.Android || Application.platform == RuntimePlatform.IPhonePlayer);
            if (desktopPlatform)
            {
                editorPose = new EditorPoseSource();
                editorPose.Reset();
                demoActive = true;
            }
            else
            {
                // Real device: real motion/orientation come from the platform glue
                // (DeviceSensors.FeedSample) — nothing here fabricates them.
                devicePose = gameObject.AddComponent<DevicePoseSource>();
                DeviceSensors.OnSample += OnSensorSample;
            }

            // HUD + scanner
            hud = gameObject.AddComponent<HudView>();
            hud.Build();
            hud.OnBegin += OnBegin;
            hud.OnStop += Stop;
            hud.OnRecenter += Recenter;
            hud.OnRestart += OnRestart;

            scanner = new BleScanner(null); // no native plugin wired yet — BLE stays honest
            scanner.Advertisement += OnScanEvent;

            hud.ShowStart();
            hud.SetFatalNote("Live BLE plugin not wired yet — beacons stay empty until a native BLE plugin is connected. See README §BLE.");
        }

        private void OnSensorSample(DeviceSensors.Sample sample)
        {
            if (devicePose == null) return;
            devicePose.UpdateSensor(sample.HeadingDeg, sample.PitchRad, sample.RollRad, true);
            // Motion tracker — drives dead reckoning & head-bob. Only real samples reach this.
            motion.Update(sample.Ax, sample.Ay, sample.Az, sample.TimestampMs, devicePose.Heading);
        }

        private void OnDestroy()
        {
            DeviceSensors.OnSample -= OnSensorSample;
        }

        private Camera CreateCamera()
        {
            var camGo = new GameObject("Main Camera");
            var cam = camGo.AddComponent<Camera>();
            camGo.tag = "MainCamera";
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = new Color(0.04f, 0.05f, 0.12f);
            return cam;
        }

        // ---------------- game flow ----------------

        private void OnBegin()
        {
            if (State == GameState.Arming || State == GameState.Scanning) return;
            State = GameState.Arming;
            hud.ShowHUD();
            hud.SetStatus("ARMING…");
            hud.SetFatalNote("");

            // BLE scan (honest: reports unavailable when no plugin is wired)
            try
            {
                scanner.Start();
            }
            catch { /* surfaced via status */ }

            // attach the camera rig once per start
            if (cameraRig != null)
                cameraRig.Attach(demoActive && editorPose != null ? editorPose : devicePose);

            hud.SetStatus(scanner.Status == BleStatus.Scanning ? "SCANNING…" : "BLE UNAVAILABLE");
            hud.SetHeading(GetHeading());

            State = GameState.Scanning;
            startedAt = Time.time;
            sessionTimer = 0f;
        }

        private void OnRestart()
        {
            scanner.Stop();
            // reset beacons, score, session — then immediately start a new one
            foreach (var kv in beacons) { kv.Value.Visual?.Dispose(); if (kv.Value.Visual != null) Destroy(kv.Value.Visual.Group); }
            foreach (var b in beacons.Values) if (b.UnknownRing != null) Destroy(b.UnknownRing.Go);
            beacons.Clear();
            smoothedPositions.Clear();
            score = 0;
            captured = 0;
            sessionTimer = 0f;
            startedAt = Time.time;
            motion.Reset();
            editorPose?.Reset();

            State = GameState.Idle;
            OnBegin();
        }

        private void Stop()
        {
            if (State == GameState.Idle || State == GameState.Results) return;
            State = GameState.Results;
            scanner?.Stop();
            FindResults();
        }

        private void FindResults()
        {
            int duration = Mathf.Max(1, Mathf.RoundToInt((Time.time - startedAt)));
            int discovered = beacons.Count;
            int capturedCount = 0;
            float sumAcc = 0f;
            int accCount = 0;
            float sumConf = 0f;
            foreach (var b in beacons.Values)
            {
                if (b.Captured)
                {
                    capturedCount++;
                    if (b.CapturedDistance.HasValue && float.IsFinite(b.CapturedDistance.Value))
                    {
                        sumAcc += b.CapturedDistance.Value;
                        accCount++;
                    }
                }
                if (float.IsFinite(b.Confidence)) sumConf += b.Confidence;
            }
            float? meanAcc = accCount > 0 ? (float?)(sumAcc / accCount) : null;
            float meanConf = beacons.Count > 0 ? sumConf / beacons.Count : 0f;

            // best-score persistence
            string key = "klakickers.best";
            int best = PlayerPrefs.GetInt(key, 0);
            if (score > best) { best = score; PlayerPrefs.SetInt(key, best); }
            hud.ShowResults(duration, discovered, capturedCount, score, best, meanAcc, meanConf);
            State = GameState.Results;
        }

        private void Recenter()
        {
            motion.Reset();
            editorPose?.Reset();
            foreach (var b in beacons.Values) b.Trilat.Reset();
            hud.SetStatus(State == GameState.Scanning ? "RE-CENTERED" : "STANDBY");
        }

        // ---------------- per-frame ----------------

        private void Update()
        {
            if (State == GameState.Scanning || State == GameState.Arming)
            {
                sessionTimer += Time.deltaTime;
                if (sessionTimer >= Settings.SessionCapSec)
                {
                    Stop();
                    return;
                }

                // editor pose (desktop) drives camera; otherwise sensors drive it
                if (demoActive && editorPose != null) editorPose.Update(Time.deltaTime);

                // camera rig — attached once per start, not per frame
                if (devicePose != null && motion != null && motion.HasRealData)
                    devicePose.SetPosition(motion.Position);
                if (cameraRig != null) cameraRig.SetHeadBob(motion.BobAmount);

                // devices (gated)
                if (Time.time * 1000f - lastDevicesUpdate >= DotsTickMs)
                {
                    lastDevicesUpdate = Time.time * 1000f;
                    UpdateDevices();
                }

                // beacons (per-frame animation)
                UpdateBeaconsFrame();
                // HUD (gated)
                if (Time.time * 1000f - lastHudUpdate >= HudTickMs)
                {
                    lastHudUpdate = Time.time * 1000f;
                    UpdateHud();
                }
            }

            // keep the camera alive in results + idle (camera always renders)
            if (State == GameState.Idle || State == GameState.Results)
            {
                // camera rig handles the pose itself via Update/LateUpdate
            }
        }

        // ---------------- devices ----------------

        private void OnScanEvent(BleAdvertisement ad)
        {
            if (State != GameState.Scanning && State != GameState.Arming) return;
            EnsureBeacon(ad);

            if (!beacons.TryGetValue(ad.DeviceId, out var b)) return;
            b.Estimator.Add(ad.Rssi, ad.TxPower, nowMs());
            b.LastSeen = nowMs();
            b.LastRssi = ad.Rssi;
            b.LastTx = ad.TxPower;
            if (!string.IsNullOrEmpty(ad.Name)) b.Name = ad.Name;
            if (ad.Uuids != null && ad.Uuids.Count > 0)
            {
                var known = BleKnownServices.Resolve(ad.Uuids[0]);
                if (known != "BLE device") b.Badge = known;
            }
        }

        private float nowMs() => Time.time * 1000f;

        private void EnsureBeacon(BleAdvertisement ad)
        {
            if (beacons.TryGetValue(ad.DeviceId, out var existing))
            {
                if (!string.IsNullOrEmpty(ad.Name) && ad.Name != existing.Name) existing.Name = ad.Name;
                return;
            }

            var beacon = new BeaconState();
            beacon.Id = ad.DeviceId;
            beacon.Name = !string.IsNullOrEmpty(ad.Name)
                ? ad.Name
                : !string.IsNullOrEmpty(ad.DeviceName) ? ad.DeviceName : "Unknown";
            beacon.Badge = ad.Uuids != null && ad.Uuids.Count > 0 ? BleKnownServices.Resolve(ad.Uuids[0]) : null;
            beacon.LastSeen = nowMs();
            beacon.Estimator = new RssEstimator(48);
            beacon.Trilat = new Trilateration();
            beacon.Visual = new BeaconVisual(worldRootTr, new Color(0.43f, 0.89f, 1f));
            beacons.Add(ad.DeviceId, beacon);
        }

        private void UpdateDevices()
        {
            Vector3 phonePos = GetPhonePosition();
            float heading = GetHeading();

            foreach (var b in beacons.Values)
            {
                var est = b.Estimator.Estimate();
                float? rssDist = est.Distance;
                b.Confidence = est.Confidence;
                b.DistanceSigma = est.Sigma;

                if (rssDist.HasValue && float.IsFinite(rssDist.Value))
                    b.Trilat.Add(phonePos.x, phonePos.z, rssDist.Value, est.Sigma, nowMs());

                var tr = b.Trilat.Estimate(phonePos.x, phonePos.z, nowMs());
                bool positionKnown = tr.Status == TrilaterationEstimate.Status.Ok;

                if (positionKnown)
                {
                    b.Position = new Vector2(tr.X, tr.Z);
                    b.Distance = tr.Distance;
                    b.DistanceSigma = tr.Sigma;
                    b.Bearing = Coordinate.BearingTo(tr.X, tr.Z, phonePos.x, phonePos.z);
                    b.Confidence = Mathf.Max(b.Confidence, tr.Confidence);
                }
                else
                {
                    b.Position = null;
                    b.Distance = rssDist ?? null;
                    b.Bearing = null;
                    b.Confidence = Mathf.Min(b.Confidence, 0.4f);
                }

                b.RelBearing = b.Bearing.HasValue ? Coordinate.RelativeBearing(b.Bearing.Value, heading) : null;

                // capture check
                if (!b.Captured && b.Distance.HasValue && float.IsFinite(b.Distance.Value) &&
                    b.Distance.Value <= Settings.CaptureRadiusM && nowMs() - b.LastSeen < 4000f)
                {
                    b.Captured = true;
                    b.CapturedAt = nowMs();
                    b.CapturedDistance = b.Distance.Value;
                    b.Points = Settings.CapturePoints + (b.Distance.Value < 1.5f ? Settings.CaptureBonusPoints : 0);
                    score += b.Points;
                    captured++;
                    b.Visual?.SetCaptured(true);
                }

                // dead beacons hidden
                if (nowMs() - b.LastSeen > 15000f)
                {
                    b.Visual?.SetVisibility(false);
                    b.UnknownRing?.SetVisibility(false);
                }
            }
        }

        private void UpdateBeaconsFrame()
        {
            Vector3 phonePos = GetPhonePosition();
            float t = Time.time;

            foreach (var b in beacons.Values)
            {
                if (nowMs() - b.LastSeen > 15000f) continue;

                bool positionKnown = b.Position.HasValue;
                if (b.Visual != null && positionKnown && b.Position.HasValue)
                {
                    // smooth-place the visual toward the trilaterated position
                    if (!smoothedPositions.TryGetValue(b.Id, out var sm))
                    {
                        sm = new Vector3(b.Position.Value.x, 0f, b.Position.Value.y);
                        smoothedPositions[b.Id] = sm;
                    }
                    sm = Vector3.Lerp(sm, new Vector3(b.Position.Value.x, 0f, b.Position.Value.y), 0.18f);
                    smoothedPositions[b.Id] = sm;
                    b.Visual.Group.transform.position = sm;
                    b.Visual.SetVisibility(true);
                    b.Visual.Update(t);
                    b.Visual.SetCaptured(b.Captured);
                }
                else
                {
                    b.Visual?.SetVisibility(false);
                    // unknown ring fallback when a distance is known and data is fresh
                    if (b.UnknownRing == null && b.Distance.HasValue && nowMs() - b.LastSeen < 8000f)
                    {
                        b.UnknownRing = new UnknownRing(worldRootTr);
                    }
                    if (b.UnknownRing != null && !positionKnown && b.Distance.HasValue && nowMs() - b.LastSeen < 8000f)
                    {
                        b.UnknownRing.Place(phonePos.x, phonePos.z);
                        b.UnknownRing.SetRadius(b.Distance.Value);
                        b.UnknownRing.SetVisibility(true);
                        b.UnknownRing.Pulse(t);
                    }
                    else
                    {
                        b.UnknownRing?.SetVisibility(false);
                    }
                }
            }
        }

        private void UpdateHud()
        {
            // rows sorted by distance
            var rows = new List<DeviceRowData>();
            foreach (var b in beacons.Values)
            {
                if (nowMs() - b.LastSeen > 15000f) continue;
                rows.Add(new DeviceRowData
                {
                    Id = b.Id,
                    Name = b.Name,
                    Badge = b.Badge,
                    Rssi = b.LastRssi,
                    Distance = b.Distance,
                    Confidence = b.Confidence,
                    Captured = b.Captured,
                    Points = b.Points,
                    Bearing = b.Bearing ?? 0f,
                    RelativeBearing = b.RelBearing ?? 0f,
                });
            }

            rows.Sort((a, b) =>
            {
                var da = a.Distance ?? float.PositiveInfinity;
                var db = b.Distance ?? float.PositiveInfinity;
                return da.CompareTo(db);
            });

            hud.SetDeviceRows(rows);
            hud.SetTimer(Mathf.RoundToInt(sessionTimer));
            hud.SetScore(score, captured);
            hud.SetHeading(GetHeading());

            var sel = beacons.TryGetValue(selectedId, out var s) ? s : null;
            hud.SetReticleLabel(sel != null
                ? (sel.Captured ? $"{sel.Name} · CAPTURED" : $"{sel.Name} · {(sel.Distance.HasValue ? sel.Distance.Value.ToString("0.0") + "m" : "—")}")
                : "");
        }

        // ---------------- helpers ----------------

        private float GetHeading()
        {
            if (demoActive && editorPose != null) return editorPose.Heading;
            if (devicePose != null) return devicePose.Heading;
            return 0f; // no wired telemetry — honestly zero until real samples arrive
        }

        private Vector3 GetPhonePosition()
        {
            if (demoActive && editorPose != null) return editorPose.Position;
            if (devicePose != null && motion != null && motion.HasRealData) return motion.Position;
            return Vector3.zero;
        }

        private void SelectDevice(string id)
        {
            selectedId = id;
            foreach (var b in beacons.Values) b.Selected = (b.Id == id);
        }

        private void Destroy(UnityEngine.Object obj)
        {
            if (obj == null) return;
#if UNITY_EDITOR || UNITY_STANDALONE || UNITY_ANDROID || UNITY_IOS
            UnityEngine.Object.Destroy(obj);
#endif
        }
    }
}

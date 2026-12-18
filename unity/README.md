# KLAKickers — Unity rebuild (scaffold)

A native-style rebuild of the web PWA (`src/`, `test/`). Everything committed
here is a **port**, not a production-verified Unity build. Read this file first.

## ⚠ Honest status (read this before claiming anything works)

- **Not compiled, not run, not tested.** This scaffold was authored without a
  Unity Editor, `dotnet`, or any Unity runtime available in the authoring
  environment. Every C# file in `Assets/Scripts/` and `Assets/Tests/` is
  *unverified* — a real Unity Editor compile (or `dotnet` check) may surface
  further errors, especially in the Unity-facing layers (`AR`, `World`, `UI`,
  `Game`) which were written to match Unity APIs by inspection, not by running.
- **The 3D world is unverified.** Sky, terrain, rocks, pine trees, and the
  capture ring are procedurally built in code in `World/WorldBuilder.cs`;
  whether they render correctly (shaders, lighting, scale, camera framing)
  has not been checked in any Editor.
- **The mobile app is not runnable as-is.** See "Mobile wiring" below.
- Do not claim a working Unity build, a green test suite, or a functioning
  AR/BLE app from this scaffold alone.

## What is ported (pure logic — identical to web)

`Assets/Scripts/Core/` mirrors `src/core/*.ts` with identical conventions:

| Web file | Unity file | Port status |
|---|---|---|
| `coordinate.ts` | `Core/Coordinate.cs` | Unverified port — intended identical math |
| `signal.ts` (path-loss + `RssEstimator`) | `Core/Signal.cs` | Unverified port — same smoothing/uncertainty |
| `steps.ts` | `Core/StepDetector.cs` | Unverified port — same high-pass logic |
| `trilateration.ts` (Gauss–Newton + honest stationary-phone guard) | `Core/Trilateration.cs` | Unverified port — identical stationary guard |
| `settings.ts` | `Core/Settings.cs` | Unverified port — identical constants |

These are **pure C#** (no Unity dependencies) and are designed to compile and
run under plain .NET, which makes the EditMode test port (below) straightforward.

## Unity-facing layers (written for Unity APIs; unverified)

| File | What it does |
|---|---|
| `AR/ARCameraRig.cs` | `IPoseSource` interface + `DevicePoseSource` (real sensor binding) + `ARCameraRig` driver (eye height, head-bob, smooth pose). Never synthesizes poses. |
| `AR/MotionTracker.cs` | Step detection → dead reckoning → head-bob (port of `motion.ts`). |
| `AR/MotionData.cs` | Sensor-sample envelope + `FeedSample(Sample)` contract. **Intentionally un-wired** — see "Mobile wiring". |
| `World/WorldBuilder.cs` | Procedural sky, sun, terrain, rocks, trees, capture ring, built at runtime. |
| `World/BeaconVisual.cs` | Beacon hologram column, glow, ground ring, rotating torus + unknown-device ring (runtime-built). |
| `UI/HudView.cs` | Runtime-built uGUI HUD (Top bar, device list, reticle, controls, start + results screens). **Not pixel-equivalent to the web HUD** — it is a functional stand-in. |
| `BLE/BleScanner.cs` | Passive-scan state machine around an `IBleScanPlugin`. **No native plugin is wired** — it never fabricates devices. |
| `Game/KLAKickersGame.cs` | Game orchestrator: `Idle → Scanning → Results`, beacon lifecycle, score, best-score persistence. Desktop/editor preview via `EditorPoseSource` (WASD + QE turn + X/C roll). |
| `Game/Bootstrap.cs` | One-tap scene bootstrap. |
| `Assets/Tests/EditMode/CoreTests.cs` | **EditMode tests** mirroring the web's 23 Node tests (coordinate, signal, steps, trilateration). Not run here. |

## How to run (desktop editor preview)

1. Install Unity **2022.3.45f1** (exact version in `ProjectSettings/ProjectVersion.txt`).
2. Open this `unity/` folder as a Unity project (File → Add Open Project).
3. In the **Project** window, select `Assets/Scripts/Game/Bootstrap.cs`.
4. Create an empty GameObject named `KLAKickers` and add `Bootstrap` to it.
5. Drag it into (or leave it in) the active scene and press Play.
6. On desktop, the camera is driven by `EditorPoseSource` (WASD to move,
   QE to turn, X/C to roll). BLE is **not** live — the game reports
   "BLE UNAVAILABLE" honestly instead of faking devices.
7. Run the EditMode tests in the Test Runner (should reproduce the web suite:
   coordinate, signal, steps, trilateration).

## Mobile wiring (required for a real AR build — NOT done here)

This scaffold is **not** a deployable mobile build. To get live BLE + motion on
a real phone, you must wire three native layers (see `BLE/BleScanner.cs` and
`AR/MotionData.cs` for the exact contracts):

1. **BLE plugin** (Android/iOS) implementing `IBleScanPlugin`: start/stop passive
   scan, raise `Advertisement` per advertisement (name, id, RSSI, TX power,
   UUIDs). No plugin is included — this is the platform-specific part the web
   app gets from Web Bluetooth.
2. **Motion + orientation**: feed real accelerometer and compass samples into
   `DeviceSensors.FeedSample(...)` (or equivalently into `MotionTracker` and
   `DevicePoseSource.UpdateSensor(...)`). The scaffold
   intentionally never fabricates pose or accelerometer data.
3. **URP/Forward rendering + mobile camera** — the web app uses plain WebGL;
   on mobile you need a render pipeline and AR-Foundation-style camera handling
   (or use the deprecated device-camera path, which is unverified).

Do not ship or claim this as a "working mobile AR app" until those three layers
are implemented and run on a real device.

## Not included / deliberately omitted

- No AR Foundation dependency (avoiding mobile-AR licensing friction in a
  scaffold). Orientation/motion are explicit contracts.
- No third-party BLE NuGet/plugin (would need a device to validate).
- No camera-image feed (the web app does orientation-only AR; on mobile you'd
  need ARFoundation or a custom camera pipeline).
- No `ProjectSettings` Mobile XR config beyond the minimal pointer.

## Layout

```
unity/
├── Packages/manifest.json          # inputsystem + test-framework (versions pinned)
├── ProjectSettings/ProjectVersion.txt
├── Assets/
│   ├── Scripts/
│   │   ├── Core/                   # pure C# port (Coordinate, Signal, StepDetector, Trilateration, Settings)
│   │   ├── AR/                     # ARCameraRig, MotionTracker, MotionData (un-wired sensor contracts)
│   │   ├── World/                  # WorldBuilder, BeaconVisual (runtime-built 3D)
│   │   ├── UI/                     # HudView (runtime uGUI)
│   │   ├── BLE/                    # BleScanner (IBleScanPlugin contract)
│   │   └── Game/                   # KLAKickersGame, Bootstrap
│   └── Tests/EditMode/CoreTests.cs
└── README.md                       # this file
```

## Known limits / what may break

- `Assets/Tests/EditMode/CoreTests.cs` may not compile in the Test Runner
  until the exact `com.unity.test-framework` version matches the Editor
  (pinned to a known-compatible version in `manifest.json`).
- `UI/HudView.cs` uses `Resources.GetBuiltinResource<Font>` for default text;
  if Unity's builtin font API differs in your version this will fall back to
  the editor default rather than crash.
- The desktop preview pose (`EditorPoseSource`) is ergonomic, not accurate —
  it's a stand-in for real device telemetry.
- `KLAKickersGame.cs` uses `PlayerPrefs` for best-score persistence, which
  under mobile build is fine but not versioned.
- The motion tracker and `ARCameraRig` have no gravity-filtering / sanity
  bounds applied yet (web app did none either).

# KLAKickers — AR Proximity Hunt

A hyper-realistic 3D augmented reality game for Android phones (and desktop Chrome).
The phone **passively scans for nearby Bluetooth LE devices** in its real proximity and
**plots the discovered devices in 3D**, showing each device's **estimated distance,
bearing relative to the phone, and confidence** — in a live AR camera view, with a
fully walkable 3D dusk world as fallback preview.

Game logic (capture/score/streaks) is deliberately modular and documented in
`src/game/game.ts` — it is the obvious place for your future game logic.

---

## What it does

1. You tap **Begin Scan** — the browser asks for BLE access (Web Bluetooth, Chrome),
   camera access (for the AR overlay) and motion sensors (for orientation + step
   tracking).
2. The app passively listens for BLE advertisements (`navigator.bluetooth.requestLEScan`)
   and shows real devices discovered around the phone — names, GATT service badges,
   RSSI (signal strength) and TX power.
3. Distances come from a **path-loss estimate** (RSSI + reported TX power) and bearings
   come from **incremental trilateration** — see the accuracy notes below.
4. You walk around — the phone's dead-reckoned position (gyro compass + step detection)
   is integrated as you move, and the 3D beacons follow.
5. Get within the capture ring (≈2.5 m) of a beacon to **capture** it. 100 points,
   plus a precision bonus for close captures. Session score + best score are shown in
   the results screen.

## Privacy & safety

- The app **never connects to or reads from any discovered BLE device** — it only
  observes the unauthenticated advertisements, and only while the page is open and
  focused. Nothing is sent to any server by default; everything stays in the browser.
- The BLE API is also the source of the real privacy controls: browsers only surface
  the devices the app asks to see.
- **Optional cloud sync (off by default):** if you explicitly configure an HTTPS
  endpoint, the app can POST a redacted, anonymous session record (duration, score,
  captures, device-kind histogram — never names, positions, or location data) to a
  small Lambda + DynamoDB backend you deploy yourself. See
  [docs/SYNC.md](docs/SYNC.md). The default state is: no sync, no network request.

## Accuracy — what's real, what's estimated

**Real:** device identity (name/ID), RSSI (dBm, from actual advertisements), TX power
(when the device reports it), discovery timing.

**Estimated — never claimed as exact:**

| Value | How | Confidence |
| --- | --- | --- |
| Distance | `d = 10^((txPower − RSSI) / (10·n·log10 d))`, smoothed over a rolling window with a 1σ band (default path-loss exponent n=3.5, indoor BLE). TX power defaults to 0 dBm (standard BLE default) when unreported and is labelled as assumed / EST in the UI. | ±few metres typical, higher with walls/bodies |
| Bearing / direction | The browser cannot measure a device's bearing directly. Instead the app integrates the phone's dead-reckoned position (compass yaw + accelerometer step detection) and solves each device's 3D position as a **least-squares trilateration** over its RSSI radius history — the best achievable without an AR depth sensor. Reported with a confidence dot (green ≥ 0.66, amber ≥ 0.4, red below). | ±1–3 m over a walked path; no bearing shown until enough samples exist |
| Camera alignment | Device orientation is used on a best-effort basis (compass heading → yaw; beta/gamma → pitch/roll, clamped). Real AR alignment in browsers is approximate — the demo-pose toggle lets you set the world exactly. | visual |

The AR view shows each device as a floating **AI-rendered sprite** (or the human
avatar for unnamed devices) anchored to the best position estimate; while a device
is insufficiently located, no direction is invented — a dashed ground ring at the
estimated distance is shown instead, with the label asking you to **walk the space**
(the more the phone moves, the better the trilateration converges).

### Device rendering (honest)

Every beacon shows one of two sprites at its center:

- **Unnamed device** → a holographic human-avatar sprite. Missing names are never
  fabricated; the avatar makes the "device we can't identify" visible instead of
  producing a meaningless glowing column.
- **Named device** → a 3D AI-rendered image of the *closest matching device class*
  (smart watch → a watch-style render, earbuds → earbuds-style render, phone →
  phone-style render, etc.). These are **representative renders of a typical
  device of that class** — the BLE advertisement exposes only the name and class
  hints, never the exact SKU — so they are never presented as a scan of your
  specific device model. If a render can't load, a procedural placeholder disc
  appears (never a blank sprite).

### Day/night environment (real place)

The world backdrop is not fixed dusk. It switches by time of day:

- **Day (06:30–19:30 local)** → a daytime photo — baked day photo by default,
  or your own **Google Street View** image if you configure one (below).
- **Night (19:30–06:30 local)** → a night photo.
- **AUTO** (default) → time-of-day switch; **PROCEDURAL** → the fictional dusk
  world; **DAY** / **NIGHT** → force one photo.
- **Live camera always wins** — the real room stays the world once the camera is up.

Toggle with the **ENV button** (bottom controls): AUTO → PROCEDURAL → DAY → NIGHT.

**Street View / exact-place background (operator-supplied):** copy
`public/local.config.example.js` to `public/local.config.js` and set your own
coordinates and API key:

```js
window.KLA_MAPS = { lat: 0.0, lng: 0.0, key: 'YOUR_GOOGLE_MAPS_API_KEY' };
```

The daytime backdrop becomes an actual Google Street View image locked to the
phone's heading. **No coordinates are hardcoded or inferred anywhere** — without
the config the app falls back to the baked day/night photos. If you don't want
Street View at all, simply don't create `local.config.js` (it's gitignored).

**VPS render extension point** — optional, documented, off by default — see
[docs/VPS.md](docs/VPS.md). Do not assume it works from this repo without
verifying it on your own infrastructure.

**Cloud session sync** — optional, documented, off by default — see
[docs/SYNC.md](docs/SYNC.md). The reference Lambda + DynamoDB implementation lives
in [`serverless/`](serverless/). It is a spike — deploy it yourself on your own AWS
account before relying on it.

## Run it

```sh
npm install
npm run dev      # dev server on 0.0.0.0:5173
npm run build    # type-check + production bundle
npm test         # unit tests for the core math (28 assertions)
npm run icons    # regenerate PWA icons (pure node, optional)
```

Then open the preview (or the deployment URL) in **Chrome / Edge on an Android phone**
and allow Bluetooth, camera and motion permissions. For the full AR experience install
the PWA to your home screen (`⋮ → Add to Home Screen`).

### Desktop preview / demo pose

On desktop machines there are no BLE sensors or cameras. The app defaults to a
**Demo pose**: WASD / arrow keys move the phone, Q/E rotate, X/C tilt, and dragging the
3D view looks around. This is **not a simulation of BLE devices** — it only moves the
camera. Real beacons only appear from a real BLE scan. You can toggle the demo pose
with the ✥ button, and it resets your dead-reckoned position.

## Known limitations (honest)

- **No iOS/Safari.** Web Bluetooth is absent from Safari; on iPhone the app cannot
  scan (the world still renders; the start screen says exactly this).
- **Experimental BLE scanning.** `requestLEScan()` is still an experimental
  Chrome feature (and is rejected in most desktop/mobile browsers). When unavailable,
  the app falls back to a per-device picker + `watchAdvertisements()`, and a clear
  status is shown in the HUD. BLE advertisement data is also filtered by browser
  policy (e.g., names are only shown for some devices).
- **No ARCore/ARKit.** This is a browser PWA, so there is no depth-plane anchoring;
  beacons are anchored to the dead-reckoned local frame, not a world map.
- **Distance is approximate.** RSSI is affected by walls, bodies, and the antenna's
  orientation — a real, honest estimate is shown, but it is never precise. Distance is
  shown with its 1σ uncertainty band (e.g. `10 m ± 1.4 m`) and an EST tag when the
  beacon never reported its TX power. A beacon with no reported TX power can be far
  off — walk toward it and watch the band tighten.


## Building the Android APK (no Unity)

An Android build is provided via **Capacitor** (`android/`) — the web app in an
off-the-shelf native shell. The full status, prerequisites, build commands and
honest runtime caveats are in [docs/ANDROID.md](docs/ANDROID.md). In this
sandbox the APK could not be produced (no JDK/Android SDK).

## Unity rebuild

A Unity rebuild of the game is scaffolded under [`unity/`](unity/README.md).
It is a **complete scaffold, not a verified build**: the pure logic
(`Core/`, `Tests/EditMode/`) is a straight port of the web app, while the
Unity-facing layers (`AR`, `World`, `UI`, `BLE`, `Game`) are written for Unity
APIs but were authored without a Unity Editor — nothing in `unity/` has been
compiled, run, or tested. BLE requires a native platform plugin; see
`unity/README.md` for the honest status and the exact wiring needed.

## Project layout

```
index.html
public/manifest.json, icons/       # PWA shell (installable, fullscreen)
public/devices/                    # AI-rendered device sprites (representative)
public/backdrop/                   # baked day/night environment photos
src/
  main.ts                          # boot + per-frame loop
  core/                            # pure, unit-tested math — no DOM / three
    coordinate.ts                  # ground frame + compass math
    signal.ts                      # RSSI → distance + uncertainty + smoothing
    trilateration.ts               # incremental least-squares 3D solve
    steps.ts                       # accelerometer step detection
    device-type.ts                 # name/appearance → rendered device kind
  ble/scanner.ts                   # Web Bluetooth wrapper (passive scan)
  ar/                              # camera model
    orientation.ts                 # device orientation → camera pose
    motion.ts                      # step-counted dead reckoning
    demo.ts                        # desktop demo pose (real sensors off)
  world/                           # three.js scene
    scene.ts                       # environment: sky, sun, terrain, props, dust
    beacons.ts                     # device-sprite beacons + dashed signal path
    device-sprite.ts               # async AI-image loader + fallback disc
    backdrop.ts                    # day/night "real place" backdrop policy
    textures.ts                    # procedural canvas textures (zero assets)
  game/game.ts                     # orchestrator: arm → track → capture → results
  ui/
    hud.ts + hud.css               # HUD, start screen, results screen
    labels.ts                      # projected 3D beacon labels
  audio/ambience.ts                # procedural Web Audio (no assets)
test/                              # node:test unit tests (math only)
scripts/gen-icons.mjs              # zero-dep PWA icon generator
```

## What's deliberately out of scope

- GATT connections / reads (passive scan only).
- A world map or ARCore-style anchored world.
- Any gaming beyond the baseline loop + score (this is yours to build on — see the
  `Game` class).

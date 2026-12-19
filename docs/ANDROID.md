# Building the Android APK (no Unity)

KLAKickers' Android build uses **Capacitor** — an open-source native
shell around the web app (the same `dist/` that powers the web PWA).
It is not Unity.

## Current status (honest)

The Android **project** is fully scaffolded in this repository:

```
android/
├── app/                 # Capacitor + our app (com.klakickers.app)
│   ├── build.gradle
│   ├── src/main/AndroidManifest.xml  # INTERNET, CAMERA, BLUETOOTH_SCAN/CONNECT
│   └── src/main/assets/public/       # the web app (copied at sync time)
├── gradle wrapper + build.gradle     # Gradle 8.x, Android Gradle Plugin 8.13.0
└── capacitor-cordova-android-plugins/
```

The following **CANNOT** happen inside the sandbox this scaffold was authored in
— be aware before claiming a green APK:

- **No JDK / no Android SDK / no Gradle runtime.** Gradle's `JAVA_HOME` line
  fails, so no `assembleDebug` or `assembleRelease` can run here.
- **No mobile device or emulator.** The BLE/motion/camera runtime paths
  have never been started on Android — they are code-reviewed, not executed.

## Building the APK — GitHub Actions (recommended)

This repository ships a GitHub Actions workflow
(`.github/workflows/android.yml`) that builds the debug APK on
GitHub-hosted runners without a local Android SDK:

```
actions/checkout@v4
actions/setup-java@v5  (temurin JDK 21 — Capacitor 8.7.1 generates VERSION_21 Gradle targets)
actions/setup-node@v4 (Node 22)
Android SDK 36 cmdline tools via sdkmanager
npm ci
npm test           (23/23)
npm run build
npx cap sync android
./gradlew assembleDebug
actions/upload-artifact@v4  (artifact: app-debug.apk, 30-day retention)
```

**Status:** the workflow is committed and green as of this writing —
the debug APK is uploaded as an artifact, downloadable from the
[GitHub Actions run page](https://github.com/kampalanalf-sudo/KLAKickers/actions/runs/50488689957).
It covers the debug build only (no signing, no Play Store release).
The APK has never been installed or run on a device — the BLE/motion/
camera runtime paths are still code-reviewed, never executed.

## Building the APK locally (with a real machine)

The following still requires a machine with JDK 21, Android SDK and Gradle
(e.g. Android Studio):

## What you need (one-time)

1. Install **Android Studio** (or the standalone Android SDK command-line tools)
   for Linux/macOS/Windows. It provides the JDK, SDK, NDK and Gradle wrapper
   needs. See <https://developer.android.com/studio>
2. Enable **ADB**: `adb devices` should list your connected phone (or an emulator).
3. In `~/.gradle/gradle.properties` (or `local.properties` next to `android/`),
   point `sdk.dir` at your Android SDK — e.g.
   `sdk.dir=/Users/you/Library/Android/sdk`. Gradle fails with a
   "SDK location not found" error until this is set.

The Android Gradle Plugin (8.13.0) and Capacitor 8.x require a modern SDK
(compileSdk 36, targetSdk 36, minSdk 24 — see `android/variables.gradle`).

## Build commands

From the repo root (web build is re-run automatically):

```sh
npm ci                  # first time
npm run android:build   # build + sync + ./gradlew assembleDebug
npm run android:release # signed release build (needs keystore)
```

Output (debug):  `android/app/build/outputs/apk/debug/app-debug.apk`
Output (release): `android/app/build/outputs/apk/release/app-release.apk`

Or build and install in one go:

```sh
npx cap run android
```

## First-time mobile runtime notes (honest)

- **Permissions.** The manifest declares `CAMERA`, `BLUETOOTH_SCAN/CONNECT`,
  `ACCESS_FINE_LOCATION`/`COARSE_LOCATION`. Android asks for them at runtime —
  the app requests them via the browser/permissions flow on first launch.
  BLE scanning on Android < 31 requires the location permission; on Android 13+
  the native BLE plugin requests BLUETOOTH_SCAN/CONNECT at runtime.
- **BLE native path** (`src/ble/capacitor-ble.ts`) uses
  `@capacitor-community/bluetooth-le` — the official plugin that mirrors the
  Web Bluetooth API. It is used *in place of* `navigator.bluetooth` in the
  Capacitor WebView. In plain browsers, Web Bluetooth remains the path.
- **Motion / orientation** uses the standard Web `devicemotion` /
  `deviceorientation` events (same as the web app). They are wired through
  the same `OrientationTracker` / `MotionTracker` modules and work in the
  Capacitor WebView. Do **not** deploy this to devices until you have verified
  the AR camera overlay and dead-reckoned position on one.
- **Camera.** The AR overlay uses getUserMedia. On Android the CAMERA
  permission is required; AR mode falls back to the world renderer when the
  camera is unavailable.
- **Do NOT claim the APK is "tested"** until you have installed it on a phone
  and exercised: start → capture → results, with BLE + motion live.
- **Release signing.** For Play Store you must create a keystore
  (`./gradlew ...` then `jarsigner`) — out of scope here; this scaffold only
  documents the path.

## What the web app does (also the app)

Identical build artifact: `npm run build` → `dist/` → synced into the
Android project by `npx cap sync android`. The web app remains the
"primary" product — the APK is the same code packaged natively.

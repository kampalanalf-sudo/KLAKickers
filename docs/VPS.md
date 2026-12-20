# VPS render extension point (OPTIONAL, unverified)

KLAKickers is designed so that the heavy 3D-world rendering — device
imagery, the real-world backdrop, avatar sprites — can be generated on a
machine of your own (for example, your Ubuntu VPS) and injected into the app
as static assets. This is a **documented, off-by-default extension point**, not a
verified pipeline.

Nothing in this repo has been deployed to or tested against a real VPS. The
default build is fully self-contained: all device images and both backdrop
photos (day/night) are committed or vendored locally, and the AR world renders
entirely on the phone. Do NOT claim — and never tell a user — that the VPS
path works without testing it yourself.

## What the extension point is

A VPS-side side-channel for generating the AI-rendered imagery, e.g.:

```
local  —  avatar-human.png, watch.png, earbuds.png, …
     oppo  (copied into public/devices/ in this repo)

remote (your VPS + Arena API or equivalent)
      request: { kind: "watch", style: "dark" }
      response: PNG image data
      on success: copy into public/devices/<kind>.png and rebuild
```

Wired in this repo as `window.KLA_VPS` — an operator-supplied configuration
that is **honoured only if the operator explicitly sets it**. The app never
POSTs to the endpoint, never downloads anything from it, and never sends any
device data (name, BLE data, location, coordinates) to any remote service.
Any live integration code would be an explicit, opt-in extension — never the
default path.

Why we keep it opt-in:

- The sandbox/CI environment cannot verify a live VPS connection (outbound
  allowlist, no VPS access here). Shipping a "working" remote path would be
  fabrication — so it is documented, not shipped.
- BLE advertisement data is personal proximity information. Default deploys
  must keep processing on-device; a remote render endpoint receiving device
  names or positions would require its own consent + privacy argument.
- The local default (AI-rendered representative images + baked day/night
  photos) is already built and shipped, and requires no remote services.

## What to do if you want to use it yourself

1. Provision your own Ubuntu VPS, with Node 22+, HTTPS exposed (no
   `localhost` assumptions for the browser or an installed APK — browser and
   Capacitor-packaged apps must reach `https://vps.example.org/...` from
   their own origins).
2. Deploy whatever renderer you trust on the VPS (Arena API, a local image
   model, etc.). Keep the operator's credentials in `local.config.js` or the
   VPS only — never in the git repo.
3. Tell us the URL pattern you want; the integration would be a single,
   explicit config option (`window.KLA_VPS = { endpoint, token }`) plus an
   opt-in code path in `src/core/` that fetches and places the images.
4. Verify end-to-end on your VPS before telling anyone it works: device scan →
   sprite shows the rendered device → no data appears in the git repo.

## Never

- Never paste a token or API key into the git repo, a README, a test fixture,
  a PR description or a committed file.
- Never hardcode a VPS address in source — the config must be operator-supplied
  at runtime, never a build-time literal.
- Never send BLE device names, coordinates, or location data to a remote
  endpoint without an explicit, operator-reviewed consent step.

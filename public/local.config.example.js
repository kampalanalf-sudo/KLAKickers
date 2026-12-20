// Example operator config — copy this to `public/local.config.js` and fill in
// YOUR OWN values. `public/local.config.js` is gitignored and is never committed.
//
// CRITICAL: this file holds your Google Maps key (and, if you choose, VPS
// credentials for the optional remote render extension point). It never enters
// git, and nothing in this file is ever committed or shared.
//
// NOTE: the coordinate placeholders below are FICTIONAL — replace them with
// your own location before using. Do not copy real coordinates or keys from
// your private files or conversations.

// 1. Google Street View (daytime "real place" backdrop).
//    Without this, the app automatically shows the baked day/night photos.
// window.KLA_MAPS = {
//   lat: 0.0,     // REPLACE — your latitude
//   lng: 0.0,     // REPLACE — your longitude
//   key: 'REPLACE_WITH_YOUR_GOOGLE_MAPS_API_KEY',
// };

// 2. OPTIONAL remote render extension point (see docs/VPS.md).
//    Off by default — the app never calls this endpoint unless the operator
//    configures it. Everything here is unverified and manual.
// window.KLA_VPS = {
//   endpoint: 'https://your-vps.example.org/render-device',
//   token: 'REPLACE_WITH_YOUR_TOKEN',
// };

// 3. OPTIONAL cloud sync of session results (POST /sync/result).
//    Off by default — nothing is sent unless you explicitly set this. See
//    docs/SYNC.md for the privacy contract and setup steps.
// window.KLA_CLOUD = {
//   apiUrl: 'https://your-api.example.org',   // HTTPS only
//   syncEnabled: true,                         // REQUIRED — presence alone does not sync
//   installId: 'your-random-install-id',       // optional; else a random one is created
// };

# Cloud session sync (OPTIONAL — off by default)

KLAKickers is fully on-device by design. This document describes the **optional**
`POST /sync/result` extension: a small HTTPS endpoint that stores one redacted
session record in DynamoDB. Nothing is sent unless the operator explicitly opts in.

## Privacy contract

Before anything leaves the device, the client **redacts** the session to:

- `installId` — a random per-install id (stored locally, never derived from hardware)
- `sessionId` — per-session entropy id
- `durationSec` / `discovered` / `captured` / `score` — aggregate counts
- `classifications` — device-kind histogram (`{"spiro": 1, "watch": 2}`), never names
- `appVersion` — the app version string
- `source` — `web` / `android` / `ios`

**Never** leaves the device: BLE device names, raw advertisements, positions,
coordinates, contacts, location data of any kind. The server re-validates the
payload and drops any unknown fields before writing.

No credentials or secrets are stored in `public/local.config.js`, which is gitignored.

## Opting in

1. Deploy the `serverless/` tree to your own AWS account (see `serverless/README.md`).
2. In `public/local.config.js` (create from the example), set:
   ```js
   window.KLA_CLOUD = {
     apiUrl: 'https://your-api.example.org',  // HTTPS only
     syncEnabled: true,                        // required — presence alone does not sync
     installId: 'your-random-install-id',      // optional
   };
   ```
3. `npm run build` / rebuild the APK. That is the entire setup.

The default state (no config, or any invalid config) is: **no sync, no network request.**

## What the client does at session end

`src/cloud/sync.ts` builds the redacted payload from the session (duration,
discovered/captured counts, score, classification histogram), computes a random
install id if none is configured (stored in localStorage), and fires a fire-and-forget
`POST` with a 8-second timeout. Failures are logged nowhere and never block the UI.

## What the server does

`serverless/src/handler.mjs` validates the payload (`serverless/src/validation.mjs`),
builds one redacted item, and writes it to DynamoDB with a 90-day TTL:

- PK `pk = session#<installId>` · SK `sk = session#<sessionId>`
- Idempotent: re-posting the same session overwrites the record.
- `POST /sync/result` → `202`, anything else → `405`; wrong path → `404`; bad body → `400`.

## Backend choices

Two persistence backends, identical handlers/validation/redaction:

- **DynamoDB** (default, fully serverless) — see `serverless/template.yaml` and `serverless/README.md`.
- **RDS Postgres** (your existing instance) — see `serverless/template.postgres.yaml`
  and `docs/AWS.md` §3b. Auth via short-lived auth tokens; no static DB password.

## Known limitations (spike, not production)

- No auth — anyone with the URL can write. The schema captures no personal data,
  but production deployments should put API Gateway usage plans / rate-limit / key
  management in front of the endpoint.
- No attempt to verify the remote endpoint. If the server is misconfigured, sync
  fails silently and the app keeps running.
- No end-to-end test of a live deploy — this is a spike. `serverless/test/sync.test.mjs`
  covers validation and handler logic with an in-memory stub.

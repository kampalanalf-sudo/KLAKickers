# serverless/ — POST /sync/result (spike)

A minimal, **off-by-default** session-result sync for KLAKickers:
an HTTPS endpoint that validates a single anonymous, redacted session record and
stores it in DynamoDB. Not part of the app build — the Vite/Capacitor bundles are
fully self-contained and send no telemetry. Nothing in this `serverless/` tree is
gitignored or excluded; it is reference code you deploy when you opt in.

## Payload (redacted — anonymous)

| Field | Meaning |
|---|---|
| `installId` | random per-install id (or explicit operator id), `^[A-Za-z0-9_-]{8,64}$` |
| `sessionId` | per-session id, `^[A-Za-z0-9_-]{8,128}$` |
| `durationSec` | integer 1..86400 |
| `discovered` | integer 0..1000 (devices seen) |
| `captured` | integer 0..1000 (devices within capture radius) |
| `score` | integer 0..1 000 000 |
| `classifications` | map of device-kind → count, e.g. `{"spiro": 1, "watch": 2}` — never device names |
| `appVersion` | string ≤ 32, or `"unknown"` |
| `source` | `web` / `android` / `ios` / `unknown` |

**Never** device names, positions, coordinates, contacts, or location data. The
client redacts at send-time; the server re-validates and drops anything unknown.
Unknown extra fields are stripped server-side.

## API

```
POST /sync/result
Content-Type: application/json
→ 202  {"ok":true,"sessionId":"…"}
→ 400  invalid JSON / payload (details in `errors[]`)
→ 405  anything other than POST
→ 404  any path other than /sync/result
→ 500  DynamoDB write failure
```

## DynamoDB schema (single table)

Table: `klakickers-sessions` (or the `SYNC_TABLE` env var)
- Partition key: `pk` — `session#<installId>`
- Sort key: `sk` — `session#<sessionId>`
- Attributes: all payload fields + `startedAt` (ISO) + `ttl` (epoch seconds, 90-day retention)
- TTL: attribute `ttl` — set on every item; DynamoDB deletes items automatically when
  `ttl` passes. Without TTL every record persists forever.
- Idempotent: a repeated POST of the same session overwrites the previous record.

## Backend variants

| Backend | Entry | Table | Deploy |
|---|---|---|---|
| DynamoDB (default, fully serverless) | `src/index.mjs` | `klakickers-sessions` (auto-created) | `serverless/template.yaml` |
| RDS Postgres (your existing instance) | `src/postgres-index.mjs` | `klakickers_sessions` (you create it) | `serverless/template.postgres.yaml` |

Both share `src/handler.mjs` (pure logic) + `src/validation.mjs`, so validation,
response contract and redaction are identical. The payload, response shape and
redaction contract in this README apply to both.

### DynamoDB (default) — 90-day TTL

The table is auto-provisioned by SAM (`template.yaml`, `TTLAttributeName: ttl`).

### RDS Postgres (your existing instance)

`src/postgres-index.mjs` wires `src/postgres-writer.mjs` (idempotent upsert) —
auth via `rds:GenerateDbAuthToken` (short-lived token, no static password).
Procedure:

```sql
-- once, in your database:
CREATE TABLE IF NOT EXISTS klakickers_sessions (
  install_id text NOT NULL,
  session_id text NOT NULL,
  duration_sec integer NOT NULL,
  discovered integer NOT NULL,
  captured integer NOT NULL,
  score integer NOT NULL,
  classifications jsonb NOT NULL DEFAULT '{}',
  app_version text NOT NULL DEFAULT 'unknown',
  source text NOT NULL DEFAULT 'unknown',
  started_at timestamptz NOT NULL,
  ttl bigint NOT NULL,
  PRIMARY KEY (install_id, session_id)
);
```

Deploy: `npm install pg && sam build --template-file template.postgres.yaml &&
sam deploy --guided --parameter-overrides RDS_HOST=<your-hostname>` — the
hostname must never be committed or passed in plain-text files.

Retention: Postgres has no built-in TTL — schedule `DELETE FROM klakickers_sessions WHERE ttl < now_epoch LIMIT 1000` (EventBridge, cron, etc.).

## Deploy (reference — manual)

```bash
cd serverless
sam build                   # optional, container-less plain JS
sam deploy --guided         # creates the API, function, and table
# copy the "SyncApiUrl" output into window.KLA_CLOUD.apiUrl
```

or create the resources by hand:

```bash
aws dynamodb create-table --table-name klakickers-sessions \
  --attribute-definitions AttributeName=pk,AttributeType=S AttributeName=sk,AttributeType=S \
  --key-schema AttributeName=pk,KeyType=HASH AttributeName=sk,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST

# enable TTL retention on the `ttl` attribute (90-day records, epochSeconds):
aws dynamodb update-time-to-live --table-name klakickers-sessions \
  --time-to-live-specification Enabled=true,AttributeName=ttl
```

> `template.yaml` already declares both — `AWS::Serverless::SimpleTable` with
> `TTLAttributeName: ttl` handles the table + TTL in one deploy.

## Client wiring

`src/cloud/sync.ts` reads `window.KLA_CLOUD` (see `public/local.config.example.js`).
Off by default — the app never uploads unless `syncEnabled: true` is set. The game
calls `maybeSyncSession()` once per session at the end of the run.

## What is NOT verified

- No live deployment has been created (no AWS account / sandbox access). The SAM
  template is a reference — treat it as such.
- The DynamoDB record shape is a spike, not a compatibility contract.
- The endpoint is open to anyone who knows the URL (no auth). It captures no
  personal data, but an internet-facing open endpoint is still an attack surface;
  put it behind API Gateway usage plans / rate limiting in production.

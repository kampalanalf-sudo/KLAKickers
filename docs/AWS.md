# AWS deployment guide (reference, opt-in)

How KLAKickers moves server-side onto AWS — the app itself stays client-side
(BLE, camera, trilateration, 3D world all run on the phone). What moves is the
**infrastructure**: hosting, session persistence, optional monitoring and the
optional sprite-generation path. Nothing here is applied automatically — you
create the resources yourself, on your own account, using your own credentials.

## Ground rules

- **Never** commit AWS access keys, secrets, or your instance hostnames. Keep
  them in your private environment / SAM parameters / local config — never in
  this repo. The reference templates take them as deploy-time parameters.
- Region shown below as `eu-north-1` (your instance's region). Change it for
  your own account — examples are not instructions to copy verbatim.

## 1. Create a CLI profile

Run this **on your machine** (never inside the repo, and never paste the output
or your credentials into chat):

```bash
aws configure --profile klakickers --region eu-north-1
# — or if you use AWS SSO:
aws sso login --profile klakickers
aws sso logout --profile klakickers   # when done
```

`aws configure` may prompt for a region (defaults to what you pass with `--region`).
The guide below assumes `--profile klakickers`.

## 2. Host the web build (S3 + CloudFront)

The current default is GitHub Pages (`gh-pages`), which is fine for a first
deploy but is not a production-grade host. A proper AWS path:

```bash
# 1. bucket + upload (simplest correct step):
aws s3 mb s3://klakickers-web --profile klakickers --region eu-north-1
npm run build
aws s3 sync dist/ s3://klakickers-web --delete --profile klakickers

# 2. front it with CloudFront (console or `aws cloudfront create-distribution`
#    with a minimal Origins/DefaultRootObject config — use redirect-to-https
#    for the viewer protocol; long-lived cache for /assets/*, since those are
#    content-hashed). The `DefaultRootObject: "index.html"` is the one setting
#    that matters — it is what serves the app's index.html from the domain root.
```

Notes:
- A minimal CloudFront distribution is more reliable via the console or a
  small script than via a hand-written one-liner — copy the console's
  "Create distribution" flow, or grab the ready JSON from `aws cloudfront
  create-distribution` docs. This template intentionally doesn't hand you a
  blind-copy JSON — a wrong cache policy is worse than none.
- The APK is a static bundle and doesn't depend on this host; only the PWA
  installs (home-screen) do.
- Route 53 + custom domain are optional polish.

## 3. Session sync service (Lambda + API Gateway)

The opt-in cloud sync documented in [docs/SYNC.md](SYNC.md) is exactly this.
Two persistence backends, pick one:

### 3a. DynamoDB (default, serverless)

`serverless/template.yaml` (already scaffolded) — SAM deploy:

```bash
cd serverless
sam build
sam deploy --guided          # creates the table + API + Function
```

Then set `window.KLA_CLOUD` in `public/local.config.js` with the output API URL.

### 3b. RDS Postgres (your existing instance — production-style)

For Postgres persistence, the reference template is
`serverless/template.postgres.yaml` — same Function + API, no table
provisioning (the RDS instance already exists).

**Table DDL (once, in your database):**
```sql
CREATE TABLE IF NOT EXISTS klakickers_sessions (
  install_id      text        NOT NULL,
  session_id      text        NOT NULL,
  duration_sec    integer     NOT NULL,
  discovered      integer     NOT NULL,
  captured        integer     NOT NULL,
  score           integer     NOT NULL,
  classifications jsonb       NOT NULL DEFAULT '{}',
  app_version     text        NOT NULL DEFAULT 'unknown',
  source          text        NOT NULL DEFAULT 'unknown',
  started_at      timestamptz NOT NULL,
  ttl             bigint      NOT NULL,
  PRIMARY KEY (install_id, session_id)
);
```

Deploy the Function with the RDS-backed entry:

```bash
cd serverless
npm install pg                                  # bundled with the function
sam build --template-file template.postgres.yaml
sam deploy --guided --parameter-overrides \
  RDS_HOST=<your-instance-hostname> RDS_REGION=eu-north-1
# never pass hostnames in plain text files — parameters, not files
```

The Function authenticates to Postgres with short-lived **auth tokens**
(`rds:GenerateDbAuthToken`, invoked by the Lambda via its IAM role) —
**no static database password is ever stored or transmitted**. This mirrors
the `aws rds generate-db-auth-token` CLI pattern in your own terminal:

```bash
psql "host=$RDSHOST port=5432 dbname=postgres user=postgres sslmode=require password=$(aws rds generate-db-auth-token --hostname $RDSHOST --port 5432 --username postgres --region eu-north-1)"
```

**Keep that hostname in an environment variable, never in git or chat.**

`src/postgres-index.mjs` wires the sync endpoint's persistence through
`src/postgres-writer.mjs` (single `pg` connection per invocation, idempotent
`ON CONFLICT (install_id, session_id) DO UPDATE` — re-posting the same session
overwrites the record). The pure handler, validation, and response contract are
identical to the DynamoDB path (`serverless/src/handler.mjs`).

**Retention:** Postgres has no built-in TTL like DynamoDB. Add a scheduled
cleanup (e.g., EventBridge-triggered Lambda or a cron task) running
`DELETE FROM klakickers_sessions WHERE ttl < $now_epoch LIMIT 1000`.

## 4. Monitoring

- CloudWatch Logs — enabled by default on the Lambda; set an alarm on
  `Errors`/`Throttles`.
- CloudWatch Metrics — `SyncApi` invocation count + `durationMs`.
- DynamoDB path: also enable TTL on the table (SAM `TTLAttributeName: ttl` handles this).

## 5. What NOT to put on AWS

- `public/local.config.js` — coordinates, keys, and any pasted infrastructure
  stay on your own machine. The repo contains examples with `REPLACE_ME`
  placeholders only.
- BLE advertisements, names, positions, coordinates, contacts, or any per-device
  data — the privacy contract in `docs/SYNC.md` forbids it.

## 6. Verifying (on your machine)

```bash
curl -X POST https://<your-api-host>/sync/result \
  -H 'Content-Type: application/json' \
  -d '{"installId":"inst-verify-me","sessionId":"verify-0000-1","durationSec":10,"discovered":1,"captured":0,"score":0,"classifications":{"spiro":1},"appVersion":"1.0.0","source":"web"}'
```

A `202` and the `pk`/`sk`/`install_id`/`session_id` rows in your database
confirm the round trip. Re-run to verify the idempotent overwrite.

## Known limitations

Reference-only: nothing in this document has been run against a live AWS
account in this sandbox. Validated client-side app tests + serverless tests;
the live deploy is yours to run, verify, and own.

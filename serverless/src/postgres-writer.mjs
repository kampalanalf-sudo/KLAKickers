/**
 * RDS Postgres writer for POST /sync/result.
 *
 * Same redacted item shape as the DynamoDB writer (serverless/src/handler.mjs) —
 * only the storage backend changes. Auth uses the short-lived token pattern from
 * `aws rds generate-db-auth-token` (RDS GenerateDbAuthToken), so NO static DB
 * password is ever stored — a fresh token is minted per Lambda invocation.
 *
 * Dependencies are injected (tokenProvider, clientFactory) so the module stays
 * unit-testable without pg or the RDS SDK. The deploy entry
 * (src/postgres-index.mjs) wires it to real AWS.
 */

const TABLE_RE = /^[a-z][a-z0-9_]{0,62}$/;

export function createPostgresWriter({
  tokenProvider,
  clientFactory,
  table = 'klakickers_sessions',
}) {
  if (!TABLE_RE.test(table)) throw new Error(`invalid table name: ${table}`);

  let tokenCache = null; // minted once per invocation; token lifetime is min-minutes
  async function token() {
    if (!tokenCache) tokenCache = await tokenProvider();
    return tokenCache;
  }

  return {
    async putItem({ Item }) {
      const password = await token();
      const client = clientFactory({ password });
      await client.connect();
      try {
        await client.query(
          `INSERT INTO ${table}
             (install_id, session_id, duration_sec, discovered, captured, score,
              classifications, app_version, source, started_at, ttl)
           VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10::timestamptz,$11)
           ON CONFLICT (install_id, session_id) DO UPDATE SET
             duration_sec = EXCLUDED.duration_sec,
             discovered    = EXCLUDED.discovered,
             captured      = EXCLUDED.captured,
             score         = EXCLUDED.score,
             classifications = EXCLUDED.classifications,
             app_version   = EXCLUDED.app_version,
             source        = EXCLUDED.source,
             started_at    = EXCLUDED.started_at,
             ttl           = EXCLUDED.ttl`,
          [
            Item.installId,
            Item.sessionId,
            Item.durationSec,
            Item.discovered,
            Item.captured,
            Item.score,
            JSON.stringify(Item.classifications ?? {}),
            Item.appVersion,
            Item.source,
            Item.startedAt,
            Item.ttl,
          ],
        );
      } finally {
        await client.end().catch(() => {});
      }
    },
  };
}

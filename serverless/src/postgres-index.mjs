/**
 * Deploy entry — wires the RDS Postgres writer into the sync endpoint.
 *
 * Credentials/connection come from env vars, never from the repo:
 *   RDS_HOST, RDS_PORT (default 5432), RDS_USER (default postgres),
 *   RDS_DB (default postgres), SYNC_TABLE (default klakickers_sessions),
 *   AWS_REGION (default eu-north-1).
 * The `pg` module must be bundled with the function (npm install pg) — the
 * Lambda runtime does not ship it.
 */
import { createPostgresWriter } from './postgres-writer.mjs';
import { createHandler } from './handler.mjs';

const HOST = process.env.RDS_HOST;
const PORT = Number(process.env.RDS_PORT ?? 5432);
const USER = process.env.RDS_USER ?? 'postgres';
const DB = process.env.RDS_DB ?? 'postgres';
const TABLE = process.env.SYNC_TABLE ?? 'klakickers_sessions';
const REGION = process.env.AWS_REGION ?? 'eu-north-1';

function json(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST,OPTIONS', 'Access-Control-Allow-Headers': 'content-type' },
    body: JSON.stringify(body),
  };
}

export const handler = async (event) => {
  if (!HOST) return json(500, { ok: false, error: 'misconfigured', detail: 'RDS_HOST env var is not set' });

  const { RDSClient, GenerateDbAuthTokenCommand } = await import('@aws-sdk/client-rds');
  const rds = new RDSClient({ region: REGION });
  const tokenProvider = async () => {
    const r = await rds.send(new GenerateDbAuthTokenCommand({ Host: HOST, Port: PORT, Username: USER }));
    return r.AuthToken;
  };

  let pg;
  try {
    pg = (await import('pg')).default;
  } catch {
    return json(500, { ok: false, error: 'pg_missing', detail: 'pg is not bundled with this function.' });
  }
  const clientFactory = ({ password }) => new pg.Client({
    host: HOST, port: PORT, user: USER, password, database: DB,
    ssl: { rejectUnauthorized: false },
  });

  const writer = createPostgresWriter({ tokenProvider, clientFactory, table: TABLE });
  return createHandler({ docClient: writer, tableName: TABLE })(event);
};

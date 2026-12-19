// One small connection per serverless instance, through Supabase's connection pooler.
// The connection string comes only from the DATABASE_URL environment variable.
import postgres from "postgres";

const FRESH_AFTER = 8000;   // a sleeping serverless instance can wake with a dead socket, so reconnect after 8s idle
const QUERY_LIMIT = 6000;   // never let one request hang: give up after 6s and start clean next time

let sql = null, lastUsed = 0;
function retire() {
  if (sql) sql.end({ timeout: 0 }).catch(() => {});
  sql = null;
}
function client() {
  if (sql && Date.now() - lastUsed > FRESH_AFTER) retire();
  lastUsed = Date.now();
  if (sql) return sql;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  sql = postgres(url, {
    prepare: false,       // required by the pooler in transaction mode (port 6543)
    max: 3,               // a few requests can share one warm instance without queuing
    idle_timeout: 8,
    connect_timeout: 5,
    ssl: /@(localhost|127\.0\.0\.1)[:/]/.test(url) ? false : "require"   // TLS always, except a local test database
  });
  return sql;
}

const SLOW = new Set(["DB_TIMEOUT", "CONNECT_TIMEOUT", "CONNECTION_CLOSED", "CONNECTION_ENDED", "CONNECTION_DESTROYED", "ECONNRESET", "ETIMEDOUT", "EPIPE"]);
export const isConnectionError = e => SLOW.has(e?.code);

// Parameterised only: values travel separately from the SQL text, so they can never change the query.
export async function q(text, params = []) {
  let timer;
  const limit = new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error("database timeout"), { code: "DB_TIMEOUT" })), QUERY_LIMIT); });
  try { return await Promise.race([client().unsafe(text, params), limit]); }
  catch (e) { if (isConnectionError(e)) retire(); throw e; }
  finally { clearTimeout(timer); lastUsed = Date.now(); }
}

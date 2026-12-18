// One small connection per serverless instance, through Supabase's connection pooler.
// The connection string comes only from the DATABASE_URL environment variable.
import postgres from "postgres";

let sql = null;
function client() {
  if (sql) return sql;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  sql = postgres(url, {
    prepare: false,       // required by the pooler in transaction mode (port 6543)
    max: 1,
    idle_timeout: 20,
    connect_timeout: 10,
    ssl: /@(localhost|127\.0\.0\.1)[:/]/.test(url) ? false : "require"   // TLS always, except a local test database
  });
  return sql;
}

// Parameterised only: values travel separately from the SQL text, so they can never change the query.
export const q = (text, params = []) => client().unsafe(text, params);

// Try the whole app on your computer with no accounts: npm run dev → http://localhost:3000
// Uses an in-memory Postgres (PGlite) with the real schema, seed and API code.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import crypto from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { handle, HttpError } from "../lib/handlers.js";

const root = new URL("..", import.meta.url).pathname;
const db = new PGlite();
await db.exec(await readFile(join(root, "supabase/schema.sql"), "utf8"));
await db.exec(await readFile(join(root, "supabase/seed.sql"), "utf8"));
const q = async (t, p = []) => (await db.query(t, p)).rows;
const PEPPER = process.env.KEY_PEPPER || crypto.randomBytes(32).toString("hex");   // local only; production reads KEY_PEPPER from Vercel
const HEADERS = JSON.parse(await readFile(join(root, "vercel.json"), "utf8")).headers[0].headers;   // same security headers as Vercel
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".webp": "image/webp", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".txt": "text/plain" };

http.createServer(async (req, res) => {
  if (req.url === "/api/v1") {
    let raw = ""; for await (const c of req) raw += c;
    const key = String(req.headers.authorization || "").slice(7).toLowerCase();
    const ctx = { who: crypto.createHmac("sha256", PEPPER).update("key:" + key).digest("hex"), ip: "local", country: process.env.COUNTRY || "in" };
    res.setHeader("content-type", "application/json");
    try {
      if (!/^[0-9a-f-]{32,36}$/.test(key)) throw new HttpError(401, "Missing device key.");
      res.end(JSON.stringify(await handle(q, ctx, JSON.parse(raw || "{}"))));
    } catch (e) { res.statusCode = e.status || 500; res.end(JSON.stringify({ error: e.status ? e.message : String(e) })); }
    return;
  }
  const path = normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^(\.\.[/\\])+/, "");
  const file = join(root, "public", path === "/" ? "index.html" : path);
  for (const h of HEADERS) res.setHeader(h.key, h.value.replace(" upgrade-insecure-requests", ""));
  try { const data = await readFile(file); res.setHeader("content-type", TYPES[extname(file)] || "application/octet-stream"); res.end(data); }
  catch { res.statusCode = 404; res.end("Not found"); }
}).listen(process.env.PORT || 3000, () => console.log("unsaid running at http://localhost:" + (process.env.PORT || 3000)));

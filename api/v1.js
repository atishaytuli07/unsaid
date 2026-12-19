// The only server endpoint: POST /api/v1 { action, ...data }
// Who you are = HMAC of your device key (the raw key is never stored).
// Where you are = the 2-letter country Vercel adds to the request (the IP is never stored).
import crypto from "node:crypto";
import { q, isConnectionError } from "../lib/db.js";
import { handle, HttpError } from "../lib/handlers.js";

const PEPPER = process.env.KEY_PEPPER;
const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$|^[0-9a-f]{32}$/;
const hmac = (secret, value) => crypto.createHmac("sha256", secret).update(value).digest("hex");

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  const send = (status, data) => { res.statusCode = status; res.end(JSON.stringify(data)); };

  try {
    if (!PEPPER || PEPPER.length < 32) throw new Error("KEY_PEPPER is missing or too short");
    if (req.method !== "POST") return send(405, { error: "Use POST." });

    const origin = req.headers.origin;
    let sameSite = !origin;
    try { sameSite ||= new URL(origin).host === req.headers.host; } catch {}
    if (!sameSite) return send(403, { error: "Not allowed." });
    if (!String(req.headers["content-type"] || "").startsWith("application/json")) return send(415, { error: "Send JSON." });
    if (Number(req.headers["content-length"] || 0) > 4096) return send(413, { error: "Too long." });

    const auth = String(req.headers.authorization || "");
    const key = auth.startsWith("Bearer ") ? auth.slice(7).trim().toLowerCase() : "";
    if (!KEY.test(key)) return send(401, { error: "Missing device key." });

    const ip = String(req.headers["x-real-ip"] || req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    const day = new Date().toISOString().slice(0, 10);
    const cc = String(req.headers["x-vercel-ip-country"] || "").toLowerCase();

    const ctx = {
      who: hmac(PEPPER, "key:" + key),
      ip: ip ? hmac(PEPPER, "ip:" + day + ":" + ip).slice(0, 32) : "",   // rotates daily, only for rate limits
      country: /^[a-z]{2}$/.test(cc) ? cc : null
    };
    let body;
    try { body = req.body; } catch { return send(400, { error: "Send valid JSON." }); }
    return send(200, await handle(q, ctx, body));
  } catch (e) {
    if (e instanceof HttpError) return send(e.status, { error: e.message });
    if (isConnectionError(e)) return send(503, { error: "The mailbox is slow right now. Try again in a moment." });
    console.error(e);
    return send(500, { error: "The mailbox is having a moment. Try again." });
  }
}

// End-to-end through the real stack: api/v1.js → lib/handlers.js → lib/db.js (postgres driver) → Postgres wire protocol.
// npm run test:driver
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { readFileSync } from "node:fs";

const db = await PGlite.create();
await db.exec(readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8"));
await db.exec(readFileSync(new URL("../supabase/seed.sql", import.meta.url), "utf8"));
const server = new PGLiteSocketServer({ db, port: 54329, host: "127.0.0.1" });
await server.start();

process.env.DATABASE_URL = "postgres://postgres@127.0.0.1:54329/postgres";
process.env.KEY_PEPPER = "x".repeat(64);
const { default: handler } = await import("../api/v1.js");

const call = (key, body, extra = {}) => new Promise(done => {
  const headers = { host: "unsaid.vercel.app", "content-type": "application/json", authorization: "Bearer " + key, "x-vercel-ip-country": extra.cc || "IN", "x-real-ip": extra.ip || "1.2.3.4", ...extra.headers };
  const res = { statusCode: 200, setHeader() {}, end(b) { done({ status: this.statusCode, ...JSON.parse(b) }); } };
  handler({ method: extra.method || "POST", headers, body }, res);
});
const K = n => `${String(n).repeat(8)}-1111-4111-8111-${String(n).repeat(12)}`;
const A = K(1), B = K(2), C = K(3);
let failed = 0; const ok = (n, c) => { console.log((c ? "✓ " : "✗ ") + n); if (!c) failed++; };

const h = await call(A, { action: "hello" });
ok("hello returns numbers through the real driver", h.status === 200 && typeof h.online === "number" && typeof h.passed === "number");
const s = await call(A, { action: "next" });
ok("next returns a parsed letter object", s.letter && typeof s.letter.id === "number" && typeof s.letter.body === "string");
ok("write saves (country from header, lower-cased)", (await call(A, { action: "write", body: "the first real letter through the driver", allowReplies: true })).ok);
const got = (await call(B, { action: "next" }, { cc: "BR" })).letter;
ok("stranger receives it with country 'in'", got.body.includes("first real letter") && got.country === "in");
ok("help toggles (bigint ids work)", (await call(B, { action: "help", id: got.id })).helped === true);
ok("reply with offer", (await call(B, { action: "reply", id: got.id, body: "welcome. it gets lighter.", offer: true }, { cc: "BR" })).ok);
let inbox = await call(A, { action: "inbox" });
ok("inbox JSON parsed with numbers", inbox.mine.length === 1 && inbox.mine[0].helped === 1 && inbox.replies[0].country === "br" && typeof inbox.replies[0].id === "number");
ok("answer yes starts a thread", (await call(A, { action: "answer", id: inbox.replies[0].id, answer: "yes" })).ok);
inbox = await call(A, { action: "inbox" });
const t = inbox.threads[0];
ok("thread has both opening letters", t.msgs.length === 2 && t.msgs[0].me === true && t.msgs[1].me === false);
ok("pen-pal letter sends", (await call(A, { action: "pal", id: t.id, body: "thank you, truly." })).ok);
ok("must wait for reply (409)", (await call(A, { action: "pal", id: t.id, body: "again?" })).status === 409);
const pulse = await call(B, { action: "hello" });
ok("live pulse shows new message for B", pulse.msgs > 0);
ok("crisis never saved", (await call(C, { action: "write", body: "i dont want to live anymore" })).crisis === true);
ok("bad words rejected (422)", (await call(C, { action: "write", body: "sh1t day honestly" })).status === 422);
ok("contact rejected (422)", (await call(C, { action: "write", body: "mail me rahul [at] gmail [dot] com" })).status === 422);
ok("HTML/script text refused (422)", (await call(C, { action: "write", body: "<img src=x onerror=alert(1)> hello friends" })).status === 422);
ok("angle brackets kept as plain text", (await call(C, { action: "write", body: "i <3 my little sister & she knows it" })).ok);
ok("SQL text stored as plain text", (await call(C, { action: "write", body: "'); drop table letters; -- hello" })).ok);
ok("GET rejected (405)", (await call(A, {}, { method: "GET" })).status === 405);
ok("other website rejected (403)", (await call(A, { action: "hello" }, { headers: { origin: "https://evil.example" } })).status === 403);
ok("same site allowed", (await call(A, { action: "hello" }, { headers: { origin: "https://unsaid.vercel.app" } })).status === 200);
ok("missing key rejected (401)", (await call("nope", { action: "hello" })).status === 401);
ok("non-JSON rejected (415)", (await call(A, { action: "hello" }, { headers: { "content-type": "text/plain" } })).status === 415);
ok("oversized rejected (413)", (await call(A, { action: "hello" }, { headers: { "content-length": "99999" } })).status === 413);
ok("unknown action (400)", (await call(A, { action: "__proto__" })).status === 400);
ok("array body (400)", (await call(A, [1, 2])).status === 400);
let limited = false;
for (let i = 0; i < 7; i++) if ((await call(C, { action: "write", body: "rate limit check number " + "abcdefg"[i] })).status === 429) limited = true;
ok("rate limit kicks in (429)", limited);
ok("erase works", (await call(A, { action: "erase" })).ok && (await call(A, { action: "inbox" })).mine.length === 0);

const raw = (await db.query("select count(*)::int as n from letters where author ~ '^[0-9a-f]{8}-'")).rows[0].n;
ok("no raw device keys stored", raw === 0);
const ips = (await db.query("select count(*)::int as n from hits where k like '%1.2.3.4%'")).rows[0].n;
ok("no raw IPs stored", ips === 0);

await server.stop(); await db.close();
console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
process.exit(failed ? 1 : 0);

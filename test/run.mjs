// Local test: runs the real schema, seed and API logic against an in-memory Postgres (PGlite).
// npm install && npm test
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { handle } from "../lib/handlers.js";

const db = new PGlite();
await db.exec(readFileSync(new URL("../supabase/schema.sql", import.meta.url), "utf8"));
await db.exec(readFileSync(new URL("../supabase/seed.sql", import.meta.url), "utf8"));
const q = async (t, p = []) => (await db.query(t, p)).rows;

const user = (who, country = "in", ip = "ip-" + who) => ({ who, country, ip });
const call = (u, action, data = {}) => handle(q, u, { action, ...data }).catch(e => ({ status: e.status, error: e.message }));
let failed = 0;
const ok = (name, cond) => { console.log((cond ? "✓ " : "✗ ") + name); if (!cond) failed++; };

const A = user("aaaa"), B = user("bbbb", "br"), C = user("cccc", "jp"), D = user("dddd", "us"), E = user("eeee", "de");

ok("live numbers work", (await call(A, "hello")).online === 1);
const s1 = (await call(A, "next")).letter;
ok("empty mailbox serves a starter letter", s1 && s1.allowReplies === false);
ok("no replies to starter letters", (await call(A, "reply", { id: s1.id, body: "hi" })).status === 403);

ok("bad words blocked by server", (await call(A, "write", { body: "f u c k this" })).status === 422);
ok("contact info blocked by server", (await call(A, "write", { body: "add me on insta pls" })).status === 422);
ok("crisis letter not delivered", (await call(A, "write", { body: "I want to die" })).crisis === true);
ok("too long rejected", (await call(A, "write", { body: "x".repeat(281) })).status === 400);
ok("non-text rejected", (await call(A, "write", { body: { $ne: 1 } })).status === 400);
ok("unknown action rejected", (await call(A, "drop table")).status === 400);
ok("letter saved", (await call(A, "write", { body: "first day at the new job. nobody knows me yet.", allowReplies: true })).ok);

const own = (await call(A, "next")).letter;
ok("you never get your own letter", own.body !== "first day at the new job. nobody knows me yet.");
const got = (await call(B, "next")).letter;
ok("a stranger gets the real letter first", got.body.startsWith("first day") && got.country === "in");
const got2 = (await call(C, "next")).letter;
ok("each real letter goes to exactly one stranger", !got2.body.startsWith("first day"));

ok("this helped toggles on", (await call(B, "help", { id: got.id })).helped === true);
ok("can't mark a letter you weren't given", (await call(D, "help", { id: got.id })).status === 403);
ok("reply with pen-pal offer", (await call(B, "reply", { id: got.id, body: "you'll find your people. give it time.", offer: true })).ok);
ok("only one reply per letter", (await call(B, "reply", { id: got.id, body: "again" })).status === 409);
ok("can't reply to a letter you weren't given", (await call(D, "reply", { id: got.id, body: "hello" })).status === 403);

let inbox = await call(A, "inbox");
ok("writer sees it was opened and helped", inbox.mine[0].opened && inbox.mine[0].helped === 1 && inbox.mine[0].replies === 1);
ok("writer sees the reply with the offer", inbox.replies[0].offer && inbox.replies[0].country === "br");
ok("only the writer can answer", (await call(C, "answer", { id: inbox.replies[0].id, answer: "yes" })).status === 403);
ok("writer says yes", (await call(A, "answer", { id: inbox.replies[0].id, answer: "yes" })).ok);
ok("can't answer twice", (await call(A, "answer", { id: inbox.replies[0].id, answer: "no" })).status === 403);

inbox = await call(A, "inbox");
const t = inbox.threads[0];
ok("pen-pal thread starts with the letter and reply", t && t.msgs.length === 2 && t.country === "br");
ok("writer sends a slow letter", (await call(A, "pal", { id: t.id, body: "thank you. i joined a pottery class." })).ok);
ok("must wait for their reply", (await call(A, "pal", { id: t.id, body: "hello?" })).status === 409);
ok("outsiders can't write in the thread", (await call(C, "pal", { id: t.id, body: "hi" })).status === 403);
ok("filter applies in threads", (await call(B, "pal", { id: t.id, body: "my number is 98765 43210" })).status === 422);
ok("pen pal replies", (await call(B, "pal", { id: t.id, body: "that's wonderful. what are you making?" })).ok);
ok("either can end the thread", (await call(B, "end", { id: t.id })).ok);
ok("no letters after it ends", (await call(A, "pal", { id: t.id, body: "wait" })).status === 403);

await call(A, "write", { body: "a letter that will get reported" });
const bad = []; for (const u of [C, D, E]) bad.push((await call(u, "next")).letter);
const target = bad.find(l => l && l.body.includes("reported"));
const holder = [C, D, E][bad.indexOf(target)];
ok("reporting needs the letter", (await call(B, "report", { id: target.id })).status === 403);
await call(holder, "report", { id: target.id });
const [{ status }] = await q("select status from letters where id = $1", [target.id]);
ok("report recorded (hidden after 3 different people)", status === "live");

let limited = false;
for (let i = 0; i < 6; i++) { const r = await call(E, "write", { body: "letter number " + "abcdef"[i] + " for the rate test" }); if (r.status === 429) limited = true; }
ok("rate limit stops floods (5 letters an hour)", limited);

let seen = new Set(); for (let i = 0; i < 50; i++) { const l = (await call(D, "next")).letter; if (l) seen.add(l.id); }
ok("starter letters never run out", seen.size > 20);

ok("erase removes everything", (await call(A, "erase")).ok && (await call(A, "inbox")).mine.length === 0);
const leak = await q("select count(*)::int as n from letters where author !~ '^(unsaid-team|[a-z]{4})$'");
ok("only hashed ids stored (no raw keys, no IPs)", leak[0].n === 0);

// least privilege: the app role can call functions but never touch a table
await db.exec("set role unsaid_api");
let denied = 0;
for (const tbl of ["letters", "reads", "replies", "threads", "thread_msgs", "reports", "presence", "hits"]) {
  try { await db.query(`select * from ${tbl} limit 1`); } catch { denied++; }
}
ok("app role can't read any table directly (8/8 locked)", denied === 8);
let canWrite = true; try { await db.query("insert into letters (author, body) values ('x', 'sneaky')"); } catch { canWrite = false; }
ok("app role can't insert into tables directly", !canWrite);
ok("app role can still use the app's functions", (await call(D, "hello")).online >= 1 && (await call(D, "next")).letter);
let raw = false; try { await db.query("select inbox('x') from letters"); raw = true; } catch {}
ok("can't combine functions with table reads", !raw);
await db.exec("reset role");

const inj = await call(D, "write", { body: "'); drop table letters; -- hello there" });
const still = await q("select count(*)::int as n from letters");
ok("SQL injection attempt is stored as plain text, tables intact", inj.ok && still[0].n > 30);

console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
process.exit(failed ? 1 : 0);

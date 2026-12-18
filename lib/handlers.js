// Every action the app can take. Each one checks who is asking, what they sent and how often,
// before it touches the database. q(sql, params) runs one parameterised query and returns rows.
import { check, crisis } from "../public/filter.js";

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

// Limits per person (hashed device key) and per network (hashed IP, rotates daily).
const LIMITS = {
  next:   { who: [120, 3600] },
  write:  { who: [5, 3600], who_day: [20, 86400], ip: [30, 3600] },
  reply:  { who: [20, 3600], ip: [60, 3600] },
  pal:    { who: [30, 3600] },
  small:  { who: [120, 3600] },                // help, report, answer, end
  hello:  { who: [400, 3600] },
  inbox:  { who: [240, 3600] },
  erase:  { who: [5, 3600] }
};

async function limit(q, ctx, kind) {
  const rule = LIMITS[kind];
  for (const [name, [max, secs]] of Object.entries(rule)) {
    const k = name === "ip" ? ctx.ip : ctx.who;
    if (!k) continue;
    const [{ hit }] = await q("select hit($1, $2, $3, $4) as hit", [k, kind + ":" + name, max, secs]);
    if (!hit) fail(429, "Slow down a little. Try again in a while.");
  }
}

const text = (v, max) => {
  if (typeof v !== "string") fail(400, "Please write something.");
  const t = v.normalize("NFC").trim();
  if (!t) fail(400, "Please write something.");
  if ([...t].length > max) fail(400, `Keep it under ${max} characters.`);
  return t;
};
const id = v => (Number.isSafeInteger(v) && v > 0 ? v : fail(400, "That letter doesn't exist."));

// Text gate shared by letters, replies and pen-pal letters. Crisis words never reach a stranger.
function gate(body) {
  if (crisis(body)) return { crisis: true };
  const why = check(body);
  if (why) fail(422, why);
  return null;
}

const dbError = e => {
  const m = String(e && e.message || "");
  if (m.includes("not_yours") || m.includes("not_allowed")) fail(403, "That isn't something you can do here.");
  if (m.includes("already_replied")) fail(409, "You've already replied to this letter.");
  if (m.includes("wait_for_reply")) fail(409, "Your letter is on its way. Wait for their reply.");
  throw e;
};

export const actions = {
  // heartbeat: live numbers + "something new for you" markers, polled every ~15s while the page is open
  async hello(q, ctx) {
    await limit(q, ctx, "hello");
    const [{ p }] = await q("select pulse($1) as p", [ctx.who]);
    return { online: Number(p.online), passed: Number(p.passed), waiting: Number(p.waiting), replies: Number(p.replies), msgs: Number(p.msgs) };
  },

  async next(q, ctx) {
    await limit(q, ctx, "next");
    const [{ l }] = await q("select claim_letter($1) as l", [ctx.who]);
    return { letter: l ? { ...l, id: Number(l.id) } : null };
  },

  async write(q, ctx, b) {
    const body = text(b.body, 280);
    if ([...body].length < 3) fail(400, "Write a little more.");
    const c = gate(body); if (c) return c;
    await limit(q, ctx, "write");
    await q("select write_letter($1, $2, $3, $4)", [ctx.who, body, ctx.country, b.allowReplies !== false]);
    return { ok: true };
  },

  async help(q, ctx, b) {
    await limit(q, ctx, "small");
    const [r] = await q("select toggle_help($1, $2) as v", [id(b.id), ctx.who]).catch(dbError);
    return { helped: r.v };
  },

  async report(q, ctx, b) {
    await limit(q, ctx, "small");
    await q("select report_letter($1, $2)", [id(b.id), ctx.who]).catch(dbError);
    return { ok: true };
  },

  async reply(q, ctx, b) {
    const body = text(b.body, 160);
    const c = gate(body); if (c) return c;
    await limit(q, ctx, "reply");
    await q("select add_reply($1, $2, $3, $4, $5)", [id(b.id), ctx.who, body, ctx.country, b.offer === true]).catch(dbError);
    return { ok: true };
  },

  async answer(q, ctx, b) {
    if (b.answer !== "yes" && b.answer !== "no") fail(400, "Choose yes or no.");
    await limit(q, ctx, "small");
    await q("select answer_reply($1, $2, $3)", [id(b.id), ctx.who, b.answer]).catch(dbError);
    return { ok: true };
  },

  async pal(q, ctx, b) {
    const body = text(b.body, 280);
    const c = gate(body); if (c) return c;
    await limit(q, ctx, "pal");
    await q("select send_msg($1, $2, $3)", [id(b.id), ctx.who, body]).catch(dbError);
    return { ok: true };
  },

  async end(q, ctx, b) {
    await limit(q, ctx, "small");
    await q("select end_thread($1, $2)", [id(b.id), ctx.who]).catch(dbError);
    return { ok: true };
  },

  async inbox(q, ctx) {
    await limit(q, ctx, "inbox");
    const [{ x }] = await q("select inbox($1) as x", [ctx.who]);
    const n = v => Number(v);
    return {
      mine: x.mine.map(l => ({ body: l.body, country: l.country, at: l.at, opened: l.opened, helped: n(l.helped), replies: n(l.replies), hidden: l.hidden })),
      replies: x.replies.map(r => ({ id: n(r.id), body: r.body, country: r.country, at: r.at, to: r.to, offer: r.offer, answer: r.answer })),
      threads: x.threads.map(t => ({ id: n(t.id), country: t.country, ended: t.ended, msgs: (t.msgs || []).map(m => ({ id: n(m.id), me: m.me, body: m.body, at: m.at })) })),
      read: x.read.map(l => ({ body: l.body, country: l.country, helped: l.helped }))
    };
  },

  async erase(q, ctx) {
    await limit(q, ctx, "erase");
    await q("select erase_me($1)", [ctx.who]);
    return { ok: true };
  }
};

export async function handle(q, ctx, body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) fail(400, "Bad request.");
  const run = Object.hasOwn(actions, body.action) && actions[body.action];
  if (!run) fail(400, "Unknown action.");
  return run(q, ctx, body);
}

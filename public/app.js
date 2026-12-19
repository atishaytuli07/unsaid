// unsaid front end. Talks to one endpoint, /api/v1, which does every real check again on the server.
import { check, crisis } from "./filter.js";

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const store = {
  get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }
};

// ---- device key: the only thing that identifies this person (the server keeps only a hash of it)
const KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$|^[0-9a-f]{32}$/;
let key = store.get("unsaid.key");
if (!KEY_RE.test(key || "")) {
  key = crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
  store.set("unsaid.key", key);
}

async function api(action, data = {}) {
  let res, out;
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 12000);   // never leave a button spinning
  try {
    res = await fetch("/api/v1", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + key },
      body: JSON.stringify({ action, ...data }),
      signal: stop.signal
    });
    out = await res.json().catch(() => ({}));
  } catch (e) {
    throw new Error(stop.signal.aborted ? "The mailbox is slow right now. Try again." : "Couldn't reach the mailbox. Check your connection.");
  } finally { clearTimeout(timer); }
  if (!res.ok) throw Object.assign(new Error(out.error || "Something went wrong. Try again."), { status: res.status });
  return out;
}

// ---- small helpers
const EASE = "cubic-bezier(0.23, 1, 0.32, 1)", calm = matchMedia("(prefers-reduced-motion: reduce)");
// new content rises in; with reduced motion it only fades
const enter = (el, ms = 260) => el.animate(calm.matches ? [{ opacity: 0 }, { opacity: 1 }]
  : [{ opacity: 0, transform: "translateY(6px)", filter: "blur(2px)" }, { opacity: 1, transform: "none", filter: "blur(0)" }], { duration: ms, easing: EASE });
const flash = s => { const f = $("flash"); f.textContent = s; if (s) f.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: EASE }); };
const ago = iso => {
  const m = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + "h ago" : Math.round(m / 1440) + "d ago";
};
let regions = null;
try { regions = new Intl.DisplayNames(["en"], { type: "region" }); } catch (e) {}
function place(prefix, cc) {                    // "From a stranger in [flag] India"
  const out = document.createDocumentFragment();
  out.append(prefix + " ");
  if (/^[a-z]{2}$/.test(cc || "")) {
    const img = el("img", "flag");
    Object.assign(img, { src: "flags/" + cc + ".webp", width: 18, height: 14, alt: "", decoding: "async" });
    img.onerror = () => img.remove();
    let name = cc.toUpperCase();
    try { name = regions?.of(name) || name; } catch (e) {}
    out.append(img, name);
  } else out.append("somewhere on earth");
  return out;
}
const busy = (btn, on) => { btn.disabled = on; btn.setAttribute("aria-busy", on); };

// ---- writing checks (instant feedback; the server checks again)
function guard(box, hint, btn, base, min) {
  const v = box.value, why = check(v);
  hint.textContent = why || base; hint.classList.toggle("warn", !!why);
  box.closest(".paper,.reply").classList.toggle("bad", !!why);
  btn.disabled = !!why || v.trim().length < min;
  return !why;
}
const HINT = "No names, links or handles. Only your country is shown.";
const RHINT = "They'll see it in their inbox. No names, ever.";

function showCare() { $("pRead").hidden = $("write").hidden = true; $("care").hidden = false; scrollTo(0, 0); }
$("careBack").addEventListener("click", () => { $("care").hidden = true; route(); });

// ---- reading
let cur = null, opened = 0, wrote = false, stats = null;
async function show() {
  const card = $("letter");
  card.classList.add("fade"); busy($("another"), true);
  try {
    const { letter } = await api("next");
    cur = letter;
    $("replyBox").hidden = true; $("r").value = ""; $("offer").checked = false; guard($("r"), $("rhint"), $("sendR"), RHINT, 1);
    if (!cur) { $("text").textContent = "The mailbox is empty right now. The next letter someone writes could be yours."; $("from").textContent = ""; $("ago").textContent = ""; }
    else {
      $("from").replaceChildren(place("From a stranger in", cur.country));
      $("ago").textContent = ago(cur.at);
      $("text").textContent = cur.body;
    }
    $("help").classList.remove("on"); $("help").setAttribute("aria-pressed", "false");
    $("help").hidden = $("flag").hidden = !cur; $("rep").hidden = !cur || !cur.allowReplies;
  } catch (e) { flash(e.message); if (!cur) $("text").textContent = "Couldn't open a letter just now. Tap Open another to try again."; }
  card.classList.remove("fade"); enter($("text")); busy($("another"), false);
}

$("another").addEventListener("click", async () => {
  flash(""); await show(); opened++;
  if (!wrote && opened % 5 === 0 && stats?.waiting > 0) { $("waitN").textContent = stats.waiting.toLocaleString("en-US"); $("nudge").hidden = false; }
});
$("nudgeX").addEventListener("click", () => { $("nudge").hidden = true; });
$("nudgeGo").addEventListener("click", () => { $("nudge").hidden = true; });

$("help").addEventListener("click", async () => {
  if (!cur) return;
  try {
    const { helped } = await api("help", { id: cur.id });
    const b = $("help"); b.classList.toggle("on", helped); b.setAttribute("aria-pressed", helped);
    if (helped) { flash("They'll know it reached someone."); b.classList.remove("beat"); void b.offsetWidth; b.classList.add("beat"); } else flash("");
  } catch (e) { flash(e.message); }
});
$("rep").addEventListener("click", () => { $("replyBox").hidden = !$("replyBox").hidden; if (!$("replyBox").hidden) $("r").focus(); });
$("flag").addEventListener("click", async () => {
  if (!cur) return;
  try { await api("report", { id: cur.id }); flash("Thanks. We'll take a look. Here's another."); await show(); }
  catch (e) { flash(e.message); }
});

$("r").addEventListener("input", () => guard($("r"), $("rhint"), $("sendR"), RHINT, 1));
$("sendR").addEventListener("click", async () => {
  const v = $("r").value.trim(); if (!v || !cur) return;
  if (crisis(v)) { showCare(); return; }
  if (!guard($("r"), $("rhint"), $("sendR"), RHINT, 1)) return;
  const offer = $("offer").checked;
  busy($("sendR"), true);
  try {
    const out = await api("reply", { id: cur.id, body: v, offer });
    if (out.crisis) { showCare(); return; }
    $("r").value = ""; $("offer").checked = false; $("replyBox").hidden = true;
    flash(offer ? "Reply sent. If they want to keep writing too, you'll find them in Pen pals." : "Reply sent. They'll find it in their inbox.");
  } catch (e) { flash(e.message); }
  guard($("r"), $("rhint"), $("sendR"), RHINT, 1);
});

// ---- writing
const sync = () => { $("n").textContent = [...$("t").value].length + "/280"; guard($("t"), $("hint"), $("send"), HINT, 3); };
$("t").addEventListener("input", sync);
$("qBtn").addEventListener("click", () => { $("t").placeholder = "What I wish someone had told me this year…"; $("t").focus(); });
$("send").addEventListener("click", async () => {
  const v = $("t").value.trim();
  if (crisis(v)) { showCare(); return; }
  if (!guard($("t"), $("hint"), $("send"), HINT, 3)) return;
  busy($("send"), true);
  try {
    const out = await api("write", { body: v, allowReplies: $("rb").checked });
    if (out.crisis) { showCare(); return; }
    wrote = true; $("nudge").hidden = true;
    $("t").value = ""; $("form").hidden = true; $("sent").hidden = false;
  } catch (e) { busy($("send"), false); sync(); $("hint").textContent = e.message; $("hint").classList.add("warn"); return; }
  busy($("send"), false); sync();
});
$("again").addEventListener("click", () => { $("sent").hidden = true; $("form").hidden = false; $("t").focus(); });

// ---- inbox
let tab = "replies", box = null, lastFocus = null;
const lock = on => { $("page").inert = on; document.body.style.overflow = on ? "hidden" : ""; };

function askBox(r) {
  const d = el("div", "ask");
  if (r.answer === "yes") { const b = el("button", "linkbtn", "You're pen pals now. Open your letters"); b.onclick = () => { tab = "pals"; renderList(); }; d.append(b); return d; }
  if (r.answer === "no") { d.append(el("p", "note", "No worries. They won't be told why.")); return d; }
  d.append(el("p", null, "They'd like to keep writing to you, slowly. One letter at a time, still anonymous."));
  const row = el("div", "row"), yes = el("button", "btn", "Keep writing"), no = el("button", "btn alt", "No thanks");
  const answer = async a => { busy(yes, true); busy(no, true); try { await api("answer", { id: r.id, answer: a }); await loadInbox(a === "yes" ? "pals" : tab); } catch (e) { d.append(el("p", "note warn", e.message)); busy(yes, false); busy(no, false); } };
  yes.onclick = () => answer("yes"); no.onclick = () => answer("no");
  row.append(yes, no); d.append(row); return d;
}

function thread(p) {
  const d = el("div", "item thread");
  const meta = el("div", "meta"), who = el("span"); who.append(place("Pen pal in", p.country));
  meta.append(who, el("span", null, p.ended ? "Ended" : "Slow letters")); d.append(meta);
  for (const m of p.msgs.slice(-6)) { const b = el("div", m.me ? "msg me" : "msg"); b.append(el("small", null, (m.me ? "You" : "Them") + " · " + ago(m.at)), m.body); d.append(b); }
  if (p.ended) { d.append(el("p", "note", "This thread has ended quietly.")); return d; }
  if (p.msgs.at(-1)?.me) d.append(el("p", "note", "Your letter is on its way. You can write again when they reply."));
  else {
    const wrap = el("div", "reply"), t = el("textarea"), row = el("div", "row"), hint = el("span", "note"), send = el("button", "btn", "Send letter");
    const base = "One letter at a time. No names or contact details.";
    Object.assign(t, { id: "pal-" + p.id, maxLength: 280, placeholder: "Write back, slowly…" }); t.setAttribute("aria-label", "Your letter to your pen pal");
    hint.textContent = base; send.disabled = true; row.append(hint, send); wrap.append(t, row); d.append(wrap);
    t.oninput = () => guard(t, hint, send, base, 3);
    send.onclick = async () => {
      const v = t.value.trim();
      if (crisis(v)) { closeInbox(); showCare(); return; }
      if (!guard(t, hint, send, base, 3)) return;
      busy(send, true);
      try { const out = await api("pal", { id: p.id, body: v }); if (out.crisis) { closeInbox(); showCare(); return; } await loadInbox("pals"); }
      catch (e) { hint.textContent = e.message; hint.classList.add("warn"); busy(send, false); }
    };
  }
  const end = el("button", "ghost", "End this thread quietly");
  end.onclick = async () => { try { await api("end", { id: p.id }); await loadInbox("pals"); } catch (e) { flash(e.message); } };
  d.append(end);
  return d;
}

function renderList() {
  const L = $("list"); L.textContent = "";
  for (const b of $("mTabs").children) b.setAttribute("aria-selected", b.dataset.t === tab);
  if (!box) { L.append(el("p", "none", "Opening your inbox…")); return; }
  let items = [];
  if (tab === "replies") items = box.replies.map(r => {
    const d = el("div", "item"), m = el("div", "meta"), who = el("span");
    who.append(place("From a stranger in", r.country)); m.append(who, el("span", null, ago(r.at)));
    d.append(m, el("p", "it", r.body), el("p", "quote", "To your letter: " + r.to));
    if (r.offer) d.append(askBox(r));
    return d;
  });
  else if (tab === "pals") items = box.threads.map(thread);
  else if (tab === "sent") items = box.mine.map(m => {
    const d = el("div", "item"), meta = el("div", "meta"), who = el("span"), s = el("div", "stat");
    who.append(place("Sent from", m.country)); meta.append(who, el("span", null, ago(m.at)));
    s.append(el("span", null, m.hidden ? "Hidden after reports" : m.opened ? "A stranger opened it" : "Waiting for its stranger"));
    if (m.helped) s.append(el("span", "hot", m.helped + (m.helped === 1 ? " person" : " people") + " said it helped"));
    if (m.replies) s.append(el("span", null, m.replies + (m.replies === 1 ? " reply" : " replies")));
    d.append(meta, el("p", "it", m.body), s); return d;
  });
  else items = box.read.map(l => {
    const d = el("div", "item"), meta = el("div", "meta"), who = el("span");
    who.append(place("From a stranger in", l.country)); meta.append(who, el("span", null, l.helped ? "You said it helped" : ""));
    d.append(meta, el("p", "it", l.body)); return d;
  });
  if (!items.length) {
    const d = el("div", "none"), img = el("img", "art");
    Object.assign(img, { src: "img/grandpa-240.webp", width: 110, height: 123, alt: "" });
    d.append(img, el("p", null, { replies: "When a stranger writes back, it shows up here.", pals: "When you and a stranger both agree to keep writing, your slow letters live here.", sent: "Letters you write will show up here.", read: "Letters you open will show up here." }[tab]));
    L.append(d);
  } else L.append(...items);
}

// what's new: replies and pen-pal letters that arrived since you last looked
const seenKey = "unsaid.seen", seenMsgKey = "unsaid.seenMsg";
const theirLast = () => Math.max(0, ...(box?.threads || []).flatMap(t => t.msgs.filter(m => !m.me).map(m => m.id)));
const newPals = () => (box?.threads || []).flatMap(t => t.msgs).filter(m => !m.me && m.id > Number(store.get(seenMsgKey) || 0)).length;
function markSeen() {
  if (!box || $("modal").hidden) return;
  if (tab === "replies") store.set(seenKey, box.replies.length);
  if (tab === "pals") store.set(seenMsgKey, theirLast());
}
function badge() {
  const n = box ? Math.max(0, box.replies.length - Number(store.get(seenKey) || 0)) + newPals() : 0;
  $("mineBadge").hidden = !n; $("mineBadge").textContent = n > 9 ? "9+" : n;
}
async function loadInbox(next) {
  try { box = await api("inbox"); } catch (e) { if (!$("modal").hidden) $("list").replaceChildren(el("p", "none", e.message)); return; }
  if (next) tab = next;
  const typing = [...$("list").querySelectorAll("textarea")].some(t => t.value.trim());   // never wipe a half-written letter
  if (!$("modal").hidden && (next || !typing)) renderList();
  markSeen(); badge();
}
function openInbox(t) {
  tab = t || "replies"; lastFocus = document.activeElement;
  $("keyIn").value = key; $("keyMsg").textContent = ""; $("keyBox").hidden = true; $("clear").textContent = "Clear all";
  $("modal").hidden = false; lock(true); $("mClose").focus();
  renderList(); loadInbox();
}
function closeInbox() { $("modal").hidden = true; lock(false); badge(); if (lastFocus) lastFocus.focus(); }
$("inbox").addEventListener("click", () => openInbox());
$("sentInbox").addEventListener("click", () => openInbox("sent"));
$("mClose").addEventListener("click", closeInbox);
$("modal").addEventListener("click", e => { if (e.target === $("modal")) closeInbox(); });
addEventListener("keydown", e => { if (e.key === "Escape" && !$("modal").hidden) closeInbox(); });
$("mTabs").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  tab = b.dataset.t; renderList(); markSeen(); badge();
});

// ---- same inbox on another device
$("keyToggle").addEventListener("click", () => { $("keyBox").hidden = !$("keyBox").hidden; });
$("keyCopy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(key); $("keyCopy").textContent = "Copied"; }
  catch (e) { $("keyIn").select(); $("keyCopy").textContent = "Select & copy"; }
  setTimeout(() => { $("keyCopy").textContent = "Copy"; }, 1800);
});
$("keyUse").addEventListener("click", async () => {
  const k = $("keyPaste").value.trim().toLowerCase();
  if (!KEY_RE.test(k)) { $("keyMsg").textContent = "That doesn't look like a key. Check you copied all of it."; return; }
  key = k; store.set("unsaid.key", k); store.set(seenKey, 0); store.set(seenMsgKey, 0); mark = null;
  $("keyIn").value = k; $("keyPaste").value = ""; $("keyMsg").textContent = "Done. This device now shares that inbox.";
  await loadInbox();
});
$("clear").addEventListener("click", async () => {
  if ($("clear").textContent === "Clear all") { $("clear").textContent = "Tap again to erase everything"; return; }
  try { await api("erase"); store.set(seenKey, 0); store.set(seenMsgKey, 0); await loadInbox(); $("clear").textContent = "Erased"; }
  catch (e) { $("keyMsg").textContent = e.message; }
});

// ---- live: numbers and new replies / pen-pal letters, checked every 15 seconds while the page is open
const ONLINE_MIN = 10;     // the online count is real, so it only shows once enough people are here
let mark = null;
async function hello() {
  if (document.hidden) return;
  try {
    stats = await api("hello");
    $("onlineWrap").hidden = stats.online < ONLINE_MIN;
    $("online").textContent = stats.online.toLocaleString("en-US");
    $("passed").textContent = stats.passed.toLocaleString("en-US") + (stats.passed === 1 ? " letter" : " letters");
    const now = stats.replies + ":" + stats.msgs;
    if (mark !== null && now !== mark) await loadInbox();
    mark = now;
  } catch (e) {}
}
document.addEventListener("visibilitychange", hello);

// ---- pages
function route() {
  const w = location.hash === "#write";
  $("care").hidden = true;
  $("pRead").hidden = w; $("write").hidden = !w;
  if (!w) { $("sent").hidden = true; $("form").hidden = false; }
  $(w ? "nWrite" : "nRead").setAttribute("aria-current", "page");
  $(w ? "nRead" : "nWrite").removeAttribute("aria-current");
}
addEventListener("hashchange", route);
const goRead = e => { e.preventDefault(); history.replaceState(null, "", location.pathname + location.search); route(); scrollTo(0, 0); };
$("nRead").addEventListener("click", goRead);
$("home").addEventListener("click", goRead);
$("sentRead").addEventListener("click", goRead);

// ---- theme
const isDark = () => document.documentElement.classList.contains("dk");
const themeLabel = () => $("theme").setAttribute("aria-label", isDark() ? "Switch to light mode" : "Switch to dark mode");
$("theme").addEventListener("click", () => {
  const t = isDark() ? "light" : "dark";
  document.documentElement.dataset.theme = t; store.set("unsaid.theme", t); themeLabel();
});
themeLabel();

// ---- 18+ check, then start
function start() { hello(); setInterval(hello, 15000); show(); loadInbox(); }
if (store.get("unsaid.adult") === "yes") start();
else { $("gate").hidden = false; lock(true); }
$("adult").addEventListener("click", () => { store.set("unsaid.adult", "yes"); $("gate").hidden = true; lock(false); start(); });
$("minor").addEventListener("click", () => { $("ageBtns").hidden = true; $("young").hidden = false; });
route();

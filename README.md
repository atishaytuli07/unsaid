# unsaid

Anonymous letters to strangers. Static site + one serverless API on **Vercel** (free) + Postgres on **Supabase** (free).

```
public/         the website (index.html, app.js, filter.js, images, flags, font)
api/v1.js       the only server endpoint: POST /api/v1 { action, ... }
lib/            API logic (handlers.js) and the database connection (db.js)
supabase/       schema.sql (tables, rules, functions) and seed.sql (starter letters)
scripts/dev.mjs run everything locally, no accounts needed
test/run.mjs    42 checks of the real schema + API logic, including security
test/driver.mjs 30 checks through the real endpoint and Postgres driver
```

## Try it on your computer first (2 minutes)

Needs Node.js 22.

```bash
npm install
npm test             # should end with "All passed"
npm run test:driver  # same, through the real endpoint
npm run dev          # open http://localhost:3000
```

## Go live (about 15 minutes)

### 1. Database: Supabase
1. Sign up at **supabase.com** → **New project**. Save the database password somewhere safe. (Keep Vercel's region in `vercel.json` next to it: `fra1` for Frankfurt, `bom1` for Mumbai.)
2. Open **SQL Editor** → **New query** → paste all of `supabase/schema.sql` → **Run**.
3. New query again → paste `supabase/seed.sql` → **Run** (adds the 33 starter letters).
4. Give the app its own login. New query, put in a **new** strong password (not your database password), then **Run**:
   ```sql
   alter role unsaid_api with login password 'PUT-A-LONG-RANDOM-PASSWORD-HERE' valid until 'infinity';
   ```
   This role can only call the app's functions. It cannot read or change any table directly.
5. Click **Connect** (top bar) → **Transaction pooler** → copy the URI (port **6543**). Then change two things in it:
   - the user `postgres.abcdefgh…` becomes `unsaid_api.abcdefgh…` (keep the part after the dot, it's your project ref)
   - the password becomes the one from step 4

   That's your `DATABASE_URL`. Delete the SQL query tab afterwards so the password isn't left on screen.

### 2. Code: GitHub
Create a **private** repository and upload this folder (everything except `node_modules`).

### 3. Hosting: Vercel
1. Sign up at **vercel.com** with GitHub → **Add New → Project** → import the repository.
2. Framework preset: **Other**. Leave build settings empty.
3. **Environment Variables**, add both:
   - `DATABASE_URL` = the URI from step 1.5
   - `KEY_PEPPER` = a long random secret. Make one with `openssl rand -hex 32`, or any password generator with 64 characters. **Never change it after launch** (everyone's inbox is tied to it) and never share it.
4. **Deploy.** You get `https://your-app.vercel.app`.

### 4. Link previews (WhatsApp / X)
In `public/index.html`, replace both `https://YOUR-APP.vercel.app/og.jpg` with your real address. Commit; Vercel redeploys by itself.

## Live updates
While the page is open it checks in every 15 seconds (and straight away when you come back to the tab): online count, letters passed, new replies and new pen-pal letters. New ones show on the inbox badge and appear in the inbox without a refresh. A half-written pen-pal letter is never wiped by an update.

The **online** number is real: people who checked in during the last 2 minutes. It stays hidden until at least 10 people are online, so the page never shows a sad "1 online". The letters-passed count is always shown and only goes up.

## Looking after it

- **Reported letters:** 3 different reports hide a letter. Supabase → **Table Editor → letters** → filter `status = hidden`. Set it back to `live` to restore it, or delete the row to remove it.
- **Starter letters:** rows with `starter = true`. Edit, add or delete them there. They are only shown when no real letter is waiting.
- **Numbers:** `select * from stats();` in the SQL Editor.

## How it stays safe

| What | How |
|---|---|
| No identities | A person is a random device key kept in their browser. The server stores only an HMAC of it (`KEY_PEPPER`). No names, emails or accounts. |
| No IPs | Country comes from Vercel's `x-vercel-ip-country` header and only the 2-letter code is saved. IPs are only hashed (with a key that changes daily) for rate limits. |
| Database locked | Row level security is on with no policies, and the browser-facing roles have no rights. The server logs in as `unsaid_api`, which can only call 12 specific functions and **cannot read or change any table**, so even a leaked `DATABASE_URL` can't dump letters. |
| No secrets in code | `DATABASE_URL` and `KEY_PEPPER` live only in Vercel's environment variables. `.env` is in `.gitignore`. The browser never receives a key, token or password. |
| Writing filter | The same `public/filter.js` runs in the browser (instant feedback) **and on the server** (the real gate), so editing the page can't get around it. |
| Crisis words | Never delivered to a stranger; the writer sees a helpline (Tele-MANAS 14416). |
| One reader per letter | Enforced in the database with row locking, so two people can't get the same letter. |
| Permissions | Only someone who was given a letter can mark it helpful, reply or report it. Only the writer can accept a pen-pal offer. Pen pals write one letter at a time. |
| Floods | Rate limits per person and per network (e.g. 5 letters an hour, 20 a day). |
| Injection | Every query is a fixed function call with parameters; user text can never become SQL (there's a test that tries). The page never inserts text as HTML. Strict Content-Security-Policy: scripts only from this site, no framing. |
| Inspect element | Anyone can open their browser's developer tools on any website, and no site can truly block that. It doesn't matter here: the page holds no secrets, and every rule is enforced again on the server. |
| Right to erasure | "Clear all" in the inbox deletes everything that person wrote, read or saved. |

## Free plan limits worth knowing
- **Supabase free:** 500 MB database (millions of short letters). Projects **pause after 7 days with no activity**; open the dashboard and click Restore if that happens.
- **Vercel Hobby:** free for personal, non-commercial projects. If unsaid starts making money (ads, donations, a company), move to Pro.
- Before you grow: add a privacy policy and terms page (India's IT Rules and DPDP Act), and get the 18+ check reviewed.

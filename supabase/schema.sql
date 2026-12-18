-- unsaid database. Run once in Supabase → SQL Editor → New query → paste → Run.
-- Safe to run again: it only creates what's missing and replaces the functions.
--
-- Security model
--   * Tables are locked: row level security on, no policies, no rights for any API role.
--   * The app connects as its own role, unsaid_api, which can ONLY call the functions below.
--     It cannot read or change a table directly, so even a leaked DATABASE_URL can't dump letters.
--   * Functions run as their owner (security definer) with a fixed search_path, and every value is a parameter.
--   * People are a hash of their device key. No raw keys, names, emails or IP addresses are stored.

create table if not exists letters (
  id            bigint generated always as identity primary key,
  author        text        not null,
  body          text        not null check (char_length(body) between 3 and 280),
  country       text        check (country ~ '^[a-z]{2}$'),
  allow_replies boolean     not null default true,
  starter       boolean     not null default false,           -- written by the unsaid team, shown when no real letter is waiting
  status        text        not null default 'live' check (status in ('live', 'hidden')),
  max_reads     int         not null default 1,               -- a real letter goes to exactly one stranger
  reads         int         not null default 0,
  helped        int         not null default 0,
  reports       int         not null default 0,
  created_at    timestamptz not null default now()
);
create index if not exists letters_waiting on letters (created_at) where status = 'live' and not starter;
create index if not exists letters_author  on letters (author);

create table if not exists reads (
  letter_id  bigint      not null references letters on delete cascade,
  reader     text        not null,
  helped     boolean     not null default false,
  created_at timestamptz not null default now(),
  primary key (letter_id, reader)
);
create index if not exists reads_reader on reads (reader, created_at desc);

create table if not exists replies (
  id         bigint generated always as identity primary key,
  letter_id  bigint      not null references letters on delete cascade,
  author     text        not null,
  body       text        not null check (char_length(body) between 1 and 160),
  country    text        check (country ~ '^[a-z]{2}$'),
  offer      boolean     not null default false,             -- replier offered to keep writing
  answer     text        check (answer in ('yes', 'no')),    -- letter writer's answer to that offer
  created_at timestamptz not null default now(),
  unique (letter_id, author)                                  -- one reply per reader per letter
);

create table if not exists threads (
  id         bigint generated always as identity primary key,
  reply_id   bigint      not null unique references replies on delete cascade,
  a          text        not null,                            -- letter writer
  b          text        not null,                            -- replier
  a_country  text,
  b_country  text,
  ended      boolean     not null default false,
  created_at timestamptz not null default now()
);
create index if not exists threads_a on threads (a);
create index if not exists threads_b on threads (b);

create table if not exists thread_msgs (
  id         bigint generated always as identity primary key,
  thread_id  bigint      not null references threads on delete cascade,
  sender     text        not null,
  body       text        not null check (char_length(body) between 1 and 280),
  created_at timestamptz not null default now()
);
create index if not exists thread_msgs_thread on thread_msgs (thread_id, id);

create table if not exists reports (
  letter_id  bigint      not null references letters on delete cascade,
  reporter   text        not null,
  created_at timestamptz not null default now(),
  primary key (letter_id, reporter)
);

create table if not exists presence (who text primary key, seen_at timestamptz not null default now());

create table if not exists hits (
  k text not null, bucket text not null, win bigint not null, n int not null default 1,
  at timestamptz not null default now(),
  primary key (k, bucket, win)
);

-- The app's own login role (password is set in step 1 of the README, never in code).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'unsaid_api') then create role unsaid_api nologin; end if;
end $$;

-- Lock every table away from every API role.
do $$
declare t text;
begin
  foreach t in array array['letters','reads','replies','threads','thread_msgs','reports','presence','hits'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on table %I from public, unsaid_api', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on table %I from anon, authenticated', t);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'alter default privileges in schema public revoke all on tables from anon, authenticated';
    execute 'alter default privileges in schema public revoke all on sequences from anon, authenticated';
    execute 'alter default privileges in schema public revoke execute on functions from public, anon, authenticated';
  end if;
end $$;

-- ---------------------------------------------------------------- functions the app may call

-- Rate limit: true while k has made at most p_limit calls of this kind in the current window.
create or replace function hit(p_k text, p_bucket text, p_limit int, p_secs int) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare v int;
begin
  insert into hits (k, bucket, win) values (p_k, p_bucket, floor(extract(epoch from now()) / p_secs)::bigint)
  on conflict (k, bucket, win) do update set n = hits.n + 1
  returning n into v;
  return v <= p_limit;
end $$;

-- Heartbeat every ~15s: marks this person online and returns live numbers plus what's new for them.
create or replace function pulse(p_who text) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into presence (who, seen_at) values (p_who, now()) on conflict (who) do update set seen_at = now();
  if random() < 0.01 then
    delete from hits where at < now() - interval '2 days';
    delete from presence where seen_at < now() - interval '1 day';
  end if;
  return json_build_object(
    'online',  (select count(*) from presence where seen_at > now() - interval '2 minutes'),
    'passed',  (select count(*) from reads),
    'waiting', (select count(*) from letters where status = 'live' and not starter and reads < max_reads),
    'replies', (select count(*) from replies r join letters l on l.id = r.letter_id where l.author = p_who),
    'msgs',    (select coalesce(max(m.id), 0) from thread_msgs m join threads t on t.id = m.thread_id
                 where (t.a = p_who or t.b = p_who) and m.sender <> p_who)
  );
end $$;

drop function if exists claim_letter(text);   -- earlier versions returned a different type
-- Hand the reader one letter. Real letters first (oldest waiting first, each to exactly one reader),
-- then starter letters, which cycle so the mailbox never feels empty.
create or replace function claim_letter(p_reader text) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare l letters;
begin
  select * into l from letters x
   where x.status = 'live' and not x.starter and x.author <> p_reader and x.reads < x.max_reads
     and not exists (select 1 from reads r where r.letter_id = x.id and r.reader = p_reader)
   order by x.created_at
   limit 1
   for update skip locked;

  if l.id is null then
    select * into l from letters x
     where x.status = 'live' and x.starter
       and not exists (select 1 from reads r where r.letter_id = x.id and r.reader = p_reader)
     order by random() limit 1;
  end if;

  if l.id is null then
    select * into l from letters x
     where x.status = 'live' and x.starter
       and not exists (select 1 from reports p where p.letter_id = x.id and p.reporter = p_reader)
     order by random() limit 1;
  end if;

  if l.id is null then return null; end if;

  insert into reads (letter_id, reader) values (l.id, p_reader) on conflict do nothing;
  if found then update letters set reads = reads + 1 where id = l.id; end if;
  return json_build_object('id', l.id, 'body', l.body, 'country', l.country, 'at', l.created_at, 'allowReplies', l.allow_replies);
end $$;

create or replace function write_letter(p_who text, p_body text, p_country text, p_allow boolean) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into letters (author, body, country, allow_replies) values (p_who, p_body, p_country, p_allow);
$$;

-- "This helped": only someone who was given the letter can toggle it.
create or replace function toggle_help(p_letter bigint, p_reader text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare v boolean;
begin
  update reads set helped = not helped where letter_id = p_letter and reader = p_reader returning helped into v;
  if v is null then raise exception 'not_yours'; end if;
  update letters set helped = greatest(helped + case when v then 1 else -1 end, 0) where id = p_letter;
  return v;
end $$;

-- Three different reports hide a letter until a human looks at it.
create or replace function report_letter(p_letter bigint, p_reporter text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from reads where letter_id = p_letter and reader = p_reporter) then raise exception 'not_yours'; end if;
  insert into reports (letter_id, reporter) values (p_letter, p_reporter) on conflict do nothing;
  if found then
    update letters set reports = reports + 1,
                       status = case when reports + 1 >= 3 then 'hidden' else status end
     where id = p_letter;
  end if;
end $$;

create or replace function add_reply(p_letter bigint, p_author text, p_body text, p_country text, p_offer boolean) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare v bigint;
begin
  if not exists (
    select 1 from letters l join reads r on r.letter_id = l.id and r.reader = p_author
     where l.id = p_letter and l.status = 'live' and l.allow_replies and l.author <> p_author
  ) then raise exception 'not_allowed'; end if;
  insert into replies (letter_id, author, body, country, offer) values (p_letter, p_author, p_body, p_country, p_offer)
  on conflict (letter_id, author) do nothing
  returning id into v;
  if v is null then raise exception 'already_replied'; end if;
  return v;
end $$;

-- The letter writer answers a pen-pal offer. Both said yes → a slow thread starts.
create or replace function answer_reply(p_reply bigint, p_who text, p_answer text) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare r replies; l letters; t bigint;
begin
  select * into r from replies where id = p_reply for update;
  select * into l from letters where id = r.letter_id;
  if r.id is null or l.author <> p_who or not r.offer or r.answer is not null or p_answer not in ('yes', 'no') then
    raise exception 'not_allowed';
  end if;
  update replies set answer = p_answer where id = p_reply;
  if p_answer = 'no' then return null; end if;
  insert into threads (reply_id, a, b, a_country, b_country) values (r.id, l.author, r.author, l.country, r.country) returning id into t;
  insert into thread_msgs (thread_id, sender, body, created_at) values
    (t, l.author, l.body, l.created_at),
    (t, r.author, r.body, r.created_at);
  return t;
end $$;

-- Slow letters: one at a time, wait for the other person before writing again.
create or replace function send_msg(p_thread bigint, p_sender text, p_body text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare t threads; last_sender text;
begin
  select * into t from threads where id = p_thread for update;
  if t.id is null or t.ended or p_sender not in (t.a, t.b) then raise exception 'not_allowed'; end if;
  select sender into last_sender from thread_msgs where thread_id = p_thread order by id desc limit 1;
  if last_sender = p_sender then raise exception 'wait_for_reply'; end if;
  insert into thread_msgs (thread_id, sender, body) values (p_thread, p_sender, p_body);
end $$;

create or replace function end_thread(p_thread bigint, p_who text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update threads set ended = true where id = p_thread and p_who in (a, b);
  if not found then raise exception 'not_allowed'; end if;
end $$;

-- Everything one person's inbox needs, in one call. Only their own rows.
create or replace function inbox(p_who text) returns json
language sql stable security definer set search_path = public, pg_temp as $$
  select json_build_object(
    'mine', coalesce((select json_agg(x order by x.id desc) from (
        select l.id, l.body, l.country, l.created_at as at, l.reads > 0 as opened, l.helped, l.status <> 'live' as hidden,
               (select count(*) from replies r where r.letter_id = l.id) as replies
          from letters l where l.author = p_who and not l.starter order by l.id desc limit 50) x), '[]'),
    'replies', coalesce((select json_agg(x order by x.id desc) from (
        select r.id, r.body, r.country, r.created_at as at, r.offer, r.answer, l.body as "to"
          from replies r join letters l on l.id = r.letter_id
         where l.author = p_who order by r.id desc limit 50) x), '[]'),
    'threads', coalesce((select json_agg(x order by x.id desc) from (
        select t.id, case when t.a = p_who then t.b_country else t.a_country end as country, t.ended,
               (select json_agg(m order by m.id) from (
                  select mm.id, mm.sender = p_who as me, mm.body, mm.created_at as at
                    from thread_msgs mm where mm.thread_id = t.id order by mm.id desc limit 20) m) as msgs
          from threads t where t.a = p_who or t.b = p_who order by t.id desc limit 20) x), '[]'),
    'read', coalesce((select json_agg(x) from (
        select l.body, l.country, r.helped
          from reads r join letters l on l.id = r.letter_id
         where r.reader = p_who and l.status = 'live'
           and not exists (select 1 from reports p where p.letter_id = l.id and p.reporter = p_who)
         order by r.created_at desc limit 50) x), '[]')
  )
$$;

-- "Clear all": erase everything this person wrote, read or saved (right to erasure).
create or replace function erase_me(p_who text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from threads     where a = p_who or b = p_who;
  delete from replies     where author = p_who;
  delete from letters     where author = p_who and not starter;
  delete from reads       where reader = p_who;
  delete from reports     where reporter = p_who;
  delete from presence    where who = p_who;
end $$;

-- Only the app role may call these, and nothing else.
do $$
declare f text;
begin
  foreach f in array array[
    'hit(text,text,int,int)', 'pulse(text)', 'claim_letter(text)', 'write_letter(text,text,text,boolean)',
    'toggle_help(bigint,text)', 'report_letter(bigint,text)', 'add_reply(bigint,text,text,text,boolean)',
    'answer_reply(bigint,text,text)', 'send_msg(bigint,text,text)', 'end_thread(bigint,text)',
    'inbox(text)', 'erase_me(text)'] loop
    execute 'revoke all on function ' || f || ' from public';
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute 'revoke all on function ' || f || ' from anon, authenticated';
    end if;
    execute 'grant execute on function ' || f || ' to unsaid_api';
  end loop;
  execute 'grant usage on schema public to unsaid_api';
end $$;

-- Supabase adds this helper to new projects; nobody outside should be able to call it.
do $$ begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke execute on function public.rls_auto_enable() from public';
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute 'revoke execute on function public.rls_auto_enable() from anon, authenticated';
    end if;
    execute 'revoke execute on function public.rls_auto_enable() from unsaid_api';
  end if;
end $$;

-- Remove functions from earlier versions of this file, if any.
drop function if exists stats();
drop function if exists tidy();

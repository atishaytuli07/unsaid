-- Starter letters: shown only when no real letter is waiting. Run after schema.sql.
-- They're written by the unsaid team (starter = true), so nobody can reply to them.
insert into letters (author, body, country, allow_replies, starter, max_reads, created_at)
select 'unsaid-team', body, country, false, true, 2147483647, now() - make_interval(mins => mins)
from (values
  ('first salary today. took my mom to dinner and didn''t let her see the bill. felt like a grown up for two whole hours.', 'in', 42),
  ('if you''re reading this at 2am, drink some water and go to sleep. whatever it is will look smaller in the morning.', 'br', 95),
  ('I never told my grandfather I was proud to be his grandson. He passed in March. I''m saying it here.', 'jp', 180),
  ('papa compares me with my cousin every single day. I cleared the exam and he asked about his rank. kabhi toh bas well done bol do.', 'in', 14),
  ('You moved to a new city and nobody knows your name yet. That changes. Give it one more winter.', 'de', 260),
  ('Finished my first 5k today. Last place. Still finished.', 'ng', 33),
  ('To my best friend from school: I''m sorry I stopped replying. It wasn''t you. I was ashamed of how my life was going.', 'ph', 410),
  ('Three years working from home. Some weeks the delivery guy is the only person I talk to. Writing this felt like talking to someone.', 'us', 71),
  ('Whoever is preparing for boards, NEET or JEE: you are more than a rank. I was ''average''. I''m doing fine.', 'in', 8),
  ('I still have your number saved as ''don''t''. I hope you''re happy. I mean that.', 'fr', 520),
  ('cooked rice without burning it for the first time in my hostel. small, but mine.', 'id', 125),
  ('It''s okay to rest. You don''t have to earn it.', 'gb', 19),
  ('This year I lost my job and my dog. Reading strangers'' letters tonight is helping more than I expected.', 'mx', 300),
  ('Whoever reads this: someone out there is proud of you. Today that someone is me.', 'pk', 55),
  ('i saw a heron standing perfectly still in the rain for ten whole minutes. i stood there with it. best part of my week.', 'ca', 37),
  ('maa still packs extra rotis in my tiffin even though i told her i eat outside now. i never told her i eat hers first.', 'in', 22),
  ('in case no one said it today: you''re allowed to take up space.', 'ke', 6),
  ('studied till 3am again. my desk lamp is the only light on in the whole building. hello to whoever else is awake.', 'kr', 48),
  ('my nonna taught me her sauce over a video call. it tasted almost right. almost is enough for now.', 'it', 150),
  ('I kept your hoodie. I know you know. I''m not giving it back.', 'au', 95),
  ('Good luck to whoever has an interview tomorrow. Breathe out slower than you breathe in.', 'tr', 12),
  ('auto wale bhaiya refused the extra money today. said "beta exam hai na, jao". faith in people restored.', 'in', 31),
  ('first christmas without dad. we still set his plate. nobody said anything. it felt right.', 'es', 210),
  ('my plant grew a new leaf. i''ve been watching it unfold all week like it''s a tv show.', 'vn', 65),
  ('Whoever''s reading this on the bus home: text your mum. She''s thinking about you.', 'ie', 18),
  ('everyone thinks i''m the strong friend. i''m tired. that''s all. just wanted one person to know.', 'eg', 40),
  ('Learned to say thank you in five languages this year. Used all of them today at the airport.', 'jp', 120),
  ('your laugh is somebody''s favourite sound. even if they never told you.', 'br', 9),
  ('A girl and I kept looking at each other for 3-4 weeks. Yesterday I finally asked her name. We both went silent. Today I sent her a request and she blocked me. What do I even do now?', 'in', 28),
  ('we broke up two months ago. i still wait for my phone to light up at 11pm because that''s when you used to text goodnight.', 'ph', 57),
  ('bus stop pe roz ek ladka milta hai, same time, same book. aaj usne smile kiya. I''ve been smiling all day like an idiot.', 'in', 16),
  ('To whoever got called too much this year: someone out there thinks you''re exactly enough. Wait for that one.', 'us', 88),
  ('I deleted our chat but I still know it by heart. Moving on is just pretending until one day it''s true.', 'br', 134)
) as v(body, country, mins)
where not exists (select 1 from letters where starter);

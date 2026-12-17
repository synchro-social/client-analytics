-- ef-auto-deploy: functions-cope-without-this
-- ef-auto-deploy-applied-when: select count(*) = 1 from information_schema.columns where table_schema = 'public' and table_name = 'calendar_posts' and column_name = 'youtube_title'
--
-- A card's YouTube title as its own field (17 Dec 2026). Until now the card's NAME was the YouTube title when title
-- review was on; the name now stays the post's name and the title lives here, reviewed with the existing
-- title_status / title_tweaks / client_title_approved_at columns. calendar-card-write accepts the column; the page only
-- shows and sends it for a row that has the key (read after this is applied), so everything works before it is.
--
-- Backfill: a card already in title review keeps what was being reviewed (its name) as its YouTube title.
begin;
alter table public.calendar_posts add column if not exists youtube_title text;
update public.calendar_posts
   set youtube_title = name
 where youtube_title is null
   and coalesce(title_status, '') <> ''
   and coalesce(name, '') <> '';
commit;

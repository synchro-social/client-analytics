-- ef-auto-deploy-applied-when: select to_regclass('public.calendar_placeholders') is not null
-- ============================================================
-- 2026-11-23 -- Calendar placeholders (planned content slots)
--
-- A placeholder is a card on the Month and Week views that says "something
-- of this type is planned for this day" (Reel, Carousel, Podcast ...). It is
-- NOT a post: no Production work item, no Workload row, no approvals, no
-- notifications, no Kasper queue. It lives in its own small table so no
-- existing reader of calendar_posts can ever see it.
--
-- Reads: public key (the Calendar page and client review links read it the
-- way they read calendar_posts). Writes: only the calendar-placeholder-write
-- Edge Function (service role); the browser role has no write grant.
--
-- How to tell it is applied: the applied-when line above answers true.
-- Rollback: drop table public.calendar_placeholders;
-- ============================================================
begin;

create table if not exists public.calendar_placeholders (
  id             text primary key,
  client         text not null,
  scheduled_date text not null,
  kind           text not null default 'Other',
  title          text not null default '',
  created_by     text not null default '',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  archived_at    timestamptz
);

create index if not exists calendar_placeholders_client_idx
  on public.calendar_placeholders (client) where archived_at is null;

alter table public.calendar_placeholders enable row level security;

drop policy if exists calendar_placeholders_read on public.calendar_placeholders;
create policy calendar_placeholders_read on public.calendar_placeholders
  for select to anon, authenticated using (archived_at is null);

revoke all on table public.calendar_placeholders from public, anon, authenticated, service_role;
grant select on table public.calendar_placeholders to anon, authenticated;
grant select, insert, update, delete on table public.calendar_placeholders to service_role;

commit;

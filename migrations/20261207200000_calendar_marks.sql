-- ef-auto-deploy-applied-when: select to_regclass('public.calendar_marks') is not null
-- ============================================================
-- 2026-12-07 -- Calendar marks: promo cards and day labels (Sidney)
--
-- One small table, two kinds of row:
--   kind 'promo': key = the card's id. The card is marked as a promo (a badge on Sheet, Month and Week).
--   kind 'day'  : key = the date (YYYY-MM-DD), label = a short note for that day, e.g. "Shoot day".
-- Reads: the public key (the calendar and the client link read it like calendar_placeholders).
-- Writes: only the calendar-placeholder-write Edge Function (service role), behind the calendar_marks switch.
-- Nothing else reads it: no Production item, Workload row, approval or notification.
--
-- How to tell it is applied: the applied-when line above answers true.
-- Rollback: drop table public.calendar_marks;
-- ============================================================
begin;

create table if not exists public.calendar_marks (
  client     text not null,
  kind       text not null check (kind in ('promo', 'day')),
  key        text not null,
  label      text not null default '',
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  primary key (client, kind, key)
);

alter table public.calendar_marks enable row level security;

drop policy if exists calendar_marks_read on public.calendar_marks;
create policy calendar_marks_read on public.calendar_marks
  for select to anon, authenticated using (true);

revoke all on table public.calendar_marks from public, anon, authenticated, service_role;
grant select on table public.calendar_marks to anon, authenticated;
grant select, insert, update, delete on table public.calendar_marks to service_role;

commit;

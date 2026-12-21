-- ef-auto-deploy: functions-cope-without-this
-- How the team uses SyncView (docs/ops/STAFF_USAGE.md): one row per page or tab a staff member opens, with how long it
-- took to show, and one per SMM approval or change request with the tab it came from. No client, card or typed words.
-- Until this is applied the staff-usage function answers 503 and the page carries on as before.
-- Rows are kept 180 days.
-- Undo: select cron.unschedule('staff-usage-retention-daily'); drop table public.staff_usage_events;

create table if not exists public.staff_usage_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  member_id uuid not null,
  member_name text not null,
  member_role text not null,
  device text not null check (device in ('phone', 'computer')),
  kind text not null check (kind in ('open', 'decision')),
  page text not null check (length(page) <= 40),
  tab text check (length(tab) <= 40),
  load_ms integer check (load_ms between 0 and 60000),
  first_load boolean,
  decision text check (decision in ('approve', 'changes')),
  part text check (part in ('video', 'graphic', 'caption', 'title'))
);
create index if not exists staff_usage_events_at on public.staff_usage_events (at);

alter table public.staff_usage_events enable row level security;
revoke all on public.staff_usage_events from public, anon, authenticated, service_role;
grant select, insert on public.staff_usage_events to service_role;
revoke all on sequence public.staff_usage_events_id_seq from public, anon, authenticated, service_role;

do $do$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.schedule('staff-usage-retention-daily', '41 9 * * *',
      $cron$delete from public.staff_usage_events where at < now() - interval '180 days'$cron$);
  end if;
end
$do$;

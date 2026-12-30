-- ef-auto-deploy: functions-cope-without-this
-- WHO GETS THE MONTHLY CHECK-IN EMAIL (the owner, 30 Dec 2026; docs/ops/repairs/2026-12-30-monthly-check-in-list.md).
-- 1. monthly_checkin_list: one row per client who was put on the list on purpose. Nobody is added by default, and a new row
--    is off until wants_email is set. The email address stays in client_profiles, so there is one place to correct it.
-- 2. monthly_checkin_send_v1: who the next send goes to. Off, archived, inactive and test clients drop out by themselves.
-- The CC and Slack fields are room for later: nothing reads them yet, and both switches start off.
-- Server only: neither the page's public key nor a signed-in browser can read the list or the view.
-- The rows are typed in by hand, never here: this repository is public.
begin;

create table public.monthly_checkin_list (
  client_slug text primary key references public.clients(slug) on update cascade on delete cascade,
  wants_email boolean not null default false,
  greet_as text check (greet_as is null or btrim(greet_as) <> ''),
  cc_emails text[] not null default '{}',
  cc_on boolean not null default false,
  slack_channel_id text check (slack_channel_id is null or slack_channel_id ~ '^[CG][A-Z0-9]{8,}$'),
  slack_reminder_on boolean not null default false,
  note text,
  added_at timestamptz not null default now(),
  check (not cc_on or cardinality(cc_emails) > 0),
  check (not slack_reminder_on or slack_channel_id is not null)
);
alter table public.monthly_checkin_list enable row level security;

create view public.monthly_checkin_send_v1 with (security_invoker = true) as
  select l.client_slug,
         coalesce(btrim(l.greet_as), c.display_name) as client_name,
         lower(btrim(p.email)) as email
    from public.monthly_checkin_list l
    join public.clients c on c.slug = l.client_slug
    join public.client_profiles p on p.slug = l.client_slug
   where l.wants_email and c.active and c.kind = 'client' and p.archived_at is null
     and btrim(coalesce(p.email, '')) <> '';

revoke all on public.monthly_checkin_list from public, anon, authenticated, service_role;
revoke all on public.monthly_checkin_send_v1 from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.monthly_checkin_list to service_role;
grant select on public.monthly_checkin_send_v1 to service_role;

commit;

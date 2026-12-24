-- ef-auto-deploy: functions-cope-without-this
-- One list of new clients, from the day the agreement is sent until four weeks after the first post (Sidney, 24 Dec 2026).
--
-- Facts the database already holds (sent, signed, paid, onboarding email, form, account manager, channels, posts) are READ
-- from where they live. client_onboarding_tracker holds only the links between those records, corrections (each with its
-- source) and what nobody records elsewhere: kickoff, filming, who moves next. client_onboarding_dates holds the deadlines
-- written in the agreement.
--   client_onboarding_list_v1     one row per client: the step, what is late and since when, what comes up, what is not recorded
--   client_onboarding_missing_v1  agreements, signings and new clients that have no row yet; should be empty
--
-- Holds payment and contract facts: nobody but the database owner reads or writes any of it. No function or page uses it.
-- How to use it: docs/ops/CLIENT_ONBOARDING_LIST.md. Undo: 20261224050000_client_onboarding_list.ROLLBACK.sql
begin;

create table if not exists public.client_onboarding_tracker (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  email text,
  person_id uuid references public.crm_people(id) on delete set null,
  intake_id text,
  client_slug text,
  form_id text,
  status text not null default 'open' check (status in ('open', 'finished', 'not_tracked')),
  status_reason text,
  sent_on date, sent_source text,
  signed_on date, signed_source text,
  paid_on date, paid_source text,
  email_on date, email_source text,
  form_on date, form_source text,
  account_manager text,
  welcome_on date,
  kickoff_on date,
  kickoff_brief_on date,
  guide_on date,
  shoot_on date,
  shoot_ready_on date,
  first_post_due date,
  first_post_on date,
  waiting_on text,
  next_step text,
  next_owner text,
  next_due date,
  client_last_wrote_on date,
  we_last_wrote_on date,
  note text,
  checked_on date,
  updated_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint client_onboarding_tracker_correction_has_source check (
    (sent_on is null or btrim(coalesce(sent_source, '')) <> '') and (signed_on is null or btrim(coalesce(signed_source, '')) <> '')
    and (paid_on is null or btrim(coalesce(paid_source, '')) <> '') and (email_on is null or btrim(coalesce(email_source, '')) <> '')
    and (form_on is null or btrim(coalesce(form_source, '')) <> '')),
  constraint client_onboarding_tracker_closed_has_reason check (status = 'open' or btrim(coalesce(status_reason, '')) <> '')
);
create unique index if not exists client_onboarding_tracker_person on public.client_onboarding_tracker (person_id) where person_id is not null;
create unique index if not exists client_onboarding_tracker_intake on public.client_onboarding_tracker (intake_id) where intake_id is not null;
create unique index if not exists client_onboarding_tracker_slug on public.client_onboarding_tracker (client_slug) where client_slug is not null;

create table if not exists public.client_onboarding_dates (
  id uuid primary key default gen_random_uuid(),
  tracker_id uuid not null references public.client_onboarding_tracker(id) on delete cascade,
  what text not null check (btrim(what) <> ''),
  due_on date not null,
  warn_days integer not null default 7 check (warn_days >= 0),
  source text not null check (btrim(source) <> ''),
  done_on date,
  created_at timestamptz not null default now(),
  unique (tracker_id, what, due_on)
);

alter table public.client_onboarding_tracker enable row level security;
alter table public.client_onboarding_dates enable row level security;

-- n working days (Monday to Friday) after a day
create or replace function public.client_onboarding_workday(from_day date, n integer) returns date
language sql immutable set search_path = pg_catalog as $$
  select d::date from generate_series(from_day + 1, from_day + n * 2 + 7, interval '1 day') d
  where extract(isodow from d) < 6 order by d offset n - 1 limit 1
$$;

create or replace view public.client_onboarding_list_v1 with (security_invoker = true) as
with facts as (
  select t.*, (now() at time zone 'America/Costa_Rica')::date as today,
    coalesce(t.client_slug, p.client_slug) as slug, c.slug is not null as has_client_record, c.slug is not null or t.form_on is not null or f.form_day is not null as started,
    coalesce(m.name, t.account_manager) as manager, m.name is not null as manager_set,
    btrim(coalesce(c.creative_channel_id, '')) <> '' as has_channel,
    i.invoice_amount, i.billing_type,
    coalesce(t.sent_on, i.sent_day) as sent, case when t.sent_on is not null then t.sent_source when i.sent_day is not null then 'sales form' end as sent_from,
    coalesce(t.signed_on, p.signed_day) as signed, case when t.signed_on is not null then t.signed_source when p.signed_day is not null then 'Leads' end as signed_from,
    coalesce(t.paid_on, p.paid_day) as paid, case when t.paid_on is not null then t.paid_source when p.paid_day is not null then 'Leads' end as paid_from,
    coalesce(t.email_on, p.email_day) as emailed, case when t.email_on is not null then t.email_source when p.email_day is not null then 'Leads' end as emailed_from,
    coalesce(t.form_on, f.form_day) as form, case when t.form_on is not null then t.form_source when f.form_day is not null then 'onboarding form' end as form_from,
    p.signed_day, p.paid_day, p.email_day, f.form_day,
    coalesce(t.first_post_on, k.first_post) as first_post, k.scheduled_through, coalesce(k.missed, 0) as missed
  from public.client_onboarding_tracker t
  left join lateral (
    select x.client_slug, (x.contract_signed_at at time zone 'America/Costa_Rica')::date as signed_day,
      (x.first_paid_at at time zone 'America/Costa_Rica')::date as paid_day, (x.onboarding_sent_at at time zone 'America/Costa_Rica')::date as email_day
    from public.crm_people x where x.id = t.person_id or (t.person_id is null and x.email_norm = lower(btrim(t.email)))
    order by x.contract_signed_at desc nulls last limit 1) p on true
  left join lateral (
    select x.invoice_amount, x.billing_type,
      case when x.created_at ~ '^\d{4}-\d\d-\d\dT' then (x.created_at::timestamptz at time zone 'America/Costa_Rica')::date end as sent_day
    from public.sales_intakes x where x.id = t.intake_id or (t.intake_id is null and lower(btrim(x.client_email)) = lower(btrim(t.email)))
    order by x.created_at desc limit 1) i on true
  left join public.clients c on c.slug = coalesce(t.client_slug, p.client_slug)
  left join lateral (
    select x.name from public.social_media_managers x
    where x.active and exists (select 1 from jsonb_array_elements_text(x.source_clients) s where lower(btrim(s)) = lower(btrim(c.display_name)))
    order by x.name limit 1) m on true
  left join lateral (
    select min((x.created_at::timestamptz at time zone 'America/Costa_Rica')::date) as form_day
    from public.client_onboarding x where x.created_at ~ '^\d{4}-\d\d-\d\dT'
      and (x.id = t.form_id or x.slug = coalesce(t.client_slug, p.client_slug) or lower(btrim(x.email)) = lower(btrim(t.email)))) f on true
  left join lateral (
    select min(x.day) filter (where x.posted) as first_post, max(x.day) filter (where x.scheduled) as scheduled_through,
      count(*) filter (where not x.posted and x.live and x.day < (now() at time zone 'America/Costa_Rica')::date
        and x.day >= (now() at time zone 'America/Costa_Rica')::date - 14) as missed
    from (select left(q.scheduled_date, 10)::date as day,
        lower('posted') in (lower(coalesce(q.status, '')), lower(coalesce(q.video_status, ''))) as posted,
        'scheduled' in (lower(coalesce(q.status, '')), lower(coalesce(q.video_status, ''))) as scheduled,
        lower(coalesce(q.status, '')) not in ('', 'archived') as live
      from public.calendar_posts q where q.client = coalesce(t.client_slug, p.client_slug) and q.scheduled_date ~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d)') x) k on true
), checks as (
  -- one line per limit: what, the first day it counts as late, how many days before that it shows as coming up
  select f.id, v.what, v.late_from, v.warn from facts f cross join lateral (values
    ('Agreement not signed', f.sent + 3, 3, f.signed is null),
    ('Payment not confirmed', public.client_onboarding_workday(f.signed, 1), 1, f.signed is not null and f.paid is null),
    ('Onboarding email not sent', greatest(f.signed, f.paid) + 1, 1, f.signed is not null and f.paid is not null and f.emailed is null and f.form is null),
    ('Form not back', f.emailed + 3, 3, f.emailed is not null and f.form is null and not f.has_client_record),
    ('No client record', public.client_onboarding_workday(f.form, 1), 1, f.form is not null and not f.has_client_record),
    ('No account manager', public.client_onboarding_workday(f.form, 1), 1, f.form is not null and not f.manager_set),
    ('No creative Slack channel', public.client_onboarding_workday(f.form, 1), 1, f.has_client_record and not f.has_channel),
    ('No kickoff call', f.form + 8, 3, f.form is not null and f.kickoff_on is null and f.guide_on is null and f.shoot_on is null and f.first_post is null and f.form > f.today - 60),
    ('Filming guide not sent', public.client_onboarding_workday(f.kickoff_on, 3) + 1, 1, f.kickoff_on is not null and f.guide_on is null and f.first_post is null and (f.shoot_on is null or f.shoot_on >= f.today)),
    ('Shoot not confirmed ready', f.shoot_on - 7, 3, f.shoot_on >= f.today and f.shoot_ready_on is null),
    ('First post not out', f.first_post_due + 1, 8, f.first_post_due is not null and f.first_post is null),
    ('Fewer than 5 days scheduled ahead', coalesce(f.scheduled_through, f.today) - 4, 2, f.first_post is not null),
    (f.missed || ' planned post(s) passed without being marked posted', f.today, 0, f.missed > 0),
    ('Client silent for 7 days', f.client_last_wrote_on + 7, 1, f.client_last_wrote_on is not null),
    (f.next_step, f.next_due + 1, 4, f.next_step is not null and f.next_due is not null)
  ) v(what, late_from, warn, applies) where v.applies and v.late_from is not null
  union all
  select d.tracker_id, d.what, d.due_on, d.warn_days from public.client_onboarding_dates d where d.done_on is null
)
select f.name, f.status,
  case when f.status <> 'open' then f.status_reason
    when f.first_post is not null and f.today > f.first_post + 28 then 'Ready to finish: four weeks since the first post'
    when f.first_post is not null then 'First four weeks of posting'
    when f.started and f.shoot_on < f.today then 'Editing, before the first post'
    when f.started and f.kickoff_on <= f.today then 'Ideas, scripts and filming'
    when f.started and f.shoot_on is not null then 'Ideas, scripts and filming'
    when f.started and f.has_client_record and f.manager_set and f.kickoff_on is not null then 'Kickoff call booked'
    when f.started and f.has_client_record and f.manager_set then 'Set up, kickoff call not recorded'
    when f.has_client_record and f.form is null then 'Client record made, no form found'
    when f.form is not null then 'Form back, being set up'
    when f.emailed is not null then 'Waiting for the form'
    when f.signed is not null and f.paid is not null then 'Waiting for the onboarding email'
    when f.signed is not null then 'Signed, waiting for payment'
    else 'Agreement sent, waiting for signature' end as step,
  l.late_since, l.late, l.coming_up,
  case when f.status = 'open' then array_remove(array[
    case when f.kickoff_on < f.today and f.kickoff_brief_on is null then 'No kickoff brief in Slack' end,
    case when f.has_client_record and f.form is null then 'No onboarding form found' end,
    case when f.started and f.kickoff_on is null and f.first_post is null then 'Kickoff date not recorded' end,
    case when f.has_client_record and f.welcome_on is null and f.first_post is null then 'No welcome from the account manager recorded' end,
    case when f.started and f.first_post is null and f.first_post_due is null then 'No first post date' end,
    case when f.next_step is null then 'No next step' when f.next_due is null then 'Next step has no date' end,
    case when f.next_owner is null then 'Nobody named for the next step' end,
    case when f.signed_on <> f.signed_day then 'Leads says signed ' || f.signed_day end,
    case when f.paid_on <> f.paid_day then 'Leads says paid ' || f.paid_day end,
    case when f.email_on <> f.email_day then 'Leads says email sent ' || f.email_day end,
    case when f.form_on <> f.form_day then 'The form itself says ' || f.form_day end
  ], null) end as gaps,
  f.waiting_on, f.next_step, f.next_owner, f.next_due, f.manager as account_manager,
  f.sent, f.sent_from, f.signed, f.signed_from, f.paid, f.paid_from, f.emailed, f.emailed_from, f.form, f.form_from,
  f.welcome_on, f.kickoff_on, f.kickoff_brief_on, f.guide_on, f.shoot_on, f.shoot_ready_on, f.first_post_due, f.first_post, f.scheduled_through,
  f.client_last_wrote_on, f.we_last_wrote_on, f.invoice_amount, f.billing_type, f.note, f.checked_on, f.updated_by, f.updated_at, f.slug as client_slug, f.id
from facts f
left join lateral (
  select min(c.late_from) filter (where c.late_from <= f.today) as late_since,
    array_agg(c.what || ' (since ' || c.late_from || ')' order by c.late_from) filter (where c.late_from <= f.today) as late,
    array_agg(c.what || ' (late from ' || c.late_from || ')' order by c.late_from) filter (where c.late_from > f.today and c.late_from - c.warn <= f.today) as coming_up
  from checks c where c.id = f.id and f.status = 'open') l on true
order by f.status = 'open' desc, l.late_since nulls last, f.next_due nulls last, f.name;

create or replace view public.client_onboarding_missing_v1 with (security_invoker = true) as
with known as (
  select t.person_id, t.intake_id, coalesce(t.client_slug, p.client_slug) as slug, e.email
  from public.client_onboarding_tracker t
  left join public.crm_people p on p.id = t.person_id
  left join public.sales_intakes i on i.id = t.intake_id
  left join lateral (values (lower(btrim(t.email))), (p.email_norm), (lower(btrim(i.client_email)))) e(email) on true
), found as (
  select 'agreement sent' as what, i.client_name as name, lower(btrim(i.client_email)) as email, i.created_at::timestamptz as since, null::uuid as person_id, i.id as intake_id, null::text as slug
  from public.sales_intakes i where i.created_at ~ '^\d{4}-\d\d-\d\dT'
  union all
  select case when p.contract_signed_at is null then 'paid' else 'signed' end, p.display_name, p.email_norm,
    coalesce(p.contract_signed_at, p.first_paid_at), p.id, null, p.client_slug
  from public.crm_people p where coalesce(p.contract_signed_at, p.first_paid_at) is not null
  union all
  select 'client record made', c.display_name, null, c.created_at, null, null, c.slug
  from public.clients c where c.active and c.kind = 'client'
)
select f.what, f.name, (f.since at time zone 'America/Costa_Rica')::date as since, f.person_id, f.intake_id, f.slug as client_slug
from found f
where f.since >= timestamptz '2026-10-28 00:00-06'
  and not exists (select 1 from known k where k.person_id = f.person_id or k.intake_id = f.intake_id or k.slug = f.slug or k.email = f.email)
order by f.since;

-- Supabase grants every new object to the API roles by default, so name all four.
revoke all on public.client_onboarding_tracker, public.client_onboarding_dates, public.client_onboarding_list_v1, public.client_onboarding_missing_v1
  from public, anon, authenticated, service_role;
revoke all on function public.client_onboarding_workday(date, integer) from public, anon, authenticated, service_role;
commit;

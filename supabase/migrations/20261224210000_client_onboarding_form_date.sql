-- New client list, two corrections. Additive: one new column, one view replaced with the same columns.
-- 1. form_due: a client who agreed a later start is not late three days after the email. Empty means the usual three days.
-- 2. Calendar dates: the 30th and 31st of a month were skipped, so posts on those days did not count. Any real date now counts,
--    and an impossible one is ignored instead of stopping the list.
-- Undo: 20261224210000_client_onboarding_form_date.ROLLBACK.sql, by hand.
begin;
alter table public.client_onboarding_tracker add column if not exists form_due date;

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
      from public.calendar_posts q where q.client = coalesce(t.client_slug, p.client_slug) and q.scheduled_date ~ '^\d{4}-\d\d-\d\d' and pg_input_is_valid(left(q.scheduled_date, 10), 'date')) x) k on true
), checks as (
  -- one line per limit: what, the first day it counts as late, how many days before that it shows as coming up
  select f.id, v.what, v.late_from, v.warn from facts f cross join lateral (values
    ('Agreement not signed', f.sent + 3, 3, f.signed is null),
    ('Payment not confirmed', public.client_onboarding_workday(f.signed, 1), 1, f.signed is not null and f.paid is null),
    ('Onboarding email not sent', greatest(f.signed, f.paid) + 1, 1, f.signed is not null and f.paid is not null and f.emailed is null and f.form is null),
    ('Form not back', coalesce(f.form_due + 1, f.emailed + 3), 3, f.emailed is not null and f.form is null and not f.has_client_record),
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

revoke all on public.client_onboarding_tracker, public.client_onboarding_list_v1 from public, anon, authenticated, service_role;
commit;

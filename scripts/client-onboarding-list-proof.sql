-- Disposable-cluster proof for supabase/migrations/20261224050000_client_onboarding_list.sql.
-- Run on a THROWAWAY PostgreSQL (never a real project), as a superuser, from the repository root:
--   psql -v ON_ERROR_STOP=1 -d <empty database> -f scripts/client-onboarding-list-proof.sql
-- Fictional data only, dated from today. Ends with the line: CLIENT_ONBOARDING_LIST_PROOF_OK
\set ON_ERROR_STOP on
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated', 'service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if;
  end loop;
end $$;
-- as Supabase does it: every new object is open to the API roles until it is closed
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
create table public.crm_people (id uuid primary key, display_name text, email_norm text, client_slug text, contract_signed_at timestamptz, first_paid_at timestamptz, onboarding_sent_at timestamptz);
create table public.sales_intakes (id text primary key, created_at text, client_name text, client_email text, invoice_amount numeric, billing_type text);
create table public.clients (slug text primary key, display_name text, active boolean default true, kind text default 'client', creative_channel_id text, created_at timestamptz default now());
create table public.social_media_managers (slug text primary key, name text, active boolean default true, source_clients jsonb);
create table public.client_onboarding (id text primary key, slug text, email text, created_at text);
create table public.calendar_posts (client text, id text, status text, video_status text, scheduled_date text, primary key (client, id));

\i supabase/migrations/20261224050000_client_onboarding_list.sql
\i supabase/migrations/20261224050000_client_onboarding_list.sql
\i supabase/migrations/20261224210000_client_onboarding_form_date.sql
\i supabase/migrations/20261224210000_client_onboarding_form_date.sql

create function pg_temp.ago(n int) returns timestamptz language sql as $$ select ((now() at time zone 'America/Costa_Rica')::date - n + time '12:00') at time zone 'America/Costa_Rica' $$;
create function pg_temp.iso(n int) returns text language sql as $$ select to_char(pg_temp.ago(n) at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;
create function pg_temp.day(n int) returns date language sql as $$ select (now() at time zone 'America/Costa_Rica')::date - n $$;
insert into public.sales_intakes values
  ('sent', pg_temp.iso(1), 'Sent Fixture', 'Sent@example.test', 100, 'monthly'), ('old', pg_temp.iso(4), 'Late Fixture', 'late@example.test', 100, 'monthly');
insert into public.crm_people values
  ('00000000-0000-4000-8000-000000000001', 'Signed Fixture', 'signed@example.test', null, pg_temp.ago(9), null, null),
  ('00000000-0000-4000-8000-000000000002', 'Form Fixture', 'form@example.test', null, pg_temp.ago(9), pg_temp.ago(8), pg_temp.ago(8)),
  ('00000000-0000-4000-8000-000000000003', 'Unlinked Fixture', 'unlinked@example.test', null, pg_temp.ago(20), pg_temp.ago(15), pg_temp.ago(15)),
  ('00000000-0000-4000-8000-000000000004', 'Posting Fixture', 'posting@example.test', 'postingfixture', pg_temp.ago(40), pg_temp.ago(40), pg_temp.ago(40));
insert into public.clients (slug, display_name, creative_channel_id) values ('unlinkedfixture', 'Unlinked Fixture', 'C1'), ('postingfixture', 'Posting Fixture', 'C2'), ('olderfixture', 'Older Fixture', 'C3');
insert into public.social_media_managers values ('m', 'Manager Fixture', true, '["unlinked fixture", "Posting Fixture"]');
insert into public.client_onboarding values ('f3', 'unlinkedfixture', 'unlinked@example.test', pg_temp.iso(10)), ('f4', 'postingfixture', 'x@example.test', pg_temp.iso(39));
insert into public.calendar_posts values ('postingfixture', '1', 'Posted', 'Posted', pg_temp.day(10)::text), ('postingfixture', '2', 'Scheduled', 'Scheduled', pg_temp.day(-2)::text),
  ('postingfixture', '3', 'Client Approval', 'Client Approval', pg_temp.day(1)::text), ('postingfixture', '4', 'Archived', 'In Progress', pg_temp.day(2)::text), ('postingfixture', '5', '', '', 'soon'), ('postingfixture', '6', 'Client Approval', '', '2026-02-31');

do $$ begin
  assert (select count(*) from public.client_onboarding_missing_v1 where since >= pg_temp.day(60)) >= 4, 'clients without a row are named';
end $$;
insert into public.client_onboarding_tracker (name, email, person_id, client_slug, paid_on, paid_source, kickoff_on) values
  ('Sent Fixture', 'sent@example.test', null, null, null, null, null),
  ('Late Fixture', 'late@example.test', null, null, null, null, null),
  ('Signed Fixture', null, '00000000-0000-4000-8000-000000000001', null, null, null, null),
  ('Form Fixture', 'form@example.test', null, null, null, null, null),
  ('Unlinked Fixture', null, '00000000-0000-4000-8000-000000000003', 'unlinkedfixture', pg_temp.day(18), 'told by the owner', pg_temp.day(1)),
  ('Posting Fixture', null, '00000000-0000-4000-8000-000000000004', null, null, null, null),
  ('Older Fixture', null, null, 'olderfixture', null, null, null);
insert into public.client_onboarding_dates (tracker_id, what, due_on, source) select id, 'Can leave', pg_temp.day(-3), 'agreement' from public.client_onboarding_tracker where name = 'Unlinked Fixture';

do $$ declare r record; begin
  assert (select count(*) from public.client_onboarding_missing_v1) = 0, 'one row covers the agreement, the lead and the client record, linked to each other or not';
  assert (select count(*) from public.client_onboarding_list_v1) = 7, 'nobody appears twice';
  select * into r from public.client_onboarding_list_v1 where name = 'Sent Fixture';
  assert r.step = 'Agreement sent, waiting for signature' and r.late is null and r.coming_up[1] like 'Agreement not signed%' and r.invoice_amount = 100, 'sent';
  select * into r from public.client_onboarding_list_v1 where name = 'Late Fixture';
  assert r.late_since = pg_temp.day(1), 'unsigned after three days';
  select * into r from public.client_onboarding_list_v1 where name = 'Signed Fixture';
  assert r.step = 'Signed, waiting for payment' and r.late[1] like 'Payment not confirmed%' and r.signed_from = 'Leads', 'signed without a payment';
  select * into r from public.client_onboarding_list_v1 where name = 'Form Fixture';
  assert r.step = 'Waiting for the form' and r.late_since = pg_temp.day(5), 'form late three days after the email';
  select * into r from public.client_onboarding_list_v1 where name = 'Unlinked Fixture';
  assert r.account_manager = 'Manager Fixture' and r.form = pg_temp.day(10) and r.paid = pg_temp.day(18) and r.paid_from = 'told by the owner', 'unlinked lead';
  assert r.gaps @> array['Leads says paid ' || pg_temp.day(15), 'No kickoff brief in Slack'], 'a correction shows both dates, a kickoff without a brief is a gap';
  assert exists (select 1 from unnest(r.coming_up) x where x like 'Can leave%'), 'agreement deadline comes up';
  select * into r from public.client_onboarding_list_v1 where name = 'Posting Fixture';
  assert r.step = 'First four weeks of posting' and r.first_post = pg_temp.day(10) and r.scheduled_through = pg_temp.day(-2), 'posts are read from the calendar';
  assert array_to_string(r.late, ';') like '%1 planned post%' and array_to_string(r.late, ';') like '%Fewer than 5 days%', 'missed post and thin schedule';
  select * into r from public.client_onboarding_list_v1 where name = 'Older Fixture';
  assert r.step = 'Set up, kickoff call not recorded' or r.step = 'Client record made, no form found', 'a client from before the records';
  assert r.gaps @> array['No onboarding form found'], 'the missing form is a gap, not a wait';
  update public.client_onboarding_tracker set form_due = pg_temp.day(-2) where name = 'Form Fixture';
  select * into r from public.client_onboarding_list_v1 where name = 'Form Fixture';
  assert r.late is null and r.coming_up[1] = 'Form not back (late from ' || pg_temp.day(-3) || ')', 'an agreed later start moves the form limit';
  insert into public.calendar_posts values ('postingfixture', '7', 'Scheduled', 'Scheduled', '2099-12-31');
  select * into r from public.client_onboarding_list_v1 where name = 'Posting Fixture';
  assert r.scheduled_through = '2099-12-31' and array_to_string(r.late, ';') not like '%Fewer than 5 days%', 'the 31st counts, an impossible date is ignored';
  begin insert into public.client_onboarding_tracker (name, paid_on) values ('X', current_date); raise exception 'accepted'; exception when check_violation then null; end;
  assert public.client_onboarding_workday('2026-12-18', 1) = '2026-12-21' and public.client_onboarding_workday('2026-12-17', 3) = '2026-12-22', 'working days skip the weekend';
end $$;

do $$ declare who text; obj text; begin
  foreach who in array array['anon', 'authenticated', 'service_role'] loop
    foreach obj in array array['client_onboarding_tracker', 'client_onboarding_dates', 'client_onboarding_list_v1', 'client_onboarding_missing_v1'] loop
      assert not has_table_privilege(who, 'public.' || obj, 'select,insert,update,delete,truncate,references,trigger'), who || ' reaches ' || obj;
    end loop;
    assert not has_function_privilege(who, 'public.client_onboarding_workday(date,integer)', 'execute'), who || ' runs the helper';
  end loop;
  assert (select bool_and(relrowsecurity) from pg_class where oid in ('public.client_onboarding_tracker'::regclass, 'public.client_onboarding_dates'::regclass)), 'row security is on';
end $$;
\i supabase/migrations/20261224210000_client_onboarding_form_date.ROLLBACK.sql
do $$ begin assert (select late_since from public.client_onboarding_list_v1 where name = 'Form Fixture') = pg_temp.day(5), 'undo of the form date'; end $$;
\i supabase/migrations/20261224050000_client_onboarding_list.ROLLBACK.sql
do $$ begin assert to_regclass('public.client_onboarding_tracker') is null and to_regclass('public.client_onboarding_list_v1') is null, 'undo'; end $$;
\echo CLIENT_ONBOARDING_LIST_PROOF_OK

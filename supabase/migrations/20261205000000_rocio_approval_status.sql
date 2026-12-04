--
-- New review status "Rocio Approval" (calendar graphic part) / rocio_approval (Production), before For SMM Approval.
-- Same pattern as the Alfred Review migration (20261202150000):
--   1. deliverables_status_check also allows rocio_approval (every other value kept, including alfred_review). Without
--      this Postgres refuses every Production write of rocio_approval, so the Edge Function that writes it holds until
--      this file is applied (no functions-cope marker on purpose).
--   2. The Production <-> Calendar status bridge and the overall-status ranking (the lowest rank wins: Tweaks 0,
--      In Progress 1, Rocio 2, SMM 3, Alfred 4, Kasper 5, Client 6, Approved 7, Scheduled 8, Posted 9) and the samples ranking.
--   3. The Workload view's status name and type.
-- The calendar status columns are plain text (no check), so the Calendar needs nothing. Idempotent; safe to run twice.

alter table public.deliverables drop constraint if exists deliverables_status_check;
alter table public.deliverables add constraint deliverables_status_check check (status = any (array[
  'triage','backlog','todo','in_progress','smm_approval','alfred_review','rocio_approval','kasper_approval','client_approval',
  'tweak','approved','scheduled','posted','canceled','duplicate']::text[]));

create or replace function public.production_native_calendar_status_norm(p_status text)
returns text language sql immutable set search_path to 'public', 'pg_temp'
as $fn$
  with t as (
    select coalesce(regexp_replace(coalesce(p_status, ''),
      '^[\s   -     　﻿]+|[\s   -     　﻿]+$', '', 'g'), '') as v
  )
  select case
    when v = '' then 'In Progress'
    when lower(v) = 'draft' then 'In Progress'
    when lower(v) in ('kasper approval', 'for kasper approval') then 'Kasper Approval'
    when lower(v) in ('alfred review', 'alfred_review', 'for alfred review') then 'Alfred Review'
    when lower(v) in ('rocio approval', 'rocio_approval', 'for rocio approval') then 'Rocio Approval'
    when lower(v) = 'smm approval' then 'For SMM Approval'
    when lower(v) = 'n/a' then 'N/A'
    when lower(v) = 'in progress' then 'In Progress'
    when lower(v) = 'for smm approval' then 'For SMM Approval'
    when lower(v) = 'client approval' then 'Client Approval'
    when lower(v) = 'tweaks needed' then 'Tweaks Needed'
    when lower(v) = 'approved' then 'Approved'
    when lower(v) = 'scheduled' then 'Scheduled'
    when lower(v) = 'posted' then 'Posted'
    else v
  end from t;
$fn$;

create or replace function public.production_native_calendar_overall_status(p_video text, p_graphic text, p_caption text)
returns text language sql immutable set search_path to 'public', 'pg_temp'
as $fn$
  with s(ord, v) as (
    values (1, public.production_native_calendar_status_norm(p_video)),
           (2, public.production_native_calendar_status_norm(p_graphic)),
           (3, public.production_native_calendar_status_norm(p_caption))
  ), r as (
    select ord, v, case v
      when 'Tweaks Needed' then 0 when 'In Progress' then 1 when 'Rocio Approval' then 2 when 'For SMM Approval' then 3
      when 'Alfred Review' then 4 when 'Kasper Approval' then 5 when 'Client Approval' then 6
      when 'Approved' then 7 when 'Scheduled' then 8 when 'Posted' then 9 else null end as rk
    from s
  )
  select coalesce(
    (select v from r where rk is not null order by rk, ord limit 1),
    (select v from r where ord = 1));
$fn$;

create or replace function public.production_native_calendar_status_map(p_status text, p_origin text)
returns text language sql immutable set search_path to 'public', 'pg_temp'
as $fn$
  select case lower(btrim(coalesce(p_status, '')))
    when 'in_progress' then 'In Progress'
    when 'backlog' then 'In Progress'
    when 'todo' then 'In Progress'
    when 'smm_approval' then 'For SMM Approval'
    when 'alfred_review' then 'Alfred Review'
    when 'rocio_approval' then 'Rocio Approval'
    when 'kasper_approval' then 'Kasper Approval'
    when 'client_approval' then 'Client Approval'
    when 'tweak' then 'Tweaks Needed'
    when 'approved' then 'Approved'
    when 'scheduled' then case when lower(btrim(coalesce(p_origin, ''))) = 'samples' then null else 'Scheduled' end
    when 'posted' then case when lower(btrim(coalesce(p_origin, ''))) = 'samples' then null else 'Posted' end
    else null
  end;
$fn$;

create or replace function public.production_native_sample_status_norm(p_status text)
returns text language sql immutable set search_path to 'public', 'pg_temp'
as $fn$
  select case
    when btrim(coalesce(p_status, ''), E' \t\r\n') = '' then 'In Progress'
    when lower(btrim(p_status, E' \t\r\n')) = 'draft' then 'In Progress'
    when lower(btrim(p_status, E' \t\r\n')) in ('kasper approval', 'for kasper approval') then 'Kasper Approval'
    when lower(btrim(p_status, E' \t\r\n')) in ('alfred review', 'alfred_review', 'for alfred review') then 'Alfred Review'
    when lower(btrim(p_status, E' \t\r\n')) in ('rocio approval', 'rocio_approval', 'for rocio approval') then 'Rocio Approval'
    when lower(btrim(p_status, E' \t\r\n')) = 'smm approval' then 'For SMM Approval'
    when lower(btrim(p_status, E' \t\r\n')) = 'in progress' then 'In Progress'
    when lower(btrim(p_status, E' \t\r\n')) = 'for smm approval' then 'For SMM Approval'
    when lower(btrim(p_status, E' \t\r\n')) = 'client approval' then 'Client Approval'
    when lower(btrim(p_status, E' \t\r\n')) = 'tweaks needed' then 'Tweaks Needed'
    when lower(btrim(p_status, E' \t\r\n')) = 'approved' then 'Approved'
    else btrim(p_status, E' \t\r\n')
  end;
$fn$;

create or replace function public.production_native_sample_overall_status(p_video text, p_graphic text)
returns text language sql immutable set search_path to 'public', 'pg_temp'
as $fn$
  select coalesce((
    select t.s
    from (values (public.production_native_sample_status_norm(p_video)),
                 (public.production_native_sample_status_norm(p_graphic))) as t(s)
    cross join lateral (select case t.s
      when 'Tweaks Needed' then 0 when 'In Progress' then 1 when 'Rocio Approval' then 2 when 'For SMM Approval' then 3
      when 'Alfred Review' then 4 when 'Kasper Approval' then 5 when 'Client Approval' then 6 when 'Approved' then 7
      else null end as r) k
    where k.r is not null and k.r < 7
    order by k.r
    limit 1
  ), 'Approved');
$fn$;

-- Workload view: give rocio_approval its name and type. Rebuilt from the live definition so nothing else drifts.
do $do$
declare d text;
begin
  if to_regclass('public.workload_issues_native_v1') is null then return; end if;
  d := pg_get_viewdef('public.workload_issues_native_v1'::regclass, true);
  if d like '%rocio_approval%' then return; end if;
  d := replace(d, E'WHEN ''alfred_review''::text THEN ''Alfred review''::text',
                  E'WHEN ''alfred_review''::text THEN ''Alfred review''::text WHEN ''rocio_approval''::text THEN ''Rocio approval''::text');
  d := replace(d, E'WHEN ''alfred_review''::text THEN ''started''::text',
                  E'WHEN ''alfred_review''::text THEN ''started''::text WHEN ''rocio_approval''::text THEN ''started''::text');
  if d not like '%rocio_approval%THEN ''Rocio approval''%' or d not like '%rocio_approval%THEN ''started''%' then
    raise exception 'workload view text did not match; nothing changed';
  end if;
  execute 'create or replace view public.workload_issues_native_v1 with (security_barrier = true) as ' || rtrim(d, ';');
end
$do$;

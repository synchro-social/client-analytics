--
-- New review status "Video Review" (calendar video part) / video_review (Production): a video the edit bot handed in
-- waits there for a look on the board /video_review, before For SMM Approval (OPEN_REPAIRS 889).
-- Same pattern as the Rocio Approval migration (20261205000000), built from what the five functions, the check and the
-- view said live on 22 Dec 2026 (unchanged since that file):
--   1. deliverables_status_check also allows video_review; every other value is kept. Without this Postgres refuses the
--      bot's hand-in, so the Edge Functions that write it hold until this file is applied (no functions-cope marker on
--      purpose).
--   2. The Production <-> Calendar status bridge, the overall-status ranking and the samples ranking. Video Review shares
--      rank 2 with Rocio Approval: each is the first look at one part, and no other rank moves.
--   3. The Workload view's status name and type.
--   4. A video already assigned to the edit bot that moves INTO To Do wakes the bot (until now only the assignment and
--      Tweaks Needed did, so a card assigned in Backlog waited for the six-hourly sweep).
-- Nothing sets the new value until the functions and the page that know it are live. Idempotent; safe to run twice.
begin;

alter table public.deliverables drop constraint if exists deliverables_status_check;
alter table public.deliverables add constraint deliverables_status_check check (status = any (array[
  'triage','backlog','todo','in_progress','smm_approval','alfred_review','rocio_approval','video_review','kasper_approval','client_approval',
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
    when lower(v) in ('video review', 'video_review', 'for video review') then 'Video Review'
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
      when 'Tweaks Needed' then 0 when 'In Progress' then 1 when 'Rocio Approval' then 2 when 'Video Review' then 2 when 'For SMM Approval' then 3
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
    when 'video_review' then 'Video Review'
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
    when lower(btrim(p_status, E' \t\r\n')) in ('video review', 'video_review', 'for video review') then 'Video Review'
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
      when 'Tweaks Needed' then 0 when 'In Progress' then 1 when 'Rocio Approval' then 2 when 'Video Review' then 2 when 'For SMM Approval' then 3
      when 'Alfred Review' then 4 when 'Kasper Approval' then 5 when 'Client Approval' then 6 when 'Approved' then 7
      else null end as r) k
    where k.r is not null and k.r < 7
    order by k.r
    limit 1
  ), 'Approved');
$fn$;

-- Workload view: give video_review its name and type. Rebuilt from the live definition so nothing else drifts.
do $do$
declare d text;
begin
  if to_regclass('public.workload_issues_native_v1') is null then return; end if;
  d := pg_get_viewdef('public.workload_issues_native_v1'::regclass, true);
  if d like '%video_review%' then return; end if;
  d := replace(d, E'WHEN ''rocio_approval''::text THEN ''Rocio approval''::text',
                  E'WHEN ''rocio_approval''::text THEN ''Rocio approval''::text WHEN ''video_review''::text THEN ''Video review''::text');
  d := replace(d, E'WHEN ''rocio_approval''::text THEN ''started''::text',
                  E'WHEN ''rocio_approval''::text THEN ''started''::text WHEN ''video_review''::text THEN ''started''::text');
  if d not like '%video_review%THEN ''Video review''%' or d not like '%video_review%THEN ''started''%' then
    raise exception 'workload view text did not match; nothing changed';
  end if;
  execute 'create or replace view public.workload_issues_native_v1 with (security_barrier = true) as ' || rtrim(d, ';');
end
$do$;

-- The edit bot's wake: also when its video moves into To Do. The trigger zzz_edit_bot_wake already fires on status.
create or replace function public.edit_bot_wake_on_assign()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_reason text;
begin
  if new.assignee_id::text = '88bafe14-3567-47f0-97f0-bf1e2ea4fdb1' and coalesce(new.kind, '') = 'video' then
    if tg_op = 'INSERT' or old.assignee_id is distinct from new.assignee_id then v_reason := 'assigned';
    elsif new.status = 'tweak' and old.status is distinct from new.status then v_reason := 'tweaks';
    elsif new.status = 'todo' and old.status is distinct from new.status then v_reason := 'todo';
    end if;
    if v_reason is not null then
      begin
        perform net.http_post(
          url := 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/edit-bot-wake',
          headers := jsonb_build_object('Content-Type', 'application/json',
            'X-Edit-Bot-Wake-Key', (select decrypted_secret from vault.decrypted_secrets where name = 'edit_bot_wake_key' limit 1)),
          body := jsonb_build_object('deliverable_id', new.id, 'reason', v_reason),
          timeout_milliseconds := 15000);
      exception when others then
        raise warning 'edit_bot_wake_on_assign: %', sqlerrm;   -- a wake that cannot be queued never blocks the save
      end;
    end if;
  end if;
  return null;
end
$$;
revoke all on function public.edit_bot_wake_on_assign() from public, anon, authenticated, service_role;

commit;

-- VERIFY (one row, all true):
--   select pg_get_constraintdef(oid) like '%video_review%' as status_allowed,
--          public.production_native_calendar_status_map('video_review', 'calendar') = 'Video Review' as bridge,
--          public.production_native_calendar_overall_status('Video Review', 'Approved', 'Approved') = 'Video Review' as overall,
--          pg_get_viewdef('public.workload_issues_native_v1'::regclass) like '%Video review%' as workload,
--          pg_get_functiondef('public.edit_bot_wake_on_assign()'::regprocedure) like '%todo%' as todo_wake
--     from pg_constraint where conname = 'deliverables_status_check';
-- ROLLBACK: first move any video_review work item on (update public.deliverables set status = 'smm_approval' where status =
--   'video_review'), then re-run 20261205000000_rocio_approval_status.sql (its view step does nothing; the extra name in the
--   view is harmless) and 20261217230000_edit_bot_wake_on_tweaks.sql.

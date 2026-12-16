-- STATE: BUILT, NOT APPLIED. Applied by hand after the owner's go at that moment.
-- (Applied on 2026-12-14 and 15. The line below lets the merge deploy robot check that for itself; added 2026-12-16, OPEN_REPAIRS 805.)
-- ef-auto-deploy-applied-when: select to_regclass('public.robot_state') is not null and to_regprocedure('public.robot_card_calendar_drift_tick_v1()') is not null
--
-- WHY. GitHub's terms allow Actions only to build, test or deploy this repository's code. The
-- scheduled business jobs (sync a Sheet into the database, check the calendar against the cards,
-- count n8n runs) are what GitHub does not allow, so they move to Supabase's own timer (pg_cron).
-- This file is part 1 of 3 and needs no secret and no Edge Function:
--   1. public.robot_state: a small table for what GitHub's Actions cache used to remember for the
--      n8n quota robot (this month's count so far, and whether the 80 and 90 percent pages were sent).
--   2. The card-vs-calendar drift check as plain SQL, in ONE transaction, with the same buckets and
--      the same rules as scripts/card-calendar-status-drift-check.js (which stays as the report a
--      person runs by hand). One transaction means it needs no "settle on re-read" step: the card
--      and the deliverable are read at the same instant.
--   3. The hourly timer for it (:27, like the old workflow), which writes the same
--      `card_calendar_drift` heartbeat the dead-man's switch already watches (ok = no drift).
--   4. Removes the old gh-dispatch-* timer jobs for the workflows that are deleted with this change.
--      (They called the GitHub API, which the suspended account can no longer do.) Harmless if absent.
--
-- Parts 2 and 3 (2026-12-14-robots-on-supabase-2-ping.sql, -3-function-timers.sql) start the roster
-- sync and the n8n quota robot; they need the two Edge Functions deployed first.
--
-- Rollback (one statement): select cron.unschedule('robot-card-calendar-drift');
--   then drop function public.robot_card_calendar_drift_tick_v1(), public.card_calendar_drift_report_v1(),
--   and table public.robot_state. Nothing else reads them.
begin;

create extension if not exists pg_cron;

-- 1. State for the robots ---------------------------------------------------------------------
create table if not exists public.robot_state (
  robot text not null,
  key text not null,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (robot, key)
);
alter table public.robot_state enable row level security;
-- No policy on purpose: only the service role (which bypasses RLS) reads or writes it.
-- Supabase grants every role full rights on a new table, so name every role.
revoke all on table public.robot_state from public, anon, authenticated;

-- 2. The drift check, as SQL ---------------------------------------------------------------------
-- Buckets, in the trigger's own order of refusal (see the header of the JS script for the why):
--   shadowed, unresolved, archived, out_of_scope, link_asymmetric, unmapped, agree, opted_out,
--   pre_bridge, drift.  Only `drift` gates.
-- The mapping is the SAME function the native bridge trigger calls, so this cannot disagree with it.
create or replace function public.card_calendar_drift_report_v1(p_list_limit int default 20)
returns jsonb
language sql
stable
set search_path = public, pg_temp
as $fn$
  with slots as (
    select p.client, p.id as post_id, p.status as card_status, p.video_deliverable_id,
           s.component, s.dlv_id, s.slot_status
    from public.calendar_posts p
    cross join lateral (values
      ('video',   btrim(p.video_deliverable_id, E' \t\r\n'),   p.video_status),
      ('graphic', btrim(p.graphic_deliverable_id, E' \t\r\n'), p.graphic_status)
    ) as s(component, dlv_id, slot_status)
    where s.dlv_id is not null and s.dlv_id <> ''
  ),
  judged as (
    select s.*, d.id as d_id, d.status as d_status, d.status_at as d_status_at,
           m.target,
           case
             when s.component = 'graphic' and btrim(s.video_deliverable_id, E' \t\r\n') = s.dlv_id then 'shadowed'
             when d.id is null then 'unresolved'
             when lower(btrim(coalesce(s.card_status, ''), E' \t\r\n')) = 'archived' then 'archived'
             when btrim(coalesce(d.origin, ''), E' \t\r\n') <> 'calendar' then 'out_of_scope'
             when btrim(coalesce(d.card_id, ''), E' \t\r\n') <> btrim(coalesce(s.post_id, ''), E' \t\r\n')
               or btrim(coalesce(d.client_slug, ''), E' \t\r\n') <> btrim(coalesce(s.client, ''), E' \t\r\n') then 'link_asymmetric'
             when m.target is null or m.target = '' then 'unmapped'
             when s.slot_status is not distinct from m.target then 'agree'
             when btrim(coalesce(s.slot_status, ''), E' \t\r\n') = 'N/A' then 'opted_out'
             when d.status_at is null or d.status_at < timestamptz '2026-09-18T22:38:14Z' then 'pre_bridge'
             else 'drift'
           end as bucket
    from slots s
    left join public.deliverables d on d.id = s.dlv_id
    left join lateral (select public.production_native_calendar_status_map(d.status, d.origin) as target) m on d.id is not null
  )
  select jsonb_build_object(
    'generated_at', now(),
    'cards_scanned', (select count(*) from public.calendar_posts),
    'linked_slots_scanned', (select count(*) from judged),
    'totals', (select coalesce(jsonb_object_agg(b.bucket, b.n), '{}'::jsonb)
               from (select bucket, count(*) as n from judged group by bucket) b),
    'drift_count', (select count(*) from judged where bucket = 'drift'),
    -- Ids, components and status values only: no client, card name or caption.
    'drift', (select coalesce(jsonb_agg(x order by x->>'post_id', x->>'component'), '[]'::jsonb)
              from (select jsonb_build_object('post_id', post_id, 'deliverable_id', dlv_id, 'component', component,
                                              'calendar_status', slot_status, 'expected', target) as x
                    from judged where bucket = 'drift'
                    order by post_id, component limit greatest(p_list_limit, 0)) q)
  );
$fn$;
revoke all on function public.card_calendar_drift_report_v1(int) from public, anon, authenticated, service_role;

-- 3. The hourly timer: judge, then write the heartbeat the dead-man's switch reads -----------------
-- A failing check writes ok=false (like the old workflow's `if: always()` step); a check that could
-- not even run and could not write that either leaves no beat, and the lane goes stale and pages
-- (max_age_minutes 240 for this lane).
create or replace function public.robot_card_calendar_drift_tick_v1()
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_report jsonb;
  v_ok boolean;
  v_run text := 'pgcron:' || to_char(now() at time zone 'utc', 'YYYYMMDD"T"HH24MISS');
begin
  begin
    v_report := public.card_calendar_drift_report_v1(20);
    v_ok := (v_report->>'drift_count')::int = 0;
  exception when others then
    v_report := jsonb_build_object('error', sqlstate);
    v_ok := false;
  end;
  insert into public.deliverable_events (client_slug, action, source, actor, payload)
  values ('_system', 'monitoring_heartbeat', 'system', 'supabase-cron-card-calendar-drift',
          jsonb_build_object('lane', 'card_calendar_drift', 'ok', v_ok, 'at', now(),
                             'run_id', v_run, 'max_age_minutes', 240,
                             'drift_count', v_report->'drift_count', 'totals', v_report->'totals',
                             'drift', v_report->'drift', 'error', v_report->'error'));
  return jsonb_build_object('ok', v_ok, 'run_id', v_run, 'drift_count', v_report->'drift_count');
end
$fn$;
revoke all on function public.robot_card_calendar_drift_tick_v1() from public, anon, authenticated, service_role;

do $unschedule$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'robot-card-calendar-drift';
end
$unschedule$;
select cron.schedule('robot-card-calendar-drift', '27 * * * *', $job$select public.robot_card_calendar_drift_tick_v1()$job$);

-- 4. The old GitHub-dispatch jobs for the workflows deleted with this change ----------------------
do $retire$
begin
  perform cron.unschedule(jobid) from cron.job
   where jobname in ('gh-dispatch-card-calendar-status-drift', 'gh-dispatch-clients-roster-sync',
                     'gh-dispatch-n8n-execution-quota-watchdog', 'gh-dispatch-production-polish-gate');
end
$retire$;

commit;

-- VERIFY (right after applying; one test run, nothing is changed):
--   select public.card_calendar_drift_report_v1(5);
--     -> drift_count 0 on a healthy estate, the same totals as `node scripts/card-calendar-status-drift-check.js`.
--   select public.robot_card_calendar_drift_tick_v1();  -> {"ok": true, ...} and one new heartbeat row.
--   select jobname, schedule, active from cron.job where jobname = 'robot-card-calendar-drift';  -> one row, active.
-- An hour later:
--   select ts, actor, payload->>'ok', payload->>'run_id' from deliverable_events
--    where action = 'monitoring_heartbeat' and payload->>'lane' = 'card_calendar_drift' order by id desc limit 3;

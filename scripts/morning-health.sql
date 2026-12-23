-- The supervisor's one morning health read (OPEN_REPAIRS 810). READ-ONLY: one select, no writes.
-- Run it through the Supabase connector (execute_sql) or the SQL editor. It returns one row:
--   line    one sentence to put in the morning report
--   ok      false when anything below needs a look
--   detail  the numbers behind the sentence
-- What it reads: the hourly card and calendar status compare (its last beat), notifications that
-- did not go out, timer runs that failed in the last 24 hours, timers that are switched off,
-- timer calls that got an error answer (pg_net keeps about six hours of answers), and the n8n usage
-- robot's last run, how full Frame.io is, and files that differ between a card and its task. The night run, the morning walk and the backups are not in the database:
-- docs/ops/MORNING_HEALTH.md has those reads.
with drift as (
  select (payload->>'drift_count')::int as n,
         (payload->>'at')::timestamptz as at,
         payload->>'error' as err
  from public.deliverable_events
  where action = 'monitoring_heartbeat' and payload->>'lane' = 'card_calendar_drift'
  order by id desc limit 1
), notif as (
  select count(*) filter (where state not in ('sent', 'skipped') and created_at > now() - interval '24 hours') as stuck_24h,
         count(*) filter (where state not in ('sent', 'skipped')) as stuck_all
  from public.production_notification_intents
), timers as (
  select count(*) filter (where d.status = 'failed') as failed_runs,
         coalesce(string_agg(distinct j.jobname, ', ') filter (where d.status = 'failed'), '') as failed_names
  from cron.job_run_details d join cron.job j using (jobid)
  where d.start_time > now() - interval '24 hours'
), off as (
  select count(*) as n, coalesce(string_agg(jobname, ', '), '') as names from cron.job where not active
), calls as (
  -- A timer that calls an Edge Function "succeeds" as a timer run whatever the function answers,
  -- so its answer is read here. A timeout is not counted: pg_net stops waiting after 5 seconds and
  -- the slow functions carry on by themselves.
  select count(*) as n from net._http_response where status_code >= 400
), quota as (
  select max(updated_at) as at,
         (select value->'alerted' from public.robot_state where robot = 'n8n_quota' order by key desc limit 1) as alerted
  from public.robot_state where robot = 'n8n_quota'
), frame as (
  select (value->>'percent')::numeric as percent, updated_at as at
  from public.robot_state where robot = 'frameio_space' and key = 'state'
), files as (
  -- A link on a card that is not the one on its task (repairs/2026-12-23-hidden-posts-old-files-warnings.md). Finished cards and parts marked N/A are left out.
  select count(*) as n from (
    select client, id, status, 'calendar' as origin, video_deliverable_id, video_status, asset_url, graphic_deliverable_id, graphic_status, thumbnail_url from public.calendar_posts
    union all
    select client, id, status, 'samples', video_deliverable_id, video_status, asset_url, graphic_deliverable_id, graphic_status, thumbnail_url from public.sample_reviews
  ) c cross join lateral (values (video_deliverable_id, 'video', video_status, asset_url), (graphic_deliverable_id, 'graphics', graphic_status, thumbnail_url)) p(task, team, word, link)
  join public.deliverables d on d.id = p.task and d.client_slug = c.client and d.card_id = c.id and d.origin = c.origin and d.team = p.team
  where lower(coalesce(c.status, '')) not in ('posted', 'archived') and coalesce(p.word, '') not in ('N/A', 'Posted')
    and btrim(coalesce(p.link, '')) <> '' and btrim(coalesce(d.file_url, '')) <> '' and d.file_url <> p.link
), facts as (
  select
    coalesce((select n from drift), -1) as drift_n,
    (select at from drift) as drift_at,
    (select err from drift) as drift_err,
    (select stuck_24h from notif) as stuck_24h,
    (select stuck_all from notif) as stuck_all,
    (select failed_runs from timers) as failed_runs,
    (select failed_names from timers) as failed_names,
    (select n from off) as timers_off,
    (select names from off) as timers_off_names,
    (select n from calls) as call_errors,
    (select at from quota) as quota_at,
    (select percent from frame) as frame_percent,
    (select at from frame) as frame_at,
    (select n from files) as files_differ,
    coalesce((select alerted from quota), '[]'::jsonb) as quota_alerted
)
select
  concat_ws(' ',
    case when drift_at is null or drift_at < now() - interval '3 hours' then 'Status compare: NO RUN in 3 hours.'
         when drift_err is not null then 'Status compare: FAILED to run.'
         when drift_n = 0 then 'Cards and work items agree.'
         else format('%s card(s) disagree with their work item.', drift_n) end,
    case when stuck_24h = 0 then 'No stuck notifications today.'
         else format('%s notification(s) stuck since yesterday.', stuck_24h) end,
    case when failed_runs = 0 then 'No timer failed.'
         else format('%s timer run(s) failed (%s).', failed_runs, failed_names) end,
    case when timers_off > 0 then format('%s timer(s) switched off (%s).', timers_off, timers_off_names) end,
    case when call_errors > 0 then format('%s timer call(s) got an error answer in the last six hours.', call_errors) end,
    case when quota_at is null then 'n8n usage: not checked yet.'
         when quota_at < now() - interval '36 hours' then 'n8n usage: NOT CHECKED since ' || to_char(quota_at at time zone 'utc', 'DD Mon HH24:MI') || ' UTC.'
         when jsonb_array_length(quota_alerted) > 0 then 'n8n usage: past ' || (select max(x::int) from jsonb_array_elements_text(quota_alerted) x) || ' percent of the month.'
         else 'n8n usage: under 80 percent.' end,
    case when frame_at is null then 'Frame.io space: not checked yet.'
         when frame_at < now() - interval '36 hours' then 'Frame.io space: NOT CHECKED since ' || to_char(frame_at at time zone 'utc', 'DD Mon HH24:MI') || ' UTC.'
         else format('Frame.io is %s percent full.', floor(frame_percent)) end,
    case when files_differ > 0 then format('%s file(s) on a card differ from the task.', files_differ) end
  ) as line,
  (drift_at is not null and drift_at >= now() - interval '3 hours' and drift_err is null and drift_n = 0
    and stuck_24h = 0 and failed_runs = 0 and timers_off = 0 and call_errors = 0
    and quota_at is not null and quota_at >= now() - interval '36 hours' and jsonb_array_length(quota_alerted) = 0
    and frame_at is not null and frame_at >= now() - interval '36 hours' and frame_percent < 90 and files_differ = 0) as ok,
  to_jsonb(facts) as detail
from facts;

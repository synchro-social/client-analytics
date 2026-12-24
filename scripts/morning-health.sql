-- The supervisor's one morning health read (OPEN_REPAIRS 810). READ-ONLY: one select, no writes.
-- Run it through the Supabase connector (execute_sql) or the SQL editor. It returns one row:
--   line    one sentence to put in the morning report
--   ok      false when anything below needs a look
--   detail  the numbers behind the sentence
-- What it reads: the hourly card and calendar status compare (its last beat), notifications that
-- did not go out, timer runs that failed in the last 24 hours, timers that are switched off,
-- timer calls that got an error answer (pg_net keeps about six hours of answers), and the n8n usage
-- robot's last run, how full Frame.io is, files that differ between a card and its task, posts that are out but
-- that the client's own link does not show, posts stuck on their way to a network, and the problem reports of the
-- pages (refused saves and page errors): a kind never seen before, and one kind many times in a day. The night run, the morning walk and the backups are not in the database:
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
), hidden as (
  -- With Collaborative mode off a client link shows a post once every part is finished or N/A (_calIsClientReady, src/index/160).
  -- A posted one it leaves out is out in the world and missing on the client's page. All three N/A was scrapped on purpose.
  select count(*) as n
  from public.calendar_posts p
  cross join lateral (values (array[coalesce(nullif(p.video_status, ''), 'In Progress'), coalesce(nullif(p.graphic_status, ''), 'In Progress'), coalesce(nullif(p.caption_status, ''), 'In Progress')])) w(words)
  where p.status = 'Posted' and not w.words <@ array['N/A', 'Approved', 'Scheduled', 'Posted']
    and not exists (select 1 from public.calendar_posts s where s.client = p.client and s.id = 'p_cal_settings' and s.caption ~ '"collab_mode"\s*:\s*true')
), stuck as (
  -- A post that a network took and never finished. After a week it is history: only the first days can still be saved.
  select count(*) as n from public.site_post_parts_v1()
  where status in ('queued', 'uploading', 'processing') and updated_at between now() - interval '7 days' and now() - interval '1 day'
), kinds as (
  -- What the pages reported in 30 days, by kind. Left out as in site_problems_v1 (test robots, a page asking what a role may
  -- see, a reload, a second press), and browser extensions. A page error's kind is its place without the line numbers, which
  -- move with every release.
  select x.what, min(x.recorded_at) as first_at, bool_and(x.code = 'network_failure') as only_the_line,
         coalesce(sum(x.times) filter (where x.recorded_at > now() - interval '24 hours'), 0) as last_day
  from (
    select recorded_at, code, greatest(coalesce(attempts, 1), 1) as times,
           coalesce(nullif(ui_action, ''), operation) || ': ' || case when ui_action ~ '_uncaught$' then regexp_replace(coalesce(detail, code), ':[0-9]+:[0-9]+', '', 'g') else code end as what
    from write_refusal_diagnostics.receipts_v1
    where recorded_at > now() - interval '30 days' and traffic is distinct from 'automation'
      and code not in ('description_scope_forbidden', 'asset_scope_forbidden')
      and coalesce(ui_action, '') !~ '(reload_mid_save|double_click)$' and coalesce(detail, '') !~ 'extension at extension'
  ) x group by x.what
), problems as (
  select count(*) filter (where first_at > now() - interval '24 hours' and not only_the_line) as new_n,
         coalesce(string_agg(what, ', ' order by what) filter (where first_at > now() - interval '24 hours' and not only_the_line), '') as new_names,
         count(*) filter (where last_day > 20) as loud_n,
         coalesce(string_agg(what || ', ' || last_day || ' times', ', ' order by last_day desc) filter (where last_day > 20), '') as loud_names
  from kinds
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
    (select n from hidden) as posted_hidden,
    (select n from stuck) as posts_stuck,
    (select new_n from problems) as new_problems,
    (select new_names from problems) as new_problem_names,
    (select loud_n from problems) as loud_problems,
    (select loud_names from problems) as loud_problem_names,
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
    case when files_differ > 0 then format('%s file(s) on a card differ from the task.', files_differ) end,
    case when posted_hidden > 0 then format('%s posted post(s) do not show on the client''s own page.', posted_hidden) end,
    case when posts_stuck > 0 then format('%s post(s) stuck on their way for more than a day.', posts_stuck) end,
    case when loud_problems > 0 then format('The same problem more than 20 times in a day (%s).', loud_problem_names) end,
    case when new_problems > 0 then format('%s problem(s) never seen before (%s).', new_problems, new_problem_names) end
  ) as line,
  (drift_at is not null and drift_at >= now() - interval '3 hours' and drift_err is null and drift_n = 0
    and stuck_24h = 0 and failed_runs = 0 and timers_off = 0 and call_errors = 0
    and quota_at is not null and quota_at >= now() - interval '36 hours' and jsonb_array_length(quota_alerted) = 0
    and frame_at is not null and frame_at >= now() - interval '36 hours' and frame_percent < 90 and files_differ = 0
    and posted_hidden = 0 and posts_stuck = 0 and loud_problems = 0 and new_problems = 0) as ok,
  to_jsonb(facts) as detail
from facts;

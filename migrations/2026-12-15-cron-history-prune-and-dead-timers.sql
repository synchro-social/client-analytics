-- STATE: APPLIED 2026-12-16 00:22 UTC by the SyncView supervisor thread, on the owner's card tap (robot clean-up review, OPEN_REPAIRS 803 and 805).
--
-- Two small repairs to Supabase's own timer (pg_cron), found by the review of the 15 Dec robot clean-up.
--
-- 1. THE TIMER'S RUN HISTORY WAS NEVER CLEARED. pg_cron writes one row to cron.job_run_details for
--    every run of every job and never deletes any. Only the 10-second Workload warm job had a prune
--    (workload-snapshot-warm-history, 2026-09-23). Measured 2026-12-15: 273,636 rows, 200 MB, the
--    oldest from 24 Sep, growing by about 4,500 rows a day (two jobs run every minute). The new job
--    below deletes every run row older than 14 days, once a day. The Workload prune stays as it is.
--
-- 2. THIRTEEN TIMERS STILL POINTED AT THE SUSPENDED GITHUB ACCOUNT. The gh-dispatch-* jobs
--    (migrations/2026-10-09-github-workflow-dispatch-timer.sql) started GitHub workflows on the old
--    account. They were switched off on 15 Dec but left in the table. Nothing reads them, the account
--    they call is suspended, and GitHub's own schedule starts the few workflows that still have one.
--    Removing them is that migration's own documented rollback.
--
-- Changes no app table and no function. Safe to run twice.
-- Rollback: select cron.unschedule(jobid) from cron.job where jobname = 'cron-history-prune';
--           (the dispatch timers come back only by re-applying the 2026-10-09 migration, which is not wanted)
begin;

do $unschedule$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'cron-history-prune';
  perform cron.unschedule(jobid) from cron.job where jobname like 'gh-dispatch-%';
end
$unschedule$;

select cron.schedule('cron-history-prune', '23 3 * * *',
  $job$delete from cron.job_run_details where start_time < now() - interval '14 days'$job$);

commit;

-- VERIFY: select jobname, schedule, active from cron.job where jobname = 'cron-history-prune';   (one row, active)
--         select count(*) from cron.job where jobname like 'gh-dispatch-%';                      (0)
-- The day after: select count(*), min(start_time) from cron.job_run_details;                     (nothing older than 14 days)

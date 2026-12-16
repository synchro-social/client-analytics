-- STATE: APPLIED 2026-12-16 02:41 UTC by the SyncView supervisor thread, on the owner's approval of the robot clean-up plan (OPEN_REPAIRS 811).
-- ef-auto-deploy-applied-when: select count(*) = 0 from cron.job where jobname = 'monitoring-watchdog-tick'
--
-- Removes the 15-minute timer of the watchdog (monitoring-watchdog-tick, started by
-- 2026-10-09-monitoring-watchdog-tick-schedule.sql).
-- WHY. After the robot clean-up the watchdog watched two things: itself and the hourly card and
-- calendar status compare. Its pages were not acted on (it latched for two days in November with no
-- reaction). The owner approved replacing paging with one line the supervisor reads each morning
-- (scripts/morning-health.sql, docs/ops/MORNING_HEALTH.md), which reads the same beat.
-- The hourly compare (robot-card-calendar-drift) and the n8n usage robot (robot-n8n-quota) keep
-- running; the Vault secret monitoring_watchdog_key stays, because the usage robot's timer signs its
-- call with it. The watchdog's Edge Function source is deleted in the same change; the deployed
-- function stays until someone deletes it in Supabase, and answers only a signed call.
-- UNDO. Restore the function from git history, deploy it, and re-run
-- 2026-10-09-monitoring-watchdog-tick-schedule.sql.
do $unschedule$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'monitoring-watchdog-tick';
end
$unschedule$;

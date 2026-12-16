-- STATE: APPLIED 2026-12-16 00:24 UTC by the SyncView supervisor thread, on the owner's decision of that day (OPEN_REPAIRS 804).
-- ef-auto-deploy-applied-when: select count(*) = 0 from cron.job where jobname = 'robot-roster-sync'
--
-- Removes the daily timer of the robot that switched clients on and off from the Clients Info sheet
-- (robot-roster-sync, 06:41 UTC, started by 2026-12-14-robots-on-supabase-3-function-timers.sql).
-- WHY. On the new setup it only ever ran as a dry run, nobody read its result, and in real mode it
-- would have switched nine inactive clients back on, because they are still on the sheet. Clients are
-- switched on and off inside SyncView. The owner chose to delete the robot instead of turning it on.
-- The database function clients_roster_sync_v1 and its log table stay; scripts/clients-roster-sync.js
-- can still run it by hand. The robot's Edge Function source is deleted in the same change.
-- UNDO. Re-run the robot-roster-sync block of 2026-12-14-robots-on-supabase-3-function-timers.sql
-- after restoring and deploying the function.
do $unschedule$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'robot-roster-sync';
end
$unschedule$;

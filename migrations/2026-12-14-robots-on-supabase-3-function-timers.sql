-- STATE: BUILT, NOT APPLIED. Part 3 of 3 (see 2026-12-14-robots-on-supabase-1-database.sql).
-- (Applied on 2026-12-14 and 15. The line below lets the merge deploy robot check that for itself; added 2026-12-16, OPEN_REPAIRS 804.)
-- ef-auto-deploy-applied-when: select count(*) > 0 from cron.job where jobname = 'robot-n8n-quota'
-- Starts the two daily robots that run as Edge Functions, on the same times the GitHub workflows had:
--   robot-roster-sync   06:41 UTC   (was clients-roster-sync.yml)
--   robot-n8n-quota     13:17 UTC   (was n8n-execution-quota-watchdog.yml)
-- Refuses to install unless, in the last hour, BOTH functions answered the part 2 ping "ready":true.
-- The call is signed from Vault (monitoring_watchdog_key) each time it runs; nothing secret is stored in a job.
-- The roster sync stays a DRY RUN until the Edge Function secret CLIENTS_ROSTER_SYNC_APPLY is 'true',
-- exactly as the old repository variable worked.
--
-- Rollback (one statement): select cron.unschedule(jobid) from cron.job where jobname in ('robot-roster-sync', 'robot-n8n-quota');
begin;

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $check$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'monitoring_watchdog_key' and length(decrypted_secret) >= 32) then
    raise exception 'monitoring_watchdog_key is missing from Vault (at least 32 characters)';
  end if;
  if not exists (select 1 from net._http_response where status_code = 200
                  and content::text like '%"pong":"robot-roster-sync","ready":true%' and created > now() - interval '1 hour') then
    raise exception 'no ready ping from robot-roster-sync in the last hour; deploy it, set its secrets, run 2026-12-14-robots-on-supabase-2-ping.sql, wait a minute, then run this file';
  end if;
  if not exists (select 1 from net._http_response where status_code = 200
                  and content::text like '%"pong":"robot-n8n-quota","ready":true%' and created > now() - interval '1 hour') then
    raise exception 'no ready ping from robot-n8n-quota in the last hour; deploy it, set its secrets, run 2026-12-14-robots-on-supabase-2-ping.sql, wait a minute, then run this file';
  end if;
end
$check$;

do $unschedule$
begin
  perform cron.unschedule(jobid) from cron.job where jobname in ('robot-roster-sync', 'robot-n8n-quota');
end
$unschedule$;

select cron.schedule('robot-roster-sync', '41 6 * * *', $job$
  select net.http_post(
    url := 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/robot-roster-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-monitoring-watchdog-key', (select decrypted_secret from vault.decrypted_secrets where name = 'monitoring_watchdog_key' limit 1)),
    body := '{"action":"run"}'::jsonb,
    timeout_milliseconds := 60000)
$job$);

select cron.schedule('robot-n8n-quota', '17 13 * * *', $job$
  select net.http_post(
    url := 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/robot-n8n-quota',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-monitoring-watchdog-key', (select decrypted_secret from vault.decrypted_secrets where name = 'monitoring_watchdog_key' limit 1)),
    body := '{"action":"run"}'::jsonb,
    timeout_milliseconds := 120000)
$job$);

commit;

-- VERIFY: select jobname, schedule, active from cron.job where jobname like 'robot-%' order by 1;  (three rows incl. the drift job, all active)
-- The day after: select status_code, content::text from net._http_response where created > now() - interval '2 days' order by created desc;
--   200 with counts only expected; 502 carries a "detail" that says which read or write failed.

-- STATE: BUILT, NOT APPLIED. Part 2 of 3 (see 2026-12-14-robots-on-supabase-1-database.sql).
-- (Applied on 2026-12-14 and 15. The line below lets the merge deploy robot check that for itself; added 2026-12-16, OPEN_REPAIRS 804.)
-- ef-auto-deploy-applied-when: select count(*) > 0 from cron.job where jobname = 'robot-n8n-quota'
-- Run this AFTER robot-roster-sync and robot-n8n-quota are deployed and their secrets are set, and
-- a minute BEFORE part 3: it asks each function "are you ready?" (it changes nothing), and part 3
-- refuses to start the timers unless both answered "ready":true in the last hour.
-- The call is signed with the same Vault secret the watchdog timer uses (monitoring_watchdog_key);
-- the value is never written in a file.
begin;

create extension if not exists pg_net;

do $check$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'monitoring_watchdog_key' and length(decrypted_secret) >= 32) then
    raise exception 'monitoring_watchdog_key is missing from Vault (at least 32 characters); see 2026-10-09-monitoring-watchdog-tick-schedule.sql';
  end if;
end
$check$;

select net.http_post(
  url := 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/' || f.slug,
  headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'x-monitoring-watchdog-key', (select decrypted_secret from vault.decrypted_secrets where name = 'monitoring_watchdog_key' limit 1)),
  body := '{"action":"ping"}'::jsonb,
  timeout_milliseconds := 10000)
from (values ('robot-roster-sync'), ('robot-n8n-quota')) as f(slug);

commit;

-- VERIFY (a minute later): select status_code, content::text from net._http_response order by created desc limit 4;
--   expected: 200 and {"pong":"robot-roster-sync","ready":true,"missing":[]} and the same for robot-n8n-quota.
--   "ready":false lists the missing secret NAMES; set them in Supabase and run this file again.

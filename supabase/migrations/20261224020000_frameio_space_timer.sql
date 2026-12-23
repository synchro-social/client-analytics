-- ef-auto-deploy: functions-cope-without-this
-- THE DAILY LOOK AT FRAME.IO'S SPACE (Sidney, 23 Dec 2026; repairs/2026-12-23-hidden-posts-old-files-warnings.md): calls the Edge Function robot-frameio-space at
-- 13:23 UTC, after the n8n usage robot, signed from Vault as that one is. Until the function is deployed the call answers 404 and
-- nothing else happens. Who is told is not here (this file is public): Slack ids in public.robot_state, set by hand:
--   insert into public.robot_state (robot, key, value) values ('frameio_space', 'recipients', '["U..."]'::jsonb)
--     on conflict (robot, key) do update set value = excluded.value, updated_at = now();
-- With none set the check runs, scripts/morning-health.sql says the figure, and nobody is written to.
-- Rollback: select cron.unschedule('robot-frameio-space');
begin;

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $unschedule$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'robot-frameio-space';
end
$unschedule$;

select cron.schedule('robot-frameio-space', '23 13 * * *', $job$
  select net.http_post(
    url := 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/robot-frameio-space',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-monitoring-watchdog-key', (select decrypted_secret from vault.decrypted_secrets where name = 'monitoring_watchdog_key' limit 1)),
    body := '{"action":"run"}'::jsonb,
    timeout_milliseconds := 90000)
$job$);

commit;

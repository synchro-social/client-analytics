-- post-media-refresh: hourly timer (OPEN_REPAIRS entry added in the same PR).
-- Calls the Edge Function post-media-refresh at minute 17 of every hour. It renews Post For Me's stored copy of
-- the media of scheduled posts whose copy is 2+ days old (see supabase/functions/post-media-refresh/logic.mjs).
-- Same key and check as the hourly Post for Me account link (Vault secret pfm_account_link_key, compared by the
-- database function public.pfm_account_link_key_ok); no new secret. The function copes without this migration:
-- until the job exists nothing calls it, which is today's behaviour.
-- ROLLBACK: select cron.unschedule('post-media-refresh-hourly');
begin;

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $check$
begin
  if to_regprocedure('public.pfm_account_link_key_ok(text)') is null
     or not exists (select 1 from vault.decrypted_secrets where name = 'pfm_account_link_key' and length(decrypted_secret) >= 32) then
    raise exception 'pfm_account_link_key (Vault) or public.pfm_account_link_key_ok is missing; apply migrations/2026-11-02-pfm-account-link-schedule.sql first';
  end if;
end
$check$;

do $unschedule$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'post-media-refresh-hourly';
end
$unschedule$;

select cron.schedule('post-media-refresh-hourly', '17 * * * *', $job$
  select net.http_post(
    url := 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/post-media-refresh',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-pfm-link-key', (select decrypted_secret from vault.decrypted_secrets where name = 'pfm_account_link_key' limit 1)),
    body := '{"action":"tick"}'::jsonb,
    timeout_milliseconds := 150000)
$job$);

commit;

-- VERIFY: select jobname, schedule, active from cron.job where jobname = 'post-media-refresh-hourly';

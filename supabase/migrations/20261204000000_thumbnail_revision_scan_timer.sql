-- ef-auto-deploy: functions-cope-without-this
-- ef-auto-deploy-applied-when: select to_regprocedure('public.thumbnail_revision_scan_key_ok(text)') is not null
--
-- Bring back the watcher that notices a NEW VERSION of a Drive thumbnail.
--
-- When someone uploads a new version of a Drive file (Manage versions: same file,
-- same link), the card's link does not change, so the browser keeps showing the
-- image it already has. The thumbnail-revision-scan function fixes that: it asks
-- Drive whether each watched file changed and, when it did, bumps the card's
-- thumb_rev, which changes the image address so every viewer loads the new one.
--
-- That scan was started every 10 minutes from GitHub Actions (a database timer
-- dispatched the GitHub workflow). GitHub Actions stopped running on 2026-11-10,
-- so no scan has run since and new Drive versions never showed up on their own.
--
-- This file moves the timer into the database, like thumbnail-titles-tick:
--   * Vault secret thumbnail_revision_scan_key, made here from random bytes if it
--     is missing (its value is never written in any file or log).
--   * thumbnail_revision_scan_key_ok(key): the function's database-side check of
--     that key, service role only (all four roles named in the revoke).
--   * pg_cron job thumbnail-revision-scan-tick: every minute, one batch of 25
--     watched thumbnails (the GitHub lane did 300 every 10 minutes; same pace).
--   * The dead GitHub dispatch job gh-dispatch-thumbnail-revision-scan is
--     unscheduled (it only produced failed calls). When GitHub returns, keep this
--     database timer and do not turn the GitHub workflow back on.
--
-- The function keeps accepting the old function secret too, and treats a missing
-- thumbnail_revision_scan_key_ok as "not authorized", so it can deploy before or
-- after this file runs. Additive and idempotent.
begin;

create extension if not exists pg_cron;
create extension if not exists pg_net;

do $key$
begin
  if not exists (select 1 from vault.decrypted_secrets
                  where name = 'thumbnail_revision_scan_key' and length(decrypted_secret) >= 32) then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'thumbnail_revision_scan_key');
  end if;
end
$key$;

create or replace function public.thumbnail_revision_scan_key_ok(p_key text)
returns boolean language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(length(p_key) >= 32 and p_key = (select decrypted_secret from vault.decrypted_secrets
                                                    where name = 'thumbnail_revision_scan_key' limit 1), false)
$$;

revoke all on function public.thumbnail_revision_scan_key_ok(text) from public, anon, authenticated, service_role;
grant execute on function public.thumbnail_revision_scan_key_ok(text) to service_role;

do $unschedule$
begin
  perform cron.unschedule(jobid) from cron.job
   where jobname in ('thumbnail-revision-scan-tick', 'gh-dispatch-thumbnail-revision-scan');
end
$unschedule$;

select cron.schedule('thumbnail-revision-scan-tick', '* * * * *', $job$
  select net.http_post(
    url := 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/thumbnail-revision-scan',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Syncview-Scheduler-Signature', (select decrypted_secret from vault.decrypted_secrets
                                          where name = 'thumbnail_revision_scan_key' limit 1)),
    body := '{"limit":25}'::jsonb,
    timeout_milliseconds := 55000)
  where exists (select 1 from public.syncview_runtime_flags f
                 where f.key = 'thumbnail_revision_v2' and coalesce(f.value ->> 'mode', 'off') <> 'off')
$job$);

commit;

-- VERIFY:
--   select jobname, schedule, active from cron.job where jobname like '%thumbnail-revision-scan%';  -- one row, the tick, active
--   select max(last_checked_at) from thumbnail_media_revisions where status = 'pending' and reason = 'continuous_watch';  -- within the last minutes
--
-- ROLLBACK:
--   select cron.unschedule('thumbnail-revision-scan-tick');
--   drop function if exists public.thumbnail_revision_scan_key_ok(text);
--   (the Vault secret can stay; it is unused without the job)

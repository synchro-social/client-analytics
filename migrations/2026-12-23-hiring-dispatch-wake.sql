-- ef-auto-deploy: functions-cope-without-this
-- Hiring emails: Supabase looks for waiting work every minute and wakes n8n only when there is some
-- (OPEN_REPAIRS 926). Replaces two n8n schedules that ran every 5 minutes, about 17,280 runs a month.
--
-- Needs, in the Vault: hiring_practical_test_wake_url and hiring_invite_wake_url, the start addresses of the two
-- n8n senders. They are kept out of this public repository. A call to one carries no data and can only make
-- the sender look at the queue; which email goes out, once only, is decided by the claim and authorize functions.
--
-- Wakes a sender when its switch is on and:
--   an email is queued (after 30 minutes unsent, only every 5th minute, so a broken sender does not burn runs), or
--   a send has been "dispatching" for over 30 minutes: the claim call then marks it delivery_uncertain.
-- ROLLBACK: select cron.unschedule('hiring-dispatch-wake'); and restore the scheduled n8n versions (N8N_EDIT_LOG).
begin;

do $check$
begin
  if (select count(*) from vault.decrypted_secrets
       where name in ('hiring_practical_test_wake_url', 'hiring_invite_wake_url')
         and decrypted_secret like 'https://%') <> 2 then
    raise exception 'Add hiring_practical_test_wake_url and hiring_invite_wake_url to the Vault first';
  end if;
  perform cron.unschedule(jobid) from cron.job where jobname = 'hiring-dispatch-wake';
end
$check$;

select cron.schedule('hiring-dispatch-wake', '* * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'hiring_practical_test_wake_url' limit 1),
    body := '{}'::jsonb, timeout_milliseconds := 20000)
  where exists (select 1 from public.syncview_runtime_flags
                 where key = 'hiring_practical_tests_enabled' and value = '{"enabled": true}'::jsonb)
    and exists (select 1 from public.hiring_practical_test_jobs j
                 where (j.state = 'queued' and (j.updated_at > now() - interval '30 minutes'
                                                or extract(minute from now())::int % 5 = 0))
                    or (j.state = 'dispatching' and coalesce(j.claimed_at, j.created_at) < now() - interval '30 minutes'));
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'hiring_invite_wake_url' limit 1),
    body := '{}'::jsonb, timeout_milliseconds := 20000)
  where exists (select 1 from public.syncview_runtime_flags
                 where key = 'hiring_invites_enabled' and value = '{"enabled": true}'::jsonb)
    and exists (select 1 from public.hiring_invite_jobs j
                 where (j.state = 'queued' and (j.updated_at > now() - interval '30 minutes'
                                                or extract(minute from now())::int % 5 = 0))
                    or (j.state = 'dispatching' and coalesce(j.claimed_at, j.created_at) < now() - interval '30 minutes'));
$job$);

commit;

-- VERIFY: select jobname, schedule, active from cron.job where jobname = 'hiring-dispatch-wake';

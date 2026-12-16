-- Robot timers that start GitHub workflows (Sidney, 16 Dec 2026: no timers on GitHub).
-- Each job asks GitHub to start a workflow by hand (workflow_dispatch) on main. Run this
-- once in the Supabase SQL editor AFTER the key is in the vault as github_backup_dispatch_token
-- (a fine-grained GitHub token with Actions read and write on client-analytics). It is safe to
-- run again: each job is removed first. Times are UTC.
--   08:23 daily       calendar-unit-tests.yml  the night run (a manual run is a deep run)
--   08:40 daily       backup-to-gitlab.yml     code copy to GitLab backup-main
--   11:30 Mon to Fri  dawn-check.yml           the morning walk (source=db-timer)
-- Check: select jobname, schedule, active from cron.job where jobname like 'gh-start-%';
-- Answers: select status_code, left(content::text, 200) from net._http_response order by created desc limit 5;
-- (GitHub answers 204 when it accepted the start.)

do $$
declare j text;
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'github_backup_dispatch_token') then
    raise exception 'Add the GitHub key to the vault as github_backup_dispatch_token first';
  end if;
  foreach j in array array['gh-start-night-run', 'gh-start-gitlab-copy', 'gh-start-dawn-check'] loop
    if exists (select 1 from cron.job where jobname = j) then perform cron.unschedule(j); end if;
  end loop;
end $$;

select cron.schedule('gh-start-night-run', '23 8 * * *', $job$
  select net.http_post(
    url := 'https://api.github.com/repos/synchro-social/client-analytics/actions/workflows/calendar-unit-tests.yml/dispatches',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'github_backup_dispatch_token' limit 1),
      'Accept', 'application/vnd.github+json', 'User-Agent', 'syncview-timer', 'X-GitHub-Api-Version', '2022-11-28'),
    body := '{"ref":"main"}'::jsonb);
$job$);

select cron.schedule('gh-start-gitlab-copy', '40 8 * * *', $job$
  select net.http_post(
    url := 'https://api.github.com/repos/synchro-social/client-analytics/actions/workflows/backup-to-gitlab.yml/dispatches',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'github_backup_dispatch_token' limit 1),
      'Accept', 'application/vnd.github+json', 'User-Agent', 'syncview-timer', 'X-GitHub-Api-Version', '2022-11-28'),
    body := '{"ref":"main"}'::jsonb);
$job$);

select cron.schedule('gh-start-dawn-check', '30 11 * * 1-5', $job$
  select net.http_post(
    url := 'https://api.github.com/repos/synchro-social/client-analytics/actions/workflows/dawn-check.yml/dispatches',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'github_backup_dispatch_token' limit 1),
      'Accept', 'application/vnd.github+json', 'User-Agent', 'syncview-timer', 'X-GitHub-Api-Version', '2022-11-28'),
    body := '{"ref":"main","inputs":{"source":"db-timer"}}'::jsonb);
$job$);

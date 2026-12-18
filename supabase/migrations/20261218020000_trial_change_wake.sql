-- ef-auto-deploy: functions-cope-without-this
-- ef-auto-deploy-applied-when: select to_regprocedure('public.trial_change_wake()') is not null
--
-- A trial version moved to "change asked" (by the SMM, Kasper, the client, or later a review bot) wakes the Claude
-- trial bot, which makes the new cut from the note (owner, 18 Dec 2026: feedback loops on trial reels, like the edit
-- bot's Tweaks Needed wake of 17 Dec). Same path as the edit bot wake: pg_net posts to the trial-request function,
-- action change_wake, with the existing vault key edit_bot_wake_key; the function decides (not version A, not a
-- thumbnail-only change, one wake per card per burst, listed clients only). Additive and idempotent.
begin;

create or replace function public.trial_change_wake()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if new.status = 'change asked' and (tg_op = 'INSERT' or old.status is distinct from new.status) and new.post_id is not null then
    begin
      perform net.http_post(
        url := 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/trial-request',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'X-Edit-Bot-Wake-Key', (select decrypted_secret from vault.decrypted_secrets where name = 'edit_bot_wake_key' limit 1)),
        body := jsonb_build_object('action', 'change_wake', 'version_id', new.id),
        timeout_milliseconds := 15000);
    exception when others then
      raise warning 'trial_change_wake: %', sqlerrm;   -- a wake that cannot be queued never blocks the save
    end;
  end if;
  return null;
end
$$;
revoke all on function public.trial_change_wake() from public, anon, authenticated, service_role;

drop trigger if exists zzz_trial_change_wake on public.studio_trial_versions;
create trigger zzz_trial_change_wake after insert or update of status on public.studio_trial_versions
  for each row execute function public.trial_change_wake();

commit;

-- VERIFY:
--   select to_regprocedure('public.trial_change_wake()') is not null;   -- true
--   select tgname from pg_trigger where tgname = 'zzz_trial_change_wake';  -- one row
-- ROLLBACK:
--   drop trigger if exists zzz_trial_change_wake on public.studio_trial_versions; drop function if exists public.trial_change_wake();

-- ef-auto-deploy: functions-cope-without-this
-- ef-auto-deploy-applied-when: select pg_get_functiondef('public.edit_bot_wake_on_assign()'::regprocedure) like '%tweaks%'
--
-- Also wake the Claude edit bot when a video work item assigned to the edit bot moves to Tweaks Needed (status 'tweak'),
-- not only when it is assigned (owner, 17 Dec 2026: feedback on a bot-made video wakes the bot, which applies the
-- tweaks from its saved project pack and delivers a new version). Same wake path, key and function as the assign wake;
-- the body carries reason "tweaks" and the wake text says "Tweaks needed". Copy of the graphics bot's 9 Dec change.
-- Additive and idempotent.
begin;

create or replace function public.edit_bot_wake_on_assign()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_reason text;
begin
  if new.assignee_id::text = '88bafe14-3567-47f0-97f0-bf1e2ea4fdb1' and coalesce(new.kind, '') = 'video' then
    if tg_op = 'INSERT' or old.assignee_id is distinct from new.assignee_id then v_reason := 'assigned';
    elsif new.status = 'tweak' and old.status is distinct from new.status then v_reason := 'tweaks';
    end if;
    if v_reason is not null then
      begin
        perform net.http_post(
          url := 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/edit-bot-wake',
          headers := jsonb_build_object('Content-Type', 'application/json',
            'X-Edit-Bot-Wake-Key', (select decrypted_secret from vault.decrypted_secrets where name = 'edit_bot_wake_key' limit 1)),
          body := jsonb_build_object('deliverable_id', new.id, 'reason', v_reason),
          timeout_milliseconds := 15000);
      exception when others then
        raise warning 'edit_bot_wake_on_assign: %', sqlerrm;   -- a wake that cannot be queued never blocks the save
      end;
    end if;
  end if;
  return null;
end
$$;
revoke all on function public.edit_bot_wake_on_assign() from public, anon, authenticated, service_role;

drop trigger if exists zzz_edit_bot_wake on public.deliverables;
create trigger zzz_edit_bot_wake after insert or update of assignee_id, status on public.deliverables
  for each row execute function public.edit_bot_wake_on_assign();

commit;

-- VERIFY:
--   select pg_get_functiondef('public.edit_bot_wake_on_assign()'::regprocedure) like '%tweaks%';   -- true
-- ROLLBACK: re-run supabase/migrations/20261205040000_edit_bot_wake_trigger.sql (assign only).

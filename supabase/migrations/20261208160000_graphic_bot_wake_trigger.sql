-- ef-auto-deploy: functions-cope-without-this
-- ef-auto-deploy-applied-when: select to_regprocedure('public.graphic_bot_wake_key_ok(text)') is not null
--
-- Wake the Claude graphics bot when a thumbnail card is assigned to Graphics Bot (AI editor lane, 8 Dec 2026).
--
-- Any path can set a deliverable's assignee (Production, the calendar, bulk assign, bridges), so the hook sits here:
-- an AFTER trigger on deliverables that fires only when assignee_id CHANGES TO the Graphics Bot team member on a thumbnail
-- deliverable. It queues one pg_net call (sent only when the save commits) to the graphic-bot-wake function, signed with
-- the vault key graphic_bot_wake_key (made here from random bytes; never written in any file or log). The function
-- checks the key, the client list and its secrets, then wakes the bot's Claude routine exactly once.
-- Additive and idempotent.
begin;

create extension if not exists pg_net;

do $key$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'graphic_bot_wake_key' and length(decrypted_secret) >= 32) then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'graphic_bot_wake_key');
  end if;
end
$key$;

create or replace function public.graphic_bot_wake_key_ok(p_key text)
returns boolean language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(length(p_key) >= 32 and p_key = (select decrypted_secret from vault.decrypted_secrets
                                                    where name = 'graphic_bot_wake_key' limit 1), false)
$$;
revoke all on function public.graphic_bot_wake_key_ok(text) from public, anon, authenticated, service_role;
grant execute on function public.graphic_bot_wake_key_ok(text) to service_role;

create or replace function public.graphic_bot_wake_on_assign()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if new.assignee_id::text = '57641ba5-d73a-4221-bdf2-aba28bc21101'
     and coalesce(new.kind, '') = 'thumbnail'
     and (tg_op = 'INSERT' or old.assignee_id is distinct from new.assignee_id) then
    begin
      perform net.http_post(
        url := 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/graphic-bot-wake',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'X-Graphic-Bot-Wake-Key', (select decrypted_secret from vault.decrypted_secrets where name = 'graphic_bot_wake_key' limit 1)),
        body := jsonb_build_object('deliverable_id', new.id),
        timeout_milliseconds := 15000);
    exception when others then
      raise warning 'graphic_bot_wake_on_assign: %', sqlerrm;   -- a wake that cannot be queued never blocks the save
    end;
  end if;
  return null;
end
$$;
revoke all on function public.graphic_bot_wake_on_assign() from public, anon, authenticated, service_role;

drop trigger if exists zzz_graphic_bot_wake on public.deliverables;
create trigger zzz_graphic_bot_wake after insert or update of assignee_id on public.deliverables
  for each row execute function public.graphic_bot_wake_on_assign();

commit;

-- VERIFY:
--   select tgname from pg_trigger where tgname = 'zzz_graphic_bot_wake';   -- one row
--   select public.graphic_bot_wake_key_ok('x');                           -- false (as service role)
-- ROLLBACK:
--   drop trigger if exists zzz_graphic_bot_wake on public.deliverables;
--   drop function if exists public.graphic_bot_wake_on_assign(); drop function if exists public.graphic_bot_wake_key_ok(text);

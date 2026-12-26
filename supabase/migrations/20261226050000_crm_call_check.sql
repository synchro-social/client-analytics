-- ef-auto-deploy: functions-cope-without-this
-- SALES CALLS MARK THEMSELVES (the owner, 26 Dec 2026; repairs/2026-12-26-calls-mark-themselves.md).
-- 1. Where the Fathom key lives: Vault, name crm_call_check_fathom_key. Two functions for the server only: one saves it, so
--    a new key can be put in without anyone pasting it in SQL or chat, one reads it for the Edge Function robot-crm-calls.
-- 2. The timer: every 15 minutes, signed like the other robots, and only while somebody at "Call 1 booked" has a call ahead
--    or at most 14 days old. Before the function is deployed the call answers 404 and nothing happens.
-- Rollback: select cron.unschedule('robot-crm-calls');
--   drop function public.crm_call_check_key(), public.crm_call_check_key_set(text);
--   delete from vault.secrets where name = 'crm_call_check_fathom_key';
begin;

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.crm_call_check_key() returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'crm_call_check_fathom_key' limit 1
$$;

create or replace function public.crm_call_check_key_set(p_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if length(coalesce(btrim(p_key), '')) < 16 then raise exception 'key_too_short'; end if;
  select id into v_id from vault.secrets where name = 'crm_call_check_fathom_key';
  if v_id is null then perform vault.create_secret(btrim(p_key), 'crm_call_check_fathom_key');
  else perform vault.update_secret(v_id, btrim(p_key)); end if;
  return true;
end
$$;

revoke all on function public.crm_call_check_key() from public, anon, authenticated, service_role;
revoke all on function public.crm_call_check_key_set(text) from public, anon, authenticated, service_role;
grant execute on function public.crm_call_check_key() to service_role;
grant execute on function public.crm_call_check_key_set(text) to service_role;

do $unschedule$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'robot-crm-calls';
end
$unschedule$;

select cron.schedule('robot-crm-calls', '*/15 * * * *', $job$
  select net.http_post(
    url := 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/robot-crm-calls',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-monitoring-watchdog-key', (select decrypted_secret from vault.decrypted_secrets where name = 'monitoring_watchdog_key' limit 1)),
    body := '{"action":"run"}'::jsonb,
    timeout_milliseconds := 120000)
  where exists (select 1 from public.crm_people where stage = 'call1_booked' and call_at > now() - interval '14 days')
$job$);

commit;

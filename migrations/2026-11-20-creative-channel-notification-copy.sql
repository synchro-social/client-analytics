-- ef-auto-deploy: functions-cope-without-this
-- ============================================================
-- 2026-11-20 -- A client's creative channel reaches the notification sender
-- by itself (OPEN_REPAIRS 735, session Slackheld).
--
-- SOURCE-ONLY until the supervisor applies it in the SQL editor. No Edge
-- Function changes with it, and none needs it (the marker on line 1).
--
-- WHY. The creative channel of a client is stored twice. The profile
-- (client_profiles.creative_channel_id) is what the Slack finalizer and the
-- Clients tab write, through client_profile_service_write and
-- client_profile_admin_edit. The notification writers (the three intent
-- triggers, the claim and the reconcile of 2026-09-18) read the other copy,
-- clients.creative_channel_id. Nothing has ever written that copy: it was
-- filled once, by hand, in September. So every client created since has a
-- channel in the profile and none where the sender looks, and each of their
-- status changes and comments is stored as a blocked intent with no
-- destination. Measured read-only on 20 Nov 2026: 4 active clients in that
-- state (all created after 26 Oct), and no client whose two copies disagree.
--
-- WHAT THIS FILE DOES.
--   1. client_profiles_creative_channel_to_clients(): after a profile row is
--      inserted, or its creative_channel_id is written (the two profile RPCs
--      set that column on every write), the same value is copied to the
--      clients row of that slug. A value that is empty, or that the clients
--      check would refuse (not a public C... channel id), is copied as null,
--      which means "no destination": intents block, exactly as today.
--   2. clients_creative_channel_from_profile(): a clients row inserted with
--      no creative channel takes the profile's, when the profile was written
--      first.
--   3. One catch-up: every clients row whose copy differs from its profile is
--      set from the profile. The count is printed. This is the only row
--      change, it touches only clients.creative_channel_id, and it writes a
--      value the profile already holds.
--   4. View client_creative_channel_drift_v1 lists any client whose two
--      copies differ. It must be empty; a row means the copy was refused
--      (see SAFETY) and is worth a look.
--
-- The profile stays the one place a person or a workflow writes. Nothing here
-- reads or changes slack_channel_id (the shared client channel), an intent, a
-- notification function, or an n8n workflow. Intents that are already blocked
-- stay blocked: releasing or closing them is a separate decision.
--
-- SAFETY. The copy runs inside an exception handler: a profile write can never
-- fail because of this file. If the copy is refused (for example while the
-- clients table is closed to application writes), the profile write still
-- succeeds, a warning is logged and the client shows in the drift view.
--
-- ACCESS. Both functions and the view are revoked from all four roles
-- (public, anon, authenticated, service_role) and granted to nobody: only the
-- triggers run the functions, as their owner, and only the owner reads the
-- view.
--
-- How to tell it is applied:
--   select to_regprocedure('public.client_profiles_creative_channel_to_clients()') is not null
--      and not exists (select 1 from public.client_creative_channel_drift_v1);
--
-- Idempotent: safe to run twice. Rollback (the copied values stay, which is
-- what the September hand fill did):
--   drop view if exists public.client_creative_channel_drift_v1;
--   drop trigger if exists client_profiles_creative_channel_to_clients on public.client_profiles;
--   drop trigger if exists clients_creative_channel_from_profile on public.clients;
--   drop function if exists public.client_profiles_creative_channel_to_clients();
--   drop function if exists public.clients_creative_channel_from_profile();
-- ============================================================

begin;

do $first$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'clients' and column_name = 'creative_channel_id') then
    raise exception 'Apply migrations/2026-09-18-notification-creative-channel.sql first.';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'client_profiles' and column_name = 'creative_channel_id') then
    raise exception 'Apply migrations/2026-09-25-client-profile-edits.sql first.';
  end if;
end;
$first$;

-- 1. Profile to clients.
create or replace function public.client_profiles_creative_channel_to_clients()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_channel text := nullif(btrim(coalesce(new.creative_channel_id, '')), '');
begin
  -- The clients check accepts only a public channel id. Anything else is
  -- "no destination", never a refused profile write.
  if v_channel is not null and v_channel !~ '^C[A-Z0-9]{8,}$' then v_channel := null; end if;
  begin
    update public.clients c
       set creative_channel_id = v_channel
     where c.slug = new.slug and c.creative_channel_id is distinct from v_channel;
  exception when others then
    raise warning 'client_profiles_creative_channel_to_clients: copy refused (%)', sqlstate;
  end;
  return null;
end;
$fn$;

drop trigger if exists client_profiles_creative_channel_to_clients on public.client_profiles;
create trigger client_profiles_creative_channel_to_clients
  after insert or update of creative_channel_id on public.client_profiles
  for each row execute function public.client_profiles_creative_channel_to_clients();

-- 2. A clients row created after its profile.
create or replace function public.clients_creative_channel_from_profile()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_channel text;
begin
  if nullif(btrim(coalesce(new.creative_channel_id, '')), '') is not null then return new; end if;
  begin
    select nullif(btrim(coalesce(pr.creative_channel_id, '')), '') into v_channel
      from public.client_profiles pr where pr.slug = new.slug;
    if v_channel ~ '^C[A-Z0-9]{8,}$' then new.creative_channel_id := v_channel; end if;
  exception when others then
    raise warning 'clients_creative_channel_from_profile: lookup refused (%)', sqlstate;
  end;
  return new;
end;
$fn$;

drop trigger if exists clients_creative_channel_from_profile on public.clients;
create trigger clients_creative_channel_from_profile
  before insert on public.clients
  for each row execute function public.clients_creative_channel_from_profile();

-- 3. The drift view, and the one catch-up that empties it.
create or replace view public.client_creative_channel_drift_v1 as
  select c.slug, c.kind, c.active,
         (c.creative_channel_id is not null) as clients_has_channel,
         (nullif(btrim(coalesce(pr.creative_channel_id, '')), '') is not null) as profile_has_channel
    from public.clients c
    join public.client_profiles pr on pr.slug = c.slug
   where c.creative_channel_id is distinct from
         (case when nullif(btrim(coalesce(pr.creative_channel_id, '')), '') ~ '^C[A-Z0-9]{8,}$'
               then btrim(pr.creative_channel_id) end);

do $catchup$
declare v_filled integer;
begin
  with fixed as (
    update public.clients c
       set creative_channel_id = case when nullif(btrim(coalesce(pr.creative_channel_id, '')), '') ~ '^C[A-Z0-9]{8,}$'
                                      then btrim(pr.creative_channel_id) end
      from public.client_profiles pr
     where pr.slug = c.slug
       and c.slug in (select d.slug from public.client_creative_channel_drift_v1 d)
    returning 1)
  select count(*) into v_filled from fixed;
  raise notice 'clients rows whose creative channel was set from the profile: %', v_filled;
  if exists (select 1 from public.client_creative_channel_drift_v1) then
    raise exception 'creative channel copies still differ after the catch-up';
  end if;
end;
$catchup$;

-- 4. Access: nobody but the owner.
revoke all on function public.client_profiles_creative_channel_to_clients() from public, anon, authenticated, service_role;
revoke all on function public.clients_creative_channel_from_profile() from public, anon, authenticated, service_role;
revoke all on table public.client_creative_channel_drift_v1 from public, anon, authenticated, service_role;

commit;

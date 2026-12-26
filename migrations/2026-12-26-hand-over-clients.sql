-- Hand over all of an account manager's clients at once, now or from a chosen day (owner's pick, 25 Dec 2026).
-- ef-auto-deploy: functions-cope-without-this
-- (client-profile-write checks for the table; without it the page keeps the one client at a time picker.)
--
--   smm_planned_moves          one row per client whose move waits for its day, and what became of it
--   smm_hand_over()            moves several clients at once, or plans them: all of them or none
--   smm_apply_planned_moves()  makes the moves whose day has come (timer, every hour, on Costa Rica's date)
--
-- Every move itself is made by smm_assign_client, so the one manager rule, the history and the switch stay in one place.
-- ACCESS: RLS on, no policies; everything revoked from all four roles, then service_role alone gets SELECT on the table
-- and EXECUTE on the two functions the server calls; the functions run as their owner. Idempotent: safe to run twice.
begin;

create table if not exists public.smm_planned_moves (
  id                bigint generated always as identity primary key,
  client_slug       text not null check (client_slug ~ '^[a-z0-9&]+$'),
  from_manager_slug text not null,
  to_manager_slug   text not null,
  start_date        date not null,
  status            text not null default 'waiting' check (status in ('waiting', 'done', 'skipped', 'cancelled')),
  note              text not null default '',
  planned_by        text not null,
  created_at        timestamptz not null default now(),
  settled_at        timestamptz
);
create unique index if not exists smm_planned_moves_one_waiting on public.smm_planned_moves (client_slug) where status = 'waiting';
alter table public.smm_planned_moves enable row level security;
revoke all on table public.smm_planned_moves from public, anon, authenticated, service_role;
grant select on table public.smm_planned_moves to service_role;

-- Who runs a client now ('' = nobody), as smm_assign_client reads it.
create or replace function public.smm_manager_of(p_client_slug text)
returns text language sql stable security definer set search_path = public, pg_temp as $fn$
  select coalesce((
    select m.slug from public.client_profiles p
      join public.social_media_managers m
        on exists (select 1 from jsonb_array_elements_text(m.source_clients) c where lower(btrim(c)) = lower(btrim(p.display_name)))
     where p.slug = p_client_slug order by m.slug limit 1), '');
$fn$;

-- p_moves: [{"slug": client, "manager_slug": new manager}, ...]. p_start null, today or past = now.
create or replace function public.smm_hand_over(p_from text, p_moves jsonb, p_start date, p_actor text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  today  date := (now() at time zone 'America/Costa_Rica')::date;
  later  boolean := p_start is not null and p_start > today;
  mv     record;
  target text;
  cname  text;
  n      integer := 0;
begin
  if public.roster_authority() is distinct from 'syncview' then raise exception 'roster_authority_not_syncview'; end if;
  if btrim(coalesce(p_actor, '')) = '' then raise exception 'smm_assign_actor_required'; end if;
  if jsonb_typeof(p_moves) is distinct from 'array' or jsonb_array_length(p_moves) not between 1 and 100 then raise exception 'hand_over_bad_moves'; end if;
  if later and p_start > today + 366 then raise exception 'hand_over_bad_date'; end if;
  if (select count(distinct x ->> 'slug') from jsonb_array_elements(p_moves) x) <> jsonb_array_length(p_moves) then raise exception 'hand_over_bad_moves'; end if;
  -- Same order for every caller, so two hand overs at once queue instead of blocking each other.
  for mv in select x ->> 'slug' as slug, x ->> 'manager_slug' as manager_slug from jsonb_array_elements(p_moves) x order by 1 loop
    perform pg_advisory_xact_lock(hashtextextended('smm_assign:' || mv.slug, 0));
    select p.display_name into cname from public.client_profiles p where p.slug = mv.slug and p.archived_at is null;
    if cname is null then raise exception 'client_profile_missing'; end if;
    if public.smm_manager_of(mv.slug) is distinct from p_from then raise exception 'manager_changed'; end if;
    select m.name into target from public.social_media_managers m where m.slug = mv.manager_slug and m.active;
    if target is null or mv.manager_slug = p_from then raise exception 'bad_manager'; end if;
    update public.smm_planned_moves set status = 'cancelled', note = 'replaced', settled_at = now()
     where client_slug = mv.slug and status = 'waiting';
    if later then
      insert into public.smm_planned_moves (client_slug, from_manager_slug, to_manager_slug, start_date, planned_by)
        values (mv.slug, p_from, mv.manager_slug, p_start, btrim(p_actor));
    else
      perform public.smm_assign_client(mv.slug, cname, mv.manager_slug, target, '', btrim(p_actor), 'admin', gen_random_uuid()::text);
    end if;
    n := n + 1;
  end loop;
  return jsonb_build_object('count', n, 'planned', later, 'start_date', case when later then p_start end);
end
$fn$;

create or replace function public.smm_cancel_planned_moves(p_slugs text[], p_actor text)
returns integer language plpgsql security definer set search_path = public, pg_temp as $fn$
declare n integer;
begin
  update public.smm_planned_moves set status = 'cancelled', note = 'by ' || btrim(coalesce(p_actor, '')), settled_at = now()
   where client_slug = any (p_slugs) and status = 'waiting';
  get diagnostics n = row_count;
  return n;
end
$fn$;

-- One client that cannot move never stops the others: a changed or archived client, or a new manager who has left
-- meanwhile, is marked skipped with the reason (the Clients tab shows it); any other fault waits for the next hour.
create or replace function public.smm_apply_planned_moves()
returns integer language plpgsql security definer set search_path = public, pg_temp as $fn$
declare
  mv     record;
  target text;
  cname  text;
  why    text;
  n      integer := 0;
begin
  for mv in select * from public.smm_planned_moves
             where status = 'waiting' and start_date <= (now() at time zone 'America/Costa_Rica')::date
             order by client_slug for update skip locked loop
    begin
      perform pg_advisory_xact_lock(hashtextextended('smm_assign:' || mv.client_slug, 0));
      select p.display_name into cname from public.client_profiles p where p.slug = mv.client_slug and p.archived_at is null;
      select m.name into target from public.social_media_managers m where m.slug = mv.to_manager_slug and m.active;
      why := case when cname is null then 'client_archived'
                  when public.smm_manager_of(mv.client_slug) is distinct from mv.from_manager_slug then 'manager_changed'
                  when target is null then 'new_manager_left' end;
      if why is null then
        perform public.smm_assign_client(mv.client_slug, cname, mv.to_manager_slug, target, '', mv.planned_by, 'admin', 'planned-' || mv.id);
        n := n + 1;
      end if;
      update public.smm_planned_moves set status = case when why is null then 'done' else 'skipped' end, note = coalesce(why, ''), settled_at = now() where id = mv.id;
    exception when others then
      update public.smm_planned_moves set note = left('will try again: ' || sqlerrm, 200) where id = mv.id;
    end;
  end loop;
  return n;
end
$fn$;

revoke all on function public.smm_manager_of(text) from public, anon, authenticated, service_role;
revoke all on function public.smm_hand_over(text, jsonb, date, text) from public, anon, authenticated, service_role;
revoke all on function public.smm_cancel_planned_moves(text[], text) from public, anon, authenticated, service_role;
revoke all on function public.smm_apply_planned_moves() from public, anon, authenticated, service_role;
grant execute on function public.smm_hand_over(text, jsonb, date, text) to service_role;
grant execute on function public.smm_cancel_planned_moves(text[], text) to service_role;
-- smm_apply_planned_moves: database owner only (the timer).

do $timer$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'smm-planned-moves-hourly';
    perform cron.schedule('smm-planned-moves-hourly', '4 * * * *', 'select public.smm_apply_planned_moves()');
  end if;
end
$timer$;

commit;

-- VERIFY: select jobname, schedule, active from cron.job where jobname = 'smm-planned-moves-hourly';   -- one row, active
--         select count(*) from public.smm_planned_moves;                                                -- 0

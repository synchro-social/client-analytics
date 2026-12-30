-- ef-auto-deploy: functions-cope-without-this
-- DID A POST REALLY GO LIVE? (the owner, 30 Dec 2026; docs/ops/repairs/2026-12-31-posts-really-live.md). The record and the timer
-- of the Edge Function robot-posts-live. Until the function is deployed and the switch is on, nothing happens.
--   post_live_reads   one row per day, client and network: was the public page read, and how many paid reads it took
--   post_live_checks  one row per card and network: found (with the live link and its numbers), gone, not_found or unsure
--   post_live_claim   hands out the next accounts. It holds the switch AND the limit: at most 80 paid reads a day, counted
--                     before each read, whatever the switch says. 80 a day is about $4.70 a month; a normal day is 53.
-- Nothing here is readable from a browser. Switch on:  update public.syncview_runtime_flags set value = '{"on": true}', updated_at = now() where key = 'posts_live_check';
-- Rollback: 20261231000000_posts_live.ROLLBACK.sql
begin;

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.post_live_reads (
  day         date not null,
  client_slug text not null,
  network     text not null check (network in ('instagram', 'tiktok')),
  state       text not null default 'pending' check (state in ('pending', 'running', 'ok', 'failed')),
  attempts    integer not null default 0 check (attempts between 0 and 2),
  lease_until timestamptz,
  error_class text,
  second_look text,
  posts       integer,
  cards       integer,
  updated_at  timestamptz not null default now(),
  primary key (day, client_slug, network)
);

create table if not exists public.post_live_checks (
  card_id        text not null,
  network        text not null check (network in ('instagram', 'tiktok')),
  client_slug    text not null,
  card_day       date not null,
  state          text not null check (state in ('found', 'gone', 'not_found', 'unsure')),
  reason         text,
  url            text check (url is null or url ~ '^https://'),
  posted_at      timestamptz,
  score          numeric,
  -- The numbers the page gave at the last look (null: it did not say).
  views          bigint,
  likes          bigint,
  comments       bigint,
  misses         integer not null default 0,
  first_found_at timestamptz,
  checked_at     timestamptz not null default now(),
  primary key (card_id, network)
);
create index if not exists post_live_checks_client on public.post_live_checks (client_slug, network);

alter table public.post_live_reads enable row level security;
alter table public.post_live_checks enable row level security;
revoke all on table public.post_live_reads, public.post_live_checks from public, anon, authenticated, service_role;
grant select, update on table public.post_live_reads to service_role;
grant select, insert, update on table public.post_live_checks to service_role;
-- The December links are matched from the posts the Monday numbers already stored (the function only reads them).
grant select on table public.analytics_weekly_top_posts to service_role;

insert into public.syncview_runtime_flags (key, value) values ('posts_live_check', '{"on": false}'::jsonb) on conflict (key) do nothing;

create or replace function public.post_live_claim(p_limit integer) returns setof public.post_live_reads
language plpgsql security definer set search_path = '' as $$
declare
  v_day  date := (now() at time zone 'utc')::date;
  v_left integer;
begin
  if not exists (select 1 from public.syncview_runtime_flags where key = 'posts_live_check' and value ->> 'on' = 'true') then return; end if;
  -- One claim at a time, so two ticks can never both take the last reads of the day.
  perform pg_advisory_xact_lock(hashtext('post_live_claim'));
  if not exists (select 1 from public.post_live_reads where day = v_day) then
    delete from public.post_live_reads where day < v_day - 90;
    -- A found post is kept for good: its card's icons open it.
    delete from public.post_live_checks where card_day < v_day - 180 and state <> 'found';
    insert into public.post_live_reads (day, client_slug, network)
      select v_day, c.slug, n.network
        from public.clients c
        join public.client_profiles p on p.slug = c.slug and p.archived_at is null
        cross join lateral (values ('instagram', p.instagram_handle), ('tiktok', p.tiktok_handle)) n(network, handle)
       where c.kind = 'client' and c.active and upper(btrim(coalesce(n.handle, ''))) not in ('', 'N/A')
      on conflict do nothing;
  end if;
  select 80 - coalesce(sum(attempts), 0) into v_left from public.post_live_reads where day = v_day;
  if v_left <= 0 then return; end if;
  return query
    with next as (
      select r.day, r.client_slug, r.network from public.post_live_reads r
       where r.day = v_day and r.attempts < 2
         and (r.state = 'pending'
              or (r.state = 'running' and r.lease_until < now())
              -- A second look only when the first failure can pass by itself, and only after ten minutes.
              or (r.state = 'failed' and r.error_class in ('rate_limited', 'timeout', 'provider_error', 'network_error') and r.updated_at < now() - interval '10 minutes'))
       order by r.attempts, r.client_slug, r.network
       limit least(greatest(coalesce(p_limit, 1), 1), 4, v_left)
    )
    update public.post_live_reads r
       set state = 'running', attempts = r.attempts + 1, lease_until = now() + interval '6 minutes', updated_at = now()
      from next where r.day = next.day and r.client_slug = next.client_slug and r.network = next.network
    returning r.*;
end
$$;
revoke all on function public.post_live_claim(integer) from public, anon, authenticated, service_role;
grant execute on function public.post_live_claim(integer) to service_role;

do $unschedule$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'robot-posts-live';
end
$unschedule$;

select cron.schedule('robot-posts-live', '*/2 14-15 * * *', $job$
  select net.http_post(
    url := 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/robot-posts-live',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-monitoring-watchdog-key', (select decrypted_secret from vault.decrypted_secrets where name = 'monitoring_watchdog_key' limit 1)),
    body := '{"action":"run"}'::jsonb,
    timeout_milliseconds := 145000)
  where exists (select 1 from public.syncview_runtime_flags where key = 'posts_live_check' and value ->> 'on' = 'true')
$job$);

commit;

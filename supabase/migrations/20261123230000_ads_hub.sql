-- Ads Hub: private tables behind the admin-only Ads Hub page.
--
-- Raw ad numbers only (one row per day per ad); ratios such as CTR, CPC and cost per
-- result are worked out when the page reads, never stored, so they cannot drift from
-- the counts. Reach cannot be added across days, so unique weekly reach has its own table.
--
-- Written by the ads-hub-refresh Edge Function (cron, every 3 hours) or, until the Meta
-- token exists, by a thread loading the same rows with the Meta Ads connector. Read only
-- by the admin-gated ads-hub-read Edge Function. No anon or authenticated access, no
-- runtime flag, no existing table changed.
--
-- ads-hub-read and ads-hub-refresh answer 500 until this file is applied, so apply it
-- first. Applied when:
--   select to_regclass('public.ads_hub_daily') is not null;

begin;

create table if not exists public.ads_hub_daily (
  date date not null,
  ad_id text not null,
  campaign_id text not null,
  adset_id text not null,
  spend numeric(12,2) not null default 0 check (spend >= 0),
  impressions bigint not null default 0 check (impressions >= 0),
  reach bigint not null default 0 check (reach >= 0),
  link_clicks bigint not null default 0 check (link_clicks >= 0),
  results bigint not null default 0 check (results >= 0),
  landing_page_views bigint not null default 0 check (landing_page_views >= 0),
  video_plays bigint not null default 0 check (video_plays >= 0),
  thruplays bigint not null default 0 check (thruplays >= 0),
  updated_at timestamptz not null default now(),
  primary key (date, ad_id)
);
comment on table public.ads_hub_daily is
  'Ads Hub: one row per day per ad, raw counts only. Reach per day is that ad''s own reach and must never be summed across days.';

create index if not exists ads_hub_daily_campaign_idx on public.ads_hub_daily (campaign_id, date);

create table if not exists public.ads_hub_entities (
  kind text not null check (kind in ('campaign', 'adset', 'ad')),
  id text not null,
  name text not null,
  campaign_id text,
  adset_id text,
  effective_status text,
  objective text,
  daily_budget numeric(12,2),
  created_time timestamptz,
  result_label text,
  frequency_7d numeric(8,2),
  thumb text check (thumb is null or length(thumb) <= 120000),
  updated_at timestamptz not null default now(),
  primary key (kind, id)
);
comment on table public.ads_hub_entities is
  'Ads Hub: campaigns, ad sets and ads with their status. thumb is a small data:image/jpeg;base64 copy because Meta picture links expire.';

create table if not exists public.ads_hub_weekly_reach (
  week_start date not null,
  level text not null check (level in ('account', 'campaign')),
  entity_id text not null,
  reach bigint not null default 0 check (reach >= 0),
  spend numeric(12,2) not null default 0 check (spend >= 0),
  updated_at timestamptz not null default now(),
  primary key (week_start, level, entity_id)
);
comment on table public.ads_hub_weekly_reach is
  'Ads Hub: unique people reached per Monday to Sunday week, for the account and for each campaign. Spend is Meta''s own weekly figure, kept to check the daily rows add up.';

create table if not exists public.ads_hub_refresh_log (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean,
  source text not null default 'unknown',
  rows_written integer not null default 0,
  error text
);
comment on table public.ads_hub_refresh_log is
  'Ads Hub: one row per refresh run. The newest ok row drives the Read stamp on the page.';

alter table public.ads_hub_daily enable row level security;
alter table public.ads_hub_entities enable row level security;
alter table public.ads_hub_weekly_reach enable row level security;
alter table public.ads_hub_refresh_log enable row level security;

-- Supabase hands every role full rights on a new object, so name all four roles.
revoke all on table public.ads_hub_daily from public, anon, authenticated, service_role;
revoke all on table public.ads_hub_entities from public, anon, authenticated, service_role;
revoke all on table public.ads_hub_weekly_reach from public, anon, authenticated, service_role;
revoke all on table public.ads_hub_refresh_log from public, anon, authenticated, service_role;
revoke all on sequence public.ads_hub_refresh_log_id_seq from public, anon, authenticated, service_role;

grant select, insert, update on table public.ads_hub_daily to service_role;
grant select, insert, update on table public.ads_hub_entities to service_role;
grant select, insert, update on table public.ads_hub_weekly_reach to service_role;
grant select, insert, update on table public.ads_hub_refresh_log to service_role;
grant usage, select on sequence public.ads_hub_refresh_log_id_seq to service_role;

commit;

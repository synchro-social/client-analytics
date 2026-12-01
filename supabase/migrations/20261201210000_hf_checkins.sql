-- ef-auto-deploy: functions-cope-without-this
-- ef-auto-deploy-applied-when: select to_regclass('public.hf_checkins') is not null
-- Daily check-ins for account managers (supabase/functions/higgsfield-mcp, studio_action
-- actions checkin_install, checkin, checkin_decline, checkin_report).
--
-- One row per person who has the check-ins: first name (lowercase key), the SOP version they
-- installed, when, and the last time a routine checked in with the connector. status is
-- active, or not_needed when the person said they are not an account manager.
-- The connector answers as if nobody is listed (and says nothing extra) while this table is
-- missing, so the function can deploy before this is applied.
-- Service role only: row level security on, no policies. Every role is named in the revoke.
-- Additive and idempotent.

create table if not exists public.hf_checkins (
  name_key text primary key check (name_key ~ '^[^\s]{1,40}$' and name_key = lower(name_key)),
  first_name text not null check (length(first_name) between 1 and 40),
  sop_version text not null default '1',
  status text not null default 'active' check (status in ('active', 'not_needed')),
  installed_at timestamptz not null default now(),
  last_checkin_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.hf_checkins enable row level security;

revoke all on table public.hf_checkins from public, anon, authenticated, service_role;
grant select, insert, update on table public.hf_checkins to service_role;

comment on table public.hf_checkins is
  'Account managers with the daily check-in routines (first name, SOP version, installed, last check-in). Read and written only by higgsfield-mcp (service role).';

-- Rollback: drop table if exists public.hf_checkins;

-- ef-auto-deploy-applied-when: select to_regclass('public.crm_hub_facts') is not null
--
-- The client and lead pages at /crm (docs/features/CRM_HUB.md): the part of the
-- story no live table holds. One row per fact:
--
--   kind 'client'  key = a client's own key. When they started and left, how sure
--                  we are, their package and older follower numbers.
--   kind 'lead'    key = crm_people.id. The day a lead really came in, where it is
--                  older than its row, or { "hide": true } for a test entry.
--   kind 'payment' key = 'stripe:<id>' or 'commas:<id>'. The day, the amount, what was refunded and
--                  the client. crm-leads adds the new ones itself (_shared/crm-payments-core.mjs).
--   kind 'meta'    key = 'hub'. Where each record starts and ends, when payments were last read, and
--                  the order the account managers' colours are given out in.
--
-- The rows hold names and money, so they are never in this repository. crm-leads (action `hub`) alone reads and writes it: no browser access.
--
-- Rollback: 20261225180000_crm_hub_facts.ROLLBACK.sql
begin;

create table if not exists public.crm_hub_facts (
  kind text not null check (kind in ('client', 'lead', 'payment', 'meta')),
  key text not null check (length(key) between 1 and 160),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (kind, key)
);
alter table public.crm_hub_facts enable row level security;
revoke all on public.crm_hub_facts from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.crm_hub_facts to service_role;

commit;

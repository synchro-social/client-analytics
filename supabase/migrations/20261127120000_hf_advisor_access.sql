-- ef-auto-deploy: functions-cope-without-this
-- The Advisor topic of the team connector (client_brain topic "advisor") is
-- readable only on personal links whose row has advisor_access = true. The
-- shared Team link never qualifies, whatever this column says. Default false,
-- so nobody has it until a row is set by hand. The function treats a missing
-- column or a failed read as "no access".
-- Additive and idempotent.

alter table public.hf_team_members
  add column if not exists advisor_access boolean not null default false;

-- Rollback: alter table public.hf_team_members drop column if exists advisor_access;

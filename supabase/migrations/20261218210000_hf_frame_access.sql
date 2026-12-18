-- ef-auto-deploy: functions-cope-without-this
-- The Frame.io studio actions of the team connector (frame_plan, frame_upload, frame_version, frame_finish,
-- frame_comment) are open to the filming plan user list, and now also to a named editor whose hf_team_members
-- row has frame_access = true: on their own personal link, or on the shared Team link when they give their
-- first name. The Team row itself never qualifies, and the Team link with no name stays refused. Default
-- false, so nobody has it until a row is set by hand. The function treats a missing column or a failed read
-- as "no access".
-- Additive and idempotent.

alter table public.hf_team_members
  add column if not exists frame_access boolean not null default false;

-- Rollback: alter table public.hf_team_members drop column if exists frame_access;

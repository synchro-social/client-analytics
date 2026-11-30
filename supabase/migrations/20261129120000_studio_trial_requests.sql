-- ef-auto-deploy: functions-cope-without-this
-- ef-auto-deploy-applied-when: select to_regclass('public.studio_trial_requests') is not null
-- Step 2 of automatic trial reels: a REQUEST QUEUE. A teammate's Claude (SyncMate, studio_action
-- "request_trials") stores a request; a later runner (step 3) picks queued rows up. The connector answers
-- "not set up yet" while this table is missing, so the function can deploy before this is applied.
-- Service role only: row level security on, no policies, so the browser keys read and write nothing.
-- Additive and idempotent.

create table if not exists public.studio_trial_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  requested_by text,
  client text not null,
  video_link text not null,
  note text,
  versions int not null default 3 check (versions between 2 and 6),
  status text not null default 'queued' check (status in ('queued','working','done','failed','cancelled')),
  result_link text,
  error text,
  updated_at timestamptz not null default now()
);

alter table public.studio_trial_requests enable row level security;

revoke all on public.studio_trial_requests from anon, authenticated;

create index if not exists studio_trial_requests_status_created_idx
  on public.studio_trial_requests (status, created_at desc);

-- Rollback: drop table if exists public.studio_trial_requests;

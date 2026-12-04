-- ef-auto-deploy: functions-cope-without-this
-- ef-auto-deploy-applied-when: select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'studio_trial_requests' and column_name = 'post_id')
-- The Make trial reels button (trial-request function) saves the card's id on its request, so the trial reels bot
-- can attach the versions it makes to that card (it could not find the card from the video link alone, test of
-- 4 Dec 2026). Nullable: requests from SyncMate's request_trials carry none. trial-request writes without it while
-- this column is missing. Additive and idempotent.

alter table public.studio_trial_requests add column if not exists post_id text;

create index if not exists studio_trial_requests_post_id_idx
  on public.studio_trial_requests (post_id) where post_id is not null;

-- Rollback: drop index if exists public.studio_trial_requests_post_id_idx;
--           alter table public.studio_trial_requests drop column if exists post_id;

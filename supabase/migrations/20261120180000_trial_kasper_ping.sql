-- ef-auto-deploy: functions-cope-without-this
--
-- The urgent ping to Kasper on a trial version card (session Fix-trialping, 2026-11-20; OPEN_REPAIRS 738).
--
-- A normal card keeps the ping's marker in its own columns (kasper_urgent_*), and both card writers drop it unless the
-- card's status is Kasper Approval. A v2 trial card's status is only a placement value written from its versions, so
-- its marker is kept here instead: one nullable column on the card's trial row, written only by the trial-reels Edge
-- Function (action kasper_ping) as {"at": <time>, "by": <page label>, "keys": ["<letter>.<part>.<rev>", ...]}.
--
-- The function copes without the column: its reads answer "no ping yet", and a ping's marker is refused
-- (ping_mark_unavailable) while the Slack message still goes out, which the page says. Nothing else reads the column.
--
-- Access: unchanged. trial_reel_cards stays service_role SELECT, INSERT, UPDATE with no browser role
-- (20261027090000_trial_reels.sql); a new column takes the table's grants.
--
-- Rollback: alter table public.trial_reel_cards drop column if exists kasper_ping;
begin;

alter table public.trial_reel_cards
  add column if not exists kasper_ping jsonb check (kasper_ping is null or jsonb_typeof(kasper_ping) = 'object');

comment on column public.trial_reel_cards.kasper_ping is
  'The urgent ping to Kasper on a trial version card: when, by which page, and which parts waited on him. Written only by the trial-reels Edge Function.';

commit;

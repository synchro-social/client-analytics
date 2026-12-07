-- Trial only marker (Sidney, 7 Dec 2026): a trial card can be marked "trial only", tested as trial reels and never posted
-- to the feed. A marker for the team and the client; it moves no status. trial-reels reads it as false while the column is
-- missing, so the function can deploy before this runs; only the new feed_set action needs it.
alter table public.trial_reel_cards add column if not exists trial_only boolean not null default false;

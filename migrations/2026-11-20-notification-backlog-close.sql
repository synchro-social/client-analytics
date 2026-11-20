-- ef-auto-deploy-applied-when: select not exists (select 1 from public.production_notification_intents where state = 'blocked' and created_at < '2026-11-20 16:35:00+00') and position('skipped' in pg_get_constraintdef((select oid from pg_constraint where conrelid = 'public.production_notification_intents'::regclass and conname = 'production_notification_intent_destination_check'))) > 0
-- ============================================================
-- 2026-11-20 -- The held team updates are closed, not posted
-- (OPEN_REPAIRS 736, session Slackheld; the supervisor's decision, 20 Nov 2026).
--
-- SOURCE-ONLY until the supervisor applies it in the SQL editor, after
-- migrations/2026-11-20-creative-channel-notification-copy.sql (applied
-- 20 Nov) and supabase/migrations/20261116200000_notify_skipped_outcome.sql
-- (applied 20 Nov). No Edge Function changes with it or needs it.
--
-- WHY. 280 notification intents sat in state `blocked` (OPEN_REPAIRS 735):
-- status updates and comments, two days to nine weeks old, for clients whose
-- creative channel never reached the sender, plus 16 withdrawn by the
-- 2026-09-18 migration and 2 Slack refused in September. Posting them now
-- would bury the channels under stale pings. They are finished business, and
-- while they stay `blocked` the health summary counts them and hides a new
-- block behind an old number.
--
-- WHAT THIS FILE DOES.
--   1. The destination check lets a row with no destination be `skipped` as
--      well as `blocked`. Before, `blocked` was the only state such a row
--      could hold, so it could never be closed. Every other state still needs
--      a real channel id, exactly as before.
--   2. Every intent that is `blocked` and was created before the fixed cutoff
--      2026-11-20 16:35:00 UTC becomes `skipped` with failure code
--      `backlog_closed_not_sent`. Its destination, message, kind and dates are
--      not touched (the intent guard forbids it). The counts are printed, by
--      the failure code each row carried before, because that code is
--      replaced.
-- Nothing is posted: nothing claims a skipped intent (the claim takes only
-- pending and retryable) and release_blocked_destination refuses one. An
-- intent blocked after the cutoff is left alone, so a new block is still seen.
--
-- The block at the top refuses to run before the cutoff has passed, and
-- unless the check is the 2026-09-09 one or this file's.
--
-- How to tell it is applied: the applied-when line above answers true, and
-- production_notification_health_summary() reports as `blocked` only intents
-- created after the cutoff.
--
-- Idempotent: a second run closes 0. Rollback of the rows is not offered on
-- purpose (re-opening them would only put stale updates back in front of an
-- operator); they are found by their failure code. The check can go back only
-- while no skipped row is without a destination:
--   alter table public.production_notification_intents
--     drop constraint production_notification_intent_destination_check,
--     add constraint production_notification_intent_destination_check check (
--       (destination_channel_id is null and state = 'blocked')
--       or coalesce(destination_channel_id ~ '^[CG][A-Z0-9]{8,}$', false));
-- ============================================================

begin;

do $first$
declare v_check text;
begin
  select pg_get_constraintdef(c.oid) into v_check from pg_constraint c
   where c.conrelid = 'public.production_notification_intents'::regclass
     and c.conname = 'production_notification_intent_destination_check';
  if v_check is null then
    raise exception 'Apply migrations/2026-09-09-native-notification-outbox.sql first.';
  end if;
  if not exists (select 1 from pg_constraint c
                  where c.conrelid = 'public.production_notification_intents'::regclass
                    and c.conname = 'production_notification_intents_state_check'
                    and pg_get_constraintdef(c.oid) like '%skipped%') then
    raise exception 'Apply supabase/migrations/20261116200000_notify_skipped_outcome.sql first.';
  end if;
  if regexp_replace(v_check, '\s+', '', 'g') not in (
       regexp_replace($a$CHECK ((((destination_channel_id IS NULL) AND (state = 'blocked'::text)) OR COALESCE((destination_channel_id ~ '^[CG][A-Z0-9]{8,}$'::text), false)))$a$, '\s+', '', 'g'),
       regexp_replace($b$CHECK ((((destination_channel_id IS NULL) AND (state = ANY (ARRAY['blocked'::text, 'skipped'::text]))) OR COALESCE((destination_channel_id ~ '^[CG][A-Z0-9]{8,}$'::text), false)))$b$, '\s+', '', 'g')) then
    raise exception 'production_notification_intent_destination_check is not the 2026-09-09 check; read it before changing it.';
  end if;
  if now() < timestamptz '2026-11-20 16:35:00+00' then
    raise exception 'The cutoff 2026-11-20 16:35:00 UTC has not passed yet.';
  end if;
end;
$first$;

-- 1. A row with no destination may be blocked or skipped. Nothing else.
alter table public.production_notification_intents
  drop constraint production_notification_intent_destination_check,
  add constraint production_notification_intent_destination_check check (
    (destination_channel_id is null and state in ('blocked', 'skipped'))
    or coalesce(destination_channel_id ~ '^[CG][A-Z0-9]{8,}$', false));

-- 2. Close the backlog. Not posted.
do $close$
declare v_total integer; v_none integer; v_withdrawn integer; v_rejected integer; v_other integer;
begin
  perform set_config('app.production_notification_write', '1', true);
  with before as (
    select i.id, i.last_failure_code as was
      from public.production_notification_intents i
     where i.state = 'blocked' and i.created_at < timestamptz '2026-11-20 16:35:00+00'
       for update
  ), closed as (
    update public.production_notification_intents i
       set state = 'skipped', last_failure_code = 'backlog_closed_not_sent', updated_at = now()
      from before b
     where i.id = b.id
    returning b.was)
  select count(*),
         count(*) filter (where was is null),
         count(*) filter (where was = 'destination_withdrawn_creative_channel_migration'),
         count(*) filter (where was = 'slack_api_rejected'),
         count(*) filter (where was is not null and was not in ('destination_withdrawn_creative_channel_migration', 'slack_api_rejected'))
    into v_total, v_none, v_withdrawn, v_rejected, v_other
    from closed;
  raise notice 'held intents closed as skipped (backlog_closed_not_sent), nothing posted: % (no failure code: %, withdrawn 2026-09-18: %, refused by Slack: %, other: %)',
    v_total, v_none, v_withdrawn, v_rejected, v_other;
  if exists (select 1 from public.production_notification_intents
              where state = 'blocked' and created_at < timestamptz '2026-11-20 16:35:00+00') then
    raise exception 'a blocked intent from before the cutoff survived the close';
  end if;
  if exists (select 1 from public.production_notification_intents
              where last_failure_code = 'backlog_closed_not_sent'
                and (state <> 'skipped' or provider_message_id is not null or sent_at is not null)) then
    raise exception 'a closed intent is not in state skipped, or carries a provider receipt';
  end if;
end;
$close$;

commit;

-- ef-auto-deploy-applied-when: select position('''skipped''' in pg_get_functiondef('public.production_notification_record_delivery(uuid,integer,text,text,text)'::regprocedure)) > 0 and position('''skipped''' in pg_get_functiondef('public.production_notification_health_summary()'::regprocedure)) > 0
--
-- Trial version card, Q-Z (plan docs/plans/2026-11-trial-version-card/plan.md, step 4; round 17 M3). Session
-- Trialbuild2, 2026-11-16. HELD: the supervisor applies it, BEFORE the notify change that uses it is deployed by hand
-- (notify is deployed manually; the GitLab lane refuses it). Applied without that notify change, nothing changes.
--
-- notify records a status intent raised by trial-reels' placement push as `skipped` when, at delivery time, the pushed
-- status is no longer the work item's current status or its receipt is no longer the newest (a stale or superseded
-- push sends no Slack card). Today's record_delivery accepts only sent, retryable, unknown and blocked, and `blocked`
-- would turn the notification health check red. So this adds a fourth terminal state, `skipped`:
--   * production_notification_intents.state and production_notification_delivery_receipts.outcome accept 'skipped';
--   * production_notification_record_delivery accepts p_outcome 'skipped' (like every non-sent outcome it needs a
--     failure code and no provider receipt; the shape constraint already says so);
--   * production_notification_health_summary counts it nowhere: not stale, not blocked, and not open.
-- Nothing claims a skipped intent again (the claim takes only pending and retryable).
--
-- The block at the top refuses to run unless the live bodies are the 2026-09-09 ones this file replaces (or this file
-- was applied already), so a newer body is never overwritten. create or replace keeps both functions' grants; the
-- block at the end reads them back.
--
-- How to tell it is applied: the applied-when line above answers true.
--
-- Rollback (only while no intent is in state skipped):
--   re-run production_notification_record_delivery and production_notification_health_summary from
--   migrations/2026-09-09-native-notification-outbox.sql, then put back the two checks without 'skipped':
--   alter table public.production_notification_intents drop constraint production_notification_intents_state_check,
--     add constraint production_notification_intents_state_check check (state in ('pending','sending','sent','retryable','unknown','blocked'));
--   alter table public.production_notification_delivery_receipts drop constraint production_notification_delivery_receipts_outcome_check,
--     add constraint production_notification_delivery_receipts_outcome_check check (outcome in ('sent','retryable','unknown','blocked'));
begin;

do $first$
declare rec text; health text;
begin
  if to_regprocedure('public.production_notification_record_delivery(uuid,integer,text,text,text)') is null
     or to_regprocedure('public.production_notification_health_summary()') is null then
    raise exception 'Apply migrations/2026-09-09-native-notification-outbox.sql first.';
  end if;
  rec := pg_get_functiondef('public.production_notification_record_delivery(uuid,integer,text,text,text)'::regprocedure);
  health := pg_get_functiondef('public.production_notification_health_summary()'::regprocedure);
  if position('''skipped''' in rec) = 0 and position('''sent'', ''retryable'', ''unknown'', ''blocked''' in rec) = 0 then
    raise exception 'The live production_notification_record_delivery is not the 2026-09-09 body: stop and re-read it.';
  end if;
  if position('''skipped''' in health) = 0 and position('state <> ''sent''' in health) = 0 then
    raise exception 'The live production_notification_health_summary is not the 2026-09-09 body: stop and re-read it.';
  end if;
end
$first$;

alter table public.production_notification_intents drop constraint if exists production_notification_intents_state_check;
alter table public.production_notification_intents add constraint production_notification_intents_state_check
  check (state in ('pending','sending','sent','retryable','unknown','blocked','skipped'));
alter table public.production_notification_delivery_receipts drop constraint if exists production_notification_delivery_receipts_outcome_check;
alter table public.production_notification_delivery_receipts add constraint production_notification_delivery_receipts_outcome_check
  check (outcome in ('sent','retryable','unknown','blocked','skipped'));

create or replace function public.production_notification_record_delivery(
  p_intent_id uuid, p_attempt integer, p_outcome text,
  p_provider_message_id text default null, p_failure_code text default null
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_intent public.production_notification_intents%rowtype;
  v_outcome text := lower(btrim(coalesce(p_outcome, '')));
  v_provider text := nullif(btrim(coalesce(p_provider_message_id, '')), '');
  v_failure text := nullif(btrim(coalesce(p_failure_code, '')), '');
begin
  select * into v_intent from public.production_notification_intents where id = p_intent_id for update;
  if not found or v_intent.state <> 'sending' or v_intent.attempt_count <> p_attempt then
    raise exception 'production_notification_delivery_claim_missing';
  end if;
  -- 'skipped' (trial version card, Q-Z): a stale trial-route status push, recorded and never posted.
  if v_outcome not in ('sent', 'retryable', 'unknown', 'blocked', 'skipped') then raise exception 'production_notification_delivery_outcome_invalid'; end if;
  if (v_outcome = 'sent') <> (v_provider is not null and v_provider ~ '^\d{10,}\.[0-9]{6}$') then
    raise exception 'production_notification_provider_receipt_invalid';
  end if;
  if (v_outcome <> 'sent') <> (v_failure is not null and v_failure ~ '^[a-z][a-z0-9_]{1,79}$') then
    raise exception 'production_notification_failure_code_invalid';
  end if;
  perform set_config('app.production_notification_write', '1', true);
  update public.production_notification_intents
     set state = v_outcome, provider_message_id = v_provider, last_failure_code = v_failure,
         sent_at = case when v_outcome = 'sent' then now() else null end,
         next_attempt_at = case when v_outcome = 'retryable' then now() + interval '5 minutes' else now() end,
         lease_token = null, lease_expires_at = null, updated_at = now()
   where id = p_intent_id;
  insert into public.production_notification_delivery_receipts(intent_id, attempt, outcome, intended_member_id, destination_channel_id, provider_message_id, failure_code)
  values (p_intent_id, p_attempt, v_outcome, v_intent.intended_member_id, v_intent.destination_channel_id, v_provider, v_failure);
end;
$fn$;

create or replace function public.production_notification_health_summary()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
  select jsonb_build_object(
    'pending_stale', count(*) filter (where state = 'pending' and created_at < now() - interval '15 minutes'),
    'sending_stale', count(*) filter (where state = 'sending' and (lease_expires_at is null or lease_expires_at < now())),
    'blocked', count(*) filter (where state = 'blocked'),
    'unknown', count(*) filter (where state = 'unknown'),
    'retryable_overdue', count(*) filter (where state = 'retryable' and next_attempt_at <= now()),
    -- A skipped intent is finished, like a sent one (trial version card, Q-Z).
    'total_open', count(*) filter (where state not in ('sent', 'skipped'))
  )
  from public.production_notification_intents
$fn$;

-- Read back: both functions keep EXECUTE for service_role only (create or replace keeps the existing grants).
do $assert$
declare f text; r text;
begin
  foreach f in array array['public.production_notification_record_delivery(uuid,integer,text,text,text)', 'public.production_notification_health_summary()'] loop
    foreach r in array array['anon', 'authenticated'] loop
      if has_function_privilege(r, f, 'execute') then raise exception '% may execute %', r, f; end if;
    end loop;
    if not has_function_privilege('service_role', f, 'execute') then raise exception 'service_role may not execute %', f; end if;
  end loop;
end
$assert$;

commit;

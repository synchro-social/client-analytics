-- ef-auto-deploy: functions-cope-without-this
-- ef-auto-deploy-applied-when: select to_regprocedure('public.calendar_auto_posted_trial_holds(text,text)') is not null and position('calendar_auto_posted_trial_holds' in pg_get_functiondef('public.calendar_auto_posted_due(integer)'::regprocedure)) > 0
--
-- Trial version card, step 4 (plan docs/plans/2026-11-trial-version-card/plan.md, 3.4 point 3, "the end-of-day Posted
-- robot gets a real skip, only while the trial is open"). Session Trialbuild2, 2026-11-16. HELD: the supervisor applies
-- it. It must be live before trial_versions_v2 widens past the test client (on the test client the robot is off).
--
-- calendar_auto_posted_due() (migrations/2026-10-10-calendar-auto-posted.sql) lists any card at Scheduled whose date
-- has ended in US Eastern and that has been quiet for an hour, and the calendar-auto-posted function then pushes Posted.
-- On a v2 trial card that would post the card in the middle of its trial. This adds one clause, written once in the
-- plan (review M12):
--
--   and not exists (a trial_reel_cards row for the card with rules = 'v2' and (
--         (enabled and winner_letter is null and trial_closed_at is null
--          and (any version On trial, or at least two counted versions))
--      or swap_record.state = 'pending'))
--
-- as one helper, calendar_auto_posted_trial_holds(client, post_id):
--   * the pending-marker condition does not depend on enabled (a switch-off sets enabled = false before state = done);
--   * versions are counted by trial-reels' own rules: the client matched without regard to case (trial-reels reads
--     with ilike), one row per letter (the earliest, as oneRowPerLetter keeps it: created_at, then id), letters A to G;
--     counted = not dropped and not passed by the client (client_pass_at);
--   * a v1 card (rules 'v1' or null) is never skipped: today's behaviour exactly;
--   * a trial that ended without a winner (trial_closed_at), a card with a winner, and a card down to one counted
--     version that never went on trial fall back to the ordinary Posted robot; a running trial stays skipped even if a
--     drop leaves one counted version.
--
-- calendar_auto_posted_due(integer) is replaced with the same body plus that one clause (create or replace keeps its
-- grants). The block at the top refuses to run if the live body is not the 2026-10-10 one this file was written against,
-- so a newer body is never overwritten.
--
-- Access: the helper is security invoker with a fixed search_path; EXECUTE revoked from public, anon, authenticated and
-- service_role, then granted to service_role only (due() runs as the service role, from the cron tick and the
-- function). The block at the end reads back all four roles on both functions and stops if anything is off.
--
-- How to tell it is applied: the applied-when line above answers true.
--
-- Rollback (restores today's robot exactly; nothing else depends on the helper):
--   re-run the calendar_auto_posted_due definition from migrations/2026-10-10-calendar-auto-posted.sql, then
--   drop function if exists public.calendar_auto_posted_trial_holds(text, text);
begin;

do $first$
declare body text;
begin
  if to_regclass('public.trial_reel_cards') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public'
                    and table_name = 'trial_reel_cards' and column_name = 'rules')
     or not exists (select 1 from information_schema.columns where table_schema = 'public'
                    and table_name = 'studio_trial_versions' and column_name = 'client_pass_at') then
    raise exception 'Apply supabase/migrations/20261109170000_trial_version_card_v2.sql (and the trial chain before it) first.';
  end if;
  if to_regprocedure('public.calendar_auto_posted_due(integer)') is null then
    raise exception 'calendar_auto_posted_due(integer) is missing: apply migrations/2026-10-10-calendar-auto-posted.sql first.';
  end if;
  body := pg_get_functiondef('public.calendar_auto_posted_due(integer)'::regprocedure);
  if position('calendar_auto_posted_trial_holds' in body) = 0
     and (position('calendar_auto_posted_parts_ok(p.video_status, p.graphic_status, p.caption_status)' in body) = 0
          or position('a.source = ''auto-posted''' in body) = 0
          or position('order by p.scheduled_date, p.client, p.id' in body) = 0) then
    raise exception 'The live calendar_auto_posted_due body is not the 2026-10-10 one this file replaces: stop and re-read it.';
  end if;
end
$first$;

create or replace function public.calendar_auto_posted_trial_holds(p_client text, p_post_id text)
returns boolean language sql stable security invoker set search_path = public, pg_catalog as $$
  with kept as (
    select distinct on (v.letter) v.letter, v.status, v.client_pass_at
      from public.studio_trial_versions v
     where lower(v.client) = lower(p_client) and v.post_id = p_post_id and v.letter ~ '^[A-G]$'
     order by v.letter, v.created_at asc nulls last, v.id::text asc
  )
  select exists (
    select 1 from public.trial_reel_cards c
     where lower(c.client) = lower(p_client) and c.post_id = p_post_id and c.rules = 'v2'
       and (coalesce(c.swap_record->>'state', '') = 'pending'
            or (c.enabled and c.winner_letter is null and c.trial_closed_at is null
                and (exists (select 1 from kept where kept.status = 'on trial')
                     or (select count(*) from kept where kept.status is distinct from 'dropped' and kept.client_pass_at is null) >= 2)))
  )
$$;

comment on function public.calendar_auto_posted_trial_holds(text, text) is
  'Trial version card step 4: true while a v2 trial card''s trial is open (or its swap is pending), so the Posted robot leaves it alone.';

create or replace function public.calendar_auto_posted_due(p_limit integer default 20)
returns table (
  client text, id text, status text, scheduled_date text, updated_at text,
  video_status text, graphic_status text, caption_status text,
  linear_issue_id text, graphic_linear_issue_id text,
  video_deliverable_id text, video_deliverable_status text, video_deliverable_updated_at timestamptz,
  graphic_deliverable_id text, graphic_deliverable_status text, graphic_deliverable_updated_at timestamptz)
language sql stable set search_path = public, pg_catalog as $$
  select p.client, p.id, p.status, p.scheduled_date, p.updated_at,
         p.video_status, p.graphic_status, p.caption_status,
         p.linear_issue_id, p.graphic_linear_issue_id,
         nullif(btrim(p.video_deliverable_id), ''), dv.status, dv.updated_at,
         nullif(btrim(p.graphic_deliverable_id), ''), dg.status, dg.updated_at
    from public.calendar_posts p
    left join public.deliverables dv on dv.id = nullif(btrim(p.video_deliverable_id), '')
    left join public.deliverables dg on dg.id = nullif(btrim(p.graphic_deliverable_id), '')
   where (select not public.calendar_auto_posted_stopped())
     and p.status = 'Scheduled'
     and public.calendar_auto_posted_parts_ok(p.video_status, p.graphic_status, p.caption_status)
     and public.calendar_auto_posted_item_ok(p.video_status, p.video_deliverable_id, p.linear_issue_id, dv.id is not null, dv.status)
     and public.calendar_auto_posted_item_ok(p.graphic_status, p.graphic_deliverable_id, p.graphic_linear_issue_id, dg.id is not null, dg.status)
     -- Owner decision 2026-10-10: a person's undo wins. A card this job ever moved is never moved again:
     -- its own record first (covers cards the status bridge finished alone), its history rows as well.
     and not exists (select 1 from public.calendar_auto_posted_moves m
                      where m.client = p.client and m.post_id = p.id and m.outcome is distinct from 'incomplete')
     and not exists (select 1 from public.calendar_post_events a
                      where a.client = p.client and a.post_id = p.id
                        and a.source = 'auto-posted' and a.action = 'status_change')
     -- Trial version card step 4 (plan 3.4): an open v2 trial is never posted by the robot; its winner posts it.
     and not public.calendar_auto_posted_trial_holds(p.client, p.id)
     and p.scheduled_date ~ '^\d{4}-\d{2}-\d{2}$'
     and p.scheduled_date < to_char(now() at time zone 'America/New_York', 'YYYY-MM-DD')
     and public.calendar_auto_posted_client_on(p.client)
     and public.calendar_auto_posted_ts(p.updated_at) < now() - interval '1 hour'
     and not exists (select 1 from public.calendar_post_events e
                      where e.client = p.client and e.post_id = p.id
                        and e.ts > now() - interval '1 hour')
     and (dv.id is null or dv.updated_at < now() - interval '1 hour')
     and (dg.id is null or dg.updated_at < now() - interval '1 hour')
   order by p.scheduled_date, p.client, p.id
   limit greatest(1, least(coalesce(p_limit, 20), 50))
$$;

revoke all on function public.calendar_auto_posted_trial_holds(text, text) from public, anon, authenticated, service_role;
grant execute on function public.calendar_auto_posted_trial_holds(text, text) to service_role;
revoke all on function public.calendar_auto_posted_due(integer) from public, anon, authenticated, service_role;
grant execute on function public.calendar_auto_posted_due(integer) to service_role;

-- Read back what each role holds on both functions, so "revoked" is measured, not assumed.
do $assert$
declare r text; f text;
begin
  foreach f in array array['public.calendar_auto_posted_trial_holds(text,text)', 'public.calendar_auto_posted_due(integer)'] loop
    foreach r in array array['anon', 'authenticated'] loop
      if has_function_privilege(r, f, 'execute') then raise exception '% may execute %', r, f; end if;
    end loop;
    if not has_function_privilege('service_role', f, 'execute') then raise exception 'service_role may not execute %', f; end if;
  end loop;
  if exists (select 1 from information_schema.routine_privileges
              where routine_schema = 'public' and routine_name in ('calendar_auto_posted_trial_holds', 'calendar_auto_posted_due')
                and grantee = 'PUBLIC') then
    raise exception 'PUBLIC still holds EXECUTE on a robot function';
  end if;
end
$assert$;

commit;

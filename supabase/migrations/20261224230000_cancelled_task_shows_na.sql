-- ef-auto-deploy: functions-cope-without-this
-- A CANCELLED TASK SHOWS AS N/A ON ITS CARD (the owner's pick, 24 Dec 2026).
--
-- A task that was cancelled (or closed as a duplicate) in SyncLinear left its part of the card at In Progress for good:
-- the bridge from tasks to cards had no word for it. People waited for a video that nobody makes. Now:
--   * a task that becomes canceled or duplicate sets its own part of the card to N/A, unless that part is already
--     Approved, Scheduled or Posted;
--   * a task that is opened again puts its part back to the word it has then, but only while that N/A is the one this
--     function wrote (the newest status line of the part is ours). An N/A chosen by a person still wins, as decided on
--     2026-10-08.
-- With the video, the thumbnail and the caption all N/A the card counts as scrapped, by the rule that is there already
-- (calendar_scrapped_clip_tasks, 20261223020000).
--
-- The text is that of migrations/2026-10-08-native-calendar-na-wins-one-client.sql (equal to the live one on 24 Dec) plus
-- those two rules. production_native_calendar_status_map is not touched, so the backfill and the drift check read as
-- before: a closed task has no word there, and its part is not compared. Samples have no N/A and are not touched.
-- ORDER: apply this right before the merge, with the pull request green and reviewed. scripts/linear-exit-deploy-preflight.js
-- compares the live body with its pin: main pins the old one until the merge and this one after it, so deploys of
-- production-write, notify, deliverable-write and batch-write wait for as long as the two differ.
-- Nothing from before is changed: on 24 Dec two open cards had a cancelled task, one of them posted.
--
-- CHECK:    select position('v_closed' in prosrc) > 0 from pg_proc where proname = 'production_native_calendar_status_project';  -- true
-- ROLLBACK: run the function again from migrations/2026-10-08-native-calendar-na-wins-one-client.sql.
-- Idempotent.
begin;

create or replace function public.production_native_calendar_status_project()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_target text;
  v_card_id text;
  v_component text;
  v_from text;
  v_overall_from text;
  v_overall_to text;
  v_touched integer;
  v_closed boolean := new.status in ('canceled', 'duplicate');
  v_ours boolean := false;
begin
  if new.status is not distinct from old.status then return null; end if;

  -- Only the calendar surface. Samples-origin rows link to sample_reviews and
  -- are out of scope; manual rows link to no card at all.
  if coalesce(new.origin, '') <> 'calendar' then return null; end if;

  v_card_id := nullif(btrim(coalesce(new.card_id, '')), '');
  if v_card_id is null then return null; end if;

  v_target := public.production_native_calendar_status_map(new.status, new.origin);
  -- No calendar equivalent: leave the card exactly as it was.
  -- A closed task is the exception: that piece will not be made, so its part of the card reads N/A (below).
  if v_closed then v_target := 'N/A'; end if;
  if v_target is null then return null; end if;

  -- Which component this is, is decided by which slot the CARD points back
  -- through, never by the deliverable's own kind/team. That is the link the
  -- calendar renders and the reconciler compares, and a deliverable whose card
  -- does not claim it is not this card's component.
  select case when p.video_deliverable_id = new.id then 'video' else 'graphic' end
    into v_component
  from public.calendar_posts p
  where p.client = new.client_slug
    and p.id = v_card_id
    and (p.video_deliverable_id = new.id or p.graphic_deliverable_id = new.id)
    -- Archived cards are out of scope here exactly as they are in the
    -- reconciler and in the backfill below: an archived card is not a surface
    -- anyone reads, and moving its status would only make the three disagree.
    and lower(btrim(coalesce(p.status, ''))) <> 'archived'
  limit 1;
  if v_component is null then return null; end if;

  if not v_closed then
    -- The N/A this function wrote for a closed task is its own to take back when the task is opened again: the
    -- newest status line of that part is ours. An N/A anybody else chose still wins.
    select e.source = 'native-bridge' and e.to_status = 'N/A' and e.payload->>'deliverable_id' = new.id
      into v_ours
    from public.calendar_post_events e
    where e.client = new.client_slug and e.post_id = v_card_id and e.component = v_component and e.to_status is not null
    order by e.id desc limit 1;
    v_ours := coalesce(v_ours, false);
  end if;

  if v_component = 'video' then
    select p.video_status, p.status into v_from, v_overall_from from public.calendar_posts p
      where p.client = new.client_slug and p.id = v_card_id and p.video_deliverable_id = new.id;
    -- The `is distinct from` predicate is load-bearing, not a micro-
    -- optimisation: it is what keeps a no-op projection from re-stamping
    -- video_status_at and re-opening an already-pinged urgent tweak round.
    -- See the notification note at the top of
    -- migrations/2026-09-18-native-calendar-status-bridge.sql.
    -- The overall `status` rides in this SAME statement and so inherits the
    -- same guard: a no-op projection touches no row and writes nothing.
    update public.calendar_posts p
       set video_status = v_target,
           status = public.production_native_calendar_overall_status(v_target, p.graphic_status, p.caption_status),
           client_video_approved_at = case
             when public.production_native_calendar_status_above(v_target) then p.client_video_approved_at
             when coalesce(p.client_video_approved_at, '') = '' then p.client_video_approved_at
             else '' end,
           kasper_approved_at = case
             when coalesce(p.kasper_approved_at, '') = '' then p.kasper_approved_at
             when public.production_native_calendar_status_above(v_target)
               or public.production_native_calendar_status_above(p.graphic_status)
               or public.production_native_calendar_status_above(p.caption_status)
               then p.kasper_approved_at
             else '' end,
           updated_at = to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
     where p.client = new.client_slug
       and p.id = v_card_id
       and p.video_deliverable_id = new.id
       and lower(btrim(coalesce(p.status, ''))) <> 'archived'
       and p.video_status is distinct from v_target
       -- N/A wins (owner, 2026-10-08): an SMM's N/A says this post does not
       -- need the piece, and a later move of the work item must not undo it.
       and (v_ours or coalesce(btrim(p.video_status), '') <> 'N/A')
       -- What is finished stays as it is: the piece exists, whatever happens to its task. Asked here, in the write itself,
       -- so an approval that is being saved at the same moment is seen and kept.
       and not (v_closed and coalesce(btrim(p.video_status), '') in ('Approved', 'Scheduled', 'Posted'))
    returning p.status into v_overall_to;
  else
    select p.graphic_status, p.status into v_from, v_overall_from from public.calendar_posts p
      where p.client = new.client_slug and p.id = v_card_id and p.graphic_deliverable_id = new.id;
    update public.calendar_posts p
       set graphic_status = v_target,
           status = public.production_native_calendar_overall_status(p.video_status, v_target, p.caption_status),
           client_graphic_approved_at = case
             when public.production_native_calendar_status_above(v_target) then p.client_graphic_approved_at
             when coalesce(p.client_graphic_approved_at, '') = '' then p.client_graphic_approved_at
             else '' end,
           kasper_approved_at = case
             when coalesce(p.kasper_approved_at, '') = '' then p.kasper_approved_at
             when public.production_native_calendar_status_above(v_target)
               or public.production_native_calendar_status_above(p.video_status)
               or public.production_native_calendar_status_above(p.caption_status)
               then p.kasper_approved_at
             else '' end,
           updated_at = to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
     where p.client = new.client_slug
       and p.id = v_card_id
       and p.graphic_deliverable_id = new.id
       and lower(btrim(coalesce(p.status, ''))) <> 'archived'
       and p.graphic_status is distinct from v_target
       and (v_ours or coalesce(btrim(p.graphic_status), '') <> 'N/A')
       and not (v_closed and coalesce(btrim(p.graphic_status), '') in ('Approved', 'Scheduled', 'Posted'))
    returning p.status into v_overall_to;
  end if;
  get diagnostics v_touched = row_count;
  if v_touched = 0 then return null; end if;

  -- One event row per projection that actually moved the card, with a source
  -- distinct from every existing writer's: 'ui' is the calendar's own save,
  -- 'db' is the Kasper ping ledger trigger, 'reconcile' is the Linear
  -- reconciler. `actor` and `role` are null because a row trigger on
  -- `deliverables` does not see the request context -- the same honest gap the
  -- Kasper ping ledger trigger records; the receipt that caused the change
  -- carries the actor.
  insert into public.calendar_post_events
    (client, post_id, ts, actor, role, action, component, from_status, to_status, source, payload)
  values
    (new.client_slug, v_card_id, now(), null, null,
     'status_change', v_component, v_from, v_target, 'native-bridge',
     jsonb_build_object(
       'deliverable_id', new.id,
       'native_from_status', old.status,
       'native_to_status', new.status,
       'origin', new.origin,
       'team', new.team,
       'kind', new.kind,
       'overall_from_status', v_overall_from,
       'overall_to_status', v_overall_to,
       'via', 'trigger'));
  return null;
end;
$fn$;

revoke all on function public.production_native_calendar_status_project() from public, anon, authenticated, service_role;
grant execute on function public.production_native_calendar_status_project() to service_role;

commit;

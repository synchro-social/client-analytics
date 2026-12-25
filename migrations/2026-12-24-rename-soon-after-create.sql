-- ============================================================
-- A post named right after it was made: its tasks get the name in about a minute, not in 15 to 60.
-- ef-auto-deploy: functions-cope-without-this
--
-- A rename on a card is copied to its video and thumbnail tasks by rename_propagation_drain
-- (2026-09-23-rename-propagation.sql). A task younger than 15 minutes was left alone, because a retry of
-- the request that made it compares the full title. Naming a post just after making it is the usual moment,
-- so the editor worked under the old name: in the 30 days to 24 Dec 2026, 57 of the 295 names that were
-- copied took longer than two minutes, 25 minutes in the middle of those.
--
-- How long can such a retry come? In 60 days, 408 requests: 6 were sent again, the slowest after 4 seconds
-- (intake_raw_submissions). So the wait is now one minute, and a waiting row is looked at again after 15
-- seconds instead of 5 minutes (the browser nudges the drain while it says "Name syncing"; the timer still
-- runs every 5 minutes for a page that was closed).
--
-- SECOND FAULT, same path. A card's name shows the number ("Video 4 — Gym"). Someone who changed only the words
-- there got tasks called "Video 4 — Video 4 — Gym day": the rename put the number in front of a name that already
-- had it. On 24 Dec 2026, 403 tasks of real clients had their number twice. syncview_rename_title now leaves the
-- title's OWN number out of the name; a different number is part of the name and stays, as before. Old titles are
-- not rewritten: the next rename of that card puts them right. Copies: _shared/title-name-rule.mjs and
-- src/index/125-title-name-rule.js.part, held together by test/title-name-rule-drift.js.
--
-- THIRD FAULT, the other way round. A task renamed in SyncLinear gave its card the bare name, so "Video 4 — Gym" lost its
-- number on the calendar while the cards beside it kept theirs, and a task left with only "Video 4" made the card's
-- name blank. rename_propagation_process now keeps the number a card shows, and never blanks a card.
--
-- Nothing else changes: the four functions are otherwise the text of 2026-09-23. Idempotent.
-- ============================================================

begin;

create or replace function public.syncview_rename_title(p_old text, p_name text)
returns jsonb language plpgsql immutable parallel safe
set search_path = pg_catalog
as $fn$
declare
  v_name text := public.syncview_title_clean_name(p_name);
  v_before text := public.syncview_title_trim(p_old);
  v_parts jsonb := public.syncview_title_parts(v_before);
  v_title text;
begin
  if char_length(v_name) > 160 then
    return jsonb_build_object('ok', false, 'reason', 'name_too_long');
  end if;
  if v_parts is not null then
    v_name := regexp_replace(v_name,
      '^(?:Sample )?(?:Video|Thumbnail) #?' || (v_parts->>'digits') || '(?: ?[—–:,.|-] +|$)', '');
    v_title := case when (v_parts->>'sample')::boolean then 'Sample ' else '' end
      || (v_parts->>'kind') || ' ' || (v_parts->>'digits')
      || case when v_name <> '' then ' — ' || v_name else '' end;
  else
    if v_name = '' then
      return jsonb_build_object('ok', false, 'reason', 'empty_name_not_propagated');
    end if;
    if public.syncview_title_parts(v_name) is not null then
      return jsonb_build_object('ok', false, 'reason', 'name_would_look_numbered');
    end if;
    v_title := v_name;
  end if;
  return jsonb_build_object('ok', true, 'title', v_title, 'changed', v_title <> v_before);
end
$fn$;

create or replace function public.rename_propagation_apply_deliverable(
  p_outbox_id bigint, p_created_at timestamptz, p_card_table text, p_card_id text,
  p_deliverable_id text, p_name text)
returns text language plpgsql security definer
set search_path = pg_catalog, public
as $fn$
declare
  d public.deliverables%rowtype;
  v_claims integer;
  v_result jsonb;
  v_defer interval := interval '1 minute';
begin
  select * into d from public.deliverables where id = p_deliverable_id for update;
  if not found or d.card_id is distinct from p_card_id then return 'ambiguous_link'; end if;
  -- Two cards naming the same sub-issue in a slot (8 live rows on 2026-09-23):
  -- refuse to guess.
  select count(*) into v_claims from (
    select id from public.calendar_posts
     where video_deliverable_id = p_deliverable_id or graphic_deliverable_id = p_deliverable_id
    union all
    select id from public.sample_reviews
     where video_deliverable_id = p_deliverable_id or graphic_deliverable_id = p_deliverable_id
  ) c;
  if v_claims <> 1 then return 'ambiguous_link'; end if;
  -- The sub-issue's own rename is newer: it wins, on both sides.
  if exists (select 1 from public.rename_propagation_outbox o
              where o.source_kind = 'deliverable' and o.source_id = p_deliverable_id
                and o.origin = 'user' and o.created_at > p_created_at) then
    return 'superseded';
  end if;
  if d.created_at > clock_timestamp() - v_defer then return 'deferred'; end if;
  v_result := public.syncview_rename_title(d.title, p_name);
  if not (v_result->>'ok')::boolean then return v_result->>'reason'; end if;
  if not (v_result->>'changed')::boolean or d.title = v_result->>'title' then return 'noop'; end if;
  perform set_config('app.event_written', '1', true);
  update public.deliverables set title = v_result->>'title'
   where id = p_deliverable_id and title = d.title;
  if not found then raise exception 'rename_target_changed'; end if;
  insert into public.deliverable_events (
    deliverable_id, batch_id, client_slug, actor, role, action, from_status, to_status,
    source, payload, event_assignee_attribution)
  values (
    d.id, d.batch_id, d.client_slug, null, null, 'update', null, null, 'system',
    jsonb_build_object('reason', 'rename_propagation', 'outbox_id', p_outbox_id,
                       'card_table', p_card_table, 'card_id', p_card_id,
                       'from_title', d.title, 'to_title', v_result->>'title'),
    'unknown');
  perform set_config('app.event_written', '', true);
  return 'done';
end
$fn$;

create or replace function public.rename_propagation_process(r public.rename_propagation_outbox)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_flags jsonb;
  v_card_table text;
  v_card_id text;
  v_name text;
  v_card_name text;
  v_digits text;
  v_prefix text;
  v_video text;
  v_graphic text;
  v_exclude text;
  v_target text;
  v_outcome text;
  v_outcomes jsonb := '{}'::jsonb;
  v_d public.deliverables%rowtype;
  v_row_found boolean;
begin
  select value into v_flags from public.syncview_runtime_flags where key = 'rename_propagation';
  v_flags := coalesce(v_flags, '{}'::jsonb);

  -- A newer rename of the same source carries the latest name.
  if exists (select 1 from public.rename_propagation_outbox o
              where o.source_kind = r.source_kind and o.source_id = r.source_id
                and o.id > r.id and o.state in ('pending', 'deferred')) then
    return jsonb_build_object('state', 'superseded');
  end if;

  if r.source_kind = 'card' or r.source_kind = 'sample_card' then
    if r.source_kind = 'card' and coalesce((v_flags->>'card_to_subissue')::boolean, false) is not true then
      return jsonb_build_object('state', 'dormant');
    end if;
    if r.source_kind = 'sample_card' and not (coalesce((v_flags->>'card_to_subissue')::boolean, false)
        and coalesce((v_flags->>'samples')::boolean, false)) then
      return jsonb_build_object('state', 'dormant');
    end if;
    v_card_table := case when r.source_kind = 'card' then 'calendar_posts' else 'sample_reviews' end;
    v_card_id := r.source_id;
    v_name := r.new_value;
    if v_card_table = 'calendar_posts' then
      select video_deliverable_id, graphic_deliverable_id into v_video, v_graphic
        from public.calendar_posts where id = r.source_id and client = r.client;
    else
      select video_deliverable_id, graphic_deliverable_id into v_video, v_graphic
        from public.sample_reviews where id = r.source_id and client = r.client;
    end if;
    v_row_found := found;
    if not v_row_found then
      return jsonb_build_object('state', 'skipped', 'detail', jsonb_build_object('reason', 'card_missing'));
    end if;
  else
    -- Sub-issue -> card (release 2).
    if coalesce((v_flags->>'subissue_to_card')::boolean, false) is not true then
      return jsonb_build_object('state', 'dormant');
    end if;
    select * into v_d from public.deliverables where id = r.source_id;
    if not found or v_d.card_id is null then
      return jsonb_build_object('state', 'skipped', 'detail', jsonb_build_object('reason', 'no_card'));
    end if;
    v_card_table := case when v_d.origin = 'samples' then 'sample_reviews' else 'calendar_posts' end;
    if v_card_table = 'sample_reviews' and coalesce((v_flags->>'samples')::boolean, false) is not true then
      return jsonb_build_object('state', 'dormant');
    end if;
    v_card_id := v_d.card_id;
    v_name := public.syncview_title_name_of(r.new_value);
    if v_card_table = 'calendar_posts' then
      select video_deliverable_id, graphic_deliverable_id, name into v_video, v_graphic, v_card_name
        from public.calendar_posts where id = v_card_id and client = v_d.client_slug for update;
    else
      select video_deliverable_id, graphic_deliverable_id, name into v_video, v_graphic, v_card_name
        from public.sample_reviews where id = v_card_id and client = v_d.client_slug for update;
    end if;
    if not found or r.source_id not in (coalesce(v_video, ''), coalesce(v_graphic, '')) then
      return jsonb_build_object('state', 'skipped', 'detail', jsonb_build_object('reason', 'ambiguous_link'));
    end if;
    if exists (select 1 from public.rename_propagation_outbox o
                where o.source_kind in ('card', 'sample_card') and o.source_id = v_card_id
                  and o.created_at > r.created_at) then
      return jsonb_build_object('state', 'superseded');
    end if;
    -- The card takes the name; approvals are never touched (owner decision 2). A card that shows this number keeps it,
    -- written the way it was, and a task left with only its number never blanks the card.
    v_digits := public.syncview_title_parts(r.new_value)->>'digits';
    v_prefix := substring(public.syncview_title_trim(v_card_name)
      from '^((?:Sample )?(?:Video|Thumbnail) #?' || v_digits || '(?: ?[—–:,.|-] +|$))');
    if v_prefix is not null and v_name <> '' then
      v_card_name := v_prefix || case when v_prefix ~ '[0-9]$' then ' — ' else '' end || v_name;
    elsif v_prefix is not null then
      v_card_name := regexp_replace(v_prefix, ' ?[—–:,.|-] +$', '');
    elsif v_name <> '' then
      v_card_name := v_name;
    else
      v_card_name := case when v_video is not null
        then replace(public.syncview_title_trim(r.new_value), 'Thumbnail ', 'Video ')
        else public.syncview_title_trim(r.new_value) end;
    end if;
    if v_card_table = 'calendar_posts' then
      update public.calendar_posts set name = v_card_name
       where id = v_card_id and name is distinct from v_card_name;
    else
      update public.sample_reviews set name = v_card_name
       where id = v_card_id and name is distinct from v_card_name;
    end if;
    v_outcomes := v_outcomes || jsonb_build_object('card', case when found then 'done' else 'noop' end);
    v_exclude := r.source_id;
  end if;

  -- Every sub-issue in the card's slots (the sibling follows through the card).
  foreach v_target in array array[v_video, v_graphic] loop
    continue when v_target is null or v_target = coalesce(v_exclude, '');
    v_outcome := public.rename_propagation_apply_deliverable(
      r.id, r.created_at, v_card_table, v_card_id, v_target, v_name);
    v_outcomes := v_outcomes || jsonb_build_object(v_target, v_outcome);
  end loop;

  if exists (select 1 from jsonb_each_text(v_outcomes) e where e.value = 'deferred') then
    return jsonb_build_object('state', 'deferred', 'detail', v_outcomes);
  end if;
  if exists (select 1 from jsonb_each_text(v_outcomes) e
              where e.value not in ('done', 'noop', 'superseded')) then
    return jsonb_build_object('state', 'skipped', 'detail', v_outcomes);
  end if;
  if exists (select 1 from jsonb_each_text(v_outcomes) e where e.value = 'done') then
    return jsonb_build_object('state', 'done', 'detail', v_outcomes);
  end if;
  return jsonb_build_object('state', 'noop', 'detail', v_outcomes);
end
$fn$;

create or replace function public.rename_propagation_drain(p_limit integer default 50)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $fn$
declare
  r public.rename_propagation_outbox%rowtype;
  v jsonb;
  v_state text;
  v_counts jsonb := '{}'::jsonb;
  v_backoff interval[] := array[interval '1 minute', interval '2 minutes', interval '5 minutes',
                                interval '15 minutes', interval '60 minutes'];
  v_surface text;
  v_logged boolean;
begin
  perform set_config('syncview.rename_origin', 'propagation', true);
  for r in
    select * from public.rename_propagation_outbox
     where state in ('pending', 'deferred') and next_attempt_at <= clock_timestamp()
     order by id
     limit greatest(1, least(coalesce(p_limit, 50), 200))
     for update skip locked
  loop
    v_surface := case when r.source_kind = 'deliverable' then 'production' else 'calendar' end;
    begin
      v := public.rename_propagation_process(r);
      v_state := v->>'state';
      v_logged := false;
      if v_state = 'skipped' then
        perform public.rename_propagation_logbook(v_surface, 409,
          case when r.source_kind = 'deliverable' then r.source_id else null end,
          case when r.source_kind = 'deliverable' then null else r.source_id end, r.client);
        v_logged := true;
      end if;
      update public.rename_propagation_outbox
         set state = v_state,
             attempts = attempts + 1,
             updated_at = clock_timestamp(),
             next_attempt_at = case when v_state = 'deferred'
                                    then clock_timestamp() + interval '15 seconds'
                                    else next_attempt_at end,
             detail = coalesce(v->'detail', '{}'::jsonb)
                      || jsonb_build_object('logged', v_logged)
       where id = r.id;
    exception when others then
      update public.rename_propagation_outbox
         set attempts = attempts + 1,
             updated_at = clock_timestamp(),
             state = case when attempts + 1 >= 6 then 'failed' else 'pending' end,
             next_attempt_at = clock_timestamp()
                               + v_backoff[least(attempts + 1, array_length(v_backoff, 1))],
             detail = jsonb_build_object('error', sqlstate, 'message', left(sqlerrm, 200))
       where id = r.id
       returning state into v_state;
      if v_state = 'failed' then
        perform public.rename_propagation_logbook(v_surface, 503,
          case when r.source_kind = 'deliverable' then r.source_id else null end,
          case when r.source_kind = 'deliverable' then null else r.source_id end, r.client);
      end if;
    end;
    v_counts := v_counts || jsonb_build_object(v_state, coalesce((v_counts->>v_state)::integer, 0) + 1);
  end loop;
  -- Settled rows are kept 30 days as the record, then trimmed.
  delete from public.rename_propagation_outbox
   where id in (select id from public.rename_propagation_outbox
                 where state not in ('pending', 'deferred', 'failed')
                   and updated_at < clock_timestamp() - interval '30 days'
                 limit 500);
  perform set_config('syncview.rename_origin', '', true);
  return v_counts;
end
$fn$;

commit;

-- CHECK (expect Video 4 — Gym day, then true, true):
-- select public.syncview_rename_title('Video 4 — Gym', 'Video 4 — Gym day')->>'title';
-- select prosrc like '%v_defer interval := interval ''1 minute''%' from pg_proc where proname = 'rename_propagation_apply_deliverable';
-- select prosrc like '%interval ''15 seconds''%' from pg_proc where proname = 'rename_propagation_drain';

-- ROLLBACK: run the four functions of 2026-09-23-rename-propagation.sql again.

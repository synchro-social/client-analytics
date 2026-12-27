-- ============================================================
-- Two quick renames of a new post: its tasks keep the NEWEST name.
-- ef-auto-deploy: functions-cope-without-this
--
-- A rename of a post younger than a minute waits and is looked at again after 15 seconds
-- (2026-12-24-rename-soon-after-create.sql). Rename it again in that time and the newer rename can be copied first.
-- The older one then looked only for newer renames that were still WAITING, found none, and wrote the old name over
-- the new one, for good. Seen on 27 Dec 2026 on the test client: the older rename was applied half a second after the
-- newer one. An older rename now also stands down for a newer one that is already copied (done), had nothing to
-- change (noop) or stood down itself (superseded). A newer one that was refused (skipped, failed) still does not count.
--
-- Only rename_propagation_process changes, by that one line; the rest is the text of 2026-12-24. Idempotent.
-- Names already wrong are not rewritten: the next rename of that post puts them right.
-- ============================================================

begin;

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

  -- A newer rename of the same source carries the latest name, whether it still waits or has already been copied.
  if exists (select 1 from public.rename_propagation_outbox o
              where o.source_kind = r.source_kind and o.source_id = r.source_id
                and o.id > r.id and o.state in ('pending', 'deferred', 'done', 'noop', 'superseded')) then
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

commit;

-- CHECK (expect true):
-- select prosrc like '%''done'', ''noop'', ''superseded'')) then%' from pg_proc where proname = 'rename_propagation_process';

-- ROLLBACK: run rename_propagation_process of 2026-12-24-rename-soon-after-create.sql again.

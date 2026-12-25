-- ef-auto-deploy-applied-when: select to_regprocedure('public.calendar_card_save_v1(text,text,jsonb,jsonb,jsonb,text,text,text,text,text)') is not null
-- A CALENDAR CARD'S SAVE LANDS WHOLE OR NOT AT ALL (the owner, 24 Dec 2026; repairs/2026-12-24-card-saves-whole.md).
--
-- calendar-card-write saved in three steps: the notes (calendar_merge_comments), then the rest of the card, then, after the page had
-- its answer, the history lines. A failure in between kept the notes without the status they came with, or a change without its
-- history. And it decided what to write from a copy of the card read a moment earlier, without looking whether the card was still that.
--
-- This function is the whole save in one transaction:
--   * it locks the card and compares it with the copy the decision was made on (p_seen, null = "there is no such card"). When it is
--     not the same any more it writes nothing and answers {"moved": true}: the caller reads again and decides again;
--   * notes are joined with the ones on the card, as calendar_merge_comments does it (_calmerge_comment_cell), in the same UPDATE as
--     the other fields, so an open page hears of one change instead of two;
--   * the history lines are written with it. They can never stop a save: when they cannot be written, the card is still saved, the
--     log has a warning and the answer says "history": false.
--
-- It runs as its caller and only service_role may call it. Every trigger on the card runs as before. A field that is not a column is
-- an error, so nothing is dropped in silence. Nothing calls it until calendar-card-write does: applying this file changes nothing.
-- Rollback: 20261225000000_card_saves_whole.ROLLBACK.sql, after calendar-card-write has been put back.
begin;

create or replace function public.calendar_card_save_v1(
  p_client text, p_id text, p_seen jsonb, p_fields jsonb, p_events jsonb,
  p_video text default null, p_graphic text default null, p_caption text default null, p_title text default null,
  p_base text default ''
) returns jsonb
language plpgsql
security invoker
set search_path to 'public', 'pg_temp'
as $fn$
declare
  v_card public.calendar_posts%rowtype;
  v_fields jsonb := coalesce(p_fields, '{}'::jsonb) - 'client' - 'id';
  v_columns text;
  v_unknown text;
  v_history boolean := true;
begin
  if coalesce(p_client, '') = '' or coalesce(p_id, '') = '' then raise exception 'calendar_card_save: client and id are required'; end if;

  select * into v_card from public.calendar_posts where client = p_client and id = p_id for update;
  -- Both sides go through the row type, so the same moment written in two ways is the same.
  if found is distinct from (p_seen is not null)
     or (found and to_jsonb(v_card) is distinct from to_jsonb(jsonb_populate_record(null::public.calendar_posts, p_seen))) then
    return jsonb_build_object('saved', false, 'moved', true);
  end if;

  if p_seen is not null then
    if p_video is not null then
      v_fields := v_fields || jsonb_build_object('video_tweaks', public._calmerge_comment_cell(v_card.video_tweaks, p_video, coalesce(p_base, '')));
      v_fields := v_fields || jsonb_build_object('tweaks', v_fields -> 'video_tweaks');
    end if;
    if p_graphic is not null then
      v_fields := v_fields || jsonb_build_object('graphic_tweaks', public._calmerge_comment_cell(v_card.graphic_tweaks, p_graphic, coalesce(p_base, '')));
    end if;
    if p_caption is not null then
      v_fields := v_fields || jsonb_build_object('caption_tweaks', public._calmerge_comment_cell(v_card.caption_tweaks, p_caption, coalesce(p_base, '')));
    end if;
    if p_title is not null then
      v_fields := v_fields || jsonb_build_object('title_tweaks', public._calmerge_comment_cell(v_card.title_tweaks, p_title, coalesce(p_base, '')));
    end if;
  end if;

  select string_agg(quote_ident(k), ', ' order by k) filter (where a.attname is not null),
         string_agg(k, ', ' order by k) filter (where a.attname is null)
    into v_columns, v_unknown
    from jsonb_object_keys(v_fields) k
    left join pg_catalog.pg_attribute a
      on a.attrelid = 'public.calendar_posts'::regclass and a.attname = k and a.attnum > 0 and not a.attisdropped;
  if v_unknown is not null then raise exception 'calendar_card_save: not a field of a card: %', v_unknown; end if;
  if v_columns is null then raise exception 'calendar_card_save: nothing to save'; end if;

  if p_seen is null then
    begin
      execute format('insert into public.calendar_posts (client, id, %1$s) select $1, $2, %1$s from jsonb_populate_record(null::public.calendar_posts, $3)', v_columns)
        using p_client, p_id, v_fields;
    exception when unique_violation then
      -- Somebody made this card a moment ago (nothing to lock before): read it and decide again. Any other clash is an error.
      if not exists (select 1 from public.calendar_posts where client = p_client and id = p_id) then raise; end if;
      return jsonb_build_object('saved', false, 'moved', true);
    end;
  else
    execute format('update public.calendar_posts set (%1$s) = (select %1$s from jsonb_populate_record(null::public.calendar_posts, $3)) where client = $1 and id = $2', v_columns)
      using p_client, p_id, v_fields;
  end if;

  begin
    insert into public.calendar_post_events (client, post_id, ts, actor, role, action, component, from_status, to_status, source, payload)
    select p_client, p_id, coalesce(e.ts, now()), e.actor, e.role, e.action, e.component, e.from_status, e.to_status, coalesce(e.source, 'ui'), e.payload
      from jsonb_populate_recordset(null::public.calendar_post_events, coalesce(p_events, '[]'::jsonb)) e;
  exception when others then
    v_history := false;
    raise warning 'calendar_card_save: the card is saved, its history lines are not: % (%)', sqlerrm, sqlstate;
  end;

  return jsonb_build_object('saved', true, 'moved', false, 'history', v_history);
end;
$fn$;

comment on function public.calendar_card_save_v1(text, text, jsonb, jsonb, jsonb, text, text, text, text, text) is
  'One Calendar card save, whole or not at all: notes, fields and history in one transaction. Called by calendar-card-write only.';
revoke all on function public.calendar_card_save_v1(text, text, jsonb, jsonb, jsonb, text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.calendar_card_save_v1(text, text, jsonb, jsonb, jsonb, text, text, text, text, text) to service_role;

commit;

-- The web address of a new function works once the API has read the list of functions again.
notify pgrst, 'reload schema';

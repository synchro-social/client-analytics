-- ef-auto-deploy: functions-cope-without-this
-- A FILE REPLACED ON A CARD REACHES ITS TASK (Sidney, 23 Dec 2026; repairs/2026-12-23-hidden-posts-old-files-warnings.md).
--
-- The video and the thumbnail of a card are kept twice: on the card (asset_url, thumbnail_url) and on its two SyncLinear
-- tasks (deliverables.file_url). Attaching on the task writes the card too (production_artifact_write). Replacing the link on
-- the card wrote only the card, so the task went on showing, and the approval checks went on reading, the old file: 18 tasks
-- on 23 Dec 2026, the card's link the newer one in all of them.
--
-- The rule lives on the row, so every way of saving a card has it (the card itself, a drop, a trial's switch, a robot):
--   * a new, non-empty link on the card goes to the card's own task of that part, in the same change;
--   * only onto a task that already holds a file. A task without one already reads the card's link (production-write,
--     assetSnapshot), and writing it there would say that somebody delivered;
--   * a link taken off the card changes nothing on the task.
-- No loop: attaching on the task writes the same link to the card, and the same link is not a change.
--
-- The task's clock is held (syncview.rename_origin, as a rename does; track_b_deliverable_touch_timestamps), so a status press
-- from a page that is already open is not refused as "somebody else changed this". The history line names no link, because that
-- table is readable. A task that cannot be written never stops the card's save: it is a warning in the log.
--
-- Nothing from before is touched by this file. Rollback:
--   drop trigger zzz_card_file_to_task on public.calendar_posts; drop trigger zzz_card_file_to_task on public.sample_reviews;
--   drop function public.card_file_to_task();
begin;

create or replace function public.card_file_to_task()
returns trigger language plpgsql set search_path to 'public', 'pg_temp'
as $fn$
declare
  v_origin text := case tg_table_name when 'calendar_posts' then 'calendar' else 'samples' end;
  v_part record;
  v_task public.deliverables%rowtype;
  v_written text := coalesce(current_setting('app.event_written', true), '');
  v_rename text := coalesce(current_setting('syncview.rename_origin', true), '');
begin
  if new.asset_url is not distinct from old.asset_url and new.thumbnail_url is not distinct from old.thumbnail_url then
    return null;
  end if;
  begin
    for v_part in
      select * from (values ('video', 'video', new.video_deliverable_id, old.asset_url, new.asset_url),
                            ('graphic', 'graphics', new.graphic_deliverable_id, old.thumbnail_url, new.thumbnail_url)) p(component, team, id, was, link)
      where p.id is not null and p.link is distinct from p.was and btrim(coalesce(p.link, '')) <> ''
    loop
      select d.* into v_task from public.deliverables d
       where d.id = v_part.id and d.client_slug = new.client and d.card_id = new.id and d.origin = v_origin and d.team = v_part.team
       for update;
      if not found or btrim(coalesce(v_task.file_url, '')) = '' or v_task.file_url = v_part.link then continue; end if;

      perform set_config('app.event_written', '1', true);
      perform set_config('syncview.rename_origin', 'propagation', true);
      update public.deliverables set file_url = v_part.link where id = v_task.id;
      insert into public.deliverable_events (deliverable_id, batch_id, client_slug, actor, role, action, source, payload)
      values (v_task.id, v_task.batch_id, v_task.client_slug, 'SyncView', 'system', 'file_from_card', 'system',
              jsonb_build_object('surface', v_origin, 'component', v_part.component, 'post_id', new.id, 'via', 'trigger'));
      perform set_config('syncview.rename_origin', v_rename, true);
      perform set_config('app.event_written', v_written, true);
    end loop;
  exception when others then
    -- The settings above are undone with the rest of this block.
    raise warning 'card_file_to_task: % %', sqlstate, sqlerrm;
  end;
  return null;
end;
$fn$;

revoke all on function public.card_file_to_task() from public, anon, authenticated, service_role;

drop trigger if exists zzz_card_file_to_task on public.calendar_posts;
create trigger zzz_card_file_to_task
  after update of asset_url, thumbnail_url on public.calendar_posts
  for each row execute function public.card_file_to_task();

drop trigger if exists zzz_card_file_to_task on public.sample_reviews;
create trigger zzz_card_file_to_task
  after update of asset_url, thumbnail_url on public.sample_reviews
  for each row execute function public.card_file_to_task();

commit;

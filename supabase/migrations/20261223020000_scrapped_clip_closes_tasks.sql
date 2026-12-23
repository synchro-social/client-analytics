-- ef-auto-deploy: functions-cope-without-this
-- A SCRAPPED CLIP CLOSES ITS OPEN TASKS (Sidney, 22 Dec 2026; OPEN_REPAIRS 911).
--
-- Scrapping a clip marks its video, thumbnail and caption N/A on the calendar card. A work item has no N/A, so its two
-- tasks stayed open in SyncLinear and on the editors' lists for a clip nobody wants (25 of them in 30 days). Whoever
-- scraps it (the client on their link, Kasper, an SMM by hand, a trial scrapped with all its versions) ends in the same
-- change of the same row, so the rule lives here:
--   * the save that makes all three parts N/A closes (Canceled) the card's own video and thumbnail tasks, unless one is
--     already finished: Approved, Scheduled, Posted, Canceled or Duplicate, the same list as src/index/186 ARX_FINISHED;
--   * a part that is used again (N/A to anything else) opens the task this rule closed, at the word the card now has. A task
--     that somebody closed or moved by hand since is left alone.
-- One N/A part on its own is not a scrap (a post without a thumbnail), and closes nothing.
--
-- The history line carries its own action (scrap_closed, scrap_reopened), not status_change: no person moved the task, and the
-- trial route judges every status_change of a task as somebody's decision. No Slack message goes out for either.
-- The bridge from tasks back to the card (production_native_calendar_status_project) has no word for Canceled and never writes
-- over N/A, so closing changes nothing on the card; a reopened task already reads what the card says.
-- A task that cannot be closed never stops the scrap: it is a warning in the log, and the card is saved.
--
-- Nothing from before is touched by this file. Rollback:
--   drop trigger zzz_scrapped_clip_tasks on public.calendar_posts; drop function public.calendar_scrapped_clip_tasks();
begin;

create or replace function public.calendar_scrapped_clip_tasks()
returns trigger language plpgsql set search_path to 'public', 'pg_temp'
as $fn$
declare
  v_scrapped boolean := new.video_status = 'N/A' and new.graphic_status = 'N/A' and new.caption_status = 'N/A';
  v_was boolean := coalesce(old.video_status = 'N/A' and old.graphic_status = 'N/A' and old.caption_status = 'N/A', false);
  v_part record;
  v_task public.deliverables%rowtype;
  v_line record;
  v_to text;
  v_prior text := coalesce(current_setting('app.event_written', true), '');
begin
  if not (coalesce(v_scrapped, false) and not v_was)
     and not (coalesce(old.video_status, '') = 'N/A' and coalesce(new.video_status, '') <> 'N/A')
     and not (coalesce(old.graphic_status, '') = 'N/A' and coalesce(new.graphic_status, '') <> 'N/A') then
    return null;
  end if;
  begin
    for v_part in
      select * from (values ('video', new.video_deliverable_id, old.video_status, new.video_status),
                            ('graphic', new.graphic_deliverable_id, old.graphic_status, new.graphic_status)) p(component, id, was, now_is)
      where p.id is not null
    loop
      select d.* into v_task from public.deliverables d
       where d.id = v_part.id and d.client_slug = new.client and d.card_id = new.id and d.origin = 'calendar'
       for update;
      if not found then continue; end if;

      if v_scrapped then
        if v_task.status in ('approved', 'scheduled', 'posted', 'canceled', 'duplicate') then continue; end if;
        v_to := 'canceled';
      else
        if coalesce(v_part.was, '') <> 'N/A' or coalesce(v_part.now_is, '') = 'N/A' or v_task.status <> 'canceled' then continue; end if;
        -- Only what this rule closed: the newest move of the task has to be ours.
        select e.action, e.from_status into v_line from public.deliverable_events e
         where e.deliverable_id = v_task.id and e.to_status is not null and e.from_status is distinct from e.to_status
         order by e.id desc limit 1;
        if not found or v_line.action <> 'scrap_closed' then continue; end if;
        v_to := case
          when public.production_native_calendar_status_map(v_line.from_status, 'calendar') = v_part.now_is then v_line.from_status
          else case v_part.now_is
            when 'In Progress' then 'in_progress' when 'For SMM Approval' then 'smm_approval' when 'Alfred Review' then 'alfred_review'
            when 'Rocio Approval' then 'rocio_approval' when 'Video Review' then 'video_review' when 'Kasper Approval' then 'kasper_approval'
            when 'Client Approval' then 'client_approval' when 'Tweaks Needed' then 'tweak' when 'Approved' then 'approved'
            when 'Scheduled' then 'scheduled' when 'Posted' then 'posted' end end;
        if v_to is null then continue; end if;
      end if;

      perform set_config('app.event_written', '1', true);
      update public.deliverables set status = v_to, status_at = now() where id = v_task.id;
      insert into public.deliverable_events
        (deliverable_id, batch_id, client_slug, actor, role, action, from_status, to_status, source, payload)
      values
        (v_task.id, v_task.batch_id, v_task.client_slug, 'SyncView', 'system',
         case when v_scrapped then 'scrap_closed' else 'scrap_reopened' end, v_task.status, v_to, 'system',
         jsonb_build_object('surface', 'calendar', 'component', v_part.component, 'post_id', new.id, 'via', 'trigger'));
      perform set_config('app.event_written', v_prior, true);
    end loop;
  exception when others then
    raise warning 'calendar_scrapped_clip_tasks: % %', sqlstate, sqlerrm;
  end;
  return null;
end;
$fn$;

revoke all on function public.calendar_scrapped_clip_tasks() from public, anon, authenticated, service_role;

drop trigger if exists zzz_scrapped_clip_tasks on public.calendar_posts;
create trigger zzz_scrapped_clip_tasks
  after update of video_status, graphic_status, caption_status on public.calendar_posts
  for each row execute function public.calendar_scrapped_clip_tasks();

commit;

-- ef-auto-deploy: functions-cope-without-this
-- ARCHIVING OR RESTORING A CARD MOVES ITS TASKS IN THE SAME SAVE (docs/ops/repairs/2026-12-23-calendar-and-client-link-faults.md).
--
-- Archiving a post parks its video and thumbnail tasks in Backlog (owner, 2026-08-17; samples 2026-09-28), and restoring puts
-- each back at the exact status it had (docs/plans/2026-09-29-calendar-unarchive.md, 3.4). The browser did this after the card's
-- own save, one task at a time, so a refresh within about three seconds left the tasks where they were, with nobody told.
-- The card's row changes once, whoever archives it, so the rule lives here and the browser only checks it:
--   * the save that makes the card Archived moves its tasks to Backlog. A Canceled or Duplicate task stays: it is already off
--     everyone's list. A task already in Backlog gets its line too, which is how a restore knows it was there before;
--   * the save that makes an archived card live again follows the plan's rules, the same as src/index/186 _arxWorkItemPlan:
--     only a task still in Backlog moves; back to where the archive took it from; To do when it was in Backlog before, or when
--     there is no record; and not at all when its last move into Backlog was somebody else's.
--
-- The history lines are card_archived and card_restored, not status_change: no person moved the task, and the trial route judges
-- every status_change as somebody's decision. No Slack message goes out for either (the sender reads only the page's own lines).
-- A task that cannot be moved never stops the card: it is a warning in the log, and the page, which looks afterwards, moves it
-- itself or says so.
--
-- Nothing from before is touched by this file. Rollback:
--   drop trigger zzz_card_archive_tasks on public.calendar_posts; drop trigger zzz_card_archive_tasks on public.sample_reviews;
--   drop function public.card_archive_moves_tasks();
begin;

create or replace function public.card_archive_moves_tasks()
returns trigger language plpgsql set search_path to 'public', 'pg_temp'
as $fn$
declare
  v_surface text := case tg_table_name when 'sample_reviews' then 'sxr' else 'calendar' end;
  v_origin text := case tg_table_name when 'sample_reviews' then 'samples' else 'calendar' end;
  v_archived boolean := lower(btrim(coalesce(new.status, ''))) = 'archived';
  v_was boolean := lower(btrim(coalesce(old.status, ''))) = 'archived';
  v_part record;
  v_task public.deliverables%rowtype;
  v_since timestamptz;
  v_line record;
  v_from text;
  v_to text;
  v_prior text := coalesce(current_setting('app.event_written', true), '');
begin
  if v_archived = v_was then return null; end if;
  begin
    if v_was then
      -- When it was archived: the card's own record of it, else its last save.
      if v_surface = 'sxr' then
        select max(e.ts) into v_since from public.sample_review_events e
         where e.client = new.client and e.sample_id = new.id and e.action = 'archive';
      else
        select max(e.ts) into v_since from public.calendar_post_events e
         where e.client = new.client and e.post_id = new.id and e.action = 'archive';
      end if;
      v_since := coalesce(v_since, nullif(old.updated_at::text, '')::timestamptz) - interval '1 minute';
    end if;

    for v_part in
      select * from (values ('video', new.video_deliverable_id), ('graphic', new.graphic_deliverable_id)) p(component, id)
      where p.id is not null
    loop
      select d.* into v_task from public.deliverables d
       where d.id = v_part.id and d.client_slug = new.client and d.card_id = new.id and d.origin = v_origin
       for update;
      if not found then continue; end if;

      if v_archived then
        if v_task.status in ('canceled', 'duplicate') then continue; end if;
        v_to := 'backlog';
      else
        if v_task.status <> 'backlog' then continue; end if;
        select e.ts, e.from_status, coalesce(e.payload ->> 'surface', '') = v_surface and e.ts >= v_since as ours into v_line
          from public.deliverable_events e
         where e.deliverable_id = v_task.id and e.to_status = 'backlog' and e.action in ('status_change', 'card_archived')
         order by e.ts desc, e.id desc limit 1;
        if found and v_line.ours is not true then continue; end if;
        v_from := case when found then v_line.from_status end;
        -- An open page of before this file parks the task a second time, Backlog to Backlog: the first line has the answer.
        if v_from = 'backlog' then
          select e.from_status into v_from from public.deliverable_events e
           where e.deliverable_id = v_task.id and e.to_status = 'backlog' and e.from_status <> 'backlog'
             and e.action in ('status_change', 'card_archived') and e.payload ->> 'surface' = v_surface and e.ts >= v_since
           order by e.ts desc, e.id desc limit 1;
        end if;
        v_to := case when coalesce(v_from, '') in ('', 'backlog', 'triage') then 'todo' else v_from end;
      end if;

      perform set_config('app.event_written', '1', true);
      if v_task.status <> v_to then
        update public.deliverables set status = v_to, status_at = now() where id = v_task.id;
      end if;
      insert into public.deliverable_events
        (deliverable_id, batch_id, client_slug, actor, role, action, from_status, to_status, source, payload)
      values
        (v_task.id, v_task.batch_id, v_task.client_slug, 'SyncView', 'system',
         case when v_archived then 'card_archived' else 'card_restored' end, v_task.status, v_to, 'system',
         jsonb_build_object('surface', v_surface, 'component', v_part.component, 'post_id', new.id, 'via', 'trigger'));
      perform set_config('app.event_written', v_prior, true);
    end loop;
  exception when others then
    raise warning 'card_archive_moves_tasks: % %', sqlstate, sqlerrm;
  end;
  return null;
end;
$fn$;

revoke all on function public.card_archive_moves_tasks() from public, anon, authenticated, service_role;

drop trigger if exists zzz_card_archive_tasks on public.calendar_posts;
create trigger zzz_card_archive_tasks
  after update of status on public.calendar_posts
  for each row execute function public.card_archive_moves_tasks();

drop trigger if exists zzz_card_archive_tasks on public.sample_reviews;
create trigger zzz_card_archive_tasks
  after update of status on public.sample_reviews
  for each row execute function public.card_archive_moves_tasks();

commit;

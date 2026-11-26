-- Projects Hub v2: columns for a short, big-picture page (additive, nothing is changed or removed).
--
-- importance   'major' (default) shows on the main list; 'minor' goes in a collapsed section.
-- waiting_on   whose court the ball is in (owner stays who is responsible).
-- priority     high / medium / low, used for the filter.
-- due_date     shows as a due or overdue chip.
-- source_id    hidden match key for the agent's sync (never shown or returned by the page).
-- done_at      when it shipped, drives "Shipped this week".
-- link         one optional link per project.
--
-- Applied when:
--   select count(*) = 7 from information_schema.columns
--   where table_schema = 'public' and table_name = 'projects_hub_projects'
--     and column_name in ('importance','waiting_on','priority','due_date','source_id','done_at','link');

begin;

alter table public.projects_hub_projects
  add column if not exists importance text not null default 'major',
  add column if not exists waiting_on text,
  add column if not exists priority text,
  add column if not exists due_date date,
  add column if not exists source_id text,
  add column if not exists done_at timestamptz,
  add column if not exists link text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'projects_hub_projects_importance_check') then
    alter table public.projects_hub_projects add constraint projects_hub_projects_importance_check check (importance in ('major', 'minor'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'projects_hub_projects_priority_check') then
    alter table public.projects_hub_projects add constraint projects_hub_projects_priority_check check (priority is null or priority in ('high', 'medium', 'low'));
  end if;
end $$;

create unique index if not exists projects_hub_projects_source_id_key on public.projects_hub_projects (source_id) where source_id is not null;

commit;

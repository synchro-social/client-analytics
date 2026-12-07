-- Projects Hub tree: a project can sit under another project (additive, nothing is changed or removed).
--
-- parent_id   the project this one sits under. Null means a top level project. Any depth works
--             (project, sub-project, side thing, detail): the page draws whatever chain exists.
-- notes       free text shown when a node is opened.
-- Order among siblings is the existing sort_order column: lower number = higher priority, top down.
-- The old columns (status, importance, priority, waiting_on, due_date) stay in the table; the page no longer shows them.
--
-- Applied when:
--   select count(*) = 2 from information_schema.columns
--   where table_schema = 'public' and table_name = 'projects_hub_projects' and column_name in ('parent_id','notes');
-- projects-hub-read works before and after this file is applied (the new fields just come back empty).

begin;

alter table public.projects_hub_projects
  add column if not exists parent_id uuid references public.projects_hub_projects (id) on delete set null,
  add column if not exists notes text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'projects_hub_projects_parent_not_self') then
    alter table public.projects_hub_projects add constraint projects_hub_projects_parent_not_self check (parent_id is null or parent_id <> id);
  end if;
end $$;

create index if not exists projects_hub_projects_parent_idx on public.projects_hub_projects (parent_id, sort_order);

commit;

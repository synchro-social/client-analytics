-- Projects Hub: private tables behind the admin-only Projects Hub page.
--
-- Three small tables written directly by the owner's agent (service role) and read only by
-- the admin-gated projects-hub-read Edge Function. The shape is deliberately loose: a few
-- fixed columns the page sorts and colours by, plus a free-form `details` object per row
-- that the page lists as labelled lines, so new fields need no code change.
-- No anon or authenticated access, no runtime flag, no existing table changed.
--
-- projects-hub-read answers 500 until this file is applied, so apply it first. Applied when:
--   select to_regclass('public.projects_hub_projects') is not null;

begin;

create table if not exists public.projects_hub_projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status text not null default 'active',
  owner text,
  summary text,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  sort_order integer not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.projects_hub_projects is
  'Projects Hub: one row per ongoing project. status is free text (the page colours the common words and greys the rest); details holds any extra labelled fields.';

create table if not exists public.projects_hub_updates (
  id bigint generated always as identity primary key,
  project_id uuid not null references public.projects_hub_projects (id) on delete cascade,
  body text not null,
  kind text,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);
comment on table public.projects_hub_updates is
  'Projects Hub: one row per thing that happened on a project, newest first on the page.';
create index if not exists projects_hub_updates_project_idx on public.projects_hub_updates (project_id, created_at desc);

create table if not exists public.projects_hub_tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid references public.projects_hub_projects (id) on delete set null,
  title text not null,
  status text not null default 'todo',
  owner text,
  due_date date,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  done_at timestamptz
);
comment on table public.projects_hub_tasks is
  'Projects Hub: tasks for the This week view. status is free text; done, completed and closed count as finished.';
create index if not exists projects_hub_tasks_due_idx on public.projects_hub_tasks (due_date);

create or replace function public.projects_hub_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at = now();
  return new;
end $$;
revoke all on function public.projects_hub_touch() from public, anon, authenticated;

drop trigger if exists projects_hub_projects_touch on public.projects_hub_projects;
create trigger projects_hub_projects_touch before update on public.projects_hub_projects
  for each row execute function public.projects_hub_touch();
drop trigger if exists projects_hub_tasks_touch on public.projects_hub_tasks;
create trigger projects_hub_tasks_touch before update on public.projects_hub_tasks
  for each row execute function public.projects_hub_touch();

alter table public.projects_hub_projects enable row level security;
alter table public.projects_hub_updates enable row level security;
alter table public.projects_hub_tasks enable row level security;

revoke all on public.projects_hub_projects from public, anon, authenticated, service_role;
revoke all on public.projects_hub_updates from public, anon, authenticated, service_role;
revoke all on public.projects_hub_tasks from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.projects_hub_projects to service_role;
grant select, insert, update, delete on public.projects_hub_updates to service_role;
grant select, insert, update, delete on public.projects_hub_tasks to service_role;
revoke all on sequence public.projects_hub_updates_id_seq from public, anon, authenticated, service_role;
grant usage, select on sequence public.projects_hub_updates_id_seq to service_role;

commit;

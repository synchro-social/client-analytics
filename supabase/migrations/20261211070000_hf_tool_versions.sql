-- ef-auto-deploy: functions-cope-without-this
-- ef-auto-deploy-applied-when: select to_regclass('public.hf_tool_versions') is not null
-- Version history for the shared team tools and client kits (AI editor lane request, Sidney's yes 2026-12-11).
--
-- hf_tools keeps one row per tool name: the version that is live now, and a second save of the same name used to
-- overwrite it for good. Every save through studio_action (tool_save, tool_undo) now also writes a row here, so nothing
-- is lost. Undo = save an old version again as the newest one (tool_history lists, tool_undo brings back).
--
-- Service role only: row level security on, no policies, the browser keys read and write nothing. Rows are never
-- updated or deleted by the function (no update or delete grant). Additive and idempotent.
-- Until this is applied the function still saves tools exactly as before, just without a history.

begin;

create table if not exists public.hf_tool_versions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name ~ '^[a-z0-9][a-z0-9._-]{0,59}$'),
  version integer not null check (version >= 1),
  what text not null,
  use text not null,
  client text,
  bundle text not null,
  made_by text,
  note text,
  created_at timestamptz not null default now(),
  unique (name, version)
);

alter table public.hf_tool_versions enable row level security;
revoke all on public.hf_tool_versions from public, anon, authenticated, service_role;
grant select, insert on public.hf_tool_versions to service_role;

-- Tools that exist today become version 1 of their name.
insert into public.hf_tool_versions (name, version, what, use, client, bundle, made_by, note, created_at)
select t.name, 1, t.what, t.use, t.client, t.bundle, t.member, 'First version (as it was before versions)', t.updated_at
from public.hf_tools t
where not exists (select 1 from public.hf_tool_versions v where v.name = t.name);

commit;

-- Rollback: drop table if exists public.hf_tool_versions;

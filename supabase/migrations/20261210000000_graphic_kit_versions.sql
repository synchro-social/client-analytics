-- ef-auto-deploy: functions-cope-without-this
-- ef-auto-deploy-applied-when: select to_regclass('public.graphic_kit_versions') is not null
-- Version history for the graphic kits (AI editor lane request, 9 Dec 2026).
--
-- graphic_kits keeps one row per client: the kit that is live now. Every save through studio_action
-- (graphic_kit_save, graphic_kit_undo) also writes a row here, so nothing is ever overwritten for good.
-- Undo = save an old version again as the newest one.
--
-- Service role only: row level security on, no policies, and the browser keys read and write nothing.
-- Rows are never updated or deleted by the function (no update or delete grant). Additive and idempotent.

begin;

create table if not exists public.graphic_kit_versions (
  id uuid primary key default gen_random_uuid(),
  client_slug text not null,
  version integer not null check (version >= 1),
  kit jsonb not null,
  note text,
  made_by text,
  created_at timestamptz not null default now(),
  unique (client_slug, version)
);

alter table public.graphic_kit_versions enable row level security;
revoke all on public.graphic_kit_versions from public, anon, authenticated, service_role;
grant select, insert on public.graphic_kit_versions to service_role;

-- Kits that exist today become version 1 of their client.
insert into public.graphic_kit_versions (client_slug, version, kit, note, made_by, created_at)
select k.client_slug, 1, k.kit, 'First version (kit as it was before versions)', k.updated_by, k.updated_at
from public.graphic_kits k
where not exists (select 1 from public.graphic_kit_versions v where v.client_slug = k.client_slug);

commit;

-- Rollback: drop table if exists public.graphic_kit_versions;

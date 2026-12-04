-- ef-auto-deploy: functions-cope-without-this
-- ef-auto-deploy-applied-when: select to_regclass('public.graphic_elements') is not null and to_regclass('public.graphic_kits') is not null and exists (select 1 from storage.buckets where id = 'graphic-kits' and public = false)
-- Graphic Studio storage. Client kits and every Higgsfield element's pictures live in Supabase;
-- Higgsfield is only where things are made.
--
-- 1. PRIVATE bucket "graphic-kits". Paths: <client_slug>/elements/<element uuid>/<n>.<ext> and
--    <client_slug>/kit/... . No storage policies on purpose: with RLS on and no policy, anon and
--    authenticated can neither list, read nor write; only the service role (the Graphic Studio sync
--    and the bots) writes, and files are shared through signed links.
-- 2. Table graphic_elements: one row per element (open type list: thumbnail, carousel, highlight,
--    story, quote, photo-style, ...). No approval or status column: anyone can use any element.
-- 3. Table graphic_kits: one row per client (fonts, colours, title spec, photo sources, title rules).
--
-- Service role only: row level security on, no policies, and the browser keys read and write nothing.
-- The team reads through the gateway (service role). Nothing reads these tables yet.
-- Additive and idempotent.

begin;

insert into storage.buckets (id, name, public)
values ('graphic-kits', 'graphic-kits', false)
on conflict (id) do update set public = false;

create table if not exists public.graphic_elements (
  id uuid primary key default gen_random_uuid(),
  client_slug text not null,
  type text not null,
  display_name text not null,
  description text,
  tags jsonb not null default '{}'::jsonb,
  storage_paths text[] not null default '{}',
  higgsfield_element_id text,
  higgsfield_image_urls text[] not null default '{}',
  made_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists graphic_elements_higgsfield_element_id_key
  on public.graphic_elements (higgsfield_element_id) where higgsfield_element_id is not null;

create index if not exists graphic_elements_client_type_idx
  on public.graphic_elements (client_slug, type);

create table if not exists public.graphic_kits (
  client_slug text primary key,
  kit jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table public.graphic_elements enable row level security;
alter table public.graphic_kits enable row level security;

revoke all on public.graphic_elements, public.graphic_kits from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.graphic_elements, public.graphic_kits to service_role;

commit;

-- Rollback: delete from storage.objects where bucket_id = 'graphic-kits';
--           delete from storage.buckets where id = 'graphic-kits';
--           drop table if exists public.graphic_kits;
--           drop table if exists public.graphic_elements;

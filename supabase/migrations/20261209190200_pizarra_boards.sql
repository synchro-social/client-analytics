-- ef-auto-deploy: functions-cope-without-this
-- ef-auto-deploy-applied-when: select to_regclass('public.pizarra_boards') is not null and to_regclass('public.pizarra_board_versions') is not null
-- Pizarra boards (AI editor lane request, 9 Dec 2026): the graphics page's design board per client lives here,
-- not on a person's own account.
--
-- pizarra_boards: one row per client that has a board (the list). pizarra_board_versions: every save, as a new
-- version number; the newest is the live board and old ones are kept. Pictures and fonts are not in the table:
-- they sit in the private graphic-kits bucket under pizarra/<client_slug>/ and the board holds their paths.
--
-- Service role only: row level security on, no policies, the browser keys read and write nothing.
-- insert and select only: no update or delete grant. Additive and idempotent.

begin;

create table if not exists public.pizarra_boards (
  client_slug text primary key,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.pizarra_board_versions (
  id uuid primary key default gen_random_uuid(),
  client_slug text not null,
  version integer not null check (version >= 1),
  board jsonb not null,
  made_by text,
  created_at timestamptz not null default now(),
  unique (client_slug, version)
);

alter table public.pizarra_boards enable row level security;
alter table public.pizarra_board_versions enable row level security;
revoke all on public.pizarra_boards from public, anon, authenticated, service_role;
revoke all on public.pizarra_board_versions from public, anon, authenticated, service_role;
grant select, insert on public.pizarra_boards to service_role;
grant select, insert on public.pizarra_board_versions to service_role;

commit;

-- Rollback: drop table if exists public.pizarra_board_versions; drop table if exists public.pizarra_boards;

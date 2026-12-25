-- ef-auto-deploy: functions-cope-without-this
-- Personal staff sign-in (docs/ops/STAFF_SIGN_IN.md). Additive: two new tables only the server can read.
--   staff_logins  which Google account belongs to which person on the team list. Kept apart from
--                 team_members because the browser can read that table.
--   staff_passes  the personal passes (only their SHA-256), so each can be cancelled by itself.
-- Undo: 20261225010000_staff_passes.ROLLBACK.sql, by hand, after the functions were put back.
begin;

create table if not exists public.staff_logins (
  member_id uuid primary key references public.team_members(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and position('@' in email) > 1),
  google_sub text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint staff_logins_email_key unique (email)
);

create table if not exists public.staff_passes (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null,
  kind text not null check (kind in ('session', 'code', 'robot')),
  token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$'),
  label text check (char_length(label) <= 120),
  issued_by uuid,
  parent_id uuid references public.staff_passes(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  constraint staff_passes_member_id_fkey foreign key (member_id) references public.team_members(id) on delete cascade,
  constraint staff_passes_issued_by_fkey foreign key (issued_by) references public.team_members(id) on delete set null,
  constraint staff_passes_token_hash_key unique (token_hash),
  constraint staff_passes_session_ends check (kind <> 'session' or expires_at is not null)
);
create index if not exists staff_passes_member_idx on public.staff_passes (member_id) where revoked_at is null;
create index if not exists staff_passes_parent_idx on public.staff_passes (parent_id) where parent_id is not null;

alter table public.staff_logins enable row level security;
alter table public.staff_passes enable row level security;
revoke all on public.staff_logins, public.staff_passes from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.staff_logins to service_role;
grant select, insert, update on public.staff_passes to service_role;

comment on table public.staff_logins is 'Which Google account signs in as which person. Server only. docs/ops/STAFF_SIGN_IN.md';
comment on table public.staff_passes is 'Personal staff passes, stored as SHA-256 only. Server only. docs/ops/STAFF_SIGN_IN.md';

commit;
notify pgrst, 'reload schema';

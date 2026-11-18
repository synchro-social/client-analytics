-- read-feed tokens: one row per outside helper allowed to READ a few clients' posts
-- through the read-feed Edge Function (GET only). Only the SHA-256 of the token is
-- stored; the token itself is handed to the owner privately and never kept here.
-- Rows are added and revoked by hand with SQL. No browser role may touch this table.
--
-- The read-feed function copes without this table (every call answers 503), so it may
-- deploy before or after this file is applied. Applied when:
--   select to_regclass('public.read_feed_tokens') is not null;

create table if not exists public.read_feed_tokens (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  slugs text[] not null check (cardinality(slugs) between 1 and 20),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  last_used_at timestamptz
);

alter table public.read_feed_tokens enable row level security;

revoke all on table public.read_feed_tokens from public, anon, authenticated;
-- service_role keeps only what the function needs: read the row, stamp last_used_at.
revoke all on table public.read_feed_tokens from service_role;
grant select on table public.read_feed_tokens to service_role;
grant update (last_used_at) on table public.read_feed_tokens to service_role;

comment on table public.read_feed_tokens is
  'read-feed bearer tokens (SHA-256 only) and the client slugs each may read. GET-only feed; see docs/ops/READ_FEED.md.';

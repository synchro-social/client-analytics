-- ef-auto-deploy-applied-when: select to_regclass('public.syncmate_changes') is not null
-- SyncMate change log: one row per saved change to a SyncView card or calendar made through SyncMate
-- (supabase/functions/higgsfield-mcp, changelog.mjs): who asked (matched to the team list), what changed, and the
-- exact call that puts it back. hf_activity cannot hold this: its summary is capped at 200 characters, so a longer
-- change record was refused by the table and lost (found 21 Dec 2026).
--
-- The row is written BEFORE the change ("started") and finished after it. If it cannot be written, nothing is saved.
--
-- Access: only the higgsfield-mcp Edge Function (service role) reads, inserts and finishes rows; nobody deletes.
-- Supabase grants every new table to anon, authenticated and service_role by default, so all four are revoked.
--
-- Rollback: drop table public.syncmate_changes; (revert the function first: it refuses to save without this table).
begin;

create table if not exists public.syncmate_changes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  link_name text not null check (length(link_name) between 1 and 80),
  person text not null check (length(person) between 1 and 120),
  team_member_id text,
  action text not null check (length(action) between 1 and 60),
  client text not null check (length(client) between 1 and 120),
  state text not null default 'started' check (state in ('started', 'saved', 'partly', 'failed')),
  lines jsonb not null default '[]'::jsonb,
  results jsonb,
  undo jsonb
);

create index if not exists syncmate_changes_created_idx on public.syncmate_changes (created_at desc);
create index if not exists syncmate_changes_client_idx on public.syncmate_changes (client, created_at desc);

alter table public.syncmate_changes enable row level security;

revoke all on table public.syncmate_changes from public, anon, authenticated, service_role;
grant select, insert, update on table public.syncmate_changes to service_role;

comment on table public.syncmate_changes is
  'SyncMate change log: who changed which SyncView card or calendar entry through SyncMate, old and new values, and the call that undoes it. Written only by higgsfield-mcp (service role).';

do $assert$
declare n int; sr text;
begin
  select count(*) into n
  from pg_class c join pg_namespace s on s.oid = c.relnamespace, aclexplode(c.relacl) a
  where s.nspname = 'public' and c.relname = 'syncmate_changes'
    and a.grantee in ('anon'::regrole::oid, 'authenticated'::regrole::oid, 0::oid);
  if n <> 0 then raise exception 'syncmate_changes: a browser role holds privileges'; end if;
  select string_agg(a.privilege_type, ',' order by a.privilege_type) into sr
  from pg_class c join pg_namespace s on s.oid = c.relnamespace, aclexplode(c.relacl) a
  where s.nspname = 'public' and c.relname = 'syncmate_changes' and a.grantee = 'service_role'::regrole::oid;
  if sr is distinct from 'INSERT,SELECT,UPDATE' then
    raise exception 'syncmate_changes: service_role holds % (expected INSERT,SELECT,UPDATE)', sr;
  end if;
end
$assert$;

commit;

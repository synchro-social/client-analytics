-- ef-auto-deploy: functions-cope-without-this
-- ef-auto-deploy-applied-when: select count(*) = 1 from information_schema.tables where table_schema = 'public' and table_name = 'youtube_title_prompts'
--
-- Each client's own YouTube title prompt (17 Dec 2026), next to the caption prompt (caption_prompts) and the thumbnail
-- title prompt (thumbnail_title_prompts). Read and written only by the caption-generate function (service_role), for
-- the YouTube title tab's Generate and the prompt editor's YouTube title tab. Empty prompt = the house default in
-- caption-generate/logic.mjs. Before this is applied the function answers the default and refuses a save.
--
-- Supabase grants service_role, anon and authenticated full rights on every new object by default, so the revoke
-- names all four and service_role is then given back only what the function needs.
--
-- Rollback: drop table public.youtube_title_prompts;
begin;
set local lock_timeout = '5s';

create table if not exists public.youtube_title_prompts (
  client_slug text primary key check (char_length(client_slug) between 1 and 120),
  prompt      text not null default '' check (char_length(prompt) <= 20000),
  updated_at  timestamptz not null default now(),
  updated_by  text not null default ''
);
alter table public.youtube_title_prompts enable row level security;
revoke all on table public.youtube_title_prompts from public, anon, authenticated, service_role;
grant select, insert, update on table public.youtube_title_prompts to service_role;

do $assert$
declare n int; sr text;
begin
  select count(*) into n
  from pg_class c join pg_namespace s on s.oid = c.relnamespace,
       aclexplode(c.relacl) a
  where s.nspname = 'public' and c.relname = 'youtube_title_prompts'
    and a.grantee in ('anon'::regrole::oid, 'authenticated'::regrole::oid, 0::oid);
  if n <> 0 then raise exception 'youtube_title_prompts: a browser role holds privileges'; end if;
  select string_agg(a.privilege_type, ',' order by a.privilege_type) into sr
  from pg_class c join pg_namespace s on s.oid = c.relnamespace,
       aclexplode(c.relacl) a
  where s.nspname = 'public' and c.relname = 'youtube_title_prompts' and a.grantee = 'service_role'::regrole::oid;
  if sr is distinct from 'INSERT,SELECT,UPDATE' then
    raise exception 'youtube_title_prompts: service_role holds % (expected INSERT,SELECT,UPDATE)', sr;
  end if;
end
$assert$;

commit;

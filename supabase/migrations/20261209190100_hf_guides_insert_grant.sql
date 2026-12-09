-- ef-auto-deploy-applied-when: select has_table_privilege('service_role', 'public.hf_guides', 'INSERT')
--
-- Lets the connector (service role) write a new guide version itself, for the
-- studio_action action guide_save (one allowed topic, checked in the function).
-- A guide change is always a NEW row, so INSERT is all it needs: no UPDATE and
-- no DELETE. Browser roles still hold nothing.
--
-- Rollback: revoke insert on table public.hf_guides from service_role;
-- Written by the Connector lane 2026-12-09.
begin;

grant insert on table public.hf_guides to service_role;

do $assert$
declare n int; sr text;
begin
  select count(*) into n
  from pg_class c join pg_namespace s on s.oid = c.relnamespace, aclexplode(c.relacl) a
  where s.nspname = 'public' and c.relname = 'hf_guides'
    and a.grantee in ('anon'::regrole::oid, 'authenticated'::regrole::oid, 0::oid);
  if n <> 0 then raise exception 'hf_guides: a browser role holds privileges'; end if;
  select string_agg(a.privilege_type, ',' order by a.privilege_type) into sr
  from pg_class c join pg_namespace s on s.oid = c.relnamespace, aclexplode(c.relacl) a
  where s.nspname = 'public' and c.relname = 'hf_guides' and a.grantee = 'service_role'::regrole::oid;
  if sr is distinct from 'INSERT,SELECT' then
    raise exception 'hf_guides: service_role holds % (expected INSERT,SELECT)', sr;
  end if;
end
$assert$;

commit;

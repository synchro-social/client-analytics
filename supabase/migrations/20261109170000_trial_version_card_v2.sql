-- ef-auto-deploy: functions-cope-without-this
-- ef-auto-deploy-applied-when: select (select count(*) from information_schema.columns where table_schema = 'public' and ((table_name = 'studio_trial_versions' and column_name in ('cta', 'parts')) or (table_name = 'trial_reel_cards' and column_name in ('rules', 'swap_record', 'swap_count', 'trial_closed_at', 'card_updated_at_off', 'scheduled_at', 'card_letter', 'route_written')))) = 10 and to_regprocedure('public.trial_rules_decide(text,text,text,text,jsonb,jsonb)') is not null
--
-- Trial version card, step 1a-bis (plan docs/plans/2026-11-trial-version-card/plan.md, section 7.1: "the one list of
-- columns, ten in all", and the one SQL function). Session Trialbuild, 2026-11-09.
--
-- On studio_trial_versions (2):
--   cta     this version's call to action; null = Version A's (S4)
--   parts   per-part stamps and change notes {video, thumbnail, caption}; null = the whole version follows its one
--           status and stamps (today's meaning)
-- On trial_reel_cards (8):
--   rules                'v1' or 'v2', decided once on the first read under the trial_versions_v2 flag; null = v1
--   swap_record          the swap protocol object {attempt_id, direction, state, before, placed, steps_done, ...}
--   swap_count           bumped per pick and per Clear (the stale-save guard compares it)
--   trial_closed_at      the trial ended without a winner
--   card_updated_at_off  the card's updated_at stored at switch-off
--   scheduled_at         when the card was Scheduled from the trial strip
--   card_letter          the version whose link, thumbnail, caption and CTA are on the card ('A' to 'E'); null until
--                        rules is decided (written by trial_rules_decide, never at migration time)
--   route_written        {rv, video: {judged_id, yield, blocked}, graphic: {...}}, the placement reconcile's state
-- Every column is nullable or defaulted, so every existing row reads exactly as today.
--
-- trial_rules_decide(client, post_id, rules, card_letter, parts, seen): the only-if-null rules decision, with its
-- conversion's parts writes, in one transaction (trial-reels writes through PostgREST, which cannot do both at once).
-- It decides nothing when the switch row is missing, rules is already set, or any version named in `seen` moved since
-- the caller read it (the next read decides again; round 11 L6). It returns the rules now on the card, or null.
-- security invoker with a fixed search_path; EXECUTE for service_role only.
--
-- Why the functions cope without it: nothing reads or writes these columns or calls the function yet (step 1b and
-- later do, and their PRs say so). trial-reels reads the rows with select *, so new columns are only extra keys.
--
-- Access: tables unchanged (service_role SELECT, INSERT, UPDATE; no browser role). The function's EXECUTE is revoked
-- from public, anon, authenticated and service_role, then granted to service_role only. The block at the end reads
-- back all four roles on both tables and the function, and stops if anything is off.
--
-- How to tell it is applied: the applied-when line above answers true.
--
-- Rollback:
--   drop function if exists public.trial_rules_decide(text, text, text, text, jsonb, jsonb);
--   alter table public.studio_trial_versions drop column if exists cta, drop column if exists parts;
--   alter table public.trial_reel_cards drop column if exists rules, drop column if exists swap_record,
--     drop column if exists swap_count, drop column if exists trial_closed_at, drop column if exists card_updated_at_off,
--     drop column if exists scheduled_at, drop column if exists card_letter, drop column if exists route_written;
-- Anything written into them while live is lost; the calendar card itself is never affected.
begin;

do $first$
begin
  if to_regclass('public.trial_reel_cards') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public'
                    and table_name = 'studio_trial_versions' and column_name = 'change_part') then
    raise exception 'Apply supabase/migrations/20261102200000_trial_version_fields.sql first: the trial tables are missing or older.';
  end if;
end
$first$;

alter table public.studio_trial_versions
  add column if not exists cta text check (cta is null or length(cta) between 1 and 1000),
  add column if not exists parts jsonb check (parts is null or jsonb_typeof(parts) = 'object');

alter table public.trial_reel_cards
  add column if not exists rules text check (rules is null or rules in ('v1', 'v2')),
  add column if not exists swap_record jsonb check (swap_record is null or (jsonb_typeof(swap_record) = 'object'
    and coalesce(swap_record->>'state', '') in ('pending', 'done'))),
  add column if not exists swap_count integer not null default 0 check (swap_count >= 0),
  add column if not exists trial_closed_at timestamptz,
  add column if not exists card_updated_at_off timestamptz,
  add column if not exists scheduled_at timestamptz,
  add column if not exists card_letter text check (card_letter is null or card_letter ~ '^[A-E]$'),
  add column if not exists route_written jsonb check (route_written is null or jsonb_typeof(route_written) = 'object');

comment on column public.studio_trial_versions.cta is 'This version''s call to action (trial-reels). Null = Version A''s.';
comment on column public.studio_trial_versions.parts is 'Per-part stamps and change notes {video, thumbnail, caption} (trial-reels, v2 cards). Null = the version''s one status and stamps.';
comment on column public.trial_reel_cards.rules is 'v1 or v2, decided once on the first read under trial_versions_v2. Null = v1.';
comment on column public.trial_reel_cards.swap_record is 'The swap protocol object (pick, clear, off, drop, settle), state pending or done.';
comment on column public.trial_reel_cards.swap_count is 'Bumped per pick and per Clear; the stale-save guard compares it.';
comment on column public.trial_reel_cards.trial_closed_at is 'When the trial ended without a winner.';
comment on column public.trial_reel_cards.card_updated_at_off is 'The card''s updated_at stored at switch-off.';
comment on column public.trial_reel_cards.scheduled_at is 'When the card was Scheduled from the trial strip.';
comment on column public.trial_reel_cards.card_letter is 'The version whose four fields are on the card. Null until rules is decided.';
comment on column public.trial_reel_cards.route_written is 'The placement reconcile''s state {rv, video, graphic}.';

create or replace function public.trial_rules_decide(p_client text, p_post_id text, p_rules text, p_card_letter text, p_parts jsonb, p_seen jsonb)
returns text
language plpgsql
security invoker
set search_path = public, pg_temp
as $fn$
declare
  v_rules text;
  v_moved int;
  v_id uuid;
begin
  if p_rules is null or p_rules not in ('v1', 'v2') then raise exception 'rules_invalid'; end if;
  if p_card_letter is not null and p_card_letter !~ '^[A-E]$' then raise exception 'card_letter_invalid'; end if;
  if p_rules = 'v1' and coalesce(p_parts, '{}'::jsonb) <> '{}'::jsonb then raise exception 'v1_writes_no_parts'; end if;
  if p_parts is not null and jsonb_typeof(p_parts) <> 'object' then raise exception 'parts_invalid'; end if;
  if p_seen is not null and jsonb_typeof(p_seen) <> 'object' then raise exception 'seen_invalid'; end if;

  select c.rules into v_rules from public.trial_reel_cards c
   where lower(c.client) = lower(p_client) and c.post_id = p_post_id
   for update;
  if not found then return null; end if;
  if v_rules is not null then return v_rules; end if;

  -- Every version the caller read, locked, then compared with what it read: a version that moved decides nothing.
  perform 1 from public.studio_trial_versions v
   where v.id in (select s.key::uuid from jsonb_each_text(coalesce(p_seen, '{}'::jsonb)) s)
   order by v.id for update;
  select count(*) into v_moved
    from jsonb_each_text(coalesce(p_seen, '{}'::jsonb)) s
    left join public.studio_trial_versions v on v.id = s.key::uuid
   where v.id is null or v.updated_at is distinct from s.value::timestamptz;
  if v_moved > 0 then return null; end if;

  -- The conversion writes only versions the caller read, and only of this card.
  for v_id in select e.key::uuid from jsonb_each(coalesce(p_parts, '{}'::jsonb)) e loop
    if not (coalesce(p_seen, '{}'::jsonb) ? v_id::text) then raise exception 'parts_for_unread_version'; end if;
  end loop;
  update public.studio_trial_versions v
     set parts = e.value, updated_at = now()
    from jsonb_each(coalesce(p_parts, '{}'::jsonb)) e
   where v.id = e.key::uuid and lower(v.client) = lower(p_client) and v.post_id = p_post_id;

  update public.trial_reel_cards c
     set rules = p_rules, card_letter = p_card_letter, updated_at = now()
   where lower(c.client) = lower(p_client) and c.post_id = p_post_id;
  return p_rules;
end
$fn$;

comment on function public.trial_rules_decide(text, text, text, text, jsonb, jsonb) is
  'trial-reels only (service role): decide a trial card''s rules once, with the v2 conversion''s parts, in one transaction.';

revoke all on function public.trial_rules_decide(text, text, text, text, jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.trial_rules_decide(text, text, text, text, jsonb, jsonb) to service_role;

-- Read back what each role holds, so "unchanged" and "service role only" are measured, not assumed.
do $assert$
declare n int; sr text; t text; fn oid := 'public.trial_rules_decide(text,text,text,text,jsonb,jsonb)'::regprocedure;
begin
  foreach t in array array['trial_reel_cards', 'studio_trial_versions'] loop
    select count(*) into n
    from pg_class c join pg_namespace s on s.oid = c.relnamespace, aclexplode(c.relacl) a
    where s.nspname = 'public' and c.relname = t
      and a.grantee in ('anon'::regrole::oid, 'authenticated'::regrole::oid, 0::oid);
    if n <> 0 then raise exception '%: a browser role (anon, authenticated or public) holds privileges', t; end if;
    select string_agg(a.privilege_type, ',' order by a.privilege_type) into sr
    from pg_class c join pg_namespace s on s.oid = c.relnamespace, aclexplode(c.relacl) a
    where s.nspname = 'public' and c.relname = t and a.grantee = 'service_role'::regrole::oid;
    if sr is distinct from 'INSERT,SELECT,UPDATE' then
      raise exception '%: service_role holds % (expected INSERT,SELECT,UPDATE)', t, sr;
    end if;
    select count(*) into n from pg_attribute where attrelid = ('public.' || t)::regclass and attacl is not null;
    if n <> 0 then raise exception '%: % column(s) carry their own privileges', t, n; end if;
  end loop;
  select count(*) into n from pg_proc p, aclexplode(p.proacl) a
   where p.oid = fn and a.grantee in ('anon'::regrole::oid, 'authenticated'::regrole::oid, 0::oid);
  if n <> 0 then raise exception 'trial_rules_decide: a browser role or public holds EXECUTE'; end if;
  if not has_function_privilege('service_role', fn, 'EXECUTE') then raise exception 'trial_rules_decide: service_role cannot EXECUTE'; end if;
  if (select prosecdef from pg_proc where oid = fn) then raise exception 'trial_rules_decide must be security invoker'; end if;
end
$assert$;

commit;

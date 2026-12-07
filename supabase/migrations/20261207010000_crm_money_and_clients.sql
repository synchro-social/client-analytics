-- ef-auto-deploy-applied-when: select count(*) = 5 from information_schema.columns where table_schema = 'public' and table_name = 'crm_people' and column_name in ('client_slug', 'contract_signed_at', 'first_paid_at', 'onboarding_sent_at', 'funnel')
--
-- Leads CRM: money fields and the link from a lead to a client (HubSpot exit,
-- steps 1 and 2). New columns on crm_people:
--
--   client_slug         which public.clients row this person became (text, no
--                       foreign key: clients.slug has no unique constraint; the
--                       crm-leads function checks the slug exists). Partial
--                       unique index: one person per client.
--   contract_signed_at  when the contract was signed
--   first_paid_at       when the first invoice was paid
--   onboarding_sent_at  when the onboarding email went out
--   funnel              'ai' or 'normal'
--
-- deal_value and external_ids (HubSpot contact and deal ids) already exist.
-- The crm-leads function and its shared core in this merge READ these columns,
-- so the function does NOT cope without this migration: the deploy lane holds
-- crm-leads until the probe on line 1 answers true, or until Lighthouse applies
-- this and runs the merge lane by hand with migrations_applied
-- (docs/ops/EF_AUTO_DEPLOY.md). To tell it is applied: the line-1 query is true.
--
-- crm_apply_change is re-created from 20261102100000_crm_booked_call_tracking.sql
-- with patch keys for the five new fields plus deal_value. The timeline gets one
-- new row kind, deal_set, so each change is logged like the other fields.
-- crm_merge_people is re-created from 20261027233000_crm_merge_and_referrals.sql
-- so a merge keeps the dropped person's client link, money dates and call fields
-- (rollback: re-run that function from the older file).
--
-- Grants: revoke from public, anon, authenticated and service_role, then grant
-- execute to service_role only, as before. Table grants on crm_people already
-- cover new columns.
--
-- Rollback:
--   drop index if exists public.crm_people_client_slug_uq;
--   alter table public.crm_people drop column client_slug, drop column contract_signed_at,
--     drop column first_paid_at, drop column onboarding_sent_at, drop column funnel;
--   (then re-run the crm_apply_change definition from 20261102100000_crm_booked_call_tracking.sql
--    and put back its crm_events_kind_check once no row uses deal_set)
begin;

alter table public.crm_people add column if not exists client_slug text
  check (client_slug is null or length(client_slug) <= 120);
alter table public.crm_people add column if not exists contract_signed_at timestamptz;
alter table public.crm_people add column if not exists first_paid_at timestamptz;
alter table public.crm_people add column if not exists onboarding_sent_at timestamptz;
alter table public.crm_people add column if not exists funnel text
  check (funnel is null or funnel in ('ai', 'normal'));
create unique index if not exists crm_people_client_slug_uq on public.crm_people (client_slug) where client_slug is not null;

alter table public.crm_events drop constraint if exists crm_events_kind_check;
alter table public.crm_events add constraint crm_events_kind_check check (kind in ('created', 'imported', 'stage_changed', 'owner_changed', 'next_step_set', 'note', 'lost_reason_set', 'tags_changed', 'message_sent', 'reply', 'call',
  'booked', 'opted_out', 'call_at_set', 'timezone_set', 'call_outcome', 'enrolled', 'enrolment_paused', 'enrolment_resumed', 'step_skipped', 'enrolment_stopped', 'enrolment_completed', 'send_failed', 'send_skipped',
  'merged', 'call_tracking_set', 'deal_set'));

create or replace function public.crm_apply_change(p_id uuid, p_expected_version integer, p_patch jsonb, p_actor text, p_events jsonb)
returns setof public.crm_people
language plpgsql security invoker set search_path = public as $$
declare
  r public.crm_people;
  e jsonb;
begin
  update public.crm_people set
    stage = case when p_patch ? 'stage' then p_patch->>'stage' else stage end,
    owner = case when p_patch ? 'owner' then nullif(p_patch->>'owner', '') else owner end,
    next_step = case when p_patch ? 'next_step' then nullif(p_patch->>'next_step', '') else next_step end,
    next_step_due = case when p_patch ? 'next_step_due' then nullif(p_patch->>'next_step_due', '')::date else next_step_due end,
    lost_reason = case when p_patch ? 'lost_reason' then nullif(p_patch->>'lost_reason', '') else lost_reason end,
    tags = case when p_patch ? 'tags' then array(select jsonb_array_elements_text(p_patch->'tags')) else tags end,
    call_at = case when p_patch ? 'call_at' then nullif(p_patch->>'call_at', '')::timestamptz else call_at end,
    timezone = case when p_patch ? 'timezone' then nullif(p_patch->>'timezone', '') else timezone end,
    opted_out_at = case when p_patch ? 'opted_out' then (case when (p_patch->>'opted_out')::boolean then coalesce(opted_out_at, now()) end) else opted_out_at end,
    source_ad = case when p_patch ? 'source_ad' then nullif(p_patch->>'source_ad', '') else source_ad end,
    call_showed = case when p_patch ? 'call_showed' then (p_patch->>'call_showed')::boolean else call_showed end,
    call_outcome = case when p_patch ? 'call_outcome' then nullif(p_patch->>'call_outcome', '') else call_outcome end,
    cash_collected = case when p_patch ? 'cash_collected' then nullif(p_patch->>'cash_collected', '')::numeric else cash_collected end,
    deal_value = case when p_patch ? 'deal_value' then nullif(p_patch->>'deal_value', '')::numeric else deal_value end,
    client_slug = case when p_patch ? 'client_slug' then nullif(p_patch->>'client_slug', '') else client_slug end,
    contract_signed_at = case when p_patch ? 'contract_signed_at' then nullif(p_patch->>'contract_signed_at', '')::timestamptz else contract_signed_at end,
    first_paid_at = case when p_patch ? 'first_paid_at' then nullif(p_patch->>'first_paid_at', '')::timestamptz else first_paid_at end,
    onboarding_sent_at = case when p_patch ? 'onboarding_sent_at' then nullif(p_patch->>'onboarding_sent_at', '')::timestamptz else onboarding_sent_at end,
    funnel = case when p_patch ? 'funnel' then nullif(p_patch->>'funnel', '') else funnel end,
    state_version = state_version + 1,
    updated_at = now()
  where id = p_id and state_version = p_expected_version
  returning * into r;
  if not found then return; end if;
  for e in select * from jsonb_array_elements(coalesce(p_events, '[]'::jsonb)) loop
    insert into public.crm_events (person_id, kind, channel, actor, sequence_id, detail)
    values (p_id, e->>'kind', nullif(e->>'channel', ''), coalesce(p_actor, ''), nullif(e->>'sequence_id', '')::uuid, coalesce(e->'detail', '{}'::jsonb));
  end loop;
  return next r;
end
$$;

revoke all on function public.crm_apply_change(uuid, integer, jsonb, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.crm_apply_change(uuid, integer, jsonb, text, jsonb) to service_role;

-- Merging two people keeps the dropped person's client link and money dates (the kept person's
-- own values win; the dropped row's link is cleared first so the unique index allows the move).
create or replace function public.crm_merge_people(p_keep uuid, p_drop uuid, p_actor text)
returns setof public.crm_people
language plpgsql security definer set search_path = public as $$
declare
  k public.crm_people;
  d public.crm_people;
  stage_rank text[] := array['to_contact', 'contacted', 'replied', 'call1_booked', 'no_show', 'call1_done', 'call2_done', 'nurture', 'lost', 'won'];
begin
  if p_keep is null or p_drop is null or p_keep = p_drop then
    raise exception 'merge needs two different people';
  end if;
  select * into k from public.crm_people where id = p_keep for update;
  select * into d from public.crm_people where id = p_drop for update;
  if k.id is null or d.id is null then
    raise exception 'person not found';
  end if;

  -- Free the duplicate's unique contact keys before the kept person takes them.
  update public.crm_people set email = null, phone = null, instagram_handle = null, client_slug = null where id = p_drop;

  update public.crm_people set
    display_name = case when btrim(display_name) = '' then d.display_name else display_name end,
    email = coalesce(email, d.email),
    phone = coalesce(phone, d.phone),
    instagram_handle = coalesce(instagram_handle, d.instagram_handle),
    niche = coalesce(niche, d.niche),
    source_id = coalesce(source_id, d.source_id),
    stage = case when array_position(stage_rank, d.stage) > array_position(stage_rank, stage) then d.stage else stage end,
    owner = coalesce(owner, d.owner),
    next_step = coalesce(next_step, d.next_step),
    next_step_due = coalesce(next_step_due, d.next_step_due),
    lost_reason = coalesce(lost_reason, d.lost_reason),
    tags = array(select distinct t from unnest(tags || d.tags) t order by t),
    timezone = coalesce(timezone, d.timezone),
    call_at = coalesce(call_at, d.call_at),
    opted_out_at = coalesce(opted_out_at, d.opted_out_at),
    external_ids = d.external_ids || external_ids,
    deal_value = coalesce(deal_value, d.deal_value),
    client_slug = coalesce(client_slug, d.client_slug),
    contract_signed_at = coalesce(contract_signed_at, d.contract_signed_at),
    first_paid_at = coalesce(first_paid_at, d.first_paid_at),
    onboarding_sent_at = coalesce(onboarding_sent_at, d.onboarding_sent_at),
    funnel = coalesce(funnel, d.funnel),
    source_ad = coalesce(source_ad, d.source_ad),
    call_showed = coalesce(call_showed, d.call_showed),
    call_outcome = coalesce(call_outcome, d.call_outcome),
    cash_collected = coalesce(cash_collected, d.cash_collected),
    created_at = least(created_at, d.created_at),
    state_version = state_version + 1,
    updated_at = now()
  where id = p_keep;

  -- Enrolments: move across, unless the kept person is already in that sequence.
  update public.crm_enrolments e set status = 'stopped', stop_reason = 'merged', updated_at = now()
    where e.person_id = p_drop and e.status = 'active'
      and exists (select 1 from public.crm_enrolments x where x.person_id = p_keep and x.sequence_id = e.sequence_id and x.status = 'active');
  update public.crm_enrolments set person_id = p_keep, updated_at = now() where person_id = p_drop;

  perform set_config('crm.merging', 'on', true);
  update public.crm_events set person_id = p_keep where person_id = p_drop;
  perform set_config('crm.merging', 'off', true);

  insert into public.crm_events (person_id, kind, channel, actor, detail)
    values (p_keep, 'merged', 'system', left(coalesce(p_actor, ''), 80),
      jsonb_build_object('merged_name', d.display_name, 'merged_id', d.id::text, 'merged_created_at', d.created_at)
        || case when d.client_slug is not null and d.client_slug is distinct from k.client_slug then jsonb_build_object('merged_client_slug', d.client_slug) else '{}'::jsonb end);

  delete from public.crm_people where id = p_drop;
  return query select * from public.crm_people where id = p_keep;
end
$$;

revoke all on function public.crm_merge_people(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.crm_merge_people(uuid, uuid, text) to service_role;

commit;

-- ef-auto-deploy: functions-cope-without-this
-- History on every card, and a problem list without a page (docs/ops/SITE_LOGGING.md).
--
-- card_history_v1(surface, client, card): one list of what happened to a card, newest first, from the records that
-- already exist: the card's own ledger, its work items' ledger, the notes, the caption versions, the change journal and
-- the posts made from it. The same change is often in two of them, once with the person's name and once without: within 15
-- seconds the row with the name wins. Read by caption-generate (?action=card_history) for staff only, never a client link.
--
-- site_problems_v1(days): what went wrong lately, one line per problem: refused or lost saves, posts that did not go out,
-- Slack notices that were not sent and scheduled jobs that failed. Asked by Claude or a supervisor; no page reads it.
--
-- staff_names_v1: who had the problem, when a staff page reports one itself.
--
-- Until this is applied the history answers "not available" and problem reports are kept without the name.
-- Undo: drop function public.site_problems_v1(integer), public.card_history_v1(text,text,text,integer),
--       public.production_write_refusal_name_v1(uuid,text), public.site_post_parts_v1(); drop table write_refusal_diagnostics.staff_names_v1;
--       public.card_history_kept_v1 only while it is empty: after a clean-up it is the only copy of what it holds.

-- 1. THE HISTORY ------------------------------------------------------------------------------------------------------
-- What the history needs from old journal rows, kept when those are cleaned up (20261223190000). Empty until then.
create table if not exists public.card_history_kept_v1 (
  journal_id bigint not null, field text not null, at timestamptz not null, relation_name text not null,
  client text not null, card_id text not null, was text, now text,
  primary key (journal_id, field)
);
create index if not exists card_history_kept_card_idx on public.card_history_kept_v1 (client, card_id);
alter table public.card_history_kept_v1 enable row level security;
revoke all on public.card_history_kept_v1 from public, anon, authenticated, service_role;

-- A work item's status word as the calendar shows it. Unlike production_native_calendar_status_map it names every status.
create or replace function public.card_history_status_word_v1(p_status text)
returns text language sql immutable set search_path to 'pg_catalog' as $function$
  select case lower(btrim(coalesce(p_status, '')))
    when '' then null
    when 'backlog' then 'Backlog'
    when 'todo' then 'To Do'
    when 'in_progress' then 'In Progress'
    when 'smm_approval' then 'For SMM Approval'
    when 'alfred_review' then 'Alfred Review'
    when 'rocio_approval' then 'Rocio Approval'
    when 'video_review' then 'Video Review'
    when 'kasper_approval' then 'Kasper Approval'
    when 'client_approval' then 'Client Approval'
    when 'tweak' then 'Tweaks Needed'
    when 'approved' then 'Approved'
    when 'scheduled' then 'Scheduled'
    when 'posted' then 'Posted'
    when 'canceled' then 'Canceled'
    when 'duplicate' then 'Duplicate'
    else p_status
  end
$function$;

-- Notes are kept as text on the card: anything that is not a list reads as no notes.
create or replace function public.card_history_notes_v1(p_notes text)
returns jsonb language plpgsql immutable set search_path to 'pg_catalog' as $function$
declare v jsonb;
begin
  if coalesce(p_notes, '') = '' then return '[]'::jsonb; end if;
  v := p_notes::jsonb;
  return case when jsonb_typeof(v) = 'array' then v else '[]'::jsonb end;
exception when others then
  return '[]'::jsonb;
end
$function$;

create or replace function public.card_history_time_v1(p_time text)
returns timestamptz language plpgsql stable set search_path to 'pg_catalog' as $function$
begin
  return nullif(btrim(coalesce(p_time, '')), '')::timestamptz;
exception when others then
  return null;
end
$function$;

-- One line per network of a post made on the Post page. instagram_uploads holds the first network ticked (options.network
-- when it is not Instagram), Facebook in options.facebook and the others in options.networks.
create or replace function public.site_post_parts_v1()
returns table (at timestamptz, updated_at timestamptz, by_name text, place text, status text, error text, client text, title text, card_id text, card_client text)
language sql stable set search_path to 'pg_catalog' as $function$
  select coalesce(t.posted_at, t.updated_at, t.created_at), t.updated_at, t.created_by, 'tiktok', t.status, t.error, t.client, t.title,
    t.options_json ->> 'card_id', t.options_json ->> 'card_client'
  from public.tiktok_uploads t
  union all
  select coalesce(g.posted_at, g.updated_at, g.created_at), g.updated_at, g.created_by, p.place, p.status, p.error, g.client, g.title,
    g.options ->> 'card_id', g.options ->> 'card_client'
  from public.instagram_uploads g, lateral (
    select coalesce(nullif(g.options ->> 'network', ''), 'instagram') as place, g.status, g.error
    union all
    select 'facebook', g.options #>> '{facebook,status}', g.options #>> '{facebook,error}' where jsonb_typeof(g.options -> 'facebook') = 'object'
    union all
    select n.key, n.value ->> 'status', n.value ->> 'error'
    from jsonb_each(case when jsonb_typeof(g.options -> 'networks') = 'object' then g.options -> 'networks' else '{}'::jsonb end) n
    where jsonb_typeof(n.value) = 'object') p
  where p.status is not null
$function$;

create or replace function public.card_history_v1(p_surface text, p_client text, p_card text, p_limit integer default 400)
returns table (at timestamptz, who text, role text, kind text, part text, was text, now text, note text, source text)
language sql stable security definer set search_path to 'pg_catalog' as $function$
with card as (
  select to_jsonb(c) as r from public.calendar_posts c where p_surface = 'calendar' and c.client = p_client and c.id = p_card
  union all
  select to_jsonb(s) from public.sample_reviews s where p_surface = 'sxr' and s.client = p_client and s.id = p_card
),
items as (
  select d.id, case when d.team = 'graphics' then 'graphic' else 'video' end as part
  from public.deliverables d
  where d.client_slug = p_client and exists (select 1 from card)
    and ((d.card_id = p_card and d.origin = case when p_surface = 'sxr' then 'samples' else 'calendar' end)
      or d.id in (select v from card, lateral (values (r ->> 'video_deliverable_id'), (r ->> 'graphic_deliverable_id')) x(v)))
),
ledger_rows as (
  select e.ts, e.actor, e.role, e.action, e.component, e.from_status, e.to_status, e.source, coalesce(e.payload, '{}'::jsonb) as p
  from public.calendar_post_events e where p_surface = 'calendar' and e.client = p_client and e.post_id = p_card
  union all
  select e.ts, e.actor, e.role, e.action, e.component, e.from_status, e.to_status, e.source, coalesce(e.payload, '{}'::jsonb)
  from public.sample_review_events e where p_surface = 'sxr' and e.client = p_client and e.sample_id = p_card
),
ledger as (
  select l.ts, l.action, l.component, l.from_status, l.to_status, l.source, l.p,
    case when l.p ->> 'by' is not null then l.p ->> 'by'
         when l.role = 'system' or l.actor ~ '^(system|staff|client):' or lower(l.actor) = 'client' then null
         else nullif(btrim(l.actor), '') end as who,
    case when l.role = 'system' or l.actor like 'system:%' then 'system'
         when l.actor like 'client:%' or lower(l.actor) = 'client' then 'client'
         else nullif(l.role, '') end as who_role
  from ledger_rows l
),
-- Who changed a field. The ledger is readable with the page's public key, so its row holds the field's name and never a
-- value; the values are in the change journal, which only the server reads. The two are joined below.
named as (
  select l.ts, l.p ->> 'field' as field, l.who, l.who_role from ledger l where l.action = 'field_change'
),
journal as (
  select j.recorded_at as at, f.k as field, nullif(j.row_before ->> f.k, '') as was, nullif(j.row_after ->> f.k, '') as now
  from public.card_change_journal j,
    lateral unnest(array['scheduled_date', 'name', 'asset_url', 'thumbnail_url', 'cta', 'platforms', 'youtube_title', 'creative_direction']) f(k)
  where j.relation_name = case when p_surface = 'sxr' then 'sample_reviews' else 'calendar_posts' end
    and md5(j.entity_key_after::text) = md5(jsonb_build_object('id', p_card, 'client', p_client)::text)
    and j.operation = 'UPDATE' and f.k = any (j.changed_columns)
    and coalesce(j.row_before ->> f.k, '') <> coalesce(j.row_after ->> f.k, '')
  union all
  -- the same, from journal rows that were cleaned up (20261223190000)
  select k.at, k.field, k.was, k.now from public.card_history_kept_v1 k
  where k.relation_name = case when p_surface = 'sxr' then 'sample_reviews' else 'calendar_posts' end
    and k.client = p_client and k.card_id = p_card
),
work as (
  select e.ts, e.actor, e.role, e.action, e.from_status, e.to_status, e.source, coalesce(e.payload, '{}'::jsonb) as p, i.part
  from items i join public.deliverable_events e on e.deliverable_id = i.id
),
comments as (
  select c.* , i.part as item_part from items i join public.production_comments c on c.deliverable_id = i.id
),
-- rank: of two rows about the same change, the lower one is kept (a row with a name always beats one without)
raw as (
  -- the card's own ledger
  select l.ts as at,
    l.who,
    l.who_role as role,
    case when l.action = 'status_change' then 'status'
         when l.action = 'create' then 'created'
         when l.action = 'archive' then 'archived'
         when l.action = 'kasper_approve' then 'kasper_approved'
         when l.action in ('urgent_ping', 'kasper_urgent_ping') then 'urgent'
         when l.action like 'approve\_%' then 'approved'
         else 'trial' end as kind,
    l.component as part,
    case when l.source = 'native-bridge' then public.card_history_status_word_v1(l.p ->> 'native_from_status')
         else nullif(l.from_status, '') end as was,
    case when l.source = 'native-bridge' then public.card_history_status_word_v1(l.p ->> 'native_to_status')
         when l.action like 'trial\_%' then regexp_replace(l.action, '^trial_', '')
         else nullif(l.to_status, '') end as now,
    case when l.action like 'trial\_%' then coalesce(l.p ->> 'words', nullif(concat_ws(': ', l.p ->> 'label', l.p ->> 'to_word'), ''), l.p ->> 'scheduled_date') end as note,
    'card'::text as source, 2 as rnk
  from ledger l
  where l.action in ('status_change', 'create', 'archive', 'kasper_approve', 'urgent_ping', 'kasper_urgent_ping')
     or l.action like 'approve\_%'
     or (l.action like 'trial\_%' and l.action !~ '_begin$' and l.action not in ('trial_carried', 'trial_caption_follows'))
  union all
  -- its video's and thumbnail's work items
  select w.ts,
    case when w.source = 'system' then null else nullif(btrim(w.actor), '') end,
    case when w.source = 'system' then 'system' else nullif(w.role, '') end,
    case w.action when 'status_change' then 'status' when 'due_change' then 'due' when 'assignee_change' then 'assigned'
      when 'attachment_change' then 'field' when 'title_change' then 'field' when 'description_change' then 'brief'
      when 'comment_delete' then 'note_deleted' when 'comment_resolve' then 'note_done' else 'note_reopened' end,
    case w.action when 'attachment_change' then case w.part when 'graphic' then 'thumbnail_url' else 'asset_url' end
      when 'title_change' then 'name' else w.part end,
    case w.action when 'status_change' then public.card_history_status_word_v1(w.from_status)
      when 'attachment_change' then nullif(w.p ->> 'from_file_url', '') end,
    case w.action when 'status_change' then public.card_history_status_word_v1(w.to_status)
      when 'attachment_change' then coalesce(nullif(w.p ->> 'to_file_url', ''), w.p #>> '{outbound,payload,url}')
      when 'title_change' then w.p #>> '{outbound,payload,title}'
      when 'due_change' then w.p #>> '{outbound,payload,due_date}'
      when 'assignee_change' then (select m.name from public.team_members m where m.id::text = w.p #>> '{outbound,payload,assignee_id}') end,
    case when w.action like 'comment\_%' then left(w.p #>> '{comment,body}', 2000) end,
    'work', 1
  from work w
  where w.action in ('status_change', 'due_change', 'assignee_change', 'attachment_change', 'title_change', 'description_change',
    'comment_delete', 'comment_resolve', 'comment_unresolve')
  union all
  -- notes on the video and the thumbnail
  select coalesce(c.source_created_at, c.created_at), nullif(btrim(c.author_name), ''), nullif(c.role, ''),
    case when c.parent_id is null then 'note' else 'reply' end, coalesce(nullif(c.component, ''), c.item_part),
    case when c.deleted_at is not null then 'deleted' end, c.audience, left(c.body, 2000), 'note', 1
  from comments c
  union all
  -- notes kept on the card itself: the caption's, the title's, and older ones
  select public.card_history_time_v1(n ->> 'created_at'), nullif(btrim(n ->> 'author'), ''), nullif(n ->> 'role', ''),
    case when nullif(n ->> 'parent_id', '') is null then 'note' else 'reply' end, x.part,
    case when n ->> 'deleted' = 'true' then 'deleted' end, n ->> 'audience', left(n ->> 'body', 2000), 'note', 2
  from card, lateral (values ('video', r ->> 'video_tweaks'), ('graphic', r ->> 'graphic_tweaks'), ('caption', r ->> 'caption_tweaks'),
    ('title', r ->> 'title_tweaks')) x(part, notes), lateral jsonb_array_elements(public.card_history_notes_v1(x.notes)) n
  where jsonb_typeof(n) = 'object'
    and not exists (select 1 from comments c where c.id = n ->> 'id' or c.native_comment_id = n ->> 'id')
  union all
  -- captions: who and how; the words themselves are in the caption history
  select v.created_at, case when lower(v.actor) = 'client' then null else nullif(btrim(v.actor), '') end,
    case when lower(v.actor) = 'client' then 'client' else nullif(v.actor_role, '') end,
    'caption', v.field, null, v.kind, v.note, 'caption', 1
  from public.caption_versions v
  where p_surface = 'calendar' and v.client = p_client and v.post_id = p_card and v.kind <> 'backfill'
  union all
  -- dates, titles, links and the like: the values from the journal (since 17 Sep 2026), the person from the ledger
  select j.at, n.who, n.who_role, 'field', j.field, j.was, j.now, null, 'journal', 3
  from journal j left join lateral (
    select x.who, x.who_role from named x where x.field = j.field and x.ts between j.at - interval '15 seconds' and j.at + interval '15 seconds'
    order by abs(extract(epoch from x.ts - j.at)), x.ts limit 1) n on true
  union all
  -- a named change without its values is still told
  select n.ts, n.who, n.who_role, 'field', n.field, null, null, 'values_unknown', 'card', 4
  from named n where not exists (select 1 from journal j where j.field = n.field and j.at between n.ts - interval '15 seconds' and n.ts + interval '15 seconds')
  union all
  -- posts made from this card on the Post page
  select u.at, nullif(btrim(u.by_name), ''), null, 'post', u.place, null, u.status, nullif(u.error, ''), 'post', 1
  from public.site_post_parts_v1() u
  where p_surface = 'calendar' and u.card_id = p_card and u.card_client = p_client
),
keyed as (
  select x.*, row_number() over (order by x.at, x.rnk, x.kind, x.part, x.now) as rn,
    case when x.who is not null then 0 when x.role is not null then 1 else 2 end as anon,
    case when x.kind = 'status' and x.now in ('Backlog', 'To Do') then 'In Progress' else coalesce(x.now, '') end as val
  from raw x where x.at is not null
)
select k.at, k.who, k.role, k.kind, k.part,
  coalesce(k.was, (select o.was from keyed o where k.kind = 'field' and o.kind = 'field' and o.part = k.part and o.val = k.val
    and o.was is not null and o.at between k.at - interval '15 seconds' and k.at + interval '15 seconds' limit 1)) as was,
  k.now, k.note, k.source
from keyed k
where not (k.kind in ('status', 'field', 'due', 'assigned') and exists (
    select 1 from keyed o where o.kind = k.kind and o.part is not distinct from k.part and o.val = k.val and o.rn <> k.rn
      and o.at between k.at - interval '15 seconds' and k.at + interval '15 seconds'
      and (o.anon, o.rnk, o.rn) < (k.anon, k.rnk, k.rn)))
  -- the card's overall word follows its parts, and an approval's own line repeats the status it set
  and not (k.kind in ('approved', 'kasper_approved') and exists (
    select 1 from keyed o where o.kind = 'status' and (k.kind = 'kasper_approved' or o.part is not distinct from k.part)
      and o.at between k.at - interval '15 seconds' and k.at + interval '15 seconds'))
  and not (k.kind = 'status' and k.part is null and exists (
    select 1 from keyed o where (o.kind = 'status' and o.part is not null or o.kind = 'created')
      and o.at between k.at - interval '15 seconds' and k.at + interval '15 seconds'))
  and not (k.kind = 'status' and k.was is not distinct from k.now)
  -- a new card's first words are part of its creation
  and not (k.kind = 'status' and k.was is null and exists (
    select 1 from keyed o where o.kind = 'created' and o.at between k.at - interval '15 seconds' and k.at + interval '15 seconds'))
order by k.at desc, k.rn desc
limit least(greatest(coalesce(p_limit, 400), 1), 1000)
$function$;

-- 2. WHO HAD A SAVE PROBLEM -------------------------------------------------------------------------------------------
-- A staff page's own report carries its role only. The name is added beside it, best effort, after the report is kept.
-- In a table of its own: receipts_v1 compares whole rows to know a retry, so a new column there would refuse every retry.
create table if not exists write_refusal_diagnostics.staff_names_v1 (
  attempt_id uuid primary key references write_refusal_diagnostics.receipts_v1 (attempt_id) on delete cascade,
  staff_name text not null check (length(staff_name) <= 80)
);
alter table write_refusal_diagnostics.staff_names_v1 enable row level security;
revoke all on write_refusal_diagnostics.staff_names_v1 from public, anon, authenticated, service_role;

create or replace function public.production_write_refusal_name_v1(p_attempt_id uuid, p_name text)
returns boolean language plpgsql security definer set search_path to 'pg_catalog' as $function$
declare v_name text;
begin
  -- Only a name on the team list is ever stored.
  select m.name into v_name from public.team_members m where lower(btrim(m.name)) = lower(btrim(coalesce(p_name, ''))) limit 1;
  if v_name is null then return false; end if;
  insert into write_refusal_diagnostics.staff_names_v1 (attempt_id, staff_name)
    select r.attempt_id, left(v_name, 80) from write_refusal_diagnostics.receipts_v1 r
    where r.attempt_id = p_attempt_id and r.origin = 'browser_claim' and r.staff_role is not null
      and r.recorded_at > now() - interval '5 minutes'
    on conflict (attempt_id) do nothing;
  return found;
end
$function$;

-- 3. THE PROBLEM LIST --------------------------------------------------------------------------------------------------
-- changed_since: the card was changed again after the problem, so it probably sorted itself out; null when unknown.
create or replace function public.site_problems_v1(p_days integer default 7)
returns table (last_at timestamptz, first_at timestamptz, times bigint, problem text, reason text, who text, client text,
  card text, card_id text, changed_since timestamptz)
language plpgsql stable security definer set search_path to 'pg_catalog' as $function$
declare v_from timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 7), 1), 30));
begin
  -- Saves that were refused or never reached the server. Left out: test robots, a page asking what a role may see, a
  -- reload while a save was running and a second press (nothing was lost by either).
  return query
  with r as (
    select x.recorded_at, coalesce(x.attempts, 1) as n, x.surface, coalesce(x.ui_action, x.operation) as act, x.code, x.detail,
      coalesce(m.name, s.staff_name, x.staff_role, case when x.claimed_page = 'client_link' or x.principal_kind = 'client' then 'client' end, 'unknown') as person,
      x.card_ref, x.identifiers ->> 'id' as id_hash, x.identifiers ->> 'card' as card_hash, x.identifiers ->> 'client_slug' as client_hash
    from write_refusal_diagnostics.receipts_v1 x left join public.team_members m on m.id = x.member_id
      left join write_refusal_diagnostics.staff_names_v1 s on s.attempt_id = x.attempt_id
    where x.recorded_at >= v_from and x.traffic is distinct from 'automation'
      and x.code not in ('description_scope_forbidden', 'asset_scope_forbidden')
      and coalesce(x.ui_action, '') !~ '(reload_mid_save|double_click)$'
  ),
  h as (
    select encode(sha256(convert_to(d.id, 'UTF8')), 'hex') as hash, d.id, d.client_slug, d.title, d.card_id, d.origin
    from public.deliverables d where exists (select 1 from r where r.id_hash is not null)
  ),
  k as (select encode(sha256(convert_to(c.slug, 'UTF8')), 'hex') as hash, c.slug from public.clients c),
  g as (
    select max(r.recorded_at) as l, min(r.recorded_at) as f, sum(r.n)::bigint as n, r.surface, r.act, r.code, max(r.detail) as detail, r.person,
      coalesce(h.id, r.card_ref) as ref, r.card_hash, coalesce(h.client_slug, k.slug) as cl, max(h.title) as title, max(h.card_id) as cid,
      case when r.surface = 'sxr' or h.origin = 'samples' then 'sxr' else 'calendar' end as kind
    from r left join h on h.hash = r.id_hash or h.id = r.card_ref left join k on k.hash = r.client_hash
    group by r.surface, r.act, r.code, r.person, coalesce(h.id, r.card_ref), r.card_hash, coalesce(h.client_slug, k.slug), 14
  )
  select g.l, g.f, g.n, 'A save did not land (' || g.surface || ', ' || g.act || ')',
    case when g.detail is null or g.detail = g.code then g.code else g.code || ': ' || g.detail end, g.person,
    coalesce(g.cl, c.client), coalesce(c.name, g.title), coalesce(g.cid, c.id, g.ref),
    greatest((select max(e.ts) from public.deliverable_events e where e.deliverable_id = g.ref and e.ts > g.l),
      (select max(e.ts) from public.calendar_post_events e where g.kind = 'calendar' and e.client = c.client and e.post_id = c.id and e.ts > g.l),
      (select max(e.ts) from public.sample_review_events e where g.kind = 'sxr' and e.client = c.client and e.sample_id = c.id and e.ts > g.l))
  from g left join lateral (
    -- The card, on its own surface and for its own client. Two clients can have the same card id: without a client, a card
    -- is named only when one card alone has that id.
    select min(p.client) as client, min(p.id) as id, min(p.name) as name from (
      select x.client, x.id, x.name from public.calendar_posts x where g.kind = 'calendar' and (g.cl is null or x.client = g.cl)
        and (x.id = coalesce(g.cid, g.ref) or (g.cl is not null and coalesce(g.cid, g.ref) is null and encode(sha256(convert_to(x.id, 'UTF8')), 'hex') = g.card_hash))
      union all
      select x.client, x.id, x.name from public.sample_reviews x where g.kind = 'sxr' and (g.cl is null or x.client = g.cl)
        and (x.id = coalesce(g.cid, g.ref) or (g.cl is not null and coalesce(g.cid, g.ref) is null and encode(sha256(convert_to(x.id, 'UTF8')), 'hex') = g.card_hash))
    ) p having count(*) = 1) c on true;

  -- Posts that did not go out, or have been on their way for more than an hour.
  return query
  select u.updated_at, u.updated_at, 1::bigint, case when u.status = 'failed' then 'A post did not go out (' else 'A post is stuck on its way (' end
      || coalesce(('{"tiktok":"TikTok","instagram":"Instagram","facebook":"Facebook","youtube":"YouTube","linkedin":"LinkedIn"}'::jsonb) ->> u.place, u.place) || ')',
    coalesce(nullif(u.error, ''), u.status), u.by_name, u.client, u.title, u.card_id, null::timestamptz
  from public.site_post_parts_v1() u
  where u.updated_at >= v_from
    and (u.status = 'failed' or (u.status in ('queued', 'uploading', 'processing') and u.updated_at < now() - interval '1 hour'));

  -- Slack notices that were not sent.
  return query
  select max(n.created_at), min(n.created_at), count(*), 'A Slack message was not sent (' || n.kind || ', ' || n.state || ')',
    coalesce(n.last_failure_code, 'no channel or person to send it to'), max(m.name), n.client_slug, max(d.title), max(d.card_id), null::timestamptz
  from public.production_notification_intents n
    left join public.team_members m on m.id = n.intended_member_id left join public.deliverables d on d.id = n.deliverable_id
  where n.created_at >= v_from
    and (n.state in ('blocked', 'unknown') or (n.state in ('pending', 'retryable') and n.created_at < now() - interval '1 hour'))
  group by n.kind, n.state, n.last_failure_code, n.client_slug, n.deliverable_id;

  -- Scheduled jobs that failed.
  if to_regclass('cron.job_run_details') is not null then
    return query execute $q$
      select max(d.end_time), min(d.end_time), count(*), 'A scheduled job failed (' || j.jobname || ')', left(max(d.return_message), 300),
        null::text, null::text, null::text, null::text,
        (select max(ok.end_time) from cron.job_run_details ok where ok.jobid = j.jobid and ok.status = 'succeeded' and ok.end_time > max(d.end_time))
      from cron.job_run_details d join cron.job j on j.jobid = d.jobid
      where d.end_time >= $1 and d.status = 'failed' group by j.jobid, j.jobname $q$ using v_from;
  end if;
end
$function$;

revoke all on function public.card_history_status_word_v1(text), public.card_history_notes_v1(text), public.card_history_time_v1(text), public.site_post_parts_v1(),
  public.card_history_v1(text, text, text, integer), public.production_write_refusal_name_v1(uuid, text), public.site_problems_v1(integer)
  from public, anon, authenticated, service_role;
grant execute on function public.card_history_v1(text, text, text, integer), public.production_write_refusal_name_v1(uuid, text),
  public.site_problems_v1(integer) to service_role;

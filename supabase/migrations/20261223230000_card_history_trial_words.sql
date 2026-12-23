-- ef-auto-deploy: functions-cope-without-this
-- The history of a card (20261223180000, OPEN_REPAIRS 933): a trial video's line says which status it got, and whether it was
-- the video, its thumbnail or its caption. The ledger held both; the query read the status from one of its two places only.
-- Replaces one function, touches no row, safe to run twice.
-- Undo: run the card_history_v1 part of 20261223180000 again.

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
    case when l.action like 'trial\_%' and l.p ->> 'part' <> '' then case l.p ->> 'part' when 'thumbnail' then 'graphic' else l.p ->> 'part' end
         else l.component end as part,
    case when l.source = 'native-bridge' then public.card_history_status_word_v1(l.p ->> 'native_from_status')
         else nullif(l.from_status, '') end as was,
    case when l.source = 'native-bridge' then public.card_history_status_word_v1(l.p ->> 'native_to_status')
         when l.action like 'trial\_%' then regexp_replace(l.action, '^trial_', '')
         else nullif(l.to_status, '') end as now,
    case when l.action like 'trial\_%' then coalesce(l.p ->> 'words', nullif(concat_ws(': ', l.p ->> 'label',
      coalesce(nullif(l.p ->> 'to_word', ''), case when l.action = 'trial_status' then nullif(l.to_status, '') end)), ''), l.p ->> 'scheduled_date') end as note,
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

revoke all on function public.card_history_v1(text, text, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.card_history_v1(text, text, text, integer) to service_role;

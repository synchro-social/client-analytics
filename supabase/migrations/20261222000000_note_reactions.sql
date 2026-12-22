-- Emoji reactions on notes (owner, 21 Dec 2026). They live on the card, next to its own copy of the notes, so every page
-- that shows the card (the client's too) has them without another read. One entry per person and emoji:
--   {"n": [note ids], "e": "❤️", "m": team member id, "by": name, "at": time}
-- A note can be known by two ids (its saved row and the id it was typed under), so an entry keeps both.
-- updated_at is left alone on purpose: calendar-card-write refuses a save made from an older version of the card, and a
-- heart must never cost a teammate their status change.
-- ef-auto-deploy-applied-when: select count(*) = 2 from information_schema.columns where table_schema = 'public' and column_name = 'note_reactions' and table_name in ('calendar_posts', 'sample_reviews')
-- Undo: first revert the merge and let production-comments deploy (it reads the column), then: drop function public.note_reaction_set(text, text, text, text[], text, uuid, text, boolean);
--       alter table public.calendar_posts drop column note_reactions; alter table public.sample_reviews drop column note_reactions;
begin;
set local lock_timeout = '5s';
alter table public.calendar_posts add column if not exists note_reactions jsonb not null default '[]'::jsonb;
alter table public.sample_reviews add column if not exists note_reactions jsonb not null default '[]'::jsonb;

-- Adds or takes back one person's emoji on one note, under the card's row lock. Null: no such card.
create or replace function public.note_reaction_set(
  p_surface text, p_client text, p_card text, p_ids text[], p_emoji text, p_member uuid, p_name text, p_on boolean
) returns jsonb
language plpgsql
set search_path = pg_catalog, public
as $fn$
declare
  v_table text := case p_surface when 'calendar' then 'calendar_posts' when 'sxr' then 'sample_reviews' end;
  v_now jsonb;
  v_next jsonb;
begin
  if v_table is null or coalesce(cardinality(p_ids), 0) not between 1 and 4 then raise exception 'note_reaction_invalid'; end if;
  execute format('select note_reactions from public.%I where id = $1 and client = $2 for update', v_table)
    into v_now using p_card, p_client;
  if v_now is null then return null; end if;
  select coalesce(jsonb_agg(r order by o), '[]'::jsonb) into v_next
    from jsonb_array_elements(v_now) with ordinality t(r, o)
   where not (r ->> 'e' = p_emoji and r ->> 'm' = p_member::text and (r -> 'n') ?| p_ids);
  if p_on then
    if jsonb_array_length(v_next) >= 500 then raise exception 'note_reaction_full'; end if;
    v_next := v_next || jsonb_build_array(jsonb_build_object('n', to_jsonb(p_ids), 'e', p_emoji, 'm', p_member, 'by', p_name, 'at', now()));
  end if;
  execute format('update public.%I set note_reactions = $1 where id = $2 and client = $3', v_table)
    using v_next, p_card, p_client;
  return v_next;
end
$fn$;
revoke all on function public.note_reaction_set(text, text, text, text[], text, uuid, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.note_reaction_set(text, text, text, text[], text, uuid, text, boolean) to service_role;
commit;

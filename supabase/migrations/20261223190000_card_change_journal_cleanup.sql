-- ef-auto-deploy: functions-cope-without-this
-- Rows of card_change_journal older than 90 days may be deleted (owner's yes, 2026-12-23, because card history stays).
-- docs/ops/SITE_LOGGING.md, "Cleaning the change journal". THIS FILE DELETES NOTHING. It needs 20261223180000 first.
--
-- card_change_journal_cleanup_v1(rows): one step. It copies what card_history_v1 reads from those rows to
-- card_history_kept_v1, deletes them, and answers how many it deleted. Run by hand until it answers 0.
--
-- The journal stays unchangeable: its guard lets a DELETE through only inside a step, and only of a row older than 90
-- days. No trigger is switched off, so card saves are never blocked or left unrecorded while it runs.
-- Undo: drop function public.card_change_journal_cleanup_v1(integer), and restore card_change_journal_immutable() from
--       migrations/2026-09-05-card-change-journal.sql. Deleted rows do not come back.

create or replace function public.card_change_journal_immutable()
returns trigger language plpgsql set search_path to 'pg_catalog' as $function$
begin
  if tg_op = 'DELETE' and tg_level = 'ROW' and current_setting('syncview.journal_cleanup', true) = 'on' then
    if old.recorded_at < now() - interval '90 days' then return old; end if;
  end if;
  raise exception using errcode = '55000', message = 'card_change_journal_immutable';
end;
$function$;
revoke all on function public.card_change_journal_immutable() from public, anon, authenticated, service_role;

create or replace function public.card_change_journal_cleanup_v1(p_rows integer default 5000)
returns integer language plpgsql set search_path to 'pg_catalog' as $function$
declare v_ids bigint[]; v_deleted integer;
begin
  select array_agg(x.id) into v_ids from (
    select j.id from public.card_change_journal j where j.recorded_at < now() - interval '90 days'
    order by j.recorded_at limit least(greatest(coalesce(p_rows, 5000), 1), 20000)) x;
  if v_ids is null then return 0; end if;
  -- The same lines, by the same rule, as the journal part of card_history_v1.
  insert into public.card_history_kept_v1 (journal_id, field, at, relation_name, client, card_id, was, now)
    select j.id, f.k, j.recorded_at, j.relation_name, j.entity_key_after ->> 'client', j.entity_key_after ->> 'id',
      nullif(j.row_before ->> f.k, ''), nullif(j.row_after ->> f.k, '')
    from public.card_change_journal j,
      lateral unnest(array['scheduled_date', 'name', 'asset_url', 'thumbnail_url', 'cta', 'platforms', 'youtube_title', 'creative_direction']) f(k)
    where j.id = any (v_ids) and j.relation_name in ('calendar_posts', 'sample_reviews') and j.operation = 'UPDATE'
      and f.k = any (j.changed_columns) and coalesce(j.row_before ->> f.k, '') <> coalesce(j.row_after ->> f.k, '')
    on conflict (journal_id, field) do nothing;
  perform set_config('syncview.journal_cleanup', 'on', true);
  delete from public.card_change_journal where id = any (v_ids);
  get diagnostics v_deleted = row_count;
  perform set_config('syncview.journal_cleanup', 'off', true);
  return v_deleted;
end
$function$;
revoke all on function public.card_change_journal_cleanup_v1(integer) from public, anon, authenticated, service_role;

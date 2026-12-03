-- ef-auto-deploy: functions-cope-without-this
-- ef-auto-deploy-applied-when: select to_regprocedure('public.production_comment_read_open(text,text)') is not null
--
-- Faster comment reads: two new service-role-only functions that let production-comments do in
-- ONE database call what it did in several one after another.
--
--   production_comment_read_open(actor, deliverable)
--     takes one read from the actor's budget (the existing production_comment_read_budget_take),
--     and ONLY when allowed looks up the card's id, client, team, origin and card id. Budget first,
--     card second, exactly as before; a refused budget never looks anything up.
--   production_comment_read_page(actor, kind, deliverable, limit, before..., client_only)
--     writes the allow audit row (the existing production_comment_read_authorize) and THEN reads
--     the page, in that order, in one transaction. If the audit row cannot be written the call
--     fails and no comment is returned.
--
-- The function code decides WHO may read (policy stays in TypeScript, unchanged) and falls back to
-- the old step by step calls while these functions are missing, so it can deploy before this runs.
-- The comment count stays a separate fail-open call in the function (a slow count must not take the
-- page down). Service role only: all four roles are named in the revoke. Additive and idempotent.

create or replace function public.production_comment_read_open(p_actor_key text, p_deliverable_id text)
returns jsonb language plpgsql security definer set search_path to 'public'
as $fn$
declare
  v_budget jsonb;
  v_target jsonb;
begin
  v_budget := public.production_comment_read_budget_take(p_actor_key);
  if coalesce(v_budget ->> 'allowed', 'false') <> 'true' then
    return v_budget;
  end if;
  begin
    select jsonb_build_object('id', d.id, 'client_slug', d.client_slug, 'team', d.team,
                              'origin', d.origin, 'card_id', d.card_id)
      into v_target
      from public.deliverables d
     where d.id = p_deliverable_id;
  exception when others then
    -- The budget was taken; the caller answers 500 target_lookup_failed, as the step by step path did.
    return v_budget || jsonb_build_object('target_error', true);
  end;
  return v_budget || jsonb_build_object('target', v_target);
end;
$fn$;

create or replace function public.production_comment_read_page(
  p_actor_key text, p_auth_kind text, p_deliverable_id text, p_limit integer,
  p_before_created_at timestamptz, p_before_id text, p_client_only boolean)
returns jsonb language plpgsql security definer set search_path to 'public'
as $fn$
declare
  v_rows jsonb;
  v_auth jsonb;
begin
  if p_limit is null or p_limit < 1 or p_limit > 200 then
    raise exception 'invalid production comment page limit';
  end if;
  -- Audit first: when the allow audit row cannot be written nothing is read and no comment is returned.
  begin
    v_auth := public.production_comment_read_authorize(p_actor_key, p_auth_kind, p_deliverable_id);
    if coalesce(v_auth ->> 'ok', 'false') <> 'true' or coalesce(v_auth ->> 'authorized', 'false') <> 'true' then
      return jsonb_build_object('ok', false, 'error', 'audit_unavailable');
    end if;
  exception when others then
    -- No audit row, no comments: the caller answers read_authorization_unavailable, as before.
    return jsonb_build_object('ok', false, 'error', 'audit_unavailable');
  end;
  select coalesce(jsonb_agg(row_json order by created_at desc, id desc), '[]'::jsonb)
    into v_rows
    from (
      select c.created_at, c.id, jsonb_build_object(
      'id', c.id,
      'native_comment_id', c.native_comment_id,
      'deliverable_id', c.deliverable_id,
      'batch_id', c.batch_id,
      'client_slug', c.client_slug,
      'team', c.team,
      'linear_issue_uuid', c.linear_issue_uuid,
      'linear_identifier', c.linear_identifier,
      'linear_comment_id', c.linear_comment_id,
      'parent_id', c.parent_id,
      'thread_root_id', c.thread_root_id,
      'linear_parent_comment_id', c.linear_parent_comment_id,
      'linear_thread_root_id', c.linear_thread_root_id,
      'author_key', c.author_key,
      'author_member_id', c.author_member_id,
      'linear_author_id', c.linear_author_id,
      'author_name', c.author_name,
      'role', c.role,
      'transport_actor', c.transport_actor,
      'transport_role', c.transport_role,
      'transport_linear_user_id', c.transport_linear_user_id,
      'body', c.body,
      'body_format', c.body_format,
      'attachments', c.attachments,
      'audience', c.audience,
      'component', c.component,
      'is_tweak', c.is_tweak,
      'round', c.round,
      'origin', c.origin,
      'source', c.source,
      'source_created_at', c.source_created_at,
      'source_updated_at', c.source_updated_at,
      'edited_at', c.edited_at,
      'deleted_at', c.deleted_at,
      'deleted_by_key', c.deleted_by_key,
      'deleted_by_name', c.deleted_by_name,
      'resolved_at', c.resolved_at,
      'resolved_by_key', c.resolved_by_key,
      'resolved_by_name', c.resolved_by_name,
      'version', c.version,
      'created_at', c.created_at,
      'updated_at', c.updated_at,
      'ingested_at', c.ingested_at) as row_json
        from public.production_comments c
       where c.deliverable_id = p_deliverable_id
         and (not coalesce(p_client_only, false) or c.audience = 'client')
         and (p_before_created_at is null
              or c.created_at < p_before_created_at
              or (c.created_at = p_before_created_at and c.id < p_before_id))
       order by c.created_at desc, c.id desc
       limit p_limit + 1
    ) page;
  return jsonb_build_object('ok', true, 'rows', v_rows);
end;
$fn$;

revoke all on function public.production_comment_read_open(text, text) from public, anon, authenticated, service_role;
revoke all on function public.production_comment_read_page(text, text, text, integer, timestamptz, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.production_comment_read_open(text, text) to service_role;
grant execute on function public.production_comment_read_page(text, text, text, integer, timestamptz, text, boolean) to service_role;

-- Rollback: drop function if exists public.production_comment_read_open(text, text);
--           drop function if exists public.production_comment_read_page(text, text, text, integer, timestamptz, text, boolean);

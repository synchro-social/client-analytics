-- Creatives (designers, editors) may change the assignee of a sub-issue on
-- their own team, e.g. a designer hands a thumbnail to the graphics bot.
-- Owner request 2026-12-15. The team match is enforced by production-write
-- (staffOperationAllowed); these two guards only widened their role list.
-- Without it, production-write refuses a creative assignee change with
-- assignment_scope_forbidden (no worse than today), so functions cope without it.
-- Applied check: select pg_get_functiondef('public.production_assignment_context'::regproc) like '%''designer''%';
-- ef-auto-deploy: functions-cope-without-this

CREATE OR REPLACE FUNCTION public.production_assignment_context(p_expected jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_receipt public.mirror_outbox; v_epoch text; v_dedup text := p_expected->>'dedup_key';
begin
  if p_expected->>'entity' is distinct from 'deliverable' or p_expected->>'operation' is distinct from 'assignee'
     or coalesce(p_expected->>'actor','')='' or coalesce(p_expected->>'role','') not in ('admin','smm','designer','editor')
     or not exists(select 1 from public.deliverables where id=p_expected->>'entity_id'
       and client_slug=p_expected->>'client_slug' and team=p_expected->>'team') then
    raise exception 'assignment_scope_forbidden';
  end if;
  if coalesce(v_dedup,'')<>'' then
    if coalesce(p_expected->>'intent_fingerprint','')='' then raise exception 'idempotency_conflict'; end if;
    select * into v_receipt from public.mirror_outbox where dedup_key=v_dedup;
    if found then
      if v_receipt.entity is distinct from p_expected->>'entity'
         or v_receipt.entity_id is distinct from p_expected->>'entity_id'
         or v_receipt.operation is distinct from p_expected->>'operation'
         or v_receipt.client_slug is distinct from p_expected->>'client_slug'
         or v_receipt.team is distinct from p_expected->>'team'
         or v_receipt.actor is distinct from p_expected->>'actor'
         or v_receipt.role is distinct from p_expected->>'role'
         or v_receipt.test_only is distinct from (p_expected->>'test_only')::boolean
         or v_receipt.legacy_parity is distinct from (p_expected->>'legacy_parity')::boolean
         or v_receipt.payload->>'_intent_fingerprint' is distinct from p_expected->>'intent_fingerprint' then
        raise exception 'idempotency_conflict';
      end if;
      v_epoch := coalesce(v_receipt.payload->>'_native_assignment_epoch','');
      if v_epoch<>'' and (v_receipt.status is distinct from 'skipped'
         or v_receipt.linear_result->>'native_assignment' is distinct from 'true') then
        raise exception 'idempotency_conflict';
      end if;
      -- A provider receipt remains provider debt; HOLD must not let its retry
      -- schedule new egress. This check never relabels or mutates that receipt.
      if v_epoch='' then perform public.production_assignment_epoch(p_expected->>'team'); end if;
      return jsonb_build_object('contract','existing-assignment-v1','epoch',v_epoch,'replay',true);
    end if;
  end if;
  v_epoch := public.production_assignment_epoch(p_expected->>'team');
  if v_epoch<>'' then
    if (p_expected->>'legacy_parity')::boolean is distinct from false then
      raise exception 'assignment_authority_unavailable';
    end if;
    perform public.production_assert_authority(p_expected->>'client_slug',p_expected->>'team',
      coalesce((p_expected->>'test_only')::boolean,false),false);
  end if;
  return jsonb_build_object('contract','existing-assignment-v1','epoch',v_epoch,'replay',false);
end; $function$;

CREATE OR REPLACE FUNCTION public.production_native_assignment_receipt_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_epoch text;
begin
  if tg_op='DELETE' then
    if coalesce(old.payload->>'_native_assignment_epoch','')<>'' then raise exception 'native_assignment_receipt_retained'; end if;
    return old;
  end if;
  if tg_op='UPDATE' then
    if new.payload->>'_native_assignment_epoch' is distinct from old.payload->>'_native_assignment_epoch' then
      raise exception 'idempotency_conflict';
    end if;
    if coalesce(old.payload->>'_native_assignment_epoch','')<>''
       and (to_jsonb(new)-'updated_at') is distinct from (to_jsonb(old)-'updated_at') then
      raise exception 'idempotency_conflict';
    end if;
    return new;
  end if;
  if new.operation<>'assignee' or new.dedup_key not like 'write-ui:assignee:deliverable:%' then
    if new.payload ? '_native_assignment_epoch' then raise exception 'assignment_authority_unavailable'; end if;
    return new;
  end if;
  v_epoch := public.production_assignment_epoch(new.team);
  if v_epoch is distinct from coalesce(new.payload->>'_native_assignment_epoch','') then
    raise exception 'assignment_authority_unavailable';
  end if;
  if v_epoch<>'' then
    if new.entity<>'deliverable' or new.legacy_parity or new.role not in ('admin','smm','designer','editor')
       or coalesce(new.payload->>'_intent_fingerprint','')='' then raise exception 'assignment_scope_forbidden'; end if;
    perform public.production_assert_authority(new.client_slug,new.team,new.test_only,false);
    new.status := 'skipped'; new.processed_at := clock_timestamp(); new.next_retry_at := null;
    new.linear_result := jsonb_build_object('native_assignment',true,'epoch',v_epoch);
    new.last_error := null;
  end if;
  return new;
end; $function$;

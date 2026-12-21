-- ef-auto-deploy: functions-cope-without-this
-- Storage report for SyncMate (studio_action storage_report) and its Monday note to the owner.
-- Read only: it counts files, it never deletes one or changes a delete date. The delete dates come from
-- client_vault_due_footage, the same rule the daily cleanup uses.
-- Until this is applied the action answers "not set up yet" and nothing else changes.
-- Undo: select cron.unschedule('vault-storage-note-weekly'); drop function public.vault_storage_report();

create or replace function public.vault_storage_report()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with uploader as (
    select distinct on (l.path) l.path, l.who
    from public.client_vault_log l
    where l.action in ('save_text', 'upload_link') and l.path is not null
    order by l.path, l.at desc
  )
  select jsonb_build_object(
    'files', (select coalesce(jsonb_agg(jsonb_build_array(o.name, coalesce((o.metadata->>'size')::bigint, 0), o.created_at, u.who)), '[]'::jsonb)
      from storage.objects o left join uploader u on u.path = o.name
      where o.bucket_id = 'client-vault'),
    'buckets', (select coalesce(jsonb_agg(to_jsonb(b)), '[]'::jsonb) from (
      select bucket_id as bucket, count(*) as files, coalesce(sum((metadata->>'size')::bigint), 0) as bytes,
             coalesce(sum((metadata->>'size')::bigint) filter (where created_at > now() - interval '7 days'), 0) as added_7d
      from storage.objects group by bucket_id) b),
    'due_7d', (select coalesce(jsonb_agg(distinct d.client || '/' || d.shoot), '[]'::jsonb) from public.client_vault_due_footage(30, 60, 7) d),
    'dated', (select coalesce(jsonb_agg(distinct d.client || '/' || d.shoot), '[]'::jsonb) from public.client_vault_due_footage(30, 60, 3650) d),
    'clients', (select coalesce(jsonb_object_agg(c.slug, c.display_name), '{}'::jsonb) from public.clients c),
    'before', (select jsonb_build_object('at', w.at, 'vault_bytes', w.report->'storage'->'vault_bytes',
                 'project_bytes', w.report->'storage'->'project_bytes')
      from public.vault_watch_log w
      where w.at <= now() - interval '6 days 23 hours' and w.report->'storage' is not null
      order by w.at desc limit 1),
    'usage', (select coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) from (
      select who, action, count(*) as n from public.client_vault_log
      where at > now() - interval '7 days' group by who, action) a),
    'download_links', (select coalesce(jsonb_agg(to_jsonb(h)), '[]'::jsonb) from (
      select coalesce(nullif(who, ''), member_name) as who, count(*) as n from public.hf_activity
      where created_at > now() - interval '7 days' and ok and tool = 'studio_action' and summary like '[vault\_download\_link]%'
      group by 1) h)
  );
$$;

revoke all on function public.vault_storage_report() from public, anon, authenticated, service_role;
grant execute on function public.vault_storage_report() to service_role;

-- Mondays 14:30 UTC (8:30 AM Costa Rica), after the daily check at 14:17. Same key as that check.
do $do$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.schedule('vault-storage-note-weekly', '30 14 * * 1', $cron$
      select net.http_post(
        url := 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/higgsfield-mcp/storage-note',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'x-vault-watch-key', (select decrypted_secret from vault.decrypted_secrets where name = 'vault_watch_key' limit 1)),
        body := '{}'::jsonb,
        timeout_milliseconds := 60000)
    $cron$);
  end if;
end
$do$;

-- ef-auto-deploy: functions-cope-without-this
-- CC ADDRESSES FOR THE MONTHLY CHECK-IN EMAIL (docs/ops/repairs/2026-12-30-monthly-check-in-list.md).
-- monthly_checkin_send_v1 gains cc_list: the row's CC addresses, comma separated, or empty while its cc_on switch is off.
-- Nothing else about who gets the email changes, and the view keeps its rights: server only.
-- The addresses are typed in by hand, never here: this repository is public.
begin;

create or replace view public.monthly_checkin_send_v1 with (security_invoker = true) as
  select l.client_slug,
         coalesce(btrim(l.greet_as), c.display_name) as client_name,
         lower(btrim(p.email)) as email,
         case when l.cc_on then array_to_string(l.cc_emails, ',') else '' end as cc_list
    from public.monthly_checkin_list l
    join public.clients c on c.slug = l.client_slug
    join public.client_profiles p on p.slug = l.client_slug
   where l.wants_email and c.active and c.kind = 'client' and p.archived_at is null
     and btrim(coalesce(p.email, '')) <> '';

revoke all on public.monthly_checkin_send_v1 from public, anon, authenticated, service_role;
grant select on public.monthly_checkin_send_v1 to service_role;

commit;

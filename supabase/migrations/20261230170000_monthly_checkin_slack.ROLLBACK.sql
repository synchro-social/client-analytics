-- Undo 20261230170000_monthly_checkin_slack.sql, by hand. FIRST put the n8n workflow "Clients, Monthly Check-in" back on the
-- version with no Slack step. The list and its Slack settings stay.
begin;
drop view if exists public.monthly_checkin_send_v1;
create view public.monthly_checkin_send_v1 with (security_invoker = true) as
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

-- Undo 20261230150000_monthly_checkin_list.sql, by hand. FIRST put the n8n workflow "Clients, Monthly Check-in" back on its
-- earlier version, or its next run fails. The list is lost: copy it first.
begin;
drop view if exists public.monthly_checkin_send_v1;
drop table if exists public.monthly_checkin_list;
commit;

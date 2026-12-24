-- Undo 20261224050000_client_onboarding_list.sql, by hand. Everything typed into the list is lost: copy the two tables
-- first. Leads, sales forms, client records and the calendar are untouched; no function or page uses the list.
begin;
drop view if exists public.client_onboarding_missing_v1;
drop view if exists public.client_onboarding_list_v1;
drop table if exists public.client_onboarding_dates;
drop table if exists public.client_onboarding_tracker;
drop function if exists public.client_onboarding_workday(date, integer);
commit;

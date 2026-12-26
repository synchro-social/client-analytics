-- Rollback of 20261225180000_crm_hub_facts.sql. The rows go with the table: export them first.
begin;
drop table if exists public.crm_hub_facts;
commit;

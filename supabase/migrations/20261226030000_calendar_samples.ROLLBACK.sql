-- Undo of 20261226030000_calendar_samples.sql. The page and calendar-card-write cope without the column.
-- It drops the sample marks: a card made as a sample becomes a normal post with no day, still never posted by itself.
begin;
set local lock_timeout = '5s';   -- a busy table refuses this instead of queueing everybody's saves behind it
drop trigger if exists trg_calendar_posts_sample on public.calendar_posts;
drop function if exists public.calendar_sample_keep_v1();
do $$
declare
  d text := pg_get_viewdef(to_regclass('public.client_resource_status_v1'));
  n text;
begin
  if d is null then return; end if;   -- a throwaway database without the onboarding list
  -- The view first, or the column cannot be dropped: samples_present reads the old samples table alone again.
  n := regexp_replace(d, '\(\(EXISTS \( SELECT 1\s+FROM (?:public\.)?sample_reviews sr\s+WHERE \(sr\.client = p\.slug\)\)\) OR \(EXISTS \( SELECT 1\s+FROM (?:public\.)?calendar_posts sp\s+WHERE \(\(sp\.client = p\.slug\) AND \(sp\.sample = ''1''::text\)\)\)\)\) AS samples_present',
    '(EXISTS ( SELECT 1 FROM public.sample_reviews sr WHERE (sr.client = p.slug))) AS samples_present');
  if n = d and d like '%sp.sample%' then raise exception 'client_resource_status_v1 is not as expected'; end if;
  if n <> d then execute 'create or replace view public.client_resource_status_v1 with (security_invoker = false) as ' || n; end if;
end $$;
alter table public.calendar_posts drop column if exists sample;
commit;

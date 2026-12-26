-- ef-auto-deploy: functions-cope-without-this
-- ef-auto-deploy-applied-when: select count(*) = 1 from information_schema.columns where table_schema = 'public' and table_name = 'calendar_posts' and column_name = 'sample'
--
-- Samples live in the calendar (26 Dec 2026). sample = '1' marks a card that a new client reviews like a post and that is
-- never posted. Text like every other field of the card, because the saving function writes text. NULL or '' is a post.
--
-- The one rule kept here, for every writer: a sample has no day. Without a day nothing can post a card by itself
-- (calendar_auto_posted_due asks for one) and no list of dated posts can hold it. A save that gives it one keeps the rest.
--
-- The onboarding list's "samples" line (client_resource_status_v1.samples_present) also counts these cards.
begin;
set local lock_timeout = '5s';   -- a busy table refuses this instead of queueing everybody's saves behind it
alter table public.calendar_posts add column if not exists sample text;

create or replace function public.calendar_sample_keep_v1()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.sample = '1' then new.scheduled_date := ''; end if;
  return new;
end;
$$;
revoke all on function public.calendar_sample_keep_v1() from public, anon, authenticated, service_role;

drop trigger if exists trg_calendar_posts_sample on public.calendar_posts;
create trigger trg_calendar_posts_sample
  before insert or update on public.calendar_posts
  for each row when (new.sample = '1')
  execute function public.calendar_sample_keep_v1();

-- The view is changed in place from what is live, so nothing else in it can move. create or replace keeps its grants.
do $$
declare
  d text := pg_get_viewdef(to_regclass('public.client_resource_status_v1'));
  n text;
begin
  if d is null then return; end if;   -- a throwaway database without the onboarding list
  if d like '%sp.sample%' then return; end if;
  n := regexp_replace(d, '\(EXISTS \( SELECT 1\s+FROM (?:public\.)?sample_reviews sr\s+WHERE \(sr\.client = p\.slug\)\)\) AS samples_present',
    '((EXISTS ( SELECT 1 FROM public.sample_reviews sr WHERE (sr.client = p.slug))) OR (EXISTS ( SELECT 1 FROM public.calendar_posts sp WHERE ((sp.client = p.slug) AND (sp.sample = ''1''::text))))) AS samples_present');
  if n = d then raise exception 'client_resource_status_v1 is not as expected: samples_present not found'; end if;
  execute 'create or replace view public.client_resource_status_v1 with (security_invoker = false) as ' || n;
end $$;
commit;

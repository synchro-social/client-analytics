-- Undoes 20261231000000_posts_live.sql: the timer, the claim, the switch and the record of the checks. No card is touched.
begin;
do $unschedule$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'robot-posts-live';
end
$unschedule$;
drop function if exists public.post_live_claim(integer);
drop table if exists public.post_live_checks, public.post_live_reads;
-- Only the one right this migration added; what the other roles have on this older table is not ours to change.
revoke select /* revoke-roles-ok */ on table public.analytics_weekly_top_posts from service_role;
delete from public.syncview_runtime_flags where key = 'posts_live_check';
commit;

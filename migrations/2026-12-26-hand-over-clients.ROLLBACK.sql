-- Undo of 2026-12-26-hand-over-clients.sql. Moves already made stay made. Waiting ones are forgotten: read them first.
begin;
do $timer$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'smm-planned-moves-hourly';
  end if;
end
$timer$;
drop function if exists public.smm_apply_planned_moves(), public.smm_cancel_planned_moves(text[], text),
  public.smm_hand_over(text, jsonb, date, text), public.smm_manager_of(text);
drop table if exists public.smm_planned_moves;
commit;

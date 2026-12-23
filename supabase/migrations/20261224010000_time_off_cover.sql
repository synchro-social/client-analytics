-- ef-auto-deploy: functions-cope-without-this
-- Who covers for an account manager who is away (Sidney, 23 Dec 2026).
--
-- The person is named on the approved time off itself, so the cover starts and ends with it and nothing has to be
-- cleaned up afterwards. Written by the pto function (action set_cover, admins only); read by pto, smm-weekly-reports
-- and production-comments (supabase/functions/_shared/time-off-cover.mjs). pto_requests keeps its access as it is: only
-- service_role reads or writes it, and new columns follow the table.
--
-- Until this is applied the page does not ask who covers and nobody covers anyone; everything else works.
-- Undo: 20261224010000_time_off_cover.ROLLBACK.sql
begin;
alter table public.pto_requests
  add column if not exists cover_member_id uuid references public.team_members(id) on delete set null,
  add column if not exists cover_set_by text not null default '',
  add column if not exists cover_set_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'pto_requests_cover_is_someone_else' and conrelid = 'public.pto_requests'::regclass) then
    alter table public.pto_requests add constraint pto_requests_cover_is_someone_else check (cover_member_id is null or cover_member_id <> member_id);
  end if;
end $$;
commit;

-- Undo 20261224010000_time_off_cover.sql, by hand. The covers named so far are lost; the time off itself is untouched.
-- The functions work without these columns (nobody covers anyone and the page stops asking).
begin;
alter table public.pto_requests drop constraint if exists pto_requests_cover_is_someone_else;
alter table public.pto_requests drop column if exists cover_member_id, drop column if exists cover_set_by, drop column if exists cover_set_at;
commit;

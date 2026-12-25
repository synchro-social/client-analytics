-- Undo of 20261225010000_staff_passes.sql. Run by hand, after the functions that read these tables were put back.
-- Everyone signed in with a personal pass has to sign in again with a role key.
begin;
drop table if exists public.staff_passes;
drop table if exists public.staff_logins;
commit;
notify pgrst, 'reload schema';

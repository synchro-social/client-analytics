-- ef-auto-deploy: functions-cope-without-this
-- Adds a third hiring role, Community Manager, to the Hiring Process.
--
-- Additive only. It works like the existing Account Manager role (stored key
-- client-success-content-manager): no practical-test stage. Existing rows,
-- checks and RPC behaviour for the other two roles are unchanged.
--
--   * Application event: community-manager-application (exists in iClosed).
--   * Interview event:   community-manager-interview. Until that iClosed event
--     exists and HIRING_INTERVIEW_EVENT_URL_COMMUNITY_MANAGER is set on the
--     hiring-applications function, the invite button for this role stays off
--     (fail closed), exactly like the other roles without their setting.
--
-- The three RPCs are patched in place from their live definitions, and each
-- patch asserts that its exact anchor text was found, so a drifted definition
-- aborts the whole migration instead of half-applying.
-- Hiring-automation and hiring-applications cope without this file: until it
-- is applied, a community-manager capture fails closed with invalid_event.

begin;

-- 1. Checks
alter table public.hiring_applications drop constraint hiring_applications_role_slug_check;
alter table public.hiring_applications add constraint hiring_applications_role_slug_check
  check (role_slug in ('client-success-content-manager', 'video-editor', 'community-manager'));

alter table public.hiring_applications drop constraint hiring_applications_source_event_slug_check;
alter table public.hiring_applications add constraint hiring_applications_source_event_slug_check
  check (source_event_slug in ('client-success-content-manager-application', 'video-editor-application', 'community-manager-application'));

alter table public.hiring_invite_jobs drop constraint hiring_invite_jobs_interview_event_url_check;
alter table public.hiring_invite_jobs add constraint hiring_invite_jobs_interview_event_url_check
  check (interview_event_url in (
    'https://app.iclosed.io/e/synchrosocial/client-success-content-manager-interview',
    'https://app.iclosed.io/e/synchrosocial/video-editor-interview',
    'https://app.iclosed.io/e/synchrosocial/community-manager-interview'
  ));

-- 2. RPCs, patched from their live definitions
do $migration$
declare
  v_def text;
  v_new text;
  v_patch record;
begin
  for v_patch in
    select * from (values
      ('hiring_capture_application_v1',
       $a$    when 'video-editor-application' then 'video-editor'
$a$,
       $b$    when 'video-editor-application' then 'video-editor'
    when 'community-manager-application' then 'community-manager'
$b$),
      ('hiring_queue_interview_invite_v1',
       $a$    when 'video-editor' then 'https://app.iclosed.io/e/synchrosocial/video-editor-interview'
$a$,
       $b$    when 'video-editor' then 'https://app.iclosed.io/e/synchrosocial/video-editor-interview'
    when 'community-manager' then 'https://app.iclosed.io/e/synchrosocial/community-manager-interview'
$b$),
      ('hiring_record_interview_booking_v1',
       $a$'client-success-content-manager-interview', 'video-editor-interview'
$a$,
       $b$'client-success-content-manager-interview', 'video-editor-interview', 'community-manager-interview'
$b$)
    ) as t(fn, anchor, replacement)
  loop
    select pg_get_functiondef(p.oid) into v_def
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = v_patch.fn;
    if v_def is null or position(v_patch.anchor in v_def) = 0 then
      raise exception 'anchor not found in %', v_patch.fn;
    end if;
    if position('community-manager' in v_def) > 0 then
      continue; -- already applied
    end if;
    v_new := replace(v_def, v_patch.anchor, v_patch.replacement);
    execute v_new;
  end loop;
end
$migration$;

commit;

-- Rollback (only while no community-manager rows exist):
--   restore the three checks to their two-role lists, and re-run the three
--   function definitions from migrations/2026-09-15-hiring-video-editor-role.sql.

-- The applicant video becomes optional (Sidney, 17 Nov 2026): a hiring
-- application reaches Kasper even when the applicant pasted no video link.
--
-- Changes public.hiring_capture_application_v1 only, and only in three places:
--   1. A blank p_video_url no longer raises invalid_answers. Every other check
--      (event, contact, applicant, source timestamp, empty answers) is unchanged.
--   2. A new application with a blank video stores video_url = null
--      (the column is already nullable).
--   3. A re-submit with a blank video keeps the link already stored instead of
--      erasing it; a re-submit with a link still replaces it, as before.
--
-- The function is patched in place from its LIVE definition (which carries the
-- Community Manager line from 2026-11-09), like that migration: each anchor
-- must be found exactly once or the whole migration aborts, so a drifted
-- definition is never half-patched. Re-running it after it applied is a no-op.
--
-- The hiring-automation function NEEDS this file: it now sends a null video,
-- which the old definition refuses. So the merge that adds this file holds the
-- function until Lighthouse applies it (default merge-lane behaviour).

begin;

do $migration$
declare
  v_def text;
  v_patch record;
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname = 'hiring_capture_application_v1'
     and pg_get_function_identity_arguments(p.oid) =
       'p_source_event_slug text, p_source_contact_id text, p_source_submission_key text, p_name text, p_email text, p_location text, p_when_can_start text, p_answers jsonb, p_video_url text, p_iclosed_preview_url text, p_submitted_at timestamp with time zone, p_source_updated_at timestamp with time zone';
  if v_def is null then
    raise exception 'hiring_capture_application_v1 not found';
  end if;

  -- Already applied: all three replacements present, no anchor left.
  if position($p$video_url = coalesce(nullif(v_video_url, ''), video_url),$p$ in v_def) > 0
     and position($p$or v_video_url = ''$p$ in v_def) = 0 then
    raise notice 'hiring_capture_application_v1 already allows a blank video; nothing to do';
    return;
  end if;

  for v_patch in
    select * from (values
      ($a$    end)
    or v_video_url = '' then
$a$,
       $b$    end) then
$b$),
      ($a$    v_video_url, nullif(btrim(coalesce(p_iclosed_preview_url, '')), ''),
$a$,
       $b$    nullif(v_video_url, ''), nullif(btrim(coalesce(p_iclosed_preview_url, '')), ''),
$b$),
      ($a$             video_url = v_video_url,
$a$,
       $b$             video_url = coalesce(nullif(v_video_url, ''), video_url),
$b$)
    ) as t(anchor, replacement)
  loop
    -- exactly once
    if position(v_patch.anchor in v_def) = 0
       or position(v_patch.anchor in substr(v_def, position(v_patch.anchor in v_def) + 1)) > 0 then
      raise exception 'anchor not found exactly once in hiring_capture_application_v1: %', v_patch.anchor;
    end if;
    v_def := replace(v_def, v_patch.anchor, v_patch.replacement);
  end loop;

  execute v_def;
end
$migration$;

-- Same privileges as the definition that created it (2026-08-24): nobody but
-- service_role may execute it. All four roles named, per CLAUDE.md.
revoke all on function public.hiring_capture_application_v1(text, text, text, text, text, text, text, jsonb, text, text, timestamptz, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.hiring_capture_application_v1(text, text, text, text, text, text, text, jsonb, text, text, timestamptz, timestamptz) to service_role;

commit;

-- Rollback (only while no application has video_url null, or after giving each
-- one a link): patch the three lines back to their old text, i.e.
--   "end) then" -> "end)\n    or v_video_url = '' then",
--   "nullif(v_video_url, ''), nullif(btrim(..." -> "v_video_url, nullif(btrim(...",
--   "video_url = coalesce(nullif(v_video_url, ''), video_url)," -> "video_url = v_video_url,",
-- and roll the hiring-automation function back with it.

-- ef-auto-deploy-applied-when: select to_regprocedure('public.hiring_record_interview_booking_v2(text,text,text,timestamptz,text)') is not null
-- An interview booking now finds its application by email when the booking tool's
-- contact id cannot (every website application) or the invite was sent by hand.
-- v1 is left exactly as it was.
begin;

create or replace function public.hiring_record_interview_booking_v2(
  p_source_event_slug text,
  p_source_contact_id text,
  p_booking_id text,
  p_booked_at timestamptz,
  p_applicant_email text
)
returns table(application_id uuid, status text, state_version bigint)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_application public.hiring_applications%rowtype;
  v_slug text := lower(btrim(coalesce(p_source_event_slug, '')));
  v_application_slug text;
  v_contact_id text := btrim(coalesce(p_source_contact_id, ''));
  v_booking_id text := btrim(coalesce(p_booking_id, ''));
  v_email text := lower(btrim(coalesce(p_applicant_email, '')));
begin
  if v_slug not in ('client-success-content-manager-interview', 'video-editor-interview', 'community-manager-interview') then
    raise exception using errcode = 'P0001', message = 'invalid_event';
  end if;
  if v_contact_id = '' or v_booking_id = '' or position('@' in v_email) < 2 then
    raise exception using errcode = 'P0001', message = 'invalid_booking';
  end if;
  v_application_slug := regexp_replace(v_slug, '-interview$', '-application');

  -- The same booking delivered twice lands on the same row.
  select * into v_application
    from public.hiring_applications as h
   where h.interview_booking_id = v_booking_id
     and h.source_event_slug = v_application_slug
   for update;
  -- A repeat delivery never undoes a later rejection or withdrawal.
  if found and v_application.status in ('rejected', 'withdrawn') then
    raise exception using errcode = 'P0001', message = 'application_closed';
  end if;

  if not found then
    select * into v_application
      from public.hiring_applications as h
     where h.source_event_slug = v_application_slug
       and (h.source_contact_id = v_contact_id or lower(btrim(h.email)) = v_email)
       and h.status not in ('rejected', 'withdrawn')
     order by (h.source_contact_id = v_contact_id) desc,
              (h.status = 'invited') desc,
              h.submitted_at desc
     limit 1
     for update;
  end if;

  if not found then
    if exists (
      select 1 from public.hiring_applications as h
       where h.source_event_slug = v_application_slug
         and lower(btrim(h.email)) = v_email
    ) then
      raise exception using errcode = 'P0001', message = 'application_closed';
    end if;
    raise exception using errcode = 'P0001', message = 'application_not_found';
  end if;
  if v_application.interview_booking_id is not null and v_application.interview_booking_id <> v_booking_id then
    raise exception using errcode = 'P0001', message = 'booking_conflict';
  end if;

  update public.hiring_applications as a
     set status = 'interview_booked',
         interview_booking_id = v_booking_id,
         state_version = case when a.status = 'interview_booked' then a.state_version else a.state_version + 1 end
   where a.id = v_application.id
   returning * into v_application;
  insert into public.hiring_application_events (application_id, event_type, metadata)
  select v_application.id, 'interview_booked', jsonb_build_object('booking_id', v_booking_id)
   where not exists (
     select 1 from public.hiring_application_events e
      where e.application_id = v_application.id
        and e.event_type = 'interview_booked'
        and e.metadata ->> 'booking_id' = v_booking_id
   );
  -- An invite that has not gone to the mail provider yet must not reach someone already booked.
  update public.hiring_invite_jobs as j
     set state = 'failed', failure_code = 'already_booked', claim_token = null
   where j.application_id = v_application.id
     and j.state in ('queued', 'dispatching')
     and (j.send_authorized_at is null or j.send_authorized_at < j.claimed_at);
  return query select v_application.id, v_application.status, v_application.state_version;
end;
$$;

revoke all on function public.hiring_record_interview_booking_v2(text, text, text, timestamptz, text) from public, anon, authenticated, service_role;
grant execute on function public.hiring_record_interview_booking_v2(text, text, text, timestamptz, text) to service_role;

-- An invite already on its way when the booking lands records "sent" afterwards:
-- that must not move a booked applicant back to "invited".
create or replace function public.hiring_keep_interview_booked()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if old.status = 'interview_booked' and new.status = 'invited' then
    new.status := old.status;
  end if;
  return new;
end;
$$;
revoke all on function public.hiring_keep_interview_booked() from public, anon, authenticated, service_role;

drop trigger if exists hiring_applications_keep_booked on public.hiring_applications;
create trigger hiring_applications_keep_booked
before update of status on public.hiring_applications
for each row execute function public.hiring_keep_interview_booked();

commit;

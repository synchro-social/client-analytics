-- Undo: revert the merge first (so hiring-automation stops calling v2), then run this.
drop function if exists public.hiring_record_interview_booking_v2(text, text, text, timestamptz, text);
drop trigger if exists hiring_applications_keep_booked on public.hiring_applications;
drop function if exists public.hiring_keep_interview_booked();

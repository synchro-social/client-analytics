-- Undo: revert the merge first (so hiring-automation stops calling v2), then run this.
drop function if exists public.hiring_record_interview_booking_v2(text, text, text, timestamptz, text);

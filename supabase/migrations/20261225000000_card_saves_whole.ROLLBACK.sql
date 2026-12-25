-- Undo of 20261225000000_card_saves_whole.sql. FIRST revert the merge, so calendar-card-write no longer calls this function, and check
-- that the old version is live. Without the function that calls it, no card can be saved.
drop function if exists public.calendar_card_save_v1(text, text, jsonb, jsonb, jsonb, text, text, text, text, text);
notify pgrst, 'reload schema';

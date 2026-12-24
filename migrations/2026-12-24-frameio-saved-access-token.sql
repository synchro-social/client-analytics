-- ============================================================
-- Frame.io key keeper: remember the access token too.
-- ef-auto-deploy: functions-cope-without-this
--
-- Every server that opens a video asked Adobe for a new access token first, and only one refresh can run at a time,
-- so people waited in line (22 to 23 Dec 2026: 713 refreshes in a day, one in three over 2 seconds). An access token
-- is good for an hour. With these two columns the function frameio-token hands the same one out again
-- (header x-broker-reuse) until 20 minutes are left.
--
-- Same table, same access as the refresh token beside it: service role only. Column rights follow the table's
-- grants, so nothing is granted here. Without these columns the function refreshes every time, as before.
-- Idempotent.
-- ============================================================

alter table public.frameio_token_keeper
  add column if not exists access_token text,
  add column if not exists access_token_expires timestamptz;

comment on column public.frameio_token_keeper.access_token is
  'The access token of the last refresh, reused for up to about 40 minutes. Service role only; never leaves the server.';

-- CHECK (expect false, false):
-- select has_table_privilege('anon', 'public.frameio_token_keeper', 'SELECT'),
--        has_table_privilege('authenticated', 'public.frameio_token_keeper', 'SELECT');

-- ROLLBACK (the function copes without them):
-- alter table public.frameio_token_keeper drop column if exists access_token, drop column if exists access_token_expires;

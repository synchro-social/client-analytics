-- ef-auto-deploy: functions-cope-without-this
-- The change journal cleans itself once a month (docs/ops/SITE_LOGGING.md). Owner's yes: 2026-12-24.
-- On the 1st, 09:02 to 10:57 UTC (from 3:02 AM in Guatemala), after the nightly off-site backup of 08:00: one step every five
-- minutes, 24 steps of 5,000 rows. A month is about 50,000 rows; a step with nothing left answers 0 and does nothing.
-- The rule is card_change_journal_cleanup_v1's own (20261223190000): only rows older than 90 days, and the lines a card's
-- history needs are kept first. This deletes nothing when it is applied. Safe to run twice.
-- Undo: select cron.unschedule('card-change-journal-monthly');
do $unschedule$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'card-change-journal-monthly';
end
$unschedule$;

select cron.schedule('card-change-journal-monthly', '2-57/5 9-10 1 * *', 'select public.card_change_journal_cleanup_v1(5000)');

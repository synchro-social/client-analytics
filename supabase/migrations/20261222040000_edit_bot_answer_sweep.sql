-- ef-auto-deploy: functions-cope-without-this
-- Every 10 minutes: did a person answer the edit bot's "what should I change?" (owner, 22 Dec 2026)? The call is only made while
-- a video the bot asked about is still waiting at Tweaks Needed, so most ticks do nothing. The function edit-bot-wake reads
-- the Frame.io comments of those videos and wakes the bot once per answer.
-- Undo: select cron.unschedule('edit-bot-answer-sweep');
do $do$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.schedule('edit-bot-answer-sweep', '*/10 * * * *', $cron$
      select net.http_post(
        url := 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/edit-bot-wake',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'X-Edit-Bot-Wake-Key', (select decrypted_secret from vault.decrypted_secrets where name = 'edit_bot_wake_key' limit 1)),
        body := jsonb_build_object('reason', 'answers'),
        timeout_milliseconds := 60000)
      where exists (
        select 1 from public.robot_state r join public.deliverables d on d.id::text = r.key
        where r.robot = 'edit-bot-ask' and d.status = 'tweak'
          and (r.value->>'asked_for')::timestamptz = d.status_at
          and (r.value->>'asked_at')::timestamptz > now() - interval '14 days')
    $cron$);
  end if;
end
$do$;

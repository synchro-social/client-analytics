# Ads Hub

The Ads section of the Hub, an admin-only page of its own at `syncview.synchrosocial.com/hub` (not part of the SyncView app and not in the Kasper tab; files in `hub/`) that shows our Meta ads in the look of Kasper's Social OS: Insights, Dashboard, Analysis and Ads. Only the admin role key (the owner and Kasper) gets data: the page signs in with the same role keys, checks the key with `key-verify`, and `ads-hub-read` refuses any other key. The Hub also holds the Projects section ([PROJECTS_HUB.md](PROJECTS_HUB.md)).

## How it works

1. Four private tables hold the data: `ads_hub_daily` (one row per day per ad, raw counts only), `ads_hub_entities` (campaigns, ad sets, ads, status, a small saved picture), `ads_hub_weekly_reach` (unique people per Monday to Sunday week; reach cannot be added across days), `ads_hub_refresh_log` (one row per refresh run). No browser role can touch them.
2. `ads-hub-read` (admin key only, read only) gives the page everything in one JSON reply. CTR, CPC, cost per result and the rest are worked out in the browser from the raw counts.
3. `ads-hub-refresh` fills the tables from the Meta Marketing API. No model is involved. It re-reads the trailing 8 days every run (late results land), in 30 day windows, and keeps old rows. A failed run writes a failed log row and changes nothing else, so the page keeps the last good numbers.
4. The "Read" stamp on the page is the newest ok row of the log. Older than 12 hours it turns red and says stale.

## Setup state

| Piece | State |
| --- | --- |
| Migration `20261123230000_ads_hub.sql` | apply before the functions (they answer 500 until then) |
| Secret `ADS_HUB_CRON_SECRET` | any long random string; the timer sends it in `x-ads-hub-cron` |
| Secret `META_ADS_TOKEN` | a Meta System User token with `ads_read` on the ad account (Business Settings, Users, System users; never expires). Until it exists the refresher logs "META_ADS_TOKEN is not set" |
| Timer (pg_cron) | not scheduled until the token exists |

## The timer (when the token exists)

Run once in the SQL editor, with the project's function URL and the same secret value as `ADS_HUB_CRON_SECRET`:

```sql
select cron.schedule('ads-hub-refresh', '7 */3 * * *', $$
  select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/ads-hub-refresh',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-ads-hub-cron', '<the secret>'),
    body := '{}'::jsonb) $$);
```

Stop it with `select cron.unschedule('ads-hub-refresh');`. First fill: call the function once by hand with the admin key and body `{"backfill_days": 90}`.

## Stopgap: filling the tables with the Meta Ads connector

Until the token exists, a thread with the Meta Ads connector and Supabase fills the same tables with `execute_sql`:

- Daily rows: `ads_get_ad_entities` at `level=ad`, `time_increment="1"`, one calendar month at a time (a wide range quietly returns zeros), filter `amount_spent > 0`, fields `id, campaign_id, adset_id, amount_spent, impressions, reach, link_click, results, landing_page_view, video_play_actions, video_thruplay_watched_actions`. Insert one row per ad per day; `results` is the number inside `results.values[0].value`, or 0 when it says "Not available".
- Check: the month's spend in the table must equal the account level `amount_spent` for the same dates, to the cent.
- Entities: ads from the `level=ad` call (status is `effective_status`), campaigns from `level=campaign` (objective, created time), ad sets from the ad rows. `result_label` is the `conversion_type` Meta prints beside cost per result.
- Weekly reach: `time_increment="7"` starting on a Monday, once at `level=ad_account` (`entity_id` `account`) and once at `level=campaign`.
- Log: one `ads_hub_refresh_log` row per load with `source = 'meta-ads-connector'`, `ok = true` and `finished_at = now()`, so the Read stamp is true.
- When the token arrives: set the secrets, run the refresher once, compare it with the stopgap rows, schedule the timer and stop the stopgap.

## If the token expires or the refresh fails

The page shows a notice (the last run failed) and keeps the last good numbers. The log row says `TOKEN_EXPIRED` when Meta refused the token. Make a new System User token with `ads_read`, replace the secret `META_ADS_TOKEN` in Supabase, then run the refresher once by hand. Nothing else needs changing.

## Watch

The Ads supervisor's hourly watch adds one line: open Ads Hub, check the Read stamp is under 6 hours old; if not, check the secret and the timer, and tell the owner.

## Safety

The repo is public. No ad numbers, ad names, pictures, keys or client names go in code, tests or MR text; tests use made-up rows. The tables hold ad numbers and ad names only: no lead forms, no names of people.

## Periods on every page (29 Nov 2026)

Insights, Dashboard, Analysis and Ads each have a Period box (last week, this week so far, last 7, 14, 28 or 90 days, this month so far, last month, all time, custom dates). Each page remembers its own choice; Insights opens on last week, Dashboard on 90 days, Analysis on 28 days, Ads on all time. The arrows compare with the period right before it, and are left out when there is no full earlier period of data. Reach cannot be added across days, so a period shows the average of the full Monday to Sunday weeks inside it ("Reach per week"). The campaign chips list every campaign that spent money in the chosen period. The refresher now keeps 26 weeks of weekly reach and tries up to 24 picture downloads per run (two sources per ad), so one picture that will not load can no longer stop the ads behind it from getting one.

# Morning health: the supervisor's one read

Since 16 Dec 2026 (OPEN_REPAIRS 810) nothing pages anyone for a slow or red background job. The SyncView
supervisor reads the state once each morning and says it in the morning report. This page is the whole
procedure. Everything on it is read-only.

## 1. The database line

Run `scripts/morning-health.sql` as it is, through the Supabase connector (`execute_sql`) or the SQL editor.
It is one `select` and returns one row:

- `line`: one sentence for the report, for example
  `Cards and work items agree. No stuck notifications today. No timer failed. n8n usage: under 80 percent.`
- `ok`: `false` when something in the line needs a look.
- `detail`: the numbers behind it.

| The line says | What it means | What to do |
|---|---|---|
| `N card(s) disagree with their work item` | The hourly compare (`robot-card-calendar-drift`) found a calendar card whose status differs from its Production work item. | Read the newest `monitoring_heartbeat` event of lane `card_calendar_drift` (`payload->'drift'` lists the cards), then move the work item or the card. Never fix a linked card with raw SQL (OPEN_REPAIRS 373). |
| `Status compare: NO RUN in 3 hours` or `FAILED to run` | The hourly timer did not beat, or its SQL raised. | Check `cron.job` for `robot-card-calendar-drift` and its last rows in `cron.job_run_details`. |
| `N notification(s) stuck since yesterday` | A Slack notification from the last 24 hours is neither sent nor skipped. | Read `production_notification_monitor_v1`; its `operator_action` column says what each needs. |
| `N timer run(s) failed (names)` | A database timer raised in the last 24 hours. | Read that job's rows in `cron.job_run_details`. |
| `N timer(s) switched off (names)` | A timer exists but is inactive. | Switch it back on, or delete it if it is meant to be gone. |
| `N timer call(s) got an error answer in the last six hours` | An Edge Function called by a timer answered 400 or more. A timer run counts as succeeded whatever the function answers, so this is the only place it shows. | `select id, status_code, created, left(content, 200) from net._http_response where status_code >= 400 order by created;` and match the minute to the timer's schedule. |
| `n8n usage: past N percent of the month` | The daily usage robot (`robot-n8n-quota`, 13:17 UTC) crossed a warning line. | Tell the owner; n8n stops running workflows at the cap. |
| `n8n usage: not checked yet` or `NOT CHECKED since ...` | The usage robot has not written its state. | Check its timer and that its secrets are set (the function's header lists them). |
| `Frame.io is N percent full` (90 or more) | The daily space check (`robot-frameio-space`, 13:23 UTC). At 90, 95 and 98 percent it also writes on Slack to the people in `robot_state` (`frameio_space`, `recipients`). | Somebody has to delete raw footage or add space; full means nobody can upload. |
| Today on Leads asks about a call that has a Fathom recording | The call check (`robot-crm-calls`, every 15 minutes) marks those by itself. | Its answers (counts only) are in `net._http_response`: `recordings: not_connected` means the Fathom key is missing, `Fathom HTTP 401` means it was changed. |
| `Frame.io space: not checked yet` or `NOT CHECKED since ...` | The space check has not written its figure. | Its answer is in `net._http_response`; the function's header lists its secrets. |
| `N file(s) on a card differ from the task` | A card's link was replaced and its task still holds the old one, which the trigger `zzz_card_file_to_task` should have carried over. | Look in the database log for `card_file_to_task`, then attach the card's link on the task. |
| `N posted post(s) do not show on the client's own page` | A post is out, but the client's link leaves it out, because a part of its card is not finished. 64 posts stayed hidden like this for weeks in 2026 with every check green. | List them with the `hidden` part of the file, then set the unfinished part to N/A or to what it is, on the card. Many at once means that the page's rule changed (`_calIsClientReady`). |
| `N post(s) stuck on their way for more than a day` | A network took the post and never said it was done. | `select * from public.site_post_parts_v1() where status in ('queued', 'uploading', 'processing') order by updated_at desc;` then look on the network itself before posting again. |
| `The same problem more than 20 times in a day (...)` | One kind of refused save or page error, 21 times or more in 24 hours. Four such days in the 30 before this line existed, each a real fault. | `select * from public.site_problems_v1(1) order by times desc;` ([SITE_LOGGING.md](SITE_LOGGING.md)). Fix the cause the same day. |
| `N problem(s) never seen before (...)` | A kind of refused save or page error that no one had in the last 30 days, usually after a release. Lost connections are not counted. | The same read. Compare with what went live that day; undo it if it stops people ([HOW_WE_SHIP.md](HOW_WE_SHIP.md), "Undo"). |

## 2. The night run and the morning walk (GitHub)

```
gh api "repos/synchro-social/client-analytics/actions/workflows/calendar-unit-tests.yml/runs?event=workflow_dispatch&branch=main&per_page=1" \
  --jq '.workflow_runs[0] | {conclusion, created_at, html_url}'
gh api "repos/synchro-social/client-analytics/actions/workflows/dawn-check.yml/runs?per_page=1" \
  --jq '.workflow_runs[0] | {conclusion, created_at, html_url}'
```

The night run starts at 08:23 UTC (a Supabase timer starts it as a manual run; there are no GitHub timers, see
`docs/ops/ROBOT_TIMERS.sql`) and runs every walk, the slow ones too. A red night run is a bug to fix the
same morning (`docs/ops/HOW_WE_SHIP.md`). The morning walk runs on weekdays at 11:30 UTC.

## 3. The backups

| Backup | Where | Healthy when |
|---|---|---|
| Code copy to GitLab | `backup-to-gitlab.yml`, once a night (08:40 UTC, started by a Supabase timer) | its last run is green: `gh api "repos/synchro-social/client-analytics/actions/workflows/backup-to-gitlab.yml/runs?per_page=1" --jq '.workflow_runs[0].conclusion'` |
| Database, off-site | the workflow "Off-site backup" in `synchro-social/synchro-pipelines`, started by Supabase timers: copies at 08:00 and 18:00 UTC, a check at 14:00, and on the 3rd of the month a real restore test at 09:30 | its newest runs are `success` and less than a day old: `gh api "repos/synchro-social/synchro-pipelines/actions/workflows/offsite-backup.yml/runs?per_page=4" --jq '.workflow_runs[] \| [.display_title, .conclusion, .created_at] \| @tsv'` |
| Database and files to Drive, weekly | Cloudflare Worker `syncview-weekly-backup`, Sundays 07:17 UTC | Monday's check finds Sunday's run in the Worker's logs |

## What this replaced

The watchdog (the Edge Function monitoring-watchdog-tick, called by a database timer every 15 minutes) paged the
owner when a robot went quiet. After the robot clean-up it watched two things, itself and the status compare,
and its pages were not acted on. It was deleted on 2026-12-16 (OPEN_REPAIRS 811); the line above carries the
same facts to the one reader who acts on them.

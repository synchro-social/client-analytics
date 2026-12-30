# Who did what, and what went wrong

Asked for by the owner on 2026-12-23: a history on every card, a name on every change, and a problem list that Claude
reads in the database (no page). Migration `supabase/migrations/20261223180000_card_history_and_site_problems.sql`.

## Who did this to a card?

In SyncView: the clock on the card (its window, the Sheet, Samples, and Card actions on a phone). Staff only.

In SQL, as the owner (`p_surface` is `calendar` or `sxr` for Samples):

```sql
select at, who, role, kind, part, was, now, note
from public.card_history_v1('calendar', '<client slug>', '<card id>');
```

Newest first. `role` is `client` for the client and `system` for what SyncView did by itself. An empty `who` means that no
record names the person. It is not "nobody": say so, and do not guess from the role.

| Kind | Where it comes from | Named since |
|---|---|---|
| status, approvals, created, archived | `calendar_post_events`, `sample_review_events`, `deliverable_events` | July 2026 |
| date, title, video and thumbnail link, CTA, platforms, YouTube title | `calendar_post_events`, action `field_change` (the person and `payload.field`), joined with the values in `card_change_journal` | when this went live; before it the value is known (`card_change_journal`, from 17 Sep 2026) and the person is not |
| the same on a sample, and its creative direction | `card_change_journal` only | never: the Samples save (`sample-review-upsert`) is frozen, so its ledger names status, notes and approvals only |
| notes and replies | `production_comments`, and the notes kept on the card | always |
| caption | `caption_versions` (the words of every version too) | 23 Oct 2026 |
| trial versions | the card ledger, `trial_*` | the newer rows (`payload.by`) |
| posts made from the card, one line per network | `tiktok_uploads`, `instagram_uploads` | posts from the Post page, from 23 Dec 2026 |

One change is often in two ledgers, once with the name and once without. Within 15 seconds they are one row, and the one
with the name is kept. Never read `calendar_post_events` alone to answer "who": its `native-bridge` rows have no name.

## What went wrong lately?

```sql
select last_at, times, problem, reason, who, client, card, card_id, changed_since
from public.site_problems_v1(7) order by last_at desc;
```

Days back, 30 at most (refused saves are kept 30 days). Four sources: saves that were refused or never reached the server,
posts that failed or have been on their way for over an hour, Slack messages that were not sent, and scheduled jobs that
failed. `changed_since` filled in means that the same thing changed, or ran well, after the problem, so it probably sorted itself out.
Left out on purpose: test robots, a page asking what a role may see (`description_scope_forbidden`,
`asset_scope_forbidden`), a reload during a save, and a second press.

A staff page's own report now says who was signed in (`write_refusal_diagnostics.staff_names_v1`, only a name on the team
list, only when the staff key verified). A client link's report says "client" and never a name.

**No row is not proof that a save landed.** The report is best effort, and pages that do not report at all are listed in
`docs/audits/2026-09-29-write-paths-refusal-coverage.md`.

## Did the page itself crash?

A page the browser kills ("This page crashed") cannot report itself, so the next opening does it (since 30 Dec 2026, `_svTabWatch` in 120).
`site_problems_v1` lists it as "A save did not land (unknown, calendar_tab_died)": no save was lost, only the words are shared. The reason
says the view, the last button's function, how long the page was open and the browser, such as "Tab died on month after calSetView,
open 14 s, Claude 20 Chrome 156". "2 in a row" means that it died again before the first report could leave.

Never seen: a tab that nobody opens again, one that died in the background, and one opened again after more than ten minutes. A computer
that was switched off with the page in view, and a browser that brings its tabs back within ten minutes, look like a crash.

## Did a file of the page not arrive?

For some seconds after a publish the host can answer "not found" for a new script. The page waits for it (`scripts/index-split.js`, 040
`_svAreaAwait`, 030 `svpEarly.lost`) and, once it is whole, reports it as `part_missing` (since 30 Dec 2026): "File sv-11-core missing,
9 s, read 2 more, Chrome 143". "gave up" means that the person saw "This page could not be loaded" with a button. "there but
did not run" means that the file came and broke (an old browser, an extension): the page opened with what ran. The time runs until
the page was whole, so it is long for somebody who came back later. Not seen: somebody who never opened SyncView again in that browser.

## Rules

- A new way to change a card writes its own ledger row with the person's name, and gets a line in `card_history_v1`.
- The ledger row is written after the save (`waitUntil`), so it never slows a save down or fails one.
- Never write a password, a key or Client Credentials into any of these.
- `calendar_post_events` and `sample_review_events` are readable with the page's public key: never write a title, link,
  caption or any other value into their `payload`.
- The browser never reads these functions or tables. Only `service_role` may run them; `caption-generate?action=card_history`
  answers signed-in staff.
- `card_change_journal` (every value before and after, about half of the database) may be cleaned of rows older than 90
  days: the owner's yes of 2026-12-23. Only through `card_change_journal_cleanup_v1(rows)`, below. It can't be undone.

## Cleaning the change journal

Migration `20261223190000_card_change_journal_cleanup.sql` deletes nothing by itself. After `card_history_v1` is live and a
card's history has been looked at, the supervisor runs this until it answers 0 (about 85,000 rows on 2026-12-23):

```sql
select public.card_change_journal_cleanup_v1(5000);
```

Each step first copies the lines that a card's history needs to `card_history_kept_v1` (578 lines on 203 cards), then
deletes. Newer rows are refused by the journal's own guard. The space is reused by the database, not given back at once.
What is gone for good: the full before and after of those rows (statuses, notes, captions and work items). Statuses, notes
and captions have their own records.

Since the owner's yes of 2026-12-24 it repeats by itself: migration `20261224060000_card_change_journal_monthly.sql` adds the timer
`card-change-journal-monthly`, which runs the same step every five minutes from 09:02 to 10:57 UTC on the 1st of each month, after the
nightly off-site backup. First run: 2027-01-01, 09:02 UTC. Did it run?

```sql
select r.start_time, r.status, r.return_message from cron.job_run_details r join cron.job j using (jobid)
where j.jobname = 'card-change-journal-monthly' order by r.start_time desc limit 24;
```

Stop it: `select cron.unschedule('card-change-journal-monthly');`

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
| date, title, video and thumbnail link, CTA, platforms, YouTube title, creative direction | the same ledgers, action `field_change` (`payload.field`, `from`, `to`) | when this went live; before it the value is known (`card_change_journal`, from 17 Sep 2026) and the person is not |
| notes and replies | `production_comments`, and the notes kept on the card | always |
| caption | `caption_versions` (the words of every version too) | 23 Oct 2026 |
| trial versions | the card ledger, `trial_*` | the newer rows (`payload.by`) |
| posts made from the card | `tiktok_uploads`, `instagram_uploads` | posts from the Post page, from 23 Dec 2026 |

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

## Rules

- A new way to change a card writes its own ledger row with the person's name, and gets a line in `card_history_v1`.
- The ledger row is written after the save (`waitUntil`), so it never slows a save down or fails one.
- Never write a password, a key or Client Credentials into any of these.
- The browser never reads these functions or tables. Only `service_role` may run them; `caption-generate?action=card_history`
  answers signed-in staff.
- Nothing here deletes anything. `card_change_journal` is about half of the database and is never cleaned: that needs the
  owner's yes.

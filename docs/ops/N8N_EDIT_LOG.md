# n8n edit log

Append only. One entry for every PR that edits an n8n workflow (owner rule, 2026-09-30, from
`docs/plans/2026-09-30-n8n-exit-phase-2.md`). An entry says which workflow and which version, exactly what changed and why,
how it was tested, and how to undo it (which earlier saved version to restore in n8n's own version history). Nothing is
deleted, only deactivated. **No secret value, key or token is ever written here or anywhere in this public repo.** Test client
only (`sidneylaruel`); no client names or slugs.

An entry uses this shape:

```
## <date> <PR link> <step>
Workflow: <name> (<workflow id>)
Version before: <version id>      Version after: <version id>
Changed: <which steps, exactly>
Why: <one line>
Tested: <how, on the test client, with the real last lines>
Undo: restore version <version id before> in n8n (workflow history), then <any follow-up, e.g. turn a flag back>
```

## 2026-09-30 step D (TikTok poll trim): no n8n workflow edited

Workflow: none. Step D is browser only: the TikTok Upload page asks n8n less often. `TikTok Upload, List` and
`TikTok Upload, Status` are unchanged (same version as before), so there is nothing to restore in n8n.
Changed: the page's own polling pace (`src/index/300-tiktok-upload.js.part`).
Tested: `node test/tiktok-poll-backoff-browser.js` (fake clock, offline, CI job `entry-links-boot`); see the PR for the real
last lines of every run.
Undo: revert the PR's commit (the page goes back to the old fixed pace). No n8n step.

The first entry that edits a workflow will be step B (Generate Caption), step A (Slack Creative Channel Finalizer) or step C
(Booking Recovery Dispatch).

## 2026-09-30 step B2 (caption progress in Supabase): Generate Caption edited and published

Workflow: SyncView Calendar, Generate Caption (`rNrRCwKPGuau7sLH`)
Version before: `2ac32e2c-331f-4fd4-8b31-637330e5ef27`      Version after: `8d2ffd70-bb0c-49c5-b529-bbaad90176e0` (published 2026-09-30, about 20:43 UTC)
Changed:
- Every progress write and cancel check that used to be made from inside a Code step (to the n8n `caption-job-status` and
  `caption-job-update` webhooks) is now an HTTP Request step calling the `caption-jobs` function with the saved login
  "SyncView Client Credentials Staff Key": Guard read jobs, Progress scraping, Progress transcribing, Cancel check 1, Progress
  writing, Cancel check 2, Progress done, Post job outcome. Each is set to continue on error, so a tracking failure never stops a
  caption (same as before).
- The Claude call moved from a Code step with a typed-in key to an HTTP Request step using the saved login "Claude"
  (Build Prompt and Read Claude Answer hold the logic around it). The Apify step uses the saved login "APIFY @HOUSE". No key is
  typed anywhere in the workflow any more.
- Code steps now keep only logic: Prepare Apify Input (validation and input), Check duplicate run, Extract Video URL, Extract
  Transcript and Save Caption to Sheet (decide cancel from the status answer), Mark Job Failed (builds the outcome), plus three
  small new ones (Build Done Response, Build Error Response, Read Claude Answer). Generation itself, the Replicate wait and the
  order of stages are unchanged.
- Not changed: the finished caption is still saved through the n8n `calendar-upsert-post` webhook from the Save Caption to Sheet
  step. That is a separate later step (plan: "Later step"). The sticky note inside the workflow still describes the old flow.
Why: owner decision 2026-09-30, moves caption progress off the n8n data table and removes the two typed-in keys, with no extra
n8n runs.
Tested (test client only, real services, draft first, then the published version):
- Full run, job `job_e2e_full_2`: rows in Supabase went `running/scraping`, then `running/transcribing` (20:37:57), then `done/done`
  (20:38:36) with a 377 character caption; the two cancel checks between them read `transcribing` and `writing`; the caption was
  saved to the test card (377 characters, updated 20:38:32). Apify, Replicate and the Claude login all answered.
- Cancel mid run, job `job_e2e_cancel_1`: cancel requested while `transcribing`; final row `cancelled/cancelled`, no caption, and
  the test card's caption and update time did not change.
- Duplicate guard, job `job_e2e_dup_1` with another running job on the same card: row `error` with "A caption is already
  generating for this card".
- Error path, job `job_e2e_error_1` (link that cannot be scraped): row `error` with "Could not read the video from the Frame.io
  page ...". Same on the published version (`job_e2e_prod_1`, production run, mode webhook).
- First attempt, before the function accepted this key, got 401 and wrote nothing; fixed by OPEN_REPAIRS 300.
Undo: in n8n, restore version `2ac32e2c-331f-4fd4-8b31-637330e5ef27` (workflow history) and publish it. That brings back the old
flow, which still has the two typed-in keys and uses the n8n caption job webhooks (their workflows and data table are untouched
and stay on for 30 days). Nothing is deleted.

## 2026-09-30 step A (Finalizer trigger and daily safety check): Slack Creative Channel Finalizer edited and published, 15 minute timer kept

Workflow: Client, Slack Creative Channel Finalizer (`udkwwzdFuPW3K2CE`)
Version before: `8f194a42-e578-446d-97af-2c30f4f0767a`      Version after: `7afd1d3c-1099-400d-b682-f7f57585b7a8` (published 2026-09-30, about 22:29 UTC)
Changed (five steps added, one changed, nothing removed):
- Added **Finalize Webhook**: `POST https://synchrosocial.app.n8n.cloud/webhook/slack-creative-finalize`, answers at once. It feeds the same
  first step as the timer (Get Pending Slack Jobs), so every readiness check and every channel step is the old code, untouched.
- Changed **Pick One Pending Job** (Code): if the run came from the webhook and the body has `client_name`, it picks only that client's
  pending queue row (trimmed, case insensitive) and does nothing if there is none; with no name, or from the timer, it still picks the
  oldest pending row exactly as before.
- Added the **daily safety check**: Every Day Safety Check (15:07 instance time) then List Pending Clients, One Item Per Pending Client
  and Trigger Finalizer For Client, which calls the webhook once per pending row, 20 seconds apart, continue on error. Each call is its
  own run, so one waiting client can no longer hold up another (the timer path picks the oldest pending row only).
- Not changed: **Every 15 Minutes stays on** (owner decision 2026-09-30: no real Slack channels for a test; the next real client is the
  proof, then the timer is removed in a small follow-up PR).
Why: owner decision 2026-09-30, the finalizer starts from the onboarding runbook instead of polling 96 times a day.
What "ready" means (read from the workflow, not from the plan): a queue row in status `pending` (written by Onboarding Provisioning),
exactly one Clients Info row with the same name and email and no `creative_channel_id` and no `slack_channel_id`, exactly one assigned
SMM row with a Slack id, exactly one filming plan row for the row's `viewer_slug` with a link and a doc id. Not ready yet: row goes back
to `pending` and nothing is posted. Wrong or duplicate data: `manual` plus one private DM to the owner.
Tested (no Slack channel created, by owner decision): before the edit the queue held 3 rows, all `manual`, none pending (last activity
2026-09-03), and the timer had run 705 times finding nothing. After publishing, one webhook call with a name matching no pending row
answered `{"message":"Workflow was started"}`; execution 654438 (mode webhook) succeeded in 0.07 s and changed nothing, and the next
timer run (654436, mode trigger) also succeeded. NOT yet proven: the ready path through the webhook. That is proven by the next real
client (see the onboarding runbook section 6c and the plan, step A).
Undo: in n8n restore version `8f194a42-e578-446d-97af-2c30f4f0767a` (workflow history) and publish it. That removes the webhook and the
daily check and leaves the 15 minute timer as it was. Nothing else to undo; the queue table is untouched.

## 2026-10-01 step E (Filming Plan Docs BatchUpdate): workflow switched off (deactivated, not deleted)

Workflow: Filming Plan - Docs BatchUpdate, webhook (`qR1Wgr71HTohlCzH`)
Version before and after: `9eb8dc13-0435-4c90-b132-8c6682f8f66c` (no content change; only the published state changed)
Changed: unpublished (active: false). Nothing deleted, nothing edited.
Why: its only caller, the filming plan pipeline (`synchro-pipelines/filming_plan_write_doc.py`), already writes Docs through the `pipeline-google` function (password header from the `PIPELINE_GOOGLE_KEY` environment variable), recorded in that repo's `GOOGLE_WRITES.md` on 2026-09-30. The n8n webhook had no sign-in and wrote any Doc the connected Google account could reach.
Evidence: 58 runs in the last week measured on 2026-09-30, the last on 2026-09-29 15:55 UTC; none after that, checked again immediately before switching off (search for runs after 2026-09-29 16:00 UTC returned 0). Owner go given 2026-10-01.
Backup: the whole graph (two nodes, no key in it) is committed as `n8n-backups/filming-plan-docs-batchupdate.2026-10-01.deactivated.json`.
Undo: in n8n open this workflow and publish it (the saved version `9eb8dc13-0435-4c90-b132-8c6682f8f66c` is the one that comes back), then point `DOCS_UPDATE_HOOK` in `filming_plan_write_doc.py` back at it if the pipeline ever needs the old path.
Not built: a second signed-in function. An earlier attempt (client-analytics PR 1893, closed unmerged) was redundant with `pipeline-google` and was built from an out-of-date checkout of the pipelines repo.

## 2026-10-01 backup stubs for step A and step B2 (no workflow edited)

Workflows: Client, Slack Creative Channel Finalizer (`udkwwzdFuPW3K2CE`) and SyncView Calendar, Generate Caption (`rNrRCwKPGuau7sLH`).
Changed: nothing in n8n. Added the key-free status stubs `ROLLBACK.md` section 2 asks for:
`n8n-backups/slack-creative-channel-finalizer.2026-09-30.step-a.stub.json` (the graph before the edit, the five added nodes, restore `8f194a42-e578-446d-97af-2c30f4f0767a`) and
`n8n-backups/generate-caption.2026-09-30.step-b2.stub.json` (the published graph `8d2ffd70-bb0c-49c5-b529-bbaad90176e0`, credentials by reference only, restore `2ac32e2c-331f-4fd4-8b31-637330e5ef27`).
The pre-edit Generate Caption graph had keys typed into Code steps and is NOT committed to this public repo; it exists only in n8n workflow history.
Step C (Booking Recovery Dispatch): no n8n edit; the gate and its replay proof are in `docs/ops/BOOKING_RECOVERY_GATE.md`.
Undo: delete the stub files; nothing else depends on them.


## 2026-10-01 PR 1905, Doctors campaign patch: Kasper Ad Performance Daily Pull edited and published (booked calls only; partial leads NOT done)

Workflow: Kasper Ad Performance, Daily Pull (`2Ax4c78jgI7roXzv`)
Version before: `74798eb9-6b7f-449a-a526-64c7fdfd274b`      Version after: `0fee453a-81d9-46d4-995a-66edce6bdfbd` (published 2026-10-01, about 15:43 UTC; an in between version `062aa2eb-2633-4141-af1f-244088894cb4` was live for about two minutes)
Changed (two steps, nothing else):
- **Extract Lead Emails** and **Build Daily Rows** (Code): the test `utm_campaign !== 'prospecting'` is now `!isTrackedCampaign(...)`, true for `prospecting` or a campaign tag starting "doctors | booked calls" (case, spacing and `+` insensitive). Build Daily Rows also gives a booking its campaign id from the campaign name when it has no `utm_id`, and returns `campaignIdByName` next to `adCampaign`.
- **Pull Unfinished Leads**: was changed to also read calendar `doctor-strategy-call`, then PUT BACK to the original filter (see Tested). It is the same as before this PR.
Why: show Doctors bookings in the Kasper Ad Performance panel (owner request, PR 1905).
Tested (real services, manual runs, nothing but this workflow's own tables written):
- Run `655279` (patched, including the calendar filter): every branch succeeded except **Upsert Unfinished Leads**, answered 400 "invalid input syntax for type timestamp with time zone: n/a-no-sms-consent". The Doctors partial rows hold that sentinel text in `sms_sent_at`, and the Supabase column is a timestamp, so one such row fails the whole batch. Nothing was written by that branch. The filter was put back at once (version `0fee453a`).
- Run `655289` (final version): status success. Supabase counts before and after are identical: Prospecting | Leads 18 days, spend 1372.35, 7 bookings (4 held); Prospecting | Booked Calls 6 days, spend 561.27, 1 booking (0 held); all campaigns rollup 46 days, spend 4178.55, 17 bookings (6 held); 17 lead rows; 14 unfinished lead rows.
- **Not proven:** a Doctors booking in the panel. There are no Doctors rows to show yet: the Meta pull returned no spend for that campaign in the 8 day window and no Doctors booking is in the window. The panel itself was not opened (it needs the admin key). The run was the whole 8 day window, not one day; the workflow has no single day setting and I did not add one.
Undo: in n8n restore version `74798eb9-6b7f-449a-a526-64c7fdfd274b` (workflow history) and publish it. Backup stub: `n8n-backups/kasper-ad-performance-daily-pull.2026-10-01.doctors-patch.stub.json`.
Still open (needs the owner's go): partial leads. `Map Unfinished Leads` must turn a non timestamp `sms_sent_at` (the sentinel text) into null before the Pull filter is widened again; that node was outside this request. Also one Doctors test row (calendar `doctor-strategy-call`, test source) would show as an unfinished lead until excluded.

## 2026-10-01 PR 1905 follow-up: owner approval of the full Doctors patch; read-back of the live workflow (no new edit made by this entry)

Workflow: Kasper Ad Performance, Daily Pull (`2Ax4c78jgI7roXzv`)
Version before the PR: `74798eb9-6b7f-449a-a526-64c7fdfd274b`      Version live now: `4202aeaa-e0df-4adc-851f-8c0e02f4a97b` (active version and latest version are the same)
Apply: nothing was applied by this entry. When the owner's approval arrived the live workflow already held the whole patch. It was saved in two steps after the entry above, by another session on the same account: `a8ee561b-8024-4f0d-8334-33d0c7e7f8ac` (15:58 UTC, Map Unfinished Leads) and `4202aeaa-e0df-4adc-851f-8c0e02f4a97b` (16:02 UTC, Pull Unfinished Leads widened again). Re-applying would have changed nothing, so it was not done.
Read-back (n8n version diff, `74798eb9` to `4202aeaa`): exactly four steps changed, none added or removed, no connection changed, schedule and every credential reference untouched.
- Extract Lead Emails and Build Daily Rows: as proposed in the PR (shared `isTrackedCampaign`, campaign id by name, `campaignIdByName` in the output).
- Pull Unfinished Leads: `anyCondition`, `utm_campaign eq prospecting` OR `calendar eq doctor-strategy-call`, as proposed.
- Map Unfinished Leads: goes **beyond the PR text**. It falls back to the campaign id by name (the campaign NAME column stays empty on that fallback), turns any non date value in the four timestamp fields into null (the fix for the 2026-10-01 400 error above), and skips rows whose `utm_source` contains "test".
Tested: a manual run of the live version, execution `655402` (16:06 UTC), status success. Supabase afterwards, read only: all campaigns rollup 46 days, spend 4178.55, 17 bookings (6 held); Prospecting | Leads 18 days, 7 bookings (4 held); 17 lead rows; 14 unfinished lead rows. Identical to before the PR.
Not proven: a Doctors row in the panel. There are still no Doctors spend days or bookings in the data, and the only Doctors partial rows in the recovery table are tests, which the new test skip drops on purpose.
Undo: restore `74798eb9-6b7f-449a-a526-64c7fdfd274b` in n8n and publish it (all four steps go back). To keep the booking part and drop only the partial leads part, restore `0fee453a-81d9-46d4-995a-66edce6bdfbd`.

## 2026-10-01 New Client → Slack DM (Notion Onboarding) turned off (owner's go, session Beacon)

Workflow: New Client → Slack DM (Notion Onboarding) (`y1bEpXLggfR5HqYV`)
Version: `bc52163a-70e6-4e63-a03a-3f3b5c91d253` (the only version; the graph was not edited)
Changed: **unpublished only** (active true to false). No step, connection or credential touched.
Why: it was active and failing on every poll (24 errors in the 8 days n8n keeps, no error workflow, so nobody was alerted). The Notion form it watched was replaced by the SyncView onboarding form, and the docs already say it is not an operational fallback (F111). The owner decided on 2026-10-01 to turn it off.
Read back after: `active: false`, `activeVersionId: null`, trigger count unchanged.
Not done: not archived or deleted, so its definition stays for the F60 retirement proof. No private JSON export was made by this session (nothing was edited; the only version is unchanged in n8n history and the Sunday weekly backup exports every workflow). Public-safe stub: `n8n-backups/new-client-notion-dm.2026-10-01.deactivation.stub.json`. Inventory updated: `docs/truth/N8N.md`, `docs/ATLAS.md`.
Undo: in n8n open the workflow and publish it again (version `bc52163a-70e6-4e63-a03a-3f3b5c91d253`). It will resume failing until a Notion credential is attached.

## 2026-10-02 Project Central, Sheet API turned off (owner's go, session Roster)

Workflow: Project Central, Sheet API (`Jr7JviDpBHee508N`)
Version: `b6d3c2e7-5a85-4c1b-a1be-6816e7091f53` (the only version, published and active before; the graph was not edited)
Changed: **unpublished only** (active true to false). No step, connection or credential touched. Its two inactive siblings (Inspect, 3-Tab Migration) were already off and are unchanged.
Why: owner decision 2026-10-02 to archive Project Central. Its save path cleared all three live tabs of its own workbook before rewriting them, with no staging or restore (audit F123), and nothing in this repository calls its address (`/webhook/project-central`; searched 2026-10-02).
Read back after: search by name shows `active: false` for all three Project Central workflows.
Not done: not archived or deleted in n8n, and the workbook itself is untouched, so the definition and the data stay for the retirement proof.
Undo: in n8n open the workflow and publish it again (version `b6d3c2e7-5a85-4c1b-a1be-6816e7091f53`); its webhook address works again at once. Nothing else to restore.

## 2026-10-02 Roster, Steps 2 and 3 (owner's go in the request): six workflows edited, one switched off, two temporary test workflows (session Roster)

Plan: `docs/plans/2026-10-02-roster-native.md`. Every edit below reads or writes the roster through the Edge Functions
`roster-read` / `roster-write` with the n8n login "Roster service key" (header `X-Roster-Key`). Test client only for every proof. No key is written here.

Before any edit: `roster-read` and `roster-write` `status` were called with that login from a temporary manual workflow (`6j7bQHBRuFegK6gl`, owner's go, run
once as execution 657172, archived after). Both answered 200: authority `sheet`, 36 clients, 6 managers. (Without the key both answer 401.)

Readers first (published while the Sheet was still the main copy):

1. Clients, Content Ready Notify (`II3sJbSLrptmtWLR`). Before `9f692c9d-d978-4871-8ecd-67d00b945d0c`, after `e65371dd-8e8a-4a46-b70f-3f9d5823e17c` (published about 19:52 UTC).
   Changed: the Sheets step "Get Client Row" became two steps: an HTTP call to `roster-read` (`clients`, with the client name) and a Split Out named "Get Client Row" so the next steps read the same fields.
   Tested: manual run 657173 on the test client: `roster-read` returned the one row; the email step then refused only because the test client has no email (nothing was sent). No real run since.
   Undo: restore `9f692c9d-d978-4871-8ecd-67d00b945d0c` and publish.
2. VIDEO PRODUCTION AUTOMATION (`BrJSe8zCKUccfmIq`). Before `e95369ca-de40-400c-802e-413efbbba853`, after `59e397fd-5cc8-4490-8c2e-5bed3695db0c` (about 19:55 UTC).
   Changed: the two managers-tab downloads (Fetch SMM, Fetch SMM1) now call `roster-read` `managers` as CSV (same three headers, same quoting, same `data` field). The dead Linear step (Code in JavaScript7, the `/linear-issues` webhook, which read each manager's Linear key) now answers `{issues: [], error: "linear_retired"}` and reads nothing.
   Tested: manual run 657174 of the `/linear-issues` trigger returned that answer. The two download steps could not be run alone without creating real tasks, so their CSV was proven by calling the same request from a temporary workflow (output has the three headers and 41 rows; the Lookup step's parsing is unchanged). No real run since.
   Undo: restore `e95369ca-de40-400c-802e-413efbbba853` and publish.
3. MARKET RESEARCH (`FD2QUIOlobkdLOgs`). Before (live) `7ba33725-5c02-42bd-bcf3-f8804f0c3301`, after `cee4d459-5a1c-4f37-9e24-b7e239f2d4d4` (about 19:56 UTC). The unpublished draft `f365365a-08eb-4b89-ada0-c66b3b8a7996` (a login rename only) went live with it.
   Changed: the live CSV download "Fetch Client Config2" and its disabled copy "Fetch Client Config" now call `roster-read` `clients` as CSV. The disabled Sheets step "Get Clients1" was left alone.
   Tested: the Parse step's own code run offline on the new CSV for all 36 current clients found the test client. The workflow was not run (it scrapes and spends money). No real run since.
   Undo: restore `7ba33725-5c02-42bd-bcf3-f8804f0c3301` and publish.
4. SyncView SMM Reports, Manager Sync (`y3rEWCVdB0esN3tO`). Before `2652b79d-b9a4-4bd9-a2ee-79b9c534446d`, after `ac986654-b6e8-4f7b-9460-dc07a8419451` (published about 19:58 UTC).
   Changed: the payload now carries each manager's Slack id, and the call goes to `roster-write` `sync_managers` instead of `smm-weekly-reports`.
   Tested: manual run 657177 answered `{"ok":true,"synced":6}`; afterwards 6 of 6 active managers had their Slack id in the database.
   Then, right after the switch (about 20:01 UTC): **unpublished** (switched off, as the plan says; the function now refuses it anyway). Undo: only valid with the switch back to `sheet`: restore `2652b79d-b9a4-4bd9-a2ee-79b9c534446d` or republish `ac986654-b6e8-4f7b-9460-dc07a8419451`.

Step 3, the switch (20:00:39 UTC): parity first (`node scripts/sheets-mirror-parity.js --strict`: `client_profiles` 36 of 36 matched, **PARITY: clean**; manager rows 41 of 41 equal, 0 differences), then `client_profiles_authority` set to `{"source":"syncview"}`, then the two writers were published:

5. Onboarding, Append Client Row (`RFi70kokkNFHoRC0`). Before `9e4c984e-4ad0-470e-b50a-62c3b2bab9f6`, after `cd50743f-a30c-4857-b210-580b24e33d27` (published about 20:01 UTC).
   Changed: the two Sheets steps became one HTTP call to `roster-write` `upsert_client` with the manager in the same call (adds `postforme_instagram_account_id`, drops `linear_api_key`); the answer is `{ok, roster}`. The webhook still has no sign-in (not changed here).
   Tested: manual run 657183 on the test client: `changed: 1`, manager kept, Sheet copy done; the Sheet showed the new keyword. Undo: restore `9e4c984e-4ad0-470e-b50a-62c3b2bab9f6` and publish (and set the switch back first).
6. Client, Slack Creative Channel Finalizer (`udkwwzdFuPW3K2CE`). Before `7afd1d3c-1099-400d-b682-f7f57585b7a8`, after `aedcda8b-4ccc-4ddd-ab86-f455117c0a91` (published about 20:01 UTC; saved as a draft earlier, never run before the switch).
   Changed: "Read Clients Info" and "Read SMM Assignment" read from `roster-read` (HTTP call, then a Code step of the same name that keeps only this client's rows and always outputs at least one item, as the Sheet read did); "Write Clients Info Creative Channel" is one `roster-write` `set_client_fields` call with the "still empty" check; the read back reads from `roster-read`. Every new step sends its error output to "Prepare Manual Reconcile" like the old ones. The 15 minute timer, the webhook and the daily safety check are unchanged.
   Tested: **the whole published workflow was NOT run.** The test client has a filming plan, so a run would create two real Slack channels and invite people (owner decision 2026-09-30: no real Slack channels for a test), and a test row left in the queue cannot be removed with the tools available. Instead the same calls the steps make were run from a temporary workflow on the test client: write both channel ids with the "still empty" check (changed 2, Sheet copy done), read back, both manager reads (JSON and CSV), a second write against a filled field refused with `expectation_failed`, then cleared. The next real client is the real proof.
   Undo: restore `7afd1d3c-1099-400d-b682-f7f57585b7a8` and publish.

Catch-up copy (about 20:02 UTC): `queue_full_copy` queued 77 rows (36 Clients Info, 41 Social Media Managers), `copy_to_sheet` copied 77, failed 0, pending 0 (execution 657182); parity read again afterwards: **PARITY: clean**.

Proofs on the test client (all cleaned up afterwards): create or change through the Onboarding workflow (above); assign to another manager and back (the Sheet showed the other manager, then the original one); the Finalizer's write (above); the Clients tab save: the database function behind it (`client_profile_admin_edit`) was run as the admin role for the test client, queued one row, and the copy put the change into the Sheet (the function's door needs the admin key, which no session holds, so that door itself was not exercised).

Temporary workflows: `TEMP Roster status check` (`6j7bQHBRuFegK6gl`, archived) and `TEMP Roster switch runner` (`TgepIyq71B4mOf8M`, archived after the proofs). Both manual only, never published.
Way back for the whole change, one step: set `client_profiles_authority` back to `{"source":"sheet"}` after `queue_full_copy` and `copy_to_sheet` until nothing is pending, then restore the versions above (plan, "Way back").

## 2026-10-03 Generate Caption's Save step moved off the n8n Calendar save (owner's go in the request, session Sunset)

Workflow: SyncView Calendar, Generate Caption (`rNrRCwKPGuau7sLH`)
Version before: `8d2ffd70-bb0c-49c5-b529-bbaad90176e0`      Version after: `079050d3-db68-4e10-9828-d6764e7fbe6e` (published 2026-10-03, about 18:57 UTC)
Changed (only the save; generation, progress, cancel and error handling are as before):
- Before: the Code step "Save Caption to Sheet" checked for a cancel, then posted `{client, post: {id, caption}}` to the n8n
  `calendar-upsert-post` webhook from inside the code, with no login, and treated anything but `ok: true` as a failure.
- After: three steps in a row. "Check cancel before save" (Code: the same cancel check, builds the same body) then
  "Save caption (calendar-upsert)" (HTTP Request, POST to the `calendar-upsert` Edge Function, same body, 30 second timeout, saved
  login "SyncView Client Credentials Staff Key", continue on error) then "Save Caption to Sheet" (Code: only `ok: true` counts as
  saved, otherwise the same error message as before, so Mark Job Failed keeps the caption on the job row). The step keeps its
  name so the steps after it are unchanged. No key is typed anywhere.
- About the login: the live `calendar-upsert` is the un-gated build (see the freeze banner in its source), so today it does not
  check a key at all. The login is sent so the call is not anonymous, but it holds `CREDENTIALS_STAFF_KEY`, which the gated
  source in this repo would NOT accept (that source accepts a role key or `SYNCVIEW_WRITER_STAFF_KEY`, and no n8n login holds
  either). If the gated source is ever deployed, this save fails closed: the caption stays on the job row and the card shows the
  usual "could not be saved" message. Give the step a login holding the writer key before that deploy.
Why: the n8n Calendar Upsert workflow was waiting on this one real caller before it can be switched off (step K report).
A copy of the old step, verbatim: `n8n-backups/generate-caption.2026-10-03.pre-save-move.json`.
Tested (test client only, real services):
- Draft, manual run 658538, job `job_sunset_save_draft_1`: the function answered `ok: true`; the test card's caption changed
  from 377 to 363 characters, `updated_at` 2026-10-03T18:56:41.752Z; job row `done/done`. The n8n Calendar Upsert workflow had
  0 runs from 18:50 UTC on (it last ran at 14:48 UTC).
- Published, production run 658543, job `job_sunset_save_prod_1` (mode webhook, success): card caption
  now 341 characters, `updated_at` 2026-10-03T18:58:58.527Z; job row `done/done`. Calendar Upsert again had 0 runs.
Not tested: a failed save on the new path (the function was not made to fail on purpose).
Undo: in n8n, restore version `8d2ffd70-bb0c-49c5-b529-bbaad90176e0` (workflow history) and publish it. Nothing else changes.

## 2026-10-08 Calendar Upsert Post, its Comment Merge helper and six TikTok Upload workflows switched off (owner's go, session Lighthouse)

Workflows and the version that stays saved in each (unpublished only; no step, connection or credential touched):
- SyncView Calendar, Upsert Post (`pWSqaqVw7dmqhYOA`): `7ef44971-5c6b-46d7-b7d1-68a504913d28`
- Calendar Comment Merge (helper) (`meM78zr1Gcl72c6f`): `d9e14bb7-080c-4f42-9c0e-587d00c535c0`
- SyncView TikTok Upload, Submit (`o6wWaGNlIlyZFTX7`): `e95ee3d7-57ec-4e2d-8594-2adbf8edbffb`
- SyncView TikTok Upload, Submit (Direct) (`qGJ7mUjml98DSiGo`): `264ea658-39c2-449c-b215-d7daa08e53ac`
- SyncView TikTok Upload, Media Upload URL (`FlvoUXIFwRDg8KUb`): `f7acdd9b-3738-491b-a14f-bae0956bffc7`
- SyncView TikTok Upload, List (`iYb1896sIAclGvy8`): `6323674d-fc89-424a-bed7-7047b220a114`
- SyncView TikTok Upload, Status (`IjayuU6jkA21aKo3`): `965543e4-7adc-468c-b7e9-ab31b3276476`
- SyncView TikTok Upload, Cancel (`4ca3li54eRFtSfXE`): `bfa573f0-1964-4bdc-bab0-83c3c27932cc`
Changed: unpublished (active true to false). Nothing deleted, nothing edited.
Why: SyncView no longer calls them. Calendar staff saves go only to the `calendar-upsert` function since #1858 (client links
always did), Generate Caption saves through the function since 2026-10-03, and the QA write-path probes assert zero
`calendar-upsert-post` calls. TikTok has run on Supabase since the `tiktok_upload_source` switch was set to `supabase` on
2026-10-07 17:42 UTC (OPEN_REPAIRS 362). The helper is only ever called by Upsert Post.
Evidence, checked immediately before switching off on 2026-10-08: zero runs of Upsert Post and the helper after 2026-10-07 15:00
UTC, and zero runs of the six TikTok workflows after 2026-10-07 17:45 UTC.
Read back after: search by name shows `active: false` for all eight; `SyncView TikTok Upload, Result` (`1qZmOQPtG6rKYlK7`) is
still `active: true`.
Left on, on purpose: `TikTok Upload, Result`, because Post For Me's result webhook still points at it (3 runs on 2026-10-07 after
the cut-over). It goes off once the function's result action is deployed and the webhook is re-pointed.
Backup: the saved versions above stay in n8n (deactivated, not archived), and the Sunday weekly backup exports every workflow to
the private Drive folder. The Upsert Post graph names a client in its code comments, so no copy is committed to this public repo.
Undo: in n8n open the workflow and publish it again (the version above comes back). For TikTok, publish all six, then set
`tiktok_upload_source` back to `n8n`. For Calendar, publish the helper first, then Upsert Post.

## 2026-10-09 Five unused SyncView workflows switched off (owner's go, session Lighthouse)

Workflows and the version that stays saved in each (unpublished only; no step, connection or credential touched):
- SyncView Caption Prompts, Save (`RGkuE8d4uJg6CPde`): `9b750ccb-cdf5-43f0-a70b-c478ed73c62f`
- SyncView Caption Jobs, Status (`5KnYvvZ33B78Khny`): `56879e80-1a36-4a71-a005-c2baa021e7d6`
- SyncView Caption Jobs, Update (`vwRfBZsmUMtDqbYM`): `1af36f80-f31f-4314-bd12-4b4f84142678`
- SyncView Calendar, Get (`KViFEOqSRBNdCJRk`): `51dcb7ec-f756-4d06-ac8f-39dbfc7b7b1d`
- SyncView Kasper, Queue (batch) (`TcWOfnKd4Csdnnbv`): `6fd805a3-be1e-4cd7-ab44-906aa635de7c`
Changed: unpublished (active true to false). Nothing deleted, nothing edited.
Why: replaced by `caption-prompts-save` and the `caption_prompts` table (OPEN_REPAIRS 291), the `caption-jobs` function (303)
and the page's own database reads (308). Listed as ready by session Shipwright (OPEN_REPAIRS 389, docs/ops/OWNER_SHIP_LIST.md).
Evidence, checked immediately before switching off on 2026-10-09: zero runs of all five since 2026-10-02 00:00 UTC.
Read back after: workflow details show `active: false` for all five.
Left on, on purpose: `Caption Prompts, Get` (first-load fallback, 291), `Sample Review, Upsert` (still running, cause under
investigation) and `TikTok Upload, Result` (until Post For Me's webhook is re-pointed, 370).
Backup: the saved versions above stay in n8n (deactivated, not archived), and the Sunday weekly backup exports every workflow.
Undo: in n8n open the workflow and publish it again.

## 2026-10-09 TikTok Upload, Result switched off (owner's go, session Lighthouse)

Workflow and the version that stays saved (unpublished only; no step, connection or credential touched):
- SyncView TikTok Upload, Result (`1qZmOQPtG6rKYlK7`, webhook `/webhook/tiktok-result`): `fa247b1c-26c6-472b-b4c1-031afbab9afa`
Changed: unpublished (active true to false). Nothing deleted, nothing edited.
Why: Post For Me results now reach the `tiktok-upload` function directly (OPEN_REPAIRS 370). On 2026-10-09 the owner ran
`node scripts/tiktok-pfm-webhook.js --register`, which answered "Already there" and listed exactly one Post For Me webhook,
the function's own. The owner asked to finish moving TikTok results off n8n.
Evidence, checked immediately before switching off: the workflow's last run was 2026-10-08 18:47 UTC, and four posts on
2026-10-09 (14:03 to 15:29 UTC) were flipped to `posted` with their TikTok link in `tiktok_uploads` with no n8n run at all.
`tiktok_upload_source` reads `supabase`.
Undo: in n8n open the workflow and publish it again, then register its URL as a Post For Me webhook.

## 2026-10-06 Sales email fixes in five workflows (owner's go, session Lighthouse; recorded late on 2026-10-16)

Written down ten days late, from the session transcript and n8n's own version history (each version carries its own
description). The edits were made through the n8n connector, not a PR.
- Normal Sales, Booking Handler (`ghpbQQJizAnR6p2b`): before `2d1251a3-c12b-4c05-b124-07158026b7ba`, after
  `8ec62fc6-300a-4531-9541-5b01829e8607` (14:48 UTC, same-day new leads no longer start the nurture twice) and
  `9db9a023-54c8-44c7-9c7c-e1ded6702392` (16:48, new lead decided by HubSpot deal id; a contact created in the last day or
  with a sequence started in the last 14 days is the same lead rebooking).
- Normal Sales, Pre-Call Nurture (`310kO3OnG1yytE2D`): before `3c1aaee9-89ad-4b82-9bac-558c54c07a88`, after
  `9fed15bf-4ec2-4c06-8306-5a8cbe27d26b`, `b8a44a19-f018-4ab3-baf9-ec4f9fd6d56e` (same-day calls get no nurture, owner's
  decision) and `c2f093c6-c645-4c5b-be47-c681ce5922e0` (one sequence per booking; a rebook supersedes the old sequence at
  its next step; email 1 skipped if already sent in the last 7 days; older cancellations ignored).
- AI Sales, Pre-Call Nurture (`GaYgLJy8NCPUUfw5`): before `2df4bdaf-d68d-4c49-8806-6cef994395c2`, after
  `6be68c03-4aa8-456a-887e-11d00e804fd2` (the same guard as the normal nurture).
- Sales, Call Booked (iClosed) (`xoPqojySDriQ8Mzh`): before `53b41eeb-365a-492d-b49c-83f55381bd68`, after
  `2458d5a7-de48-48b6-a933-53297c074128` (16:50, AI funnel: single sequence start, new lead by deal id, same-lead rebook),
  then `15b2bfc5-a89d-45e1-99d1-d746abd5cdf9` and `2f2414c5-f2fc-4317-9434-fc92ac47bd5e` (19:19, emails carry the
  booking's own iClosed meeting link; Roam links refused).
- Sales, Doctors Instant Booking Link (`cM3G9REliKpwicnR`): before `a36d56f1-9a10-4260-9fa4-f28de44ea4ff`, after
  `ffd58a03-7b2f-4a48-a0b5-dc5fa8d1a9c8` (waits 3 minutes after Submit; a lead who booked meanwhile gets no instant email
  or text).
- Sales, Booked Call to Meta CAPI (`s8lsPpKqWYhscLPV`): settings only (an error workflow so a failure alerts), no new
  saved version.
Why: leads got duplicate or missing pre-call emails (owner's reports 2026-10-06).
Tested: each change on fake addresses with the sending steps pinned, so nothing was sent; every test sequence stopped by
itself at the "still the current booking?" check (checked 2026-10-06 21:06 UTC). Not tested end to end: the 3 minute pause
and the HubSpot deal lookup (first real run on the next real booking).
**Regression this caused, found and fixed by another session:** the 19:19 edit of `xoPqojySDriQ8Mzh` was made from a copy
older than 2026-09-15 and dropped the video-editor interview admit. Restored 2026-10-14 in `afaa0f36-f917-47ce-89f3-a63bf6d55f72`
(see `docs/truth/`, #2075).
Undo: restore the "before" version of each workflow in n8n's version history and publish.

## 2026-10-06 CLIENTS METRICS and TOP VIDEOS switched off (owner's go, session Lighthouse; recorded late on 2026-10-16)

Workflows: CLIENTS METRICS (`Q4n1bagJYBkurEaI`) and TOP VIDEOS (`DyVPx0neUZ94R0hJ`), 20:47 UTC.
Changed: unpublished (active true to false). Nothing deleted, nothing edited.
Why: the owner paused analytics (2026-10-06) and both were the main Apify spenders. The replacement jobs'
practice runs were switched off the same evening. A daily watcher checks they stay off.
Undo: in n8n open each workflow and publish it again (Apify must still be paid for).

## 2026-10-13 Four SyncView Calendar workflows switched off (owner's go, session Lighthouse; recorded late on 2026-10-16)

Workflows (unpublished only; no step, connection or credential touched), 14:42 UTC:
- SyncView Calendar, Append Post (`iA54ipMOybicmYBh`)
- SyncView Calendar, Delete Post (`JcekBKUzELgX4HjH`)
- SyncView Calendar, Reorder (`OXd0sUoSJYMspGTF`)
- SyncView Calendar, Reorder (batch) (`lTtZNLrQLpIZqwAY`)
Changed: unpublished (active true to false). Nothing deleted, nothing edited. With the three switched off earlier, all
seven Calendar workflows are off.
Why: the old Calendar workbook is kept as a frozen backup (owner's decision 2026-10-13); the page has saved to the
database since 2026-10-07.
Evidence, checked immediately before: no run of any of the four since 2026-10-07.
Undo: in n8n open each workflow and publish it again.

## 2026-10-16 SyncView Calendar, Generate Caption switched off (owner's go, session Lighthouse)

Workflow and the version that stays saved (unpublished only; no step, connection or credential touched):
- SyncView Calendar, Generate Caption (`rNrRCwKPGuau7sLH`, webhook `/webhook/generate-caption`): `09a03ded-d354-4c84-a90e-46c428014eb7`
Changed: unpublished (active true to false) at about 05:45 UTC. Nothing deleted, nothing edited.
Why: owner decision 3 on the calendar-upsert retirement plan (2026-10-16): remove the page's fallback first, then switch
the workflow off. The fallback removal is #2102 (merged `e680a69f`); every caption runs on `caption-generate`.
Evidence, checked immediately before: the live page and every bundle it loads no longer contain the webhook address; the
workflow's last run was 2026-10-09 14:03 UTC; on main only backups, tests and mocked probes mention the address.
Read back after: workflow details show `active: false`.
Undo: in n8n open the workflow and publish it again (the page no longer calls it, so it would also need #2102 reverted).

## 2026-10-11 /doctors early follow-up: partial capture and recovery sender edited and published (owner's go, website session briefed from the Ads lane; recorded late on 2026-10-16 by Billboard)

Written down five days late, from the Ads lane's campaign tracker and n8n's own version history. Edits made through the n8n
connector; the page half is synchrosocial PR #181 (merge `de8da99`, live 2026-10-12 about 15:08 UTC).
- Sales, Doctors Partial Lead Capture (`8nq6jGbpmCDZxnQz`): before `0aa042b8-9e5f-4a19-b9dd-6a92045959d9`, after
  `d45a36a5-04f8-4ae3-b7a6-32ecddd8a31d` (save as soon as the email is valid; one row per lead; "Not right now" cancels),
  `668af30d-5c78-4995-94ed-cbe0b72378f3` (update and cancel match the row by email only) and
  `b7f8eb47-b786-41bc-847f-8790ad103ae4` (first follow-up due 20 minutes after the visitor's last change), published 2026-10-11.
- Sales, Booking Recovery Dispatch (`nQ4vnZ8bmG3E3Lor`): before `2a92756f-b635-4a72-9f71-70f797552acd`, after
  `5bdeec03-4376-4a07-bd3b-4a14c0eecde7` (2026-10-11 20:02 UTC: "finish your application" wording for /doctors leads who
  never pressed Submit; everyone else unchanged).
Why: visitors who typed name, email and phone but left before the $3,000 question got no follow-up (owner's decision 2026-10-11).
Tested: five cases with test addresses and `utm_source=test`; one real text to the owner's own phone (2026-10-12 14:22 UTC);
live test row emailed 2026-10-12 15:29 UTC; nothing reached Meta; test rows cancelled or closed.
Undo: restore `0aa042b8-9e5f-4a19-b9dd-6a92045959d9` (capture) and `2a92756f-b635-4a72-9f71-70f797552acd` (sender) and
publish, then revert synchrosocial `de8da99`.

## 2026-10-15 Booking Recovery Heartbeat digest counts only the ads (owner's go, session Tally, Ads lane; recorded on 2026-10-16 by Billboard)

Workflow: Sales, Booking Recovery Heartbeat (`a2sJJ3oZMefASPl2`)
Version before: `d5310994-fd1e-4ef5-9afc-d7819c1859f8`      Version after: `f25786e8-ff6f-41d1-aac6-3d389cdf4fb3` (2026-10-15 15:16 UTC, published)
Changed: the "Summarise 24h" code step only. The digest numbers now count only rows with `utm_source=facebook` and
`utm_medium=paid`, broken down by ad (`utm_content`), with one line for everything not from the ads. The four alarms and the
whole-table "nothing captured" alarm are unchanged and still cover every row.
Why: the daily Slack message mixed every iClosed calendar into one total (owner's request 2026-10-15).
Tested: one manual run 2026-10-15 15:16 UTC (execution 670165, success); first scheduled run 2026-10-16 13:00 UTC
(execution 670891, success). Session Tally has not sent its own report yet; this entry is from n8n's history.
Undo: restore version `d5310994-fd1e-4ef5-9afc-d7819c1859f8` in n8n and publish.

## 2026-10-17 Booked Call to Meta CAPI: real page per calendar, referral and DM links skipped (owner's go, session Lighthouse)

Workflow: Sales, Booked Call to Meta CAPI (`s8lsPpKqWYhscLPV`), Code node "Authenticate + Evaluate" only.
Version before: `f120ace1-5d63-4396-8c7a-48207ec2660a`      Version after: `69044008-85e0-4c20-9e97-a4bec7fa187c` (2026-10-17 17:56 UTC, published)
Changed: (1) `event_source_url` follows the booking calendar (`doctor-strategy-call` to /doctors,
`social-media-consultation` to /apply, `ai-intro-call` to /ai, anything else the home page) instead of always /apply;
(2) `utm_source` exactly `referral` or `outbound_dm` (any case, trimmed) is skipped like test traffic, the same rule as
`MetaPixel.astro` on synchrosocial.com since synchrosocial #182; (3) the skip label reads `excluded_traffic`. Nothing else.
Why: Meta could not tell which page a booking came from, and our own referral and DM links taught Meta the wrong people
(Ads lane, Pixelfix proposal in synchrosocial #182; owner's go 2026-10-17).
Tested: version diff checked (only these lines). Two manual runs with simulated bookings, with the Meta call and the
`meta_capi_sent` table pinned so nothing was sent or written: execution 671857 (doctors calendar, facebook source: fires,
URL /doctors) and 671858 (`utm_source=Referral `: skipped, `excluded_traffic`).
Undo: restore version `f120ace1-5d63-4396-8c7a-48207ec2660a` in n8n and publish.

## 2026-10-18 One-off DoctorEmailEntered backfill to Meta (owner's go, Ads supervisor Billboard)

Workflow: Ads, One-off DoctorEmailEntered backfill (18 Oct 2026) (`PCChAls5J5KwV5aP`), new, version `6cec4132-5c5b-44f4-a46c-6bf5fcfe9777`. Never published; run once by hand (execution 672759, 2026-10-18 20:02 UTC), then archived.
Changed: no existing workflow touched. The new workflow read `booking_recovery` (`xEhLpKwNv8uTaeAK`, doctor-strategy-call, utm_source facebook, utm_medium paid, last 6.9 days), left out test addresses and row 296 (already sent live on 2026-10-17), and sent one `DoctorEmailEntered` event per remaining row to dataset 4309835332571875 through the existing "Facebook Graph account" credential: real event time, event_id `dee-backfill-<row id>`, page /doctors, hashed email/phone/name, fbc built from the stored fbclid, custom_data `backfill: true`.
Why: the event went live on 2026-10-17 (synchrosocial #182). The new ad sets will aim at a custom conversion on it, so Meta gets the past week's real form starters as history. Meta accepts website events up to 7 days old.
Tested: Meta answered `events_received: 9` (fbtrace AsxRKrFNREymJWxJ2BMkEXE). Rows sent: 219, 220, 221, 222, 224, 248, 250, 289, 293.
Undo: not possible to delete events from Meta; they are marked `backfill: true` and use their own event_id prefix. The workflow is archived and can be restored from n8n's archive if ever needed.

## 2026-10-21 Educators test page: five workflows learn the educator-strategy-call calendar (owner's go in the request, Ads lane)
Why: a separate test page (synchrosocial.com/educators, not built yet) books on its own copy of the iClosed doctor calendar, `educator-strategy-call`. The old calendar name was written into five workflows, so a booking or lead on the new calendar would have been ignored (no Meta Schedule, no HubSpot or Kasper alert) or sent back to /doctors. Every edit only ADDS the new calendar; doctors and every other calendar behave as before. A lead is told apart by a new `page` tag the new page will send (absent on /doctors).
- Sales, Booked Call to Meta CAPI (`s8lsPpKqWYhscLPV`), Code node "Authenticate + Evaluate": version before `69044008-85e0-4c20-9e97-a4bec7fa187c`, after `9ae0c6e0-8865-4e7d-a568-521d65f0be3b`. Added the calendar to the acquisition list and mapped it to /educators for `event_source_url`. Diff checked: only those two places.
- Sales, Call Booked (iClosed) (`xoPqojySDriQ8Mzh`): before `afaa0f36-f917-47ce-89f3-a63bf6d55f72`, after `6cca8532-9840-4f5b-b2d3-7ce4d930935d`. "Is Normal Funnel Event?" accepts the new calendar (same handler path as doctors); the Kasper Telegram alert labels it Educators. Diff checked: only those two nodes.
- Sales, Doctors Partial Lead Capture (`8nq6jGbpmCDZxnQz`): before `b7f8eb47-b786-41bc-847f-8790ad103ae4`, after `c05a1df4-6cb4-4adb-8bc1-58a5ceef62e1`. The saved row's calendar follows the `page` tag; the saved answers also keep "Which fits you?" (`fit`) when sent.
- Sales, Doctors Instant Booking Link (`cM3G9REliKpwicnR`): before `96ab1b9d-8e78-492c-a6ab-63c688361f9c`, after `cc73e41e-22ed-4f0b-9a06-1415bbc3f3e8`. Same two changes; the instant email and text carry the booking link of the lead's own calendar.
- Sales, Booking Recovery Dispatch (`nQ4vnZ8bmG3E3Lor`), Code node "Select Due": before `5bdeec03-4376-4a07-bd3b-4a14c0eecde7`, after `18c7d590-53b3-4e46-a94b-328f7a303f2e`. The new calendar is in the link list, the "practice" word list and the human-wording calendars; a lead who left early is sent back to /educators, not /doctors.
Read and found no change needed: Booking Recovery Heartbeat (`a2sJJ3oZMefASPl2`; counts Facebook paid rows by ad name, not by calendar). Not read: Kasper Ad Performance Daily Pull (it filters on the doctor calendar and campaign names; educator bookings may need a campaign-name rule in the panel).
Tested: not run end to end yet, because the page and the iClosed question do not exist. Two of the diffs were checked line by line. The first full test uses test traffic after the page ships (`?utm_source=test`, a plus-address email, no phone), and its result goes in the Ads tracker.
Undo: restore each "before" version above in n8n's workflow history and publish.

## 2026-10-21 Educators page: the saved fit answer is labelled "Where are you today?" (owner's go in the request, Ads lane)
Why: the educator page's iClosed question "Which fits you?" was replaced by a new question "Where are you today?" (identifier where-are-you-today) on the educator event only. The two workflows that store the page's answer now print the new label in the lead notes. Label text only; no logic, calendar or answer check changed. Nothing in n8n reads the old question id or its position.
- Sales, Doctors Partial Lead Capture (`8nq6jGbpmCDZxnQz`), Code node "Authenticate + Normalize": before `c05a1df4-6cb4-4adb-8bc1-58a5ceef62e1`, after `e611bfee-1108-4098-aedb-1251248e3676`. Diff checked: one string.
- Sales, Doctors Instant Booking Link (`cM3G9REliKpwicnR`), Code node "Authenticate + Normalize": before `cc73e41e-22ed-4f0b-9a06-1415bbc3f3e8`, after `14e43579-b3e2-4532-8d55-4cca381f1954`. Diff checked: one string.
Left alone: Meta CAPI and Booking Recovery Dispatch still point educator links at /educators, which forwards to the new address with the query kept.
Tested: not run end to end yet (first full test waits for the owner's go, test traffic only).
Undo: restore each "before" version in n8n's workflow history and publish.

## 2026-10-22 Meta CAPI: educator bookings get the new page address and their own label (owner's go in the request, Ads lane)
Why: the doctors-who-teach page moved from /educators, and every booking carried the same `content_name`, so Meta could not count bookings from the new page apart from /doctors.
- Sales, Booked Call to Meta CAPI (`s8lsPpKqWYhscLPV`), Code node "Authenticate + Evaluate": before `9ae0c6e0-8865-4e7d-a568-521d65f0be3b`, after `6404214a-d39e-4338-8993-932213e5a39c` (published). `educator-strategy-call` now maps to `https://synchrosocial.com/doctors-who-teach` and its Schedule carries `content_name: educator_call_booked`; every other calendar keeps `acquisition_call_booked`. Nothing else changed. An intermediate version `79e49b88-6518-44a8-97c6-058724741069` saved the new code in a stray nested field (no behaviour change) and was replaced within two minutes.
Tested: two manual runs with a test booking on the educator calendar (executions 675887 on the stray version, 675888 on the final): skipped as test, nothing sent to Meta; the final run's payload shows the new address and label.
Undo: restore `9ae0c6e0-8865-4e7d-a568-521d65f0be3b` in n8n's workflow history and publish.

## 2026-10-22 Booking Handler: test bookings skip the HubSpot contact and deal (owner's go in the request, Ads lane)
Why: every test booking on the doctor or educator calendar created a HubSpot contact and a deal in "appointment scheduled". The owner chose to skip only the HubSpot step for tests; the confirmation email, the confirmation text, Kasper's Telegram and the pre-call emails still run so a test shows the whole experience.
- Normal Sales, Booking Handler (`ghpbQQJizAnR6p2b`): before `3b5667f6-f2ae-4a88-b79b-8a223ef7bd92`, after `fd551429-581e-4765-8c95-a2b093156336` (published). New If node "Test Booking?" between the input and "Find Contact": an email matching the owner's own plus-address test pattern (the same pattern the Meta CAPI workflow uses) goes straight to "Normal New Booking Today?"; everything else goes to "Find Contact" exactly as before. No other node changed.
Tested: not run yet. This workflow is only started by the Call Booked router, so the first check is the owner's next full test booking (planned later); its run should show no HubSpot node executed.
Undo: restore `3b5667f6-f2ae-4a88-b79b-8a223ef7bd92` in n8n's workflow history and publish.

## 2026-10-22 Recovery email and text ready for the Doctors who teach page (owner's go in the thread, Ads lane)
Why: a launch check of the recovery flow for synchrosocial.com/doctors-who-teach (internal name educators, calendar `educator-strategy-call`) found the iClosed capture did not know the new calendar, the educator wording still said "practice" and "application", the 21 Oct label edit was never published, and one refused text (Twilio 21612, 2026-10-20, execution 673654) stopped the whole hourly send. Doctors and every other calendar keep their behaviour and wording. The owner chose to keep texting non-US numbers and to keep Kasper's alerts for test leads.
- Sales, Booking Recovery Capture (iClosed) (`31DnMJLU3YM89py1`), "Authenticate + Normalize": before `6210da40-812f-4931-abfb-05e460f9c24d`, after `c4be7354-3aca-48d3-9655-777fb5f37f84`. `educator-strategy-call` added to the sales calendar list, so an educator lead who opens the calendar is no longer closed as `other_calendar` (seen on run 675232) and still gets the 30 minute reminder.
- Sales, Doctors Partial Lead Capture (`8nq6jGbpmCDZxnQz`), "Authenticate + Normalize" and "Decide Insert": before `c05a1df4-6cb4-4adb-8bc1-58a5ceef62e1` (live), after `424a5859-42c0-4146-b4e5-cdb7be5adae0`. The consent stamp records the page (`educators-step1-2026-10-22` for the new page, the old stamp for /doctors). Publishing also put the 21 Oct label change live.
- Sales, Doctors Instant Booking Link (`cM3G9REliKpwicnR`), "Human Wording": before `cc73e41e-22ed-4f0b-9a06-1415bbc3f3e8` (live), after `20c14a33-e72f-4605-b5f7-e5e54fe83ff8`. Educator email and text talk about "what you've built" and "our call", not an application. Also puts the 21 Oct label change live.
- Sales, Booking Recovery Dispatch (`nQ4vnZ8bmG3E3Lor`): before `18c7d590-53b3-4e46-a94b-328f7a303f2e`, after `bbb6da3b-fed5-4231-acca-a163b493acfa`. "Select Due": educator wording for the reminder and the early-leaver message, early-leaver links go straight to /doctors-who-teach. "Send Recovery SMS" now continues on error into a new Slack node "Alert: Recovery Text Failed" (DMs the owner the lead, calendar and error), so one refused number no longer stops other leads. "DM Sidney (Sent)" says 8am to 6pm, matching the code.
- Sales, Booking Recovery Heartbeat (`a2sJJ3oZMefASPl2`), "Summarise 24h": before `f25786e8-ff6f-41d1-aac6-3d389cdf4fb3`, after `86270c84-b963-4787-a5a0-74729fb4a116`. Each ad line in the 9am digest starts with its page (Doctors page or Doctors who teach page, from the calendar). Totals and alarms unchanged.
Tested: each changed code step was run locally against sample rows (doctors, educators, other calendar, test lead); doctors output unchanged, educator output as approved. Saved code read back from n8n and compared. Not yet run end to end: the owner will do one full test with test traffic later.
Undo: restore each "before" version above in n8n's workflow history and publish.

## 2026-10-22 Educator call emails: own confirmation and pre-call nurture, built but not switched on (owner's go in the thread, Ads lane)
Why: bookings on `educator-strategy-call` reached the same handler as /doctors and got the /doctors confirmation, text wording and six pre-call emails, because the router never tells the handler which calendar was booked. The owner approved new copy for this page. /doctors and every other calendar keep every email word for word. Plan and source copy: synchro-pipelines `ads/nurture-educators/`.
- New workflow `Educators Sales — Pre-Call Nurture` (`lU5RlPUBsmlMsFSf`), published version `5429b1af-7e00-4c8e-968a-d33eaed55bd5`. An exact copy of `Normal Sales — Pre-Call Nurture` (`310kO3OnG1yytE2D`, version `c2f093c6`: same waits, cancel check, supersede and duplicate checks, same data tables) with the six new emails and its starts labelled `educators`. Connections and parameters diffed against the planned build: identical apart from the email bodies and the funnel label. Nothing calls it until the switch below.
- Normal Sales, Booking Handler (`ghpbQQJizAnR6p2b`): before `fd551429-581e-4765-8c95-a2b093156336` (the "Test Booking?" edit above, published one minute earlier and kept), after `811f4f65` (published). Input gains `event_slug`. New If nodes "Educator Booking? (Confirmation)" and "Educator Booking? (Nurture)", new Gmail node "Send Confirmation (Educator)" and new "Start Educator Nurture" (calls `lU5RlPUBsmlMsFSf`). The text wording says "what you've built or want to build" for the educator calendar and "your brand/work" otherwise. Any slug other than `educator-strategy-call`, including an empty one, takes exactly the old path.
- Tested with pinned data, nothing sent and both nurtures pinned: execution 675894 (educator calendar, test address) took the educator confirmation and the educator nurture; 675895 (doctor calendar, non-test address) took the old confirmation and the old nurture.
- Preview: a throwaway workflow (`ovnsyauVqjBuOTNf`) sent the educator confirmation and all six emails once to the owner's own plus-address (execution 675898, all seven delivered to the Primary inbox), then was archived.
- NOT done, waiting for the owner: the switch. `Sales — Call Booked (iClosed)` (`xoPqojySDriQ8Mzh`, live `6cca8532`) must pass `event_slug` in "Start Normal Funnel". Until then the handler always sees an empty slug and educator bookings still get the /doctors emails.
Undo: restore `fd551429-581e-4765-8c95-a2b093156336` on the handler and publish; archive `lU5RlPUBsmlMsFSf`.

## 2026-10-22 Educator call emails switched on: the router passes the calendar (owner's go in the thread, Ads lane)
Why: the owner read the preview and said to switch on now (entry above built everything but this).
- Sales, Call Booked (iClosed) (`xoPqojySDriQ8Mzh`), node "Start Normal Funnel": before `6cca8532-9840-4f5b-b2d3-7ce4d930935d`, after `73723410-f331-4c14-b002-489259d4657f` (published). Adds the `event_slug` input, filled from "Normalize Booking". Version diff checked: only that field and its schema entry. Handler `ghpbQQJizAnR6p2b` confirmed still on `811f4f65`.
- Effect: `educator-strategy-call` bookings now get the educator confirmation, text wording and pre-call emails (`lU5RlPUBsmlMsFSf`). /doctors and /apply bookings carry their own slug and take the unchanged path.
Tested: not yet end to end; the owner's planned full test booking (book, reschedule, cancel) is the first live run.
Undo: restore `6cca8532-9840-4f5b-b2d3-7ce4d930935d` on the router and publish.

## 2026-10-22 Recovery reminder text goes even after the booking-link text (owner's go in the thread, Ads lane)
Why: the launch test of the Doctors who teach page (22 Oct) showed that a lead who submits but does not book got the 3 minute booking-link text and then never the 30 minute reminder text: the instant link stamps `sms_sent_at`, so the sender treated the lead as already texted (execution 676018 stopped at "Send SMS?"). The owner chose to let the reminder text go too, at most two texts per lead.
- Sales, Booking Recovery Dispatch (`nQ4vnZ8bmG3E3Lor`), Code node "Select Due": before `bbb6da3b-fed5-4231-acca-a163b493acfa`, after `d7af558d-2f77-4722-a230-b08ce29d5cab` (published). A text is still owed when the only text so far is the booking-link text (`sms_sent_at` equals `raw.instant_sent_at` and `raw.instant_sms` is yes). Once the reminder goes, `sms_sent_at` changes and no third text is possible. Quiet hours, opt-out, consent and the booked check are unchanged. Applies to every calendar that uses the instant link (doctors and doctors who teach).
Tested: saved code read back from n8n and compared (identical apart from a trailing newline); run locally on four sample rows (booking-link text only: email and text; reminder already sent: email only; no text yet: both; no consent: email only). Live on 22 Oct with a test lead on a non-US number: booking-link text at 22:07 UTC, reminder email and reminder text at 22:38 UTC (execution 676125), no third text.
Undo: restore `bbb6da3b-fed5-4231-acca-a163b493acfa` in n8n's workflow history and publish.

## 2026-10-22 New workflow: a moved iClosed call restarts the pre-call emails (owner's go in the thread, Ads lane)
Why: the launch test (22 Oct) showed a reschedule in iClosed reached no n8n workflow, so the pre-call emails kept the old call time. iClosed offers a "Call rescheduled" webhook event.
- New workflow Sales, Call Rescheduled (iClosed) (`lpnLIPUFSo7bURWf`), published version `ac0e6058-272a-4688-a7bc-d3af555e5028`, webhook path `iclosed-call-rescheduled`. For the doctor, educator and consultation calendars: Telegram to Kasper ("Sales call moved"), then restart the calendar's pre-call nurture (`lU5RlPUBsmlMsFSf` for educators, `310kO3OnG1yytE2D` otherwise) with the new time. The old run stops by itself at its next check because a newer start is recorded; email 1 is not repeated (existing 7 day rule). If the new time is today, it only records a newer start so the old run stops. No existing workflow changed. It also stores the payload's top-level key names, to confirm the field names iClosed sends on a reschedule.
- iClosed: the owner added a webhook for "Call rescheduled" to that address (22 Oct, about 22:15 UTC).
Tested: dry run with pinned data (execution 676097, educator call moved to a later day: took the educator restart; nothing sent). A live reschedule of a test booking at 22:19 UTC did NOT reach the workflow; being checked with the owner.
Undo: unpublish or archive `lpnLIPUFSo7bURWf` and remove the iClosed webhook.

### 2026-10-22: Call Rescheduled webhook path fixed, live test passed

- Workflow `lpnLIPUFSo7bURWf`: the webhook path changed from `iclosed-call-rescheduled` to `iclosed-call-reschedule`, to match the address saved in iClosed. Published version `8cced4a3-08ed-48a9-8248-9a324873ad80`.
- Live test: a test educator call was moved in iClosed at 22:52 UTC. Execution 676137 ran green and restarted the educator nurture (execution 676138). The test call was then cancelled.

### 2026-10-23: Cancel check by email, plain-text recovery emails

Approved by the owner on 23 Oct after an inbox check of the 22 Oct test run.

- Educator and normal pre-call nurture (`lU5RlPUBsmlMsFSf`, `310kO3OnG1yytE2D`): every "Check Cancellation" step now matches by email only, not email plus call time. Any cancellation recorded after the sequence started stops it. Before, a call that was moved and then cancelled at its new time kept getting emails. Published versions `e14ec6a8` and `1a26451c`. The AI nurture is unchanged.
- Instant booking link (`cM3G9REliKpwicnR`, "Send Instant Email") and recovery dispatch (`nQ4vnZ8bmG3E3Lor`, "Send Recovery Email (Human)"): sent as plain text (the approved wording, no logo or signature table), because the HTML version landed in Gmail's Promotions tab. Published versions `129d49ea` and `b4523217`. The older non-human recovery email is unchanged.
- Live test: one unbooked educator lead and one educator booking cancelled the same day, on 23 Oct at about 15:35 UTC. The inbox result is added below once the emails have arrived.
- Result (23 Oct): the cancelled booking's educator nurture (execution 676707) found the cancellation at its first check (16:37 UTC) and stopped with no pre-call email sent. The unbooked lead got the instant link and the 30 minute reminder once each, as plain text, but Gmail still filed both under Promotions. Plain text alone did not move them to Primary.

## 2026-10-25 Weekly backup: no repo zip, database dump first, retries on the Drive uploads (owner's go, SyncView stand-in)
Why: "SyncView - Weekly Backup" failed on 4 and 25 Oct and crashed on 18 Oct. Google Drive refused the uploads with 403 rateLimitExceeded after the repo zip, which had grown to about 450 MB. Because "Upload Workflows JSON" stops the run on error, the database dump never ran. The last complete dump before this fix was from 18 Oct.
- SyncView - Weekly Backup (`jlVfbg0Njxf1It7h`): before `81b902da-b8e0-4268-b5b1-57724b4dec60`, after `97a22f94-fb8b-4a0f-a470-8a8be7cf3789` (published, still active).
  - "Download GitHub Repo Zip" and "Upload Repo Zip" are disabled, not deleted. GitHub already holds the code.
  - The six database dump nodes ("Dump calendar_posts" to "Upload Supabase JSON") are moved to the top of the canvas, so they run first. Their settings and wiring are unchanged.
  - Retry On Fail (5 tries, 5000 ms apart) is on for "Upload Supabase JSON", "Upload Workflows JSON" and "Upload Repo Zip".
  - Schedule, credentials, folder ids, the Main Sheet copy and the error workflow are unchanged.
Tested: one manual run, execution 678274, 17:09:45 to 17:10:37 UTC, status success. The workflows JSON read-back check passed. The new 2026-10-25 folder in SyncView Backups holds the database dump (49.0 MB), the n8n workflows JSON (5.6 MB, written last) and the Main Sheet copy. A second 2026-10-25 folder from the failed 06:00 run holds only a Main Sheet copy. It was left as is.
Leftover: the workflow description and the canvas sticky note still mention the repo zip.
Undo: restore `81b902da-b8e0-4268-b5b1-57724b4dec60` in n8n's workflow history and publish.

## 2026-10-26 Lead activity logs into the Leads CRM (owner's go in chat, 21:31 UTC)
Why: the Leads CRM (`crm-leads`, action `ingest`, client-analytics #2355) needs one row per form, booking, move, cancel and send. Every change below adds only an HTTP Request node "CRM: Log ..." that POSTs to `crm-leads` with the existing Supabase credential, `onError` continueRegularOutput, a 10 second timeout, and no outgoing connection, so a CRM failure can never stop or change the existing path. Only provider ids and template names are sent, never message bodies. Idempotency keys are stable per fact (booking id, email plus call time, Gmail message id, Twilio sid).
- Sales, Call Booked (iClosed) (`xoPqojySDriQ8Mzh`): before `73723410-f331-4c14-b002-489259d4657f`, after `0fa7ae30-4fb8-4912-ab79-70f2fc4adbf8` (published). "CRM: Log Booked" (`booked`, `call_at` = call start) on the true outputs of "Is Sales Call Event?" and "Is Normal Funnel Event?", so AI, doctors, educator and consultation bookings are all logged here. Source from the calendar: doctors-ad and educators-ad (ad), consultation and ai-intro (other), test for the test address. Hiring interviews are not logged.
- Sales, Call Rescheduled (iClosed) (`lpnLIPUFSo7bURWf`): before `8cced4a3-08ed-48a9-8248-9a324873ad80`, after `7f6cdeb5-fd7a-4079-bc3f-19fceaa75b31` (published). "CRM: Log Rescheduled" (`rescheduled`, new time) on the true output of "Sales Calendar?".
- AI Sales, Call Cancelled (iClosed) (`r8b6IU2762qkmSvZ`): before `a4c28d46-e8c7-4088-bc6f-09211669c2c8`, after `05e363a7-a47e-4494-aab8-a59a04f86360` (published). "CRM: Log Cancelled" (`cancelled`, old time in detail) on "Has Email", next to "Record Cancellation".
- Sales, Doctors Partial Lead Capture (`8nq6jGbpmCDZxnQz`): before `424a5859-42c0-4146-b4e5-cdb7be5adae0`, after `1be64de0-be24-4ac0-8191-c07f9440ff6d` (published). "CRM: Log Form Capture" (`form_capture`, one per email and page, with UTM fields) after "Respond Armed" and "Respond Updated", so the page's answer is never delayed.
- Sales, Doctors Instant Booking Link (`cM3G9REliKpwicnR`): before `129d49ea-2eab-42c2-9416-cde75db2b5e7`, after `310de0e9-a128-4aba-96a5-bd88e2fd5683` (published). "CRM: Log Form Submit" (`form_submit`) after "Respond Accepted"; "CRM: Log Email Sent" (`email_sent`) after "Send Instant Email"; "CRM: SMS Went Out?" (If, Twilio sid present) then "CRM: Log SMS Sent" (`sms_sent`) after "Send Instant SMS".
- Sales, Booking Recovery Dispatch (`nQ4vnZ8bmG3E3Lor`): before `b4523217-2dc2-4ea8-8c67-d5dee8fa60c5`, after `8310a497-fdee-4db5-a77d-51a13ea8bd4a` (published). "CRM: Log Recovery Email" (`recovery_email_sent`) after both recovery email nodes; "CRM: Log Recovery SMS" (`recovery_sms_sent`) on the success output of "Send Recovery SMS".
- Normal Sales, Pre-Call Nurture (`310kO3OnG1yytE2D`): before `1a26451c-d860-4211-aec8-9baa9e7767dd`, after `88be039d-5b59-44d0-b95d-8eece091613e` (published). "CRM: Log Nurture Sent" (`nurture_sent`, template = email node name) fed by all six email nodes.
- Educators Sales, Pre-Call Nurture (`lU5RlPUBsmlMsFSf`): before `e14ec6a8-f5ed-492c-b1dd-7a50e3ede5a2`, after `40ec3b9e-66c4-45b9-80c8-340394ad1a9d` (published). Same node, fed by the six educator emails.
Not changed: Normal Sales, Booking Handler (`ghpbQQJizAnR6p2b`) has two unpublished drafts from 26 Oct (the confirmation text removal); publishing would ship them, so it was left alone and its bookings are logged by the router instead. Its confirmation email and text are not logged yet. Inbound SMS Relay (`m6T2atZGGXKlDqfw`) is not wired: `ingest` creates a new lead for an unknown number, so any non-lead texting the toll-free number would become a lead. The AI pre-call nurture is not wired.
Tested: no workflow was run by hand (they send real messages). Each node was read back from n8n (credential, onError, connections) and `crm-leads` without the key answers 401. After publishing, the hourly Booking Recovery Dispatch ran green at 00:00 UTC on 27 Oct (execution 679226, nothing due, so no CRM call yet). No booking, form or send reached a changed workflow before this entry, so the first real event is the first end-to-end check: look for its `crm_events` row and the node's green output in that execution.
Undo: restore the "before" version of each workflow in n8n's workflow history and publish, then set `logged` back to false for `recovery` and `pre_call_nurture` in `supabase/functions/_shared/crm-automations.mjs`.

## 2026-10-27 Kasper Ad Performance: unfinished leads from the educator calendar (owner's go in the request, Ads lane)
Why: the panel's unfinished-lead pull matched only `doctor-strategy-call`, so unfinished leads from the doctors-who-teach page (`educator-strategy-call`) never reached Kasper's panel.
- Kasper Ad Performance, Daily Pull (`2Ax4c78jgI7roXzv`), Data Table node "Pull Unfinished Leads": before `4202aeaa-e0df-4adc-851f-8c0e02f4a97b`, after `798557fc-22f5-4d44-bc15-3fe59a458f8c` (published). Added a third "any" condition: calendar equals `educator-strategy-call`.
- Undo: publish the before version. Test-source rows stay filtered out by "Map Unfinished Leads".

## 2026-10-27 Booking Handler: "no confirmation text" version actually published (owner's go in the request, Ads lane)
Why: the 26 Oct edits removing the booking confirmation text were saved but never published; a launch test booking on 27 Oct (execution 679774) still sent the text.
- Normal Sales, Booking Handler (`ghpbQQJizAnR6p2b`): active version before `811f4f65-855c-4cad-a39f-0d94baf8669b`, after `0c1354cd-26e4-40a9-b37c-ad279e0dbdb4` (published, "No confirmation text for any booking"). This also brings live the 26 Oct educator-only variant `fa5f420b` it was built on. Undo: publish `811f4f65`.

## 2026-10-27 Educator pre-call email 3: wording approved 26 Oct copied in (owner's go in the request, Ads lane)
- Educators Sales, Pre-Call Nurture (`lU5RlPUBsmlMsFSf`), node "Educator 3 - Results and Speed": before `40ec3b9e-66c4-45b9-80c8-340394ad1a9d`, after `ad970004-3deb-486b-9fbd-6d8f6695d833` (published). Subject and two sentences copied from the approved email Doc (membership numbers reworded; two case-study lines swapped for two public ones from the site's case studies). Rest of the email unchanged. A stray draft with a placeholder body was saved for about a minute and never published. Undo: publish the before version.

## 2026-10-27 Inbound SMS Relay: replies from known leads logged in the Leads CRM (owner's go in chat, 13:31 UTC)
Why: the 26 Oct entry left this workflow unwired because `ingest` would create a lead for any unknown number. `crm-leads` gained a `match_only` mode, so a reply now logs only when the number already belongs to a lead.
- Sales, Inbound SMS Relay (`m6T2atZGGXKlDqfw`): before `78ebaf58-d422-44f9-b6bc-1315b5811c2f`, after `f45009f1-c12d-44e0-8474-474e0274ca75` (active version, "CRM: log inbound SMS replies (match only)"). Added HTTP Request node "CRM: Log SMS Reply" that POSTs `ingest`, event `sms_reply`, `match_only: true`, idempotency key from the Twilio message sid, with the existing Supabase credential, a 10 second timeout, onError continue and no outgoing connection, so the Telegram relay to Kasper is unchanged. Only the sender number and sid are sent, never the message text. Unknown numbers create nothing.
- Logged on 29 Oct after a re-check found the entry missing. Undo: publish the before version.

## 2026-11-02 One-off test workflow: lead profile fetch (owner's go in chat, 14:54 UTC)
Why: check that the Instagram profile service already connected in n8n returns the signals the owner uses to judge a booked lead (verified badge, followers, posts, highlights, recent posts), before building an automatic lead check.
- New workflow `cuTa15UawgDGhCOD` "TEST - Lead profile fetch (Apify, one-off)": manual trigger, one HTTP call to the profile service with the existing house credential, 20 booked-lead handles. Run once (execution 684324, success, 20 profiles), then archived. No live workflow was changed; nothing was sent to Meta.

## 2026-11-02 Slack Creative Channel Finalizer: an empty profile email waits instead of parking (owner's go, via the supervisor; OPEN_REPAIRS 673)
Why: an empty profile email counted as `client_email_mismatch`, which parks the job as `manual`, and nothing ever retries a `manual` job. That is how a new client's channels stalled on 2 Nov.
- Client — Slack Creative Channel Finalizer (`udkwwzdFuPW3K2CE`), Code node "Check Readiness and Slack Decision": before `aedcda8b-4ccc-4ddd-ab86-f455117c0a91`, after `49a29c76-1c2a-4292-b37b-1e1aec21dd38` (published, applied by the supervisor at about 23:13 UTC). One line added before the email comparison: `if (!clean(clients[0].email)) return wait("Client email is not on the SyncView profile yet.");`. A different, non-empty email still parks as `client_email_mismatch`.
- Not changed: the owner declined the proposal to drop the form answers from "DM Owner Manual Reconcile"; it still carries them.
- Undo: publish `aedcda8b` again.

## 2026-11-03 OPEN_REPAIRS 696: Slack Creative Channel Finalizer builds the kickoff at finalize time (published by the supervisor on the owner's go)
Workflow: Client - Slack Creative Channel Finalizer (`udkwwzdFuPW3K2CE`)
Version before: `49a29c76-1c2a-4292-b37b-1e1aec21dd38`      Version after: `f2bf8c50-df81-4e76-aab5-f41a910878b5` (published 2026-11-04, about 00:02 UTC)
Changed (one change, three steps):
- New step **Read Sales Intake** (Supabase, credential "Supabase - SyncView Calendar", the one Read Filming Plan uses): get all
  `sales_intakes` rows whose `client_email` matches the queue row's email (case-insensitive); always outputs, continues on error.
- New Code step **Build Kickoff**: the code in `scripts/n8n-finalizer-build-kickoff.js` (`BUILD_KICKOFF_JS`), byte for byte. It
  writes `kickoff_text` and passes the Clients Info readback fields through.
- Exact steps added (Clients Info Verified? sits at [5020,80], Post Kickoff to Slack at [5260,40]):
  - **Read Sales Intake**: `n8n-nodes-base.supabase` v1 at [5140,-200]; resource row, operation getAll, table `sales_intakes`,
    return all, filter manual / all filters: `client_email` **ilike** `={{ $("Pick One Pending Job").first().json.email }}`;
    settings Always Output Data on, On Error "continue (regular output)"; credential as Read Filming Plan.
  - **Build Kickoff**: `n8n-nodes-base.code` v2 at [5380,-200]; mode run once for all items, JavaScript, code =
    `BUILD_KICKOFF_JS` from `scripts/n8n-finalizer-build-kickoff.js`.
- Wiring: Clients Info Verified? (true) → Read Sales Intake → Build Kickoff → Post Kickoff to Slack (the old direct link from
  Clients Info Verified? (true) to Post Kickoff to Slack is removed; its false branch is unchanged). Post Kickoff to Slack's text
  changes from the queue row's `kickoff` to `{{ $json.kickoff_text }}`; its channel stays `{{ $json.creative_channel_id }}`.
- Not changed: every readiness, channel, roster, readback and form-answers step; the owner's fallback DM (still the snapshot);
  provisioning (still writes the snapshot the logins come from).
Why: owner, 3 Nov 2026 ("fix the onboarding documents so that ... the onboarding message in the creative channel ... is done
correctly"; "Yes, change the n8n workflow"; "Keep posting logins in Slack").
Tested: `node test/n8n-finalizer-build-kickoff.js` runs the step's code on fictional step outputs (33 checks, after the owner's
review removed the CCS, GD and videographer lines: the full layout,
every placeholder when a piece is missing, logins word for word, the newest live sales intake, no double asterisks). The
finalizer never sends test clients, so no live run.
Read back after publishing (Chanfix, live, read-only): active version `f2bf8c50`; Build Kickoff's code sha256 `e92e593b…`, equal to
`BUILD_KICKOFF_JS` at the merged commit; Read Sales Intake always outputs, continues on error, uses the Read Filming Plan
credential; wiring Clients Info Verified? (true) → Read Sales Intake → Build Kickoff → Post Kickoff to Slack, false branch
unchanged; Post Kickoff's text `{{ $json.kickoff_text }}`. The validator's two warnings (userIds on the two invite steps) were
there before. Live proof: the next real client's kickoff.
Undo: restore version `49a29c76-1c2a-4292-b37b-1e1aec21dd38` in n8n (workflow history). Nothing else to turn back.

## 2026-11-06 Log the 1:1 call with Kasper calendar in the CRM (owner go in the Ads thread)
Why: a booking on the "1:1 Call with Kasper" iClosed calendar (slug `1-1-call-with-kasper`) was ignored by the booking router, so a real lead never reached the Leads CRM. Ads, Meta and Telegram are unchanged on purpose.
- Sales, Call Booked (iClosed) (`xoPqojySDriQ8Mzh`): before `0fa7ae30-4fb8-4912-ab79-70f2fc4adbf8`, after `026224bf-3091-4f0f-8c45-985815a07861` (published). Two new nodes on the "not a normal funnel event" branch: "Is Kasper 1:1 Call?" (slug equals `1-1-call-with-kasper`) then "CRM: Log Booked (1:1)" (`booked`, source `kasper-1on1`, kind other, fire-and-forget like "CRM: Log Booked"). The existing "Ignore Other Event Types" branch is untouched.
- Tested: not run end to end. The next booking on that calendar is the test; check the person appears in Leads at Call 1 booked.
Undo: restore version `0fa7ae30` of the workflow.

## 2026-11-09 Community Manager hiring role, Account Manager label (owner go in the hiring rebrand thread)
Why: the owner rebranded the Client Success role to Account Manager and opened a Community Manager role (iClosed event `community-manager-application`); without this, those applications were ignored and never reached Kasper.
- Hiring, Application Capture (iClosed) (`oi4BPg79dykdet6H`): before `034f5540-d468-4d2c-8ad9-ebd2639ad0da`, after `4865c4c8-1f18-48f4-afea-c9ef82f1bbc0` (published). Normalize + hard gate accepts `synchrosocial/community-manager-application` as role `community-manager` (at least 5 answers; the video answer is the one whose question mentions a video and whose answer looks like a link). Alerts name the role from a new `roleLabel` field; the client-success role now reads "Account Manager". Other roles' rules unchanged.
- Sales, Call Booked (iClosed) (`xoPqojySDriQ8Mzh`): before `026224bf-3091-4f0f-8c45-985815a07861`, after `6863e995-53ce-4b9d-8089-7b1c682c5b44` (published). Normalize Booking maps `community-manager-interview` to role `community-manager`.
- Needs PR #2628 merged and its migration applied before a community manager capture succeeds; until then it fails at the capture step with no alert.
Undo: restore the two "before" versions.

## 2026-11-16 Shorter Account Manager and Community Manager forms (owner go in the supervisor thread)
Why: about 55 people per role started the iClosed application and left before finishing; the owner cut both forms to six short questions (AI use, client or community experience, a portfolio link, a 60 second video). The capture gate demanded at least 10 answers for Account Manager and found the video only by the old "Record a 60 to 90 second video" wording, so the shorter form would have been ignored.
- Hiring, Application Capture (iClosed) (`oi4BPg79dykdet6H`): before `4865c4c8-1f18-48f4-afea-c9ef82f1bbc0`, after `3dab9984-3ad4-4e2a-8b3d-835ce15a2913` (DRAFT; publishing from the session was blocked, the owner presses Publish). Normalize + hard gate: Account Manager and Community Manager need at least 5 answers (Video Editor keeps 10); the video answer is also found by any "Record a ... video" question. Old forms still pass.
- Order: publish this, then change the two iClosed forms, then send one test application per role (a +hirecheck email) and check it lands in SyncView with Kasper's alert.
Undo: publish version `4865c4c8`.

## 2026-11-17 Applications without a video still reach Kasper (owner go in the supervisor thread)
Why: the owner decided an application must reach Kasper even when the applicant pasted no video link; on 17 Nov a Community Manager applicant typed "-" for the video and was dropped at the gate. The same day a real short-form Account Manager application was refused by hiring-automation (still demanding 10 answers); MR 31 fixed that side (OPEN_REPAIRS 726) and the refused application was replayed.
- Hiring, Application Capture (iClosed) (`oi4BPg79dykdet6H`): before `3dab9984-3ad4-4e2a-8b3d-835ce15a2913`, after `ebe95605-e43a-478d-b372-86ff4a4035c8` (published by the owner). Normalize + hard gate: the video link is no longer required; a missing or unusable video is sent empty (hiring-automation stores null); a blank answer to a "Record a ... video" question no longer makes the form incomplete; the Telegram alert says "Video: none sent" when there is none. Everything else unchanged.
- Needs MR 31 live (it is: migration applied, hiring-automation v57) before a no-video capture succeeds.
Undo: publish version `3dab9984`.

## 2026-11-25 Doctor ads lead guard: title word list (owner's go 17:25 UTC, Ads lane)
Why: the Instagram check counted everyday words ("do", "rn", "np", "of course") as professional titles, so junk passed, and missed real ones ("dr" written straight before the first name, "healthcare provider"), so a likely real chiropractor was marked unsure on 25 Nov. The ads are paused until 30 Nov, so the change went in while no paid traffic arrives.
- Sales, Doctors Lead Guard (`BKJgWtWqRjEcuyGz`), node "Apply Lead Rule" only: before `91692bc3`, after `814fd36c` (draft saved 17:28:37 UTC, published between 17:29:36 and 17:29:59 UTC). Everyday words no longer count as titles. Added: the common medical specialties and degree letters, "nurse", "board certified", "healthcare provider" (not "your healthcare provider"), degree letters as a separate part of the Instagram name, and "dr" written straight before the person's own name. Size bars, the "Other" rule and the verdict rule are unchanged. One node changed, no connection changed.
- Tested: five pinned runs with made-up profiles (executions 706313 to 706317), 84 offline cases as expected, and one live test through the real webhook (execution 706318, test email, utm_source test): pass, established, 3.0 s. Its log row is marked is_test; Meta was not told and no alert went out.
- Full entry: the Ads lane's lead guard change file, "Update 25 Nov 2026 17:30 UTC".
Undo: publish version `91692bc3` again.

## 2026-11-29 /experts-who-teach landing page: Doctors Partial Lead Capture edited and published (two versions)

Workflow: Sales Doctors Partial Lead Capture (`8nq6jGbpmCDZxnQz`)
Version before: `1be64de0-be24-4ac0-8191-c07f9440ff6d`      Versions after: `7b2805fc-e88b-4a52-9e14-e0e812a76e33` (about 19:22 UTC), then `43d509a4-e56d-42de-81d9-b9b2344947ad` (about 19:27 UTC); both published
Changed: a "Page Alias" code step in front of Authenticate and Normalize rewrites the page `/experts-who-teach` to `educators`, so the new page uses the educator calendar and wording, and flags `raw.page = experts-who-teach` in the stored lead. Second version: the stored lead keeps that flag for the recovery email. Other pages are unchanged.
Why: Sidney's go (29 Nov 2026, 19:20 UTC) so leads from the new ad page book correctly.
Tested: read-only review by the Ads lane (19:58 UTC). No live test lead; the first real lead from the page is the test (check `raw.page`).
Undo: restore version `1be64de0-be24-4ac0-8191-c07f9440ff6d` in n8n (workflow history), then publish.

## 2026-11-29 /experts-who-teach landing page: Instant Booking Link and Booking Recovery Dispatch edited and published

Workflow: Sales Doctors Instant Booking Link (`cM3G9REliKpwicnR`)
Version before: `871657b2-1d03-4938-a14f-d155522914d9`      Versions after: `55365905-d11e-4529-9835-e1fb73c6187a` (about 19:22 UTC), then `aa407bde-0381-461b-b4a1-bf78efb4f06f` (about 19:27 UTC); both published
Changed: the same "Page Alias" step (`/experts-who-teach` is treated as `educators`; flag kept as `raw.page`). Other pages unchanged.

Workflow: Booking Recovery Dispatch (`nQ4vnZ8bmG3E3Lor`)
Version before: `24ae0b2b-07c5-49d3-9417-05f1f4c82f0d`      Version after: `384c5b0e-9228-4f39-9300-d976703b541d` (about 19:27 UTC, published)
Changed: one line. The recovery email for leads with `raw.page = experts-who-teach` links back to `/experts-who-teach`; every other lead is unchanged (still `/doctors-who-teach` for educators from the old page).
Why: Sidney's go (29 Nov 2026, 19:20 UTC) and his yes on the card at 19:23 UTC.
Tested: no live test lead; the first real lead is the test.
Undo: restore the "before" version of each workflow in n8n (workflow history), then publish.

## 2026-12-05 19:41 UTC: Kasper Ad Performance, Daily Pull (2Ax4c78jgI7roXzv) switched off
- What: unpublished (deactivated). No node changed. Its five kasper_ad_* tables are kept as they are.
- Why: Sidney parked the Kasper Ad Performance tab (MR 223); the Leads page Ads tab replaces it. Sidney's go: decision card, 5 Dec 19:39 UTC.
- Undo: publish the workflow again.

## 2026-12-05 Form side taught the two new niche pages (/relationships, /spiritual): five workflows edited and published

Why: the owner's go on a decision card, 5 Dec 2026 19:39 UTC ("fix and test book both"). Before this, a lead from the two new pages was treated as a doctors lead after the form: doctors calendar link in the 3 minute email and text, doctors wording in the reminder, CRM source `doctors-ad`, and a lead who reached the calendar had the armed follow-up cancelled as `other_calendar`.

- Sales, Doctors Instant Booking Link (`cM3G9REliKpwicnR`): before `e05d52fb-e60c-4452-8ec1-1facffd4e8f9`, after `455b9abb-9d4d-4e65-9095-1e7fff4d51fa` (published). "Page Alias" remembers the two pages as `niche_page`. New step "Niche Calendar" (between "Decide Actions" and "Human Wording") sets the calendar and flags the row `raw.page`. "Human Wording" has the two calendar links and the approved niche wording. "CRM: Log Form Submit" uses source `relationship-ad` / `spiritual-ad`.
- Sales, Doctors Partial Lead Capture (`8nq6jGbpmCDZxnQz`): before `43d509a4-e56d-42de-81d9-b9b2344947ad`, after `f93dfcdf-c5d8-4386-abdb-367bb452ccbf` (published). Same "Page Alias"; new step "Niche Calendar" (between "Decide Insert" and "New Lead?"); "CRM: Log Form Capture" source per niche.
- Sales, Booking Recovery Dispatch (`nQ4vnZ8bmG3E3Lor`): before `23c86638-97e5-4cd9-8268-26c2aa02125e`, after `c5bf3882-c47b-4ec8-a9c2-48aed6a93811` (published). "Expert Link Swap" also builds the reminder email and text for rows on the two niche calendars (own calendar link, link back to the own page, approved niche wording). "Select Due" untouched.
- Sales, Booking Recovery Capture (iClosed) (`31DnMJLU3YM89py1`): before `c4be7354-3aca-48d3-9655-777fb5f37f84`, after `e41be95d-6a63-40bc-ab52-53dfc4872148` (published). New step "Niche Acquisition" (between "Arm or Touch" and "Abandoned?"): the two niche calendars get the same outcome as a doctors lead instead of `other_calendar`. The HubSpot mirror still skips them. `expert-strategy-call` not added.
- Sales, Doctors Lead Guard (`BKJgWtWqRjEcuyGz`): before `6bc12f87-4b0d-4a83-8240-7e9a2dcf2246`, after `29167dcf-24bc-4426-a130-ce5b52849e02` (published). New step "Niche Title Words" (between "Apply Lead Rule" and "Log Verdict"), on the two niche pages only: a niche title in the Instagram name or bio counts as a professional title. "Answer Page" and "Build Checked Signal" read the new step. The calendar is still never blocked.

Not changed: the doctors, educators and experts paths; the two "Authenticate + Normalize" steps.

Tested (test details only, nothing reached Meta): one form fill and one booking per page. Partial capture run 716756 armed the row on `relationship-strategy-call` with `raw.page`. Instant link run 716759 built the niche email with the niche calendar link (send skipped as `already_booked`, the shared test phone). Bookings: router runs 716764 and 716776, niche emails 716767 and 716779 (confirmation sent), Meta runs 716763 and 716775 skipped as test with labels `relationship_call_booked` / `spiritual_call_booked`. Lead guard run 716771 green. Both test calls cancelled (cancel runs 716782, 716783).
Not proven by a live send: the 3 minute email and the 30 minute reminder for the niches; the new title words on a real profile.

Undo: restore the "before" version of each workflow in n8n (workflow history), then publish.

## 2026-12-08 Sales workflows log contracts, payments and onboarding into the Leads CRM (owner's go on card 14:30 UTC)
Why: HubSpot step 3 (mirror). HubSpot stays in charge; the Leads CRM now also records what happened. Same pattern as the 26 Oct entry: each new node is an HTTP Request named "CRM: Log ..." that POSTs `crm-leads` action `ingest` with the existing Supabase credential, `onError` continueRegularOutput, a 10 second timeout, and no outgoing connection, hung on as the last branch of an existing node, so a CRM failure can never stop or change the existing path. Only provider ids and template names are sent, never message bodies. Idempotency keys are stable per real fact (contract id, invoice id, payment id, Gmail message id, intake id). The three money events (`contract_signed`, `invoice_paid`, `onboarding_sent`) use `match_only: true`: they log only for someone already in the CRM, an unknown payer creates nobody, and each fills its date on the person only if blank. No existing node, email, text, HubSpot step, credential, schedule or condition was touched. Each change was read back as a version diff: one or two nodes added, nothing removed or modified, one connection added per node.
- Sales, Contract Signed (`gAqqhjIcpBxW9wB6`): before `100c030d-b5fc-4065-baf3-52ae48f57fb4`, after `b70886c9-fc6f-4b39-9b9d-b9abb2e38882` (published). "CRM: Log Contract Signed" (`contract_signed`, match only) after "Mark Contract Signed", so only the first signing is logged.
- Sales, Invoice Paid (Stripe) (`OmAExq4kdDdNk1HP`): before `800fe7ed-3010-492a-879a-1ee6f7153f8e`, after `fe247d31-b50a-467e-bf21-83d950c5b89c` (published). "CRM: Log Invoice Paid" (`invoice_paid`, match only) after "Mark First Invoice Paid", so renewals and repeat payments are never logged.
- Sales, Payment Received (Commas) (`1T64i88a7oXh1TP8`): before `62fde701-0b95-4af9-ab38-81dfc6a81161`, after `d8e78a9f-15df-447b-a7e2-084898201872` (published). "CRM: Log Invoice Paid" (`invoice_paid`, match only) after "Mark First Invoice Paid", so only the first qualifying payment is logged.
- AI Client, Send Onboarding Email (`z9Rt1Np00nfvFe6J`): before `43886b46-079d-4d2a-b967-68d9dc8027cc`, after `05cc129d-b26c-4dcb-a106-77644869b452` (published). "CRM: Log Onboarding Sent" (`onboarding_sent`, match only) right after "Send Onboarding Email".
- Normal Client, Send Onboarding Email (`I6EES5l97h2fCims`): before `2714b7e7-7427-410d-8862-4456005e8461`, after `114fcf76-9878-45b1-810b-0a5e1b13ca10` (published). Same node name and event, right after its "Send Onboarding Email".
- Sales Intake, Submit (`K8eriMC5r8sudLDB`): before `78b65c40-694f-4c8a-b582-15d64d28868d`, after `5838f11f-e755-4c8b-9845-3d9e8a2dfd95` (published). "CRM: Log Form Submit" (`form_submit`, creates the person if missing, source `sales-intake`) after "Notify Sidney", so it logs once the agreement and email went out. Preview-only requests do not reach it.
- Sales, Booking Recovery Capture (iClosed) (`31DnMJLU3YM89py1`): before `e41be95d-6a63-40bc-ab52-53dfc4872148`, after `55bed71d-b569-4831-92fb-c64557c6ed86` (published). "CRM: Acquisition Capture?" (If, acquisition calendars only, so client kickoff calendars are never logged) then "CRM: Log Form Capture" (`form_capture`, one per person and calendar, with UTM fields), fed from "Build CRM Payload".
- AI Sales, Post-Call Next Steps (`XM70AtHSrsCsfd3k`): before `8f721f29-6315-447b-abc0-386ee678f060`, after `fc4dc063-583b-4ec3-a30e-0c6747edb4a7` (published). "CRM: Log Next Steps Email (Monthly)" and "(Quarterly)" (`email_sent`, template = email node name, Gmail message id) after the two next-steps email nodes.
Already logged, not changed: Sales, Call Booked (iClosed) (`xoPqojySDriQ8Mzh`, "CRM: Log Booked" and "(1:1)"); Sales, Booking Recovery Dispatch (`nQ4vnZ8bmG3E3Lor`, "CRM: Log Recovery Email" and "Log Recovery SMS"); Normal Sales, Booking Handler (`ghpbQQJizAnR6p2b`, its bookings are logged by the router above).
Skipped: Client, Onboarding Provisioning (`t2RP7QNHrbQx52f4`). `ingest` has no event that marks a person won (the stage never changes on the money events), and no existing event fits provisioning, so nothing was added and no API was invented. To log it, crm-leads needs a new event first.
Seen, not changed: in both Send Onboarding Email workflows the last step "Move Deal to Onboarding Sent Stage" sets the HubSpot stage to `closedlost`. That looks wrong for a client who just got onboarded; it is the existing behaviour and outside this go.
Tested: no workflow was run by hand (they send real emails and texts and write HubSpot). Field paths were taken from the existing nodes' own code (the Stripe and Commas classifiers, the iClosed normaliser, the intake builder), not from a new execution. The first real contract, payment, onboarding, intake or capture is the end-to-end check: look for its `crm_events` row and the green node in that execution.
Before copies: n8n keeps every "before" version in workflow history (ids above); the private files in `n8n-before/` hold the version id, node count and the connection that was extended.
Undo: restore the "before" version of a workflow in n8n's workflow history and publish. Then set `logged` back to false for `onboarding_email` in `supabase/functions/_shared/crm-automations.mjs` if both onboarding workflows are rolled back.

## 2026-12-08 Sales workflows log signatures and payments into Leads when HubSpot has no contact (owner's go on card 18:14 UTC)
Why: the "CRM: Log ..." nodes added earlier today only run after HubSpot found the contact, with `match_only: true`. When HubSpot had no contact, the workflow went to its "Alert - Contact Not Found" Slack message and Leads got nothing; a real payment was lost to Leads this way. Each of the three workflows now has one extra HTTP Request node, copied from its existing "CRM: Log ..." node (same URL, same Supabase credential, `onError` continueRegularOutput, 10 second timeout, no outgoing connection), wired as an extra output of "Contact Found?" (not-found output) next to the Slack alert, so the alert path is unchanged. Differences from the original node: `match_only: false` (an unknown payer or signer is added as a person instead of lost), the idempotency key ends in `:nocontact`, and the person carries name and email (Commas also carries phone when the event has one; `ingest` matches email, then phone, then Instagram, and keeps an unknown email as an alternate when it matches by phone). Same events as the originals (`contract_signed`, `invoice_paid`). Each change was read back as a version diff: one node added, one connection added, nothing removed or modified.
- Sales, Contract Signed (`gAqqhjIcpBxW9wB6`): before `b70886c9-fc6f-4b39-9b9d-b9abb2e38882`, after `6aea04b2-cf54-400b-a3ec-ad4a472f192d` (published). "CRM: Log Contract Signed (no HubSpot contact)".
- Sales, Invoice Paid (Stripe) (`OmAExq4kdDdNk1HP`): before `fe247d31-b50a-467e-bf21-83d950c5b89c`, after `da5ec33b-f924-4104-acde-7bbd2682d801` (published). "CRM: Log Invoice Paid (no HubSpot contact)". Renewals never reach "Contact Found?": "New Sale?" already stops `subscription_cycle` upstream, so no extra If was needed.
- Sales, Payment Received (Commas) (`1T64i88a7oXh1TP8`): before `d8e78a9f-15df-447b-a7e2-084898201872`, after `1ffee1b8-001a-46cd-a4ef-53561e57ddf3` (published). "CRM: Log Invoice Paid (no HubSpot contact)", on the final not-found branch (after the email lookup, then the phone lookup). Only `new_sale` intent reaches it through "Route Intent"; renewals, companion events and other events do not. A one-time purchase that fires two new-sale events shares one payment id, so the idempotency key keeps it to one row.
Not changed: every existing node, email, HubSpot step, Slack alert, condition and credential.
Tested: no workflow was run by hand (they write HubSpot and send emails). The next real signature or payment from someone HubSpot does not know is the end-to-end check: look for its `crm_events` row and the green node in that execution.
Undo: restore the "before" version of a workflow in n8n's workflow history and publish.

## 2026-12-09 Onboarding Provisioning logs the returned onboarding form into Leads (owner's go on card 23:30 UTC)
Why: the last live HubSpot workflow with no Leads mirror. It marks the HubSpot deal Closed Won when a client sends back the onboarding form; Leads now hears the same fact through the new `onboarding_form` ingest event (crm-leads v40), which moves the lead to Won.
- Client, Onboarding Provisioning (`t2RP7QNHrbQx52f4`): before `8d7425ec-ab7b-4bb1-a4c6-f482f7d76175`, after `e181a22f-16cd-42f1-a891-6b1a0880e534` (published). One HTTP Request node, "CRM: Log Onboarding Form", copied from the other "CRM: Log ..." nodes (same URL, same Supabase credential, `onError` continueRegularOutput, 10 second timeout, no outgoing connection), wired as an extra output of "Create Client Folder", so it runs whether or not HubSpot knows the contact. `match_only: true`; person carries name, email and phone; key `onboarding_form:<email>`.
Not changed: every existing node, HubSpot step, Slack alert and the Slack queue.
Tested: not run by hand (it makes a Drive folder and writes HubSpot). The next real onboarding form is the end-to-end check: look for its `crm_events` row (detail.event onboarding_form) and the green node.
Undo: restore the "before" version in n8n's workflow history and publish.

## 2026-12-13 23:06 UTC, Booked Call to Meta: use the latest lead check verdict (owner's go, 13 Dec)
Why: the page calls the lead check several times while the form is filled. The Meta step read the first row it found for the email, which can be an early "unsure" or "pass". The owner decided the calendar opens for everyone and only a FINAL pass reaches Meta.
- Sales, Booked Call to Meta CAPI (`s8lsPpKqWYhscLPV`): before `3cb56eb3-b9a4-4429-9779-e951082d0e2e`, after `eadf6395-70b6-4da1-8f28-1d31c28fb22c` (published). Only the "Decide Send" code changed: it picks the guard row with the highest id.
Tested: two pinned test runs with a test email (latest junk after pass: not sent; latest pass after unsure: sent, Meta step pinned so nothing reached Meta).
Undo: restore the "before" version in n8n's workflow history and publish.

## 2026-12-16 01:25 UTC, Booking Recovery Dispatch: the safety gate also asks Leads (owner's go, 16 Dec 00:57 UTC, HubSpot exit step 4)
Why: step 4 of the HubSpot exit moves the gate checks from HubSpot to Leads, booking recovery first. For now the gate asks both and holds a row if EITHER says the person booked or is a customer; HubSpot's half goes in step 5.
- Sales, Booking Recovery Dispatch (`nQ4vnZ8bmG3E3Lor`): before `c5bf3882-c47b-4ec8-a9c2-48aed6a93811`, after `f25e3e80-423c-419b-8690-e3dad11c1bfe` (published).
  - New HTTP Request node "Check Leads Booking" between "Expert Link Swap" and "Find HubSpot Contact": calls crm-leads `booking_check` (PR 41) once per row with the row's email and phone, Supabase credential, 10 second timeout, 3 tries, `onError` stopWorkflow (an error stops the run, nothing sends).
  - "Find HubSpot Contact" reads email and phone from "Expert Link Swap" instead of its input item (its input is now the Leads answer). Search, properties and settings unchanged.
  - "Safety Gate": pairs the Leads answers to the rows by position (one answer per row; a count mismatch throws and nothing sends), applies the same test to both (deal_id, iclosed_status booked, lifecyclestage customer or opportunity), holds if either says so, and marks `_check_hubspot` and `_check_leads` on every item so a run shows where the two disagree.
Not changed: Select Due and its booked-rows table (still the first line of defence), every send, mark, mirror and alert node.
Tested: booking_check probed live with the server key (unknown address: not found; a booked test person by email and by phone only: booked; no key: 401). Gate code run offline against four sample rows and a count mismatch. Not run by hand (it sends real emails and texts); the next hourly run is the end-to-end check.
Undo: restore `c5bf3882` in n8n's workflow history and publish.

## 2026-12-16 15:12 UTC, Contract Signed, Invoice Paid (Stripe), Payment Received (Commas): the onboarding gate also asks Leads (owner's card 14:48 UTC, HubSpot exit step 4)
Why: step 4 of the HubSpot exit moves the gate checks from HubSpot to Leads, one robot at a time. These three decide when a new client gets the onboarding email (contract signed AND first payment, and no email sent yet). For now they ask both and HubSpot's half goes in step 5.
- Each workflow gets a new HTTP Request node "Check Leads Onboarding" just before its HubSpot "Find Contact": crm-leads `onboarding_check` (PR 50) with the signer's or payer's email (Commas adds the phone), Supabase credential, 10 second timeout, 2 tries, `onError` continueRegularOutput (on an error the gates fall back to HubSpot alone, as before).
- The HubSpot gate ("Invoice Paid Too?" or "Contract Signed Too?") now passes when HubSpot OR Leads shows the other half, and only when NEITHER shows the onboarding email as sent. "Is AI Client?" is HubSpot OR Leads.
- When HubSpot has no contact, "Contact Found?" (not-found output) now goes to "Leads Ready To Onboard?": Leads knows the person, shows the other half, does not already show this half (so a re-signed contract or a later payment never counts), and shows no onboarding email. Yes: "Is AI Client? (Leads)" sends the AI or normal onboarding email with an empty deal id (the sub-workflow skips the HubSpot deal move) and DMs the owner. No: the old "Alert - Contact Not Found" Slack message, unchanged. The not-found CRM log node is unchanged.
- Sales, Contract Signed (`gAqqhjIcpBxW9wB6`): before `6aea04b2-cf54-400b-a3ec-ad4a472f192d`, after `858d86a1-9e8f-4c3b-af05-391d55b4b87f` (published).
- Sales, Invoice Paid (Stripe) (`OmAExq4kdDdNk1HP`): before `da5ec33b-f924-4104-acde-7bbd2682d801`, after `49a40059-82bb-4362-9253-e837df3bd60d` (published).
- Sales, Payment Received (Commas) (`1T64i88a7oXh1TP8`): before `1ffee1b8-001a-46cd-a4ef-53561e57ddf3`, after `78bd9c6f-5f25-42f6-8a12-7f8237e0611c` (published). Check node sits on "Route Intent" output 0 (new sale) only.
Not changed: every existing HubSpot step, email, Slack alert and CRM log node.
Tested: onboarding_check probed live with the server key after the deploy (unknown address: not found; three real people by email, one also by phone only, each matched what Leads holds; no key: 401). Draft read back before publishing (connections, credentials, live version untouched). Not run by hand (they write HubSpot and send emails); the next real signature or payment is the end-to-end check.
Undo: restore the "before" version of a workflow in n8n's workflow history and publish.

## 2026-12-17 22:00 UTC, Call Booked (iClosed) and Normal Sales Booking Handler: the new or returning caller check also asks Leads (owner's go, 17 Dec 21:34 and 21:37 UTC, HubSpot exit step 4)
Why: step 4 of the HubSpot exit moves the gate checks from HubSpot to Leads. These two decide whether a booked caller gets the full welcome and nurture or the short "reconnecting" email. For now they ask both; HubSpot's half goes in step 5.
- Each workflow gets a new HTTP Request node "Check Leads Returning" just before its HubSpot "Find Contact": crm-leads `returning_check` (PR 86) with the booking email and phone, Supabase credential, 10 second timeout, 2 tries, `onError` continueRegularOutput (on an error the gate falls back to HubSpot alone, as before).
- "Same Lead Rebooking?" now also treats the caller as new when Leads answers `returning: false` (Leads does not know them, or knows them with no earlier booking a day or more old and no past call). So a caller only gets the short email when HubSpot AND Leads both say returning.
- Call Booked (iClosed) (`xoPqojySDriQ8Mzh`): before `b0d5de90-c361-4a4e-86a4-a2c2341c5f5e`, after `13faad0f-1193-4af9-bd7e-3830d70dae97` (published). Check node on "Is Sales Call Event?" output 0.
- Normal Sales Booking Handler (`ghpbQQJizAnR6p2b`): before `e94d1808-76b5-41b0-a1f0-fec0b9d1ff71`, after `4ef6e4ff-e614-4181-9bb8-4be069a7aed7` (published). Check node on "Test Booking?" output 1.
Not changed: HubSpot contact and deal creation, every email, Slack alert and CRM log node.
Tested: returning_check probed live with the server key after the deploy (unknown address: not found, not returning; a past client by email and by phone only: returning; unknown email with a known phone: matched by phone; no key: 401). Not run by hand (they write HubSpot and send emails); the next real booking is the end-to-end check.
Undo: restore the "before" version of a workflow in n8n's workflow history and publish.

## 2026-12-18 16:05 UTC, Client Slack Creative Channel Finalizer: the kickoff tags the designer (owner's go, 18 Dec 15:52 UTC)
Why: the owner wants every new client's kickoff to tag Rocío to start the camera brand look and the samples, so the supervisor no longer adds the line by hand.
- Client Slack Creative Channel Finalizer (`udkwwzdFuPW3K2CE`): before `f2bf8c50-df81-4e76-aab5-f41a910878b5`, after `33b942f8-3ecf-4ba5-9c31-851a8de93fdb` (published).
  - Node "Build Kickoff": one new constant `rocioTag` (U07CCD8KA05) and one new Action items line "start the camera brand look and the samples" between the SMM line and the thumbnail Canva line. The code is again byte for byte `scripts/n8n-finalizer-build-kickoff.js`.
Not changed: every other node, the trigger, the posts and invites.
Tested: repo test 33 of 33; the live code was byte-identical to the script before the edit. Not run by hand (it posts in a client channel); the next real new client kickoff is the end-to-end check.
Undo: restore `f2bf8c50-df81-4e76-aab5-f41a910878b5` in n8n's workflow history and publish.

## 2026-12-22 01:30 UTC, Client Onboarding Provisioning: no client logins in the kickoff any more (owner's card, 22 Dec 01:27 UTC)
Why: the brief this workflow writes is posted in Slack and kept in a Data Table, and it carried the account logins from the form. The owner chose a link to SyncView instead.
- Client, Onboarding Provisioning (`t2RP7QNHrbQx52f4`): before `e181a22f-16cd-42f1-a891-6b1a0880e534`, after `6ff33d56-9787-429d-a952-90f8b00151a7` (published).
  - Node "Build Onboarding Brief": "Account access" names the platforms that were filled in and links to `https://syncview.synchrosocial.com/#client-credentials`. An answer the code does not know is left out when its key looks like a login.
Not changed: every other node, the save of the logins in SyncView, and the finalizer (it copies the Account access block as it stands, so `scripts/n8n-finalizer-build-kickoff.js` stays byte for byte the live code; its comment and test still say "logins stay in Slack", which is out of date).
Tested: old and new code run side by side on invented forms, also through the finalizer's code: no login came out, everything else the same. The live code was read back. Not run by hand; the next real new client is the end-to-end check.
Undo: restore the "before" version in n8n's workflow history and publish.

## 2026-12-22, the new experts landing page gets its own form, follow-up and booking messages (owner's go, 22 Dec 23:10 UTC)

Workflows, before and after (all published unless it says draft):
- New: "Experts page: form and follow-up" (`wul7vHEPSmZqhkoC`), live `d02013d7`. Saves the form, and when nobody booked within 10 minutes sends one text (8 AM to 6 PM where they live) or else one email, then one email the next day at 10 AM.
- New: "Experts page: after booking" (`uoy85AtPwqjLR3A5`), live `bd114262`. Confirmation, next morning and day before emails, and a short brief for the person who sells on the call.
- New data table "experts_page_leads" (`U47zoZcv2QEadIl8`).
- Booking Handler (`ghpbQQJizAnR6p2b`): before `4ef6e4ff`, after `4f6abea8`. Leaves bookings from the new calendar to the new workflow.
- Call Booked router (`xoPqojySDriQ8Mzh`): before `13faad0f`, after `cfc7b7bb`. Sends the new calendar's bookings to the new workflow.
- Call Rescheduled (`lpnLIPUFSo7bURWf`): before `2d96ab44`, after `a9c49f6e`. Same, for moved calls.
- Instant Booking Link (`cM3G9REliKpwicnR`): before `455b9abb`, after `4732fb51`. The new page's submitted forms go to the new workflow.
- Partial Lead Capture (`8nq6jGbpmCDZxnQz`): before `f93dfcdf`, after `897eea9d`. Knows the new page.
- Lead Guard (`BKJgWtWqRjEcuyGz`): before `29167dcf`, after `382c74eb`. Knows the new page; Meta hears about its people only once the form is submitted.
- Lead Guard Alerts (`CX9lNwHapmF2yibK`): before `b2fd62cf`, after `6518dd4f`. The morning list also names the new page's "unsure" people.
- DRAFT ONLY, not published: Booked Call to Meta (`s8lsPpKqWYhscLPV`), live stays `eadf6395`, draft `426662fe`. Waits for the owner's go on Meta.
Why: the new page has its own calendar and wording. Every other page keeps its messages.
Tested: each draft compared with the live version (only the changes above); pretend runs of the Meta step for the new and an old calendar (734480, 734481) and of the morning list (734482); one pretend lead on the live page (734489, 734490, 734493), first follow-up email arrived after 10 minutes. Not tested: a real booking.
Undo: restore the "before" versions in n8n's workflow history and publish; unpublish the two new workflows.

## 2026-12-23, the experts landing page: new wording and a shorter message for the seller (owner's asks, 23 Dec 00:13 and 00:31 UTC)

- Experts page: after booking (`uoy85AtPwqjLR3A5`): before `bd114262`, then `cefe81be`, after `64f85634-905f-4c10-93f9-b6750d4e6504` (published).
  - "Plan Emails" and "Write Message": up to six emails, spread at 9 AM and 5 PM their time until the call, in the look of our other booking emails. No prices.
  - New step "Shorten Brief" between "The Brief?" and "Test Booking?": takes three things out of the evening message for the seller.
- Experts page: form and follow-up (`wul7vHEPSmZqhkoC`): before `d02013d7`, after `ee8c7813-f383-4d56-92aa-f9d46e3b0c81` (published). Only the words and look in "Decide".
Why: the first wording did not look like our usual emails and spoke about money.
Tested: three real test bookings on the live page (734540, 734577 and one for the short message). The confirmation email arrived, the follow-up stopped for people who booked (734534), nothing went to Meta. Two were cancelled and the cancellations are recorded; that the later emails stay away shows on 23 Dec 14:00 UTC.
Undo: restore the "before" versions in n8n's workflow history and publish.

## 2026-12-23, the experts landing page: follow-up link and lead source (found in the pre-launch check)

- Experts page: form and follow-up (`wul7vHEPSmZqhkoC`): before `ee8c7813-f383-4d56-92aa-f9d46e3b0c81`, after `aac51604-ffed-4593-b2ad-6bf6fb9154bc` (published 23 Dec, about 02:10 UTC).
  - "Send Text": the link now carries the person's own answers, so the calendar does not ask again. The emails already did this.
  - "Send Email": the link uses the calendar's new price question (`price-within-reach`), which has no number in it.
  - "CRM: Log Form": source is `experts-ad` only for visits that carry a campaign or a paid medium, otherwise `experts-page`. Tests stay `test`.
Why: the calendar asked for a different price than the page, the text opened an empty calendar, and every visitor counted as coming from an ad.
Tested: live form and one test booking (734722, 734723, 734729), cancelled again; the calendar opened straight on the times and received the price answer. The text message was only built with sample data, not sent.
Undo: restore the "before" version in n8n's workflow history and publish.

## 2026-12-23, bookings from the experts landing page are told to Meta

Workflow: Booked Call to Meta (`s8lsPpKqWYhscLPV`)
Version before: `eadf6395-70b6-4da1-8f28-1d31c28fb22c`      Version after: `426662fe-9f84-41f7-b151-e25195ff4fd4` (published 23 Dec, about 03:10 UTC, on the owner's yes)
Changed: one new step, "Experts Page Booking", and "Decide Send" reads it. For a booking from this page the price answer comes from the lead check's own row, because its calendar no longer asks the shared price question. Bookings from every other page take the same path as before.
Why: without it Meta never hears about calls booked from this page.
Tested: with sample data before publishing, and the two versions compared step by step. No real booking has gone through it since: the page is in test mode, and tests are not sent to Meta.
Undo: restore the "before" version in n8n's workflow history and publish.

## 2026-12-23, the experts landing page: "What do you teach?" may be empty

The page no longer requires that answer (owner's phone feedback, 23 Dec), so two sentences would have been wrong without it.

- Experts page: form and follow-up (`wul7vHEPSmZqhkoC`): before `aac51604-ffed-4593-b2ad-6bf6fb9154bc`, after `96f2f09c-b7f8-4571-ba1f-417ab1a2289f` (published 23 Dec, about 04:17 UTC). "Send Text" and "Send Email": when the answer is empty, the first message says "Thanks for filling in the form." instead of thanking them for telling us what they teach.
- Experts page: after booking (`uoy85AtPwqjLR3A5`): before `64f85634-905f-4c10-93f9-b6750d4e6504`, after `83a16833-848d-44fb-91ff-e224e49e259f` (published at the same time). "Shorten Brief": the evening message says "Teaches: they left it empty" instead of "They booked without our form".
Tested: one live test form without the answer (run 734889). The first email arrived with the new sentence and its link still opens the calendar with the other answers. The text message and the evening message use the same change but were not sent in this test.
Undo: restore the "before" versions in n8n's workflow history and publish.

## 2026-12-23, the two hiring email senders start from Supabase (owner's yes, 23 Dec 14:33 UTC)

- Hiring, Practical Test Dispatch (`eiisSbHsD1OnnNdQ`): before `a902a7c1-4080-4ec3-8f05-616628294205`, then `fa4c1cfc-cc0a-4eb5-b382-65c3e888151b` (both starts), after `7ac5bf41-ee0f-4580-a1cb-8fe041944247` (published).
- Hiring, Interview Invite Dispatch (`su5afuhg17V2xhgh`): before `fe1dbcea-1552-40d8-8556-e659e4aff133`, then `2c0bfece-f50d-4a8f-a255-1de7b254d9e3` (both starts), after `70ad91e5-c2b2-4ced-bc80-f62944823ca2` (published).
- In both: the 5 minute schedule is gone. A webhook start, "Woken by Supabase", leads into the same first step. Every other step is unchanged. The start addresses are in the Supabase Vault, not here.
Why: the two schedules cost about 17,280 runs a month for 12 emails since August. The Supabase timer `hiring-dispatch-wake` (`migrations/2026-12-23-hiring-dispatch-wake.sql`) wakes them only when work waits.
Tested: one practical test and one invite to the company's own mailbox, a made-up applicant (runs 735446 and 735447). Each went out once, within about a minute, with a Gmail receipt. After the schedules were removed, both starts were called once more with an empty queue.
Undo: `select cron.unschedule('hiring-dispatch-wake');`, then restore the "before" versions in n8n's workflow history and publish.

## 2026-12-26, onboarding emails go out from house@ (owner's yes, 26 Dec 18:04 UTC)

- Normal Client, Send Onboarding Email (`I6EES5l97h2fCims`): before `114fcf76-9878-45b1-810b-0a5e1b13ca10`, after `93c40e2a-14bf-40ef-afc7-e08bdb8fed78` (published 26 Dec, about 18:06 UTC).
- AI Client, Send Onboarding Email (`z9Rt1Np00nfvFe6J`): before `05cc129d-b26c-4dcb-a106-77644869b452`, after `e672e8e9-d0ee-47a8-8f10-d0cee5c3e3cd` (published at the same time).
- In both, only the Gmail login on "Send Onboarding Email" changed, from "Hello email" to "House gmail". Text and other steps are the same.
- Clients: Onboarding Email Fallback (`Ieh3huLmI8a1bcqE`, never published, run by hand): before `71348d11-ec16-4c0f-85a9-db5dbd221cfe`, after `63583b99-7a3d-415a-8338-14c4fb7ad33d`. It sends from house@, and a new step, "Already sent from house@?", means it skips when either mailbox already sent one.
Why: the owner wants every onboarding email to come from house@. Agreements, invoices and sales emails stay on hello@.
Tested: the fallback, with the owner's own test addresses. A fresh address got one email from house@ (run 735969), the same address again was skipped because of house@ (735970), and an address emailed from hello@ on 7 Dec was skipped because of hello@ (735971). The two automatic ones use the same login but can't be started by hand, so their first real send is still to be seen.
Undo: restore the "before" versions in n8n's workflow history, and publish the first two.

## 2026-12-28, the new price and the 12 week minimum in two emails (owner's yes, 28 Dec 16:06 UTC)

- Sales, Niche Booking Emails (`WnBHfv8AZQtvKE7D`): before `895528db-fa20-49fb-b99c-872a2db57f70`, after `206ae53f-9907-4db7-ba81-fb1dd99c1dbf` (published 28 Dec, about 16:07 UTC). "Send Email", the message field only: "Plans start at $2,997 every 4 weeks" goes out as $3,497, in all three niches.
- Experts page: after booking (`uoy85AtPwqjLR3A5`): before `83a16833-848d-44fb-91ff-e224e49e259f`, after `0399e746-b80a-4bc9-9c2b-b6c21f8ee505` (published at the same time). "Send Email", the message field only: the answer to "Am I locked in?" now says at least 12 weeks, paid every four weeks.
Why: the starting package for paid ads is $3,497, and the 12 week minimum is on purpose.
Note: the old sentences still stand in "Render Email" and "Write Message" and are swapped when the email goes out. Whoever rewrites those steps puts the new sentences there and removes the swap.
Tested: the first one with a real send to the owner's own test address (run 736318, doctor set); email 5 arrived with $3,497. The other two niches hold the same sentence and were checked in the text only. The second one by running its message code outside n8n with the new field; no real send, because that email goes out hours after a booking.
Undo: restore the "before" versions in n8n's workflow history and publish.

## 2026-12-28, "send again" option on the by-hand onboarding email (owner's yes, 28 Dec 16:03 UTC)

- Clients: Onboarding Email Fallback (`Ieh3huLmI8a1bcqE`, never published, run by hand): before `63583b99-7a3d-415a-8338-14c4fb7ad33d`, after `83b32904-c70e-45e9-82df-976b9b2224bb`.
- In "Not sent yet?", the two already-sent checks (hello@ and house@) are passed over only when the request carries `resend: true`. Without it, a repeat is skipped as before. Use it only when the owner asks for a second send.
- Tested: one asked resend went out once from house@ (run 736316); an address already emailed from house@, run without `resend`, was skipped (run 736317).
- Checked the same day, unchanged: the two automatic onboarding emails (`I6EES5l97h2fCims`, `z9Rt1Np00nfvFe6J`) still send with the house@ login.
Undo: restore the "before" version in n8n's workflow history.

## 2026-12-29, every other email goes out from house@ too (owner's yes, 29 Dec 14:30 UTC)

Google stopped accepting the "Hello email" login and a booking confirmation failed (run 736449). The owner no longer wants the hello@ account used, so do not ask for it to be reconnected.

In these 16 published workflows, every Gmail step moved from "Hello email" to "House gmail". In the two hiring ones the reply address also changed from hello@ to house@. Nothing else changed. Published 29 Dec, about 14:35 UTC.

| Workflow | id | before | after |
|---|---|---|---|
| AI Sales, Post-Call Next Steps | `XM70AtHSrsCsfd3k` | `fc4dc063-583b-4ec3-a30e-0c6747edb4a7` | `197aac80-13a3-45a0-b6e8-ac9d5b845de0` |
| AI Sales, Pre-Call Nurture | `GaYgLJy8NCPUUfw5` | `6be68c03-4aa8-456a-887e-11d00e804fd2` | `34b02e5a-4c7b-4bca-8b0c-e35228aa982b` |
| Clients, Content Ready Notify | `II3sJbSLrptmtWLR` | `e65371dd-8e8a-4a46-b70f-3f9d5823e17c` | `f206266b-1e5a-4d55-8b10-5bd08443438c` |
| Clients, Monthly Check-in | `alZ87zcRVKgcGVY7` | `c0e3387c-6931-4014-9179-72214f8f7d7f` | `a804f8c6-b6f4-4b16-89cd-0aa208afdfa9` |
| Educators Sales, Pre-Call Nurture | `lU5RlPUBsmlMsFSf` | `67de0830-7d80-44ae-9574-6dd64f45a32f` | `ba61c6aa-dd0a-4bc8-8ec6-b5c78702b867` |
| Experts page: after booking | `uoy85AtPwqjLR3A5` | `0399e746-b80a-4bc9-9c2b-b6c21f8ee505` | `0d8a077e-40cf-4cd9-9b3e-8b99fcbfb0eb` |
| Experts page: form and follow-up | `wul7vHEPSmZqhkoC` | `96f2f09c-b7f8-4571-ba1f-417ab1a2289f` | `ea636988-88bc-43da-ad77-2d6c4ef48987` |
| Hiring, Interview Invite Dispatch | `su5afuhg17V2xhgh` | `70ad91e5-c2b2-4ced-bc80-f62944823ca2` | `ca1a6b49-204c-42ea-924e-c4a356b0cdfd` |
| Hiring, Practical Test Dispatch | `eiisSbHsD1OnnNdQ` | `7ac5bf41-ee0f-4580-a1cb-8fe041944247` | `609e2f19-022f-4096-af31-741568518ac9` |
| Normal Sales, Booking Handler | `ghpbQQJizAnR6p2b` | `4f6abea8-c253-424a-ad16-c4be2f6756ba` | `7a66189a-1280-420a-bb82-fb72d3a54c12` |
| Normal Sales, Pre-Call Nurture | `310kO3OnG1yytE2D` | `88be039d-5b59-44d0-b95d-8eece091613e` | `8ad8f078-0fc8-4406-8ceb-ec21b6e2cf03` |
| Sales, Booking Recovery Dispatch | `nQ4vnZ8bmG3E3Lor` | `f25e3e80-423c-419b-8690-e3dad11c1bfe` | `a0454b8b-ad49-48d3-828b-1f8d152be735` |
| Sales, Call Booked (iClosed) | `xoPqojySDriQ8Mzh` | `9c81b4a2-3898-4094-96aa-b471d3bc50bf` | `2ea6c7df-cb0f-467b-a80e-46b27630d971` |
| Sales, Doctors Instant Booking Link | `cM3G9REliKpwicnR` | `4732fb51-dc03-4f6a-860a-01ba76d2d236` | `9b9b3966-1d3d-40ba-98e7-4734eb530296` |
| Sales, Niche Booking Emails | `WnBHfv8AZQtvKE7D` | `206ae53f-9907-4db7-ba81-fb1dd99c1dbf` | `b65c65b8-f235-4f36-b265-0b2b8361a34a` |
| Sales Intake, Submit | `K8eriMC5r8sudLDB` | `8fdd5eea-cd14-4ae3-9198-8a5b5ebe474e` | `11221eea-10aa-4813-ba68-f47ab7ebd018` |

Checked: n8n lists no published workflow on the hello@ login any more, and the before and after versions of all 16 were compared and differ only in the login (and the hiring reply address). Not tested with a real send from each: the house@ login itself sent an email on 29 Dec (run 736462), but the first real send from each workflow is still to be seen.
Also, Clients: Onboarding Email Fallback (`Ieh3huLmI8a1bcqE`, never published, run by hand): before `83b32904-c70e-45e9-82df-976b9b2224bb`, after `c40b07f3-ba0c-4887-bd93-c07563274f2c` (owner's yes, 29 Dec 14:39 UTC). The step that searched the hello@ Sent folder is gone; it still skips when house@ already sent one. It can no longer see onboarding emails sent from hello@ before 26 Dec. Tested with the owner's own test addresses: an address already emailed was skipped (run 736461), a fresh one got one email (run 736462).
Left as is, the owner's choice: the website still shows hello@ as the contact address. Two switched off workflows (`VAqlVLk8wczPq6DQ`, `kI7M7R5UTJupOsFv`) still hold the old login: change it before ever switching them on. The descriptions of the two hiring workflows still say hello@.
Undo: restore the "before" versions in n8n's workflow history and publish (the fallback stays unpublished). That only helps if hello@ is connected again.

## 2026-12-30 Three client ideas workflows switched off (owner's go, 14:39 UTC)

Workflows: Client Ideas, publish formatted tab (headers from payload) (`TMJFYCqgqhZUBQpl`), Client Ideas, append rows to an existing tab (`tSQZx390d98JlHda`), Client Ideas, publish formatted tab (`AWnfZXFbHFr43HuQ`).
Changed: unpublished only; no step was edited and nothing was deleted.
Why: the filming pipeline writes its Sheets through the `pipeline-google` function now, and nothing calls these.
Tested: all three read back as not active.
Undo: publish the workflow again in n8n.

## 2026-12-30, the monthly check-in email reads the database, not the Sheet (owner's yes, 30 Dec 14:25 and 14:28 UTC)
Workflow: Clients, Monthly Check-in (`alZ87zcRVKgcGVY7`)
Version before: `a804f8c6-b6f4-4b16-89cd-0aa208afdfa9`      Version after: `ac2a0446-cea6-4e25-a98c-a5a615746f1d` (in between: `014baedf-0717-477a-9c2b-bf3a74e07ab9`, timer only)
Changed: 1. "Monthly Schedule": nothing on 1 January 2027, one send on Monday 4 January at 8 AM New York, then the 1st of each month from February. 2. "Get Checkup Rows" (Google Sheets) replaced by "Get Check-in List" (Supabase view `monthly_checkin_send_v1`). The filter and the email step are the same. The description was rewritten.
Why: the owner wants off Google Sheets, and an archived client was still on the Sheet's list.
Tested: the same read step in a throwaway workflow with no email step (run 736626, since archived) returned the four active clients with the right greeting. No email was sent, so the first real send from the new list is still to be seen on 4 January.
Undo: restore version `014baedf-0717-477a-9c2b-bf3a74e07ab9` (Sheet, held timer) in n8n and publish. After 4 January put the plain monthly timer back (`{"field":"months","triggerAtHour":8}`), or January 2028 also goes out on the 4th.

## 2026-12-30, the monthly check-in email copies people in (owner's yes, 30 Dec 14:34 UTC)
Workflow: Clients, Monthly Check-in (`alZ87zcRVKgcGVY7`)
Version before: `ac2a0446-cea6-4e25-a98c-a5a615746f1d`      Version after: `6cca46f2-213d-4ee1-962a-040355adb0dd`
Changed: "Monthly Check-in Email" takes its CC from `cc_list` in the view (empty when a client has none). Nothing else.
Why: one client's team asked to be copied in. The same yes cut the list to one client; new clients stay off.
Tested: the read step and the same To, CC and greeting expressions in a throwaway workflow with no email step (run 736650, since archived). No email was sent: the first real send is 4 January.
Undo: restore version `ac2a0446-cea6-4e25-a98c-a5a615746f1d` and publish. The timer note in the entry above still holds.

## 2026-12-30, a Slack reminder goes out with the monthly check-in email (owner's yes, 30 Dec 15:16 UTC)
Workflow: Clients, Monthly Check-in (`alZ87zcRVKgcGVY7`)
Version before: `6cca46f2-213d-4ee1-962a-040355adb0dd`      Version after: `976bcb5a-e101-4549-b27b-3f80c5fc9dd4`
Changed: two steps added beside the email, fed by the same list: "Slack Reminder On" (only rows with a `slack_channel`) and "Monthly Check-in Slack" (the email's own words and link, as SyncView Bot). The timer, the list and the email step are the same. The description was rewritten.
Why: a client's team was not seeing the email. On for one client.
Tested: the same filter and text in a throwaway workflow with no Slack or email step (run 736663, since archived), and the bot login is in the channel and may post. Nothing was posted: the first real post is 4 January.
Undo: restore version `6cca46f2-213d-4ee1-962a-040355adb0dd` and publish, or set `slack_reminder_on` to false.

## 2026-12-30, Meta gets the visitor's browser type with the lead and booking signals (owner's yes, 30 Dec 15:51 UTC)
Workflow: the lead check (`BKJgWtWqRjEcuyGz`)
Version before: `eb2b4677-5abd-455b-b501-b43715007f73`      Version after: `82e64f6e-0687-41ce-9512-0e57ca86cb17`
Workflow: the booked call signal to Meta (`s8lsPpKqWYhscLPV`)
Version before: `426662fe-9f84-41f7-b151-e25195ff4fd4`      Version after: `f3600fb9-9075-4b0a-9bfc-070464fe0777`
Workflow: the lead check's late answers, run by hand and never published (`QQZ4tbEe0nNIS5bz`)
Version before: `f68b2b64-26e7-428e-a570-c7705fb6d3b6`      Version after: `b7df4482-2ba3-4884-977b-408d9049fb9e`
Changed: "Prepare" keeps the browser type in a new `user_agent` column of the `lead_guard_log` table. "Build Checked Signal", "Decide Send" and "Build Late Signal" add it as `client_user_agent`. Who is sent to Meta, and when, is unchanged.
Why: Meta requires it for website events. Without it Meta answered "received" but never counted a test booking.
Tested: pretend runs 736667 and 736668, then one real test form and booking, since cancelled (runs 736672 and 736678). Meta then counted the booking. It does not yet count the lead signal: a separate cause in Meta's own settings is being looked at.
Undo: restore the "before" versions above and publish the first two. The extra column can stay.

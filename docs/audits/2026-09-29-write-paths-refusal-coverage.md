# Failed saves: every write path checked (2026-09-29)

Priority 4 in `docs/STATE_OF_THINGS.md`: finish the failed-saves log. This is the record of
what was checked, what was found, and what changed.

## 1. Does the `traffic` column fill? Measured live

Read-only aggregate queries against the write-refusal log (counts only; no identifiers read).

| Rows recorded | Rows with `traffic` set |
|---|---|
| Browser reports, 2026-09-26 to 2026-09-29 (893 rows) | **all of them** (automation or person) |
| Browser reports, 2026-09-25 (120 rows) | 1 (the column went live partway through that day) |
| Browser reports, 2026-09-23 and 09-24 (76 rows) | none (before the column existed) |
| **Gateway rows** (from `production-write`), 2026-09-23 to 09-28 (4,299 rows) | **none, including the 15 written after 09-25** |

So the column fills for what the **browser** reports and does **not** fill for what the
**write gateway** records. Cause, checked against the deploy dates rather than assumed:

- The browser-report function (`write-diagnostics`) was redeployed on 2026-09-28 with the code
  that sets `traffic` (#1643, merged 2026-09-25 23:33 UTC).
- `production-write` was last deployed on 2026-09-25 15:51 UTC, **before** #1643 merged. The
  source in the repository already sets `traffic` on every gateway refusal
  (`requestTraffic(req)` in `supabase/functions/_shared/write-refusal-diagnostics.mjs`), so
  the fix is in the code. It is simply not deployed.

**This cannot be fixed by a pull request.** The gateway rows get `traffic` the next time the
Section 4 lane deploys `production-write` (capture script, upload, then dispatch, as in
`CLAUDE.md`). Until then the save-problems page shows those rows as "unknown" traffic, which
is honest. There have been only 15 gateway rows since 09-25 (the earlier flood of about
4,200 stopped on 09-25), so the gap is small today.

## 2. Saves that did not report, and what changed

The page sends 84 requests that are not plain reads (81 distinct places). Every one is listed
below with a decision. Before this change the log covered the Calendar, Samples, Production
and intake saves that go through the write gateway. It did not see the saves that talk to
their own Edge Function or webhook, because the gateway never sees those refusals.

Two helpers in `120-calendar-flags-write-repair` (`_writeUiTrackSave`,
`_writeUiRecordSaveFailure`) record such a refusal through the **same** beacon as the
gateway saves: same cap, same page tag (client link or staff page), same traffic tag, no
prose. They look at `response.ok` (and, for an OK answer, at a clone of the body: a refusal sent as HTTP 200 with `{"ok":false}` is recorded, and for the saves whose own code accepts only `{"ok":true}` (`requireOk`) so is an empty, unreadable or ok-less answer, because the page rejects those too), never read the response itself, and hand back the same
response or rethrow the same error, so what the save does next is unchanged.

The log's screen column stores these saves as `unknown` (the server only knows four screen
names), and the operation name is stored as the action, so the save-problems page shows
`Unknown` with an Action such as `templates_save`. No server or database change was needed.

Newly recorded: Templates save and brain change, Filming plans, caption prompts, hook library,
weekly Slack update, Workload plan date and due date, client share link, Calendar settings,
import, link adoption, archive, drag order, urgent markers and urgent ping, caption
generation, Samples archive, link adoption, drag order and urgent markers, Kasper's Calendar
and Samples saves, Production title rename (a gateway write that had no report), TikTok
uploads, cancel and retry, Hiring, Client credentials, Client profile, Sales intake submit,
and SMM weekly reports.

## 3. Not recorded, and why

- **Reads sent as a POST** (options, lists, lookups, analytics, workload snapshots, the
  archive repair viewer, the save-problems page itself): nothing is saved.
- **Public onboarding form** (`_obPost`, the draft beacon): visitors are not signed in, so a
  report would be tagged as a staff page; the form has its own backup capture and screen.
- **Time off saves (`_ptoApi`)** are not recorded yet, on purpose. The Time Off screenshot
  evidence (`qa/pto-lifecycle`) is fingerprinted against this code and its test harnesses, and
  refreshing it needs a person to re-review every frame. A one-line report there is a small
  follow-up once that review can be done.
- **Background or best-effort:** the rename drain nudge and its retry, caption job stand-down
  and cancel, the retired urgent webhook.
- **Fire-and-forget logs:** the intake submission log.
- **The client approve and request-changes requests** are not touched. Their transports
  (`_writeUiGatewayPost`, `_calUpsertFetch`, `_calUpsertFetchPinned`, `_sxrUpsertFetch`,
  `_sxrUpsertFetchPinned`) and the four button functions are byte-identical to `main`, and
  the requests the page sends are identical (`test/client-review-requests-unchanged-browser.js`).
- **Legacy queue drain** (`_writeUiGatewayPost` calls made while draining an old offline
  queue): these keep their own ring entry; the queue is being retired.

## 4. Every write path checked

<!-- inventory:begin -->
| Fragment | Function | Sends to | What it is | Recorded in | Notes |
|---|---|---|---|---|---|
| `005-head-boot.html` | `(top level)` | `'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/clien` POST | read |  | Client link's early link check (client-token-verify), started while the page parses; the same read _syncviewPreflightClientEntry sends. It answers "is this link valid", it saves nothing. |
| `005-head-boot.html` | `(top level)` | `kqBase` POST | read |  | A review board's early read of every client's trial cards (trial-reels list_many), started while the page parses; the app takes the answer (_trlTakeEarlyList). It saves nothing. |
| `005-head-boot.html` | `(top level)` | `svBase` POST | read |  | Boot-time sign-in and client-link checks (key-verify, token verify). They answer "who is this", they save nothing. |
| `040-shared-briefs.js` | `abortForClientEntry` | `TAB_SUMMARY_WEBHOOK` POST | read |  | Reads the tab summary by POST. |
| `040-shared-briefs.js` | `addHookToLibrary` | `HOOK_LIBRARY_WEBHOOK` POST | reports | `addHookToLibrary` | Hook library add (n8n webhook). Wrapped: a refused or failed request is recorded as hook_library_add. |
| `040-shared-briefs.js` | `promise` | `CAL_SUPABASE_URL` POST | read |  | analytics-read: reads analytics rows through the function. |
| `042-core-usage-log.js` | `_svUsageSend` | `CAL_SUPABASE_URL` POST | telemetry |  | Staff usage log (staff-usage): pages and tabs opened and their times. Fire-and-forget. |
| `050-market-briefs.js` | `_tplFlush` | `writeUrl` POST | reports | `_tplFlush` | Templates save (templates-save). Recorded as templates_save. |
| `050-market-briefs.js` | `abortForClientEntry` | `CONTENT_SUMMARY_WEBHOOK` POST | read |  | Reads the content summary by POST. |
| `050-market-briefs.js` | `sendWeeklySlackUpdate` | `WEEKLY_SLACK_WEBHOOK` POST | reports | `sendWeeklySlackUpdate` | Weekly Slack update (n8n webhook). Recorded as weekly_slack_update. |
| `060-templates-filming.js` | `_fpPostPlan` | `FILMING_PLANS_EF_URL` POST | reports | `_fpPostPlan` | Filming plans save (filming-plans). Recorded as filming_plan_save. |
| `060-templates-filming.js` | `send` | `url` POST | reports | `_tplBrainPost` | Templates > brain. Only the "change" action is a save and is recorded as templates_brain_change; read and folders are reads. |
| `067-workload-board-source.js` | `wlFetchNativeSnapshot` | `WORKLOAD_PLAN_URL` POST | read |  | Workload board snapshot read. |
| `067-workload-board-source.js` | `wlFetchPlanRows` | `WORKLOAD_PLAN_URL` POST | read |  | Workload plan list read. |
| `067-workload-board-source.js` | `worker` | `WORKLOAD_LINEAR_URL` POST | read |  | Workload metadata read (action metadata). |
| `080-workload-render.js` | `_wlDueWriteRequest` | `PROD_WRITE_EF_URL` POST | reports | `_wlDueWriteRequest` | Workload due date through the write gateway. Recorded as workload_due_save (the gateway also records its own refusal). |
| `080-workload-render.js` | `_wlDueWriteRequest` | `WORKLOAD_LINEAR_URL` POST | reports | `_wlDueWriteRequest` | Workload due date, legacy route. Recorded as workload_due_save. |
| `080-workload-render.js` | `_wlPlanWriteRequest` | `WORKLOAD_PLAN_URL` POST | reports | `_wlPlanWriteRequest` | Workload plan date save. Recorded as workload_plan_save. |
| `090-workload-popovers.js` | `_wlNativeTweakComments` | `url` POST | read |  | Reads the tweak comments. |
| `100-onboarding-staff-controls.js` | `_obDraftBeacon` | `ONBOARDING_FALLBACK_URL` BEACON | public-form |  | The public onboarding form saves a draft copy when the visitor leaves. Visitors are not signed in, so a report from that page would be labelled as a staff page; the form has its own backup capture and thank-you or failure screen. |
| `100-onboarding-staff-controls.js` | `_obDraftBeacon` | `ONBOARDING_FALLBACK_URL` POST | public-form |  | Same draft copy, sent by fetch when a beacon is unavailable. |
| `100-onboarding-staff-controls.js` | `_obPost` | `url` POST | reports-in-callers | `via _siSubmit` | Shared form post. The staff Sales Intake submit records its failure as sales_intake_submit; the public onboarding form (visitors are not signed in) has its own backup capture and failure screen and is not recorded. |
| `100-onboarding-staff-controls.js` | `_syncviewVerifyStaffIdentity` | `STAFF_KEY_VERIFY_URL` POST | read |  | Staff key verification: answers who is signing in, saves nothing. |
| `101-google-sign-in.js` | `_svSignInAsk` | `CAL_SUPABASE_URL` POST | read |  | Signing in (staff-sign-in) and an admin's emergency codes: no client work is saved. A refusal is shown on the card or window. |
| `101-google-sign-in.js` | `svPassSignOut` | `CAL_SUPABASE_URL` POST | read |  | Signing out cancels the personal pass (staff-sign-in). Best effort: the browser has already forgotten it, and an unused pass ends by itself. |
| `112-smm-weekly-reports.js` | `send` | `url` VAR | reports | `_srpApi` | SMM weekly reports. Reads (GET) are not recorded; a submit or sync is recorded as weekly_report_<action>. |
| `120-calendar-flags-write-repair.js` | `_syncviewIssueClientShareUrl` | `CLIENT_REVIEW_LINK_URL` POST | reports | `_syncviewIssueClientShareUrl` | Issuing a client share link (staff only). Recorded as client_link_issue. |
| `120-calendar-flags-write-repair.js` | `_writeRefusalBeacon` | `WRITE_REFUSAL_BEACON_URL` POST | the-log |  | This is the failed-saves log beacon itself. |
| `120-calendar-flags-write-repair.js` | `_writeUiGatewayPost` | `WRITE_UI_PRODUCTION_WRITE_URL` POST | client-transport | `via _writeUiReportFailure` | The gateway transport the client approve and request-changes buttons use. On a client link it is sent with keepalive, so a closed tab does not cut it off; the request itself is pinned by test/client-review-requests-unchanged-browser.js. Its callers record refusals through _writeUiReportFailure / _writeUiRecordFailure. |
| `125-title-name-rule.js` | `_renamePropPoke` | `CAL_SUPABASE_URL` POST | background |  | Nudges the rename-propagation drain; best effort by design. The rename itself is a gateway write, recorded as title. |
| `125-title-name-rule.js` | `_renamePropRetry` | `CAL_SUPABASE_URL` POST | background |  | "Retry" for a rename that did not reach the sub-issues; the server drain already logs the failure and the page keeps its own ring entry. |
| `140-calendar-legacy-outbox.js` | `_calCheckQueuedUrgent` | `WRITE_UI_PRODUCTION_WRITE_URL` POST | read |  | Asks the gateway whether a queued urgent ping was delivered (native_urgent_status). |
| `140-calendar-legacy-outbox.js` | `showUnknown` | `WRITE_UI_PRODUCTION_WRITE_URL` POST | reports | `_calUrgentSlackDispatch` | Sending an urgent ping through the gateway. A ping that went out and did not come back confirmed is recorded as urgent_ping. |
| `140-calendar-legacy-outbox.js` | `showUnknown` | `spec.url(` POST | background |  | The pre-gateway urgent webhook path; its send is retired (B2) and only fails closed. The gateway path above is the live one. |
| `160-calendar-organize-ui.js` | `_calFillComponentSubmit` | `PROD_WRITE_EF_URL` POST | reports | `_calFillComponentSubmit` | Calendar component fill. Already recorded (component_fill). |
| `160-calendar-organize-ui.js` | `_calFrameFolderEnsure` | `url` POST | read |  | Calendar Frame folder button: reads the client's saved Frame folder (brain, action folders). Nothing is saved. |
| `160-calendar-organize-ui.js` | `_calResolveThumbnailFolder` | `THUMBNAIL_FOLDER_RESOLVE_EF_URL` POST | read |  | Looks up a thumbnail folder. |
| `160-calendar-organize-ui.js` | `_notifyClientCall` | `CLIENT_REVIEW_ALERT_URL` POST | reports | `_notifyClientCall` | The Notify client button: status, send and preview calls to client-review-alert (staff only). Recorded as client_alert. |
| `160-calendar-organize-ui.js` | `_thumbCompareDiscoverAvailability` | `THUMBNAIL_REVISION_READ_EF_URL` POST | read |  | Reads thumbnail revisions. |
| `160-calendar-organize-ui.js` | `_thumbCompareLoad` | `THUMBNAIL_REVISION_READ_EF_URL` POST | read |  | Reads thumbnail revisions. |
| `160-calendar-organize-ui.js` | `_thumbRefreshNow` | `THUMBNAIL_REVISION_READ_EF_URL` POST | read |  | Asks Drive now whether the thumbnail file has a new version; changes no card field itself. |
| `170-calendar-links-status.js` | `current` | `url` POST | read |  | Reads the editor options for the intake picker. |
| `180-calendar-native-post-media.js` | `_calCancelCaptionJob` | `CAPTION_JOB_UPDATE_URL` POST | background |  | "Cancel" for a caption job; the page settles the job locally if it fails. |
| `180-calendar-native-post-media.js` | `_calCapJobStart` | `CAPTION_GENERATE_EF_URL` POST | reports | `_calCapJobSettle` | Starts a caption generation on the caption-generate function (every client; the n8n fallback was removed 2026-10-16). A job that ends in error is recorded once as caption_generate, where the job settles. |
| `180-calendar-native-post-media.js` | `_calCapJobStart` | `CAPTION_JOB_UPDATE_URL` POST | background |  | Stand-down message for a trial version's caption job that an older caption function took (it would save to the card); the job ends in error at once and is recorded there. |
| `180-calendar-native-post-media.js` | `_calCapJobsPoll` | `CAPTION_JOB_UPDATE_URL` POST | background |  | Stand-down message for a caption job that timed out; the job already ends in error and is recorded there. |
| `180-calendar-native-post-media.js` | `_calPhWrite` | `CAL_PH_EF_URL` POST | reports | `_calPhRun` | Calendar placeholders (calendar-placeholder-write: create, update, delete). Wrapped: a refused or failed write is recorded as calendar_placeholder and the card is put back. |
| `180-calendar-native-post-media.js` | `_calSaveCaptionPrompt` | `ctaUrl` POST | reports | `_calSaveCaptionPrompt` | Call to action choices save (caption-generate, action cta_save), sent after the prompt save. Recorded as caption_cta_save. |
| `180-calendar-native-post-media.js` | `_calSaveCaptionPrompt` | `writeUrl` POST | reports | `_calSaveCaptionPrompt` | Caption prompt save (caption-prompts-save). Recorded as caption_prompt_save. |
| `180-calendar-native-post-media.js` | `_calSaveThumbTitlePrompt` | `url` POST | reports | `_calSaveThumbTitlePrompt` | Thumbnail title prompt save (thumbnail-title-prompts, action save). Recorded as thumbnail_title_prompt_save. |
| `180-calendar-native-post-media.js` | `_calSaveYtTitlePrompt` | `url` POST | reports | `_calSaveYtTitlePrompt` | YouTube title prompt save (caption-generate, action yt_prompt_save). Recorded as youtube_title_prompt_save. |
| `180-calendar-native-post-media.js` | `_calThumbTitlePromptCall` | `url` POST | read |  | Reads one client's thumbnail title prompt by POST (thumbnail-title-prompts, action get). Saves nothing. |
| `180-calendar-native-post-media.js` | `persistCalReorder` | `url` POST | reports | `persistCalReorder` | Calendar drag order (calendar-reorder). Recorded as calendar_reorder. |
| `180-calendar-native-post-media.js` | `post` | `CAPTION_GENERATE_EF_URL` POST | background |  | Starts YouTube title choices on caption-generate (target youtube_title). Writes nothing to the card; a failure shows in the title panel, and only a picked title is saved, through the normal field save. |
| `186-archived-restore.js` | `_arxGatewayMove` | `url` POST | reports-in-callers | `via _arxFail` | Restore moves a work item back through the guarded production-write route. Its caller _arxRestore records a failed move through _arxFail, which reports to the log (surface calendar or sxr, operation status). |
| `186-archived-restore.js` | `_arxSettle` | `CALENDAR_REORDER_EF_URL` POST | reports-in-callers | `via _arxFail` | Restore position write. A failure is caught in _arxSettle and recorded through _arxFail (step order). |
| `187-frame-viewer.js` | `ctrl` | `FRAMEIO_VIEW_EF_URL` POST | read |  | Watch here: asks the frameio-view function for a video address and comments. A POST only to carry the link; it reads from Frame.io and saves nothing. |
| `188-frame-notes.js` | `_svFnAsk` | `SV_FN_URL` POST | reports-in-callers | `via svFnTick`, `_svFnDrain` | What was asked on a video in Frame.io (frame-notes): a read, the editor's tick, and a round of notes sent there. A failed read shows nothing. A tick or a round is retried; a refusal says so and is recorded as frame_note_tick or frame_notes_post. |
| `189-trial-reels-card.js` | `_trlFetch` | `url` POST | reports | `_trlLogRefusal` | Every trial write of the page: trial-reels (the switch, a version link from the card or from Production's Assets, a drop, the trial, the winner and its Undo) and the card's one link through today's Production attach (production-write attachment, recorded as trial_reels_card_link). One press is sent again until it has an answer; one that is refused, or never answered, is recorded once as trial_reels_<action> on the calendar or production surface. list and read are reads. |
| `189-trial-reels-card.js` | `_trqRead` | `TRQ_EF_URL` POST | read |  | Make trial reels button (trial-request function, action status): the state of the cards' trial reel requests. It saves nothing. |
| `189-trial-reels-card.js` | `svTrialImportList` | `TRL_FRAME_VIEW_URL` POST | read |  | Trial reels Import from Frame: asks the frameio-view function for the videos in a Frame folder (part list). A POST only to carry the link; it reads from Frame.io and saves nothing. The import itself goes through svTrialCall (versions_import). |
| `189-trial-reels-card.js` | `svTrialMakeSend` | `TRQ_EF_URL` POST | reports | `svTrialMakeSend` | Make trial reels button (trial-request function, action create): one studio_trial_requests row. A refusal is recorded as trial_request_create on the calendar surface. |
| `191-carousel-preview.js` | `settle` | `THUMBNAIL_FOLDER_RESOLVE_EF_URL` POST | read |  | Asks the server for the first image of a Drive folder (carousel preview, folder_preview). A read: it saves nothing. |
| `191-carousel-preview.js` | `svCarouselList` | `THUMBNAIL_FOLDER_RESOLVE_EF_URL` POST | read |  | Asks the server for every picture of a Drive folder, to flip through a carousel (folder_preview with list). A read: it saves nothing. |
| `193-calendar-marks.js` | `marksSend` | `MARKS_EF_URL` POST | reports | `marksRun` | Promo marks and day labels (calendar-placeholder-write: promo_set, day_label_set). Wrapped: a failed or refused write is recorded as calendar_mark, the mark is put back and a notice shows. |
| `197-note-reactions.js` | `_svReactSend` | `CAL_SUPABASE_URL` POST | reports-in-callers | `via _svReactSave` | An emoji on a note (note-reactions). Retried on a network failure or a 5xx; a refusal takes it off again, says so with Retry, and is recorded as reaction. |
| `198-card-posts.js` | `_cpAsk` | `CAL_SUPABASE_URL` POST | reports-in-callers | `via _cpMove`, `_cpLetGo`, `svPostSeen`, `svMissedLeave` | Instagram upload function: card_posts and failed_cards read how the posts made from cards went; card_scheduled moves one card's approved parts to Scheduled after its post is made, and card_unscheduled moves them back after it is cancelled, recorded as post_card_scheduled and post_card_unscheduled; let_go keeps the answer Let it go out on a post whose card was changed since, recorded as post_let_go; post_seen keeps Done on a failed post made from a file, recorded as post_seen; missed_networks reads the videos that left out a network, and skip_networks keeps the answer Skip on one, recorded as post_skip_networks. |
| `198-card-posts.js` | `_cpCancel` | `url` POST | reports | `_cpCancel` | Changes asked on a card that is set to go out: cancels its scheduled posts, through the Instagram upload function or TikTok's cancel. Recorded as instagram_cancel or tiktok_cancel. |
| `199-dates-follow.js` | `_dfWrite` | `PROD_WRITE_EF_URL` POST | reports-in-callers | `via _dfSet` | The due date that follows a moved post, through the write gateway. Recorded as due by its one caller. |
| `200-intake-data-startup.js` | `_linearIntakeLogSubmissionRequest` | `LOG_SUBMISSION_WEBHOOK` POST | telemetry |  | Same submission log. |
| `200-intake-data-startup.js` | `_linearIntakeSendTelemetry` | `LOG_SUBMISSION_WEBHOOK` POST | telemetry |  | Fire-and-forget submission log to a sheet; not a save the person waits on. |
| `200-intake-data-startup.js` | `_runNativeIntakeJob` | `PROD_WRITE_EF_URL` POST | reports-in-callers | `via _linearSavedSend`, `_submitLinearFormRoutedOnce` | Intake create through the gateway. Already recorded (intake_create and the queue kinds) by its callers. |
| `210-production-state-writes.js` | `_prodArchiveRequest` | `PROD_ARCHIVE_EF_URL` POST | read |  | Archive repair viewer: the only actions it sends are list and issue. |
| `210-production-state-writes.js` | `_prodEnsureAssets` | `PROD_WRITE_EF_URL` POST | read |  | Reads assets. |
| `210-production-state-writes.js` | `_prodEnsureAssigneeOptions` | `PROD_WRITE_EF_URL` POST | read |  | Reads assignee options. |
| `210-production-state-writes.js` | `_prodEnsureBatchFiles` | `PROD_WRITE_EF_URL` POST | read |  | Reads batch files. |
| `210-production-state-writes.js` | `_prodEnsureLabels` | `PROD_WRITE_EF_URL` POST | read |  | Reads the label catalogue. |
| `230-production-create-comments.js` | `_prodGatewayWrite` | `PROD_WRITE_EF_URL` POST | reports-in-callers | `via _prodSavesJudge`, `_prodSavesFailed`, `_prodRunLabelsWrite`, `_prodSubmitComment` | The Production gateway write. Status, assignee, due date, names, links and descriptions go through the save line, which records a refusal where it takes the change back; labels and comments are recorded by their caller. |
| `230-production-create-comments.js` | `_prodLoadCreateOptions` | `PROD_WRITE_EF_URL` POST | read |  | Reads the create options. |
| `230-production-create-comments.js` | `_prodPostCreatePayload` | `PROD_WRITE_EF_URL` POST | reports-in-callers | `via _prodSubmitCreate` | Production create. Recorded as create by its callers. |
| `230-production-create-comments.js` | `load` | `PROD_COMMENTS_EF_URL` POST | read |  | Reads comments. |
| `240-production-description.js` | `_prodDescriptionPostImage` | `PROD_DESCRIPTION_IMAGE_EF_URL` POST | reports-in-callers | `via _prodDescriptionUploadImage`, `_calNativeDescUpload` | Description image upload. Recorded as description_image by its caller (create_post_description_image from Create Post). |
| `240-production-description.js` | `_prodEnsureDescription` | `PROD_WRITE_EF_URL` POST | read |  | Reads a description. |
| `241-create-post-description.js` | `_calNativeDescWriteExisting` | `PROD_WRITE_EF_URL` POST | reports-in-callers | `via _calCreateNativePost` | Batch description written from Create Post before the posts are created. Recorded as create_post_batch_description by Create Post. |
| `255-production-thumbnail-titles.js` | `_prodTtCall` | `THUMBNAIL_TITLES_EF_URL` POST | reports-in-callers | `via _prodTtStart`, `_prodTtAction` | Production thumbnail title buttons (thumbnail-titles: run, decide, retry, pick_tab, cancel). A refused start is recorded as thumbnail_titles_run, a refused decision or retry as thumbnail_titles_<action>; the status reads that poll a run record nothing. |
| `260-production-refresh-boot.js` | `_syncviewPreflightClientEntry` | `CLIENT_TOKEN_VERIFY_URL` POST | read |  | Client link check at boot. |
| `270-samples-model.js` | `_sxrFillComponentSubmit` | `PROD_WRITE_EF_URL` POST | reports | `_sxrFillComponentSubmit` | Samples component fill. Already recorded (component_fill). |
| `270-samples-model.js` | `_sxrReorderFetch` | `SXR_REORDER_EF_URL` POST | reports | `_sxrReorderFetch` | Samples drag order (sample-review-reorder), behind the saving-on check. Recorded as sample_reorder. |
| `270-samples-model.js` | `_sxrUpsertFetchClientLink` | `SXR_UPSERT_EF_URL` POST | client-transport |  | Samples upsert transport for the client review link (approve and request changes). Always the sample-review-upsert function with the link token (n8n exit step K); test/samples-client-approve-function-browser.js proves it. |
| `270-samples-model.js` | `_sxrUpsertFetchGuarded` | `SXR_UPSERT_EF_URL` POST | client-transport |  | Staff Samples upsert behind the saving-on check (n8n exit PR 4). Each staff save that uses it records its own failure (sample_archive, sample_link_adopt, kasper_sample_save, urgent_marker_save). |
| `270-samples-model.js` | `_sxrUpsertFetchPinned` | `url` POST | client-transport |  | Pinned Samples upsert transport (status writes, including the client approve path). Not modified. |
| `290-samples-writes-review.js` | `_writeUiReadRepairReceipt` | `WRITE_UI_PRODUCTION_WRITE_URL` POST | read |  | Reads a repair receipt. |
| `299-instagram-upload.js` | `_svAcctPost` | `SV_ACCT_URL` POST | reports | `_svAcctPost` | Post tab account pick (OPEN_REPAIRS 712, post_account_pick_v1): the account list is a read sent as a POST; saving the picked account as the client's default records a refusal as post_account_pick. |
| `299-instagram-upload.js` | `ctrl` | `cmint.json.upload_url` PUT | reports | `_igSubmit` | Instagram cover image upload to Post For Me storage. Recorded as instagram_cover_put. |
| `299-instagram-upload.js` | `ctrl` | `mint.json.upload_url` PUT | reports | `_igSubmit` | Instagram video upload to Post For Me storage. Recorded as instagram_storage_put. |
| `299-instagram-upload.js` | `ctrl` | `url` POST | reports-in-callers | `via svPostSourceCopy` | From a card (P1, OPEN_REPAIRS 651): the post-source copy, recorded as post_source_copy; the same helper also reads Frame's small copy from frameio-view (a read). Writes no table. |
| `299-instagram-upload.js` | `send` | `IG_FUNCTION_URL` POST | reports | `_igCall` | Instagram upload function (mint, create, list, cancel). Create and cancel are recorded as instagram_create and instagram_cancel; list and mint are reads of state. |
| `300-tiktok-upload.js` | `_tkCancelRow` | `TIKTOK_UPLOAD_CANCEL_URL` POST | reports | `_tkCancelRow` | TikTok cancel. Recorded as tiktok_cancel. |
| `300-tiktok-upload.js` | `_tkFinishDirectSubmit` | `TIKTOK_UPLOAD_DIRECT_WEBHOOK` POST | reports | `_tkFinishDirectSubmit` | TikTok post creation after a direct upload. Recorded as tiktok_upload. |
| `300-tiktok-upload.js` | `_tkFinishPhotoSubmit` | `TIKTOK_UPLOAD_DIRECT_WEBHOOK` POST | reports | `_tkFinishPhotoSubmit` | TikTok photo post creation. Recorded as tiktok_upload. |
| `300-tiktok-upload.js` | `_tkFn` | `TIKTOK_UPLOAD_FN_URL` POST | reports-in-callers | `via _tkCreateViaFunction`, `_tkSubmitDirect`, `_tkSubmitPhotoCarousel` | TikTok upload function (mint, create, list, status) once the tab runs off n8n (OPEN_REPAIRS 362). Create is recorded as tiktok_upload, mint as tiktok_upload_prepare or tiktok_photo_upload; list and status are reads of state. |
| `300-tiktok-upload.js` | `_tkPutDirect` | `uploadUrl` PUT | reports | `_tkPutDirect` | TikTok video upload to storage. Recorded as tiktok_storage_put. |
| `300-tiktok-upload.js` | `_tkRetryRow` | `TIKTOK_UPLOAD_FN_URL` POST | reports | `_tkRetryRow` | TikTok retry through the upload function (OPEN_REPAIRS 362). Recorded as tiktok_retry. |
| `300-tiktok-upload.js` | `_tkRetryRow` | `TIKTOK_UPLOAD_STATUS_URL` POST | reports | `_tkRetryRow` | TikTok retry. Recorded as tiktok_retry. |
| `300-tiktok-upload.js` | `_tkSubmitPhotoCarousel` | `TIKTOK_UPLOAD_URL_WEBHOOK` PUT | reports | `_tkSubmitPhotoCarousel` | TikTok photo upload address. Recorded as tiktok_photo_upload. |
| `300-tiktok-upload.js` | `_tkSubmitPhotoCarousel` | `mint.upload_url` PUT | reports | `_tkSubmitPhotoCarousel` | TikTok photo upload to storage. Recorded as tiktok_photo_upload. |
| `300-tiktok-upload.js` | `idempotencyKey` | `TIKTOK_UPLOAD_WEBHOOK` POST | reports | `_tkSubmit` | TikTok upload, multipart. Recorded as tiktok_upload. |
| `310-sales-intake-hiring.js` | `send` | `HIRING_APPLICATIONS_EF_URL` POST | reports | `_hpCall` | Hiring. list and detail are reads; every other action is recorded as hiring_<action>. |
| `321-kasper-dashboard-replies.js` | `send` | `CC_EDGE_URL` POST | reports | `_ccApi` | Client credentials. list and history are reads; every other action is recorded as credentials_<action>. |
| `323-kasper-dashboard-tail.js` | `send` | `CA_WRITE_URL` POST | reports | `_caEditPost` | Client profile edit, manager change (assign_manager), status and refresh, recorded as client_profile_<action>. list_managers and history are reads sent as POST and are not recorded. |
| `323-kasper-dashboard-tail.js` | `stale` | `CA_READ_URL` POST | read |  | Client profile read. |
| `324-client-onboarding-panel.js` | `send` | `url` POST | reports | `_cbPost` | Onboarding checklist and HubSpot refresh. A checklist step change is recorded as client_onboarding_set_step; the checklist read and the HubSpot refresh are reads sent as POST and are not recorded. |
| `326-core-messages-inbox.js` | `_msgCall` | `MSG_URL` POST | background |  | Messages inbox: 'inbox' lists conversations (a read) and 'inbox_mark' stores only this person's read mark, never card data; a failed mark leaves the conversation unread. A reply is saved by _calAppendComment, which reports. |
| `328-crm-leads.js` | `_crmCall` | `CRM_EF_URL` POST | reports-in-callers | `via _crmSave`, `_crmAddNote`, `_crmMarkCall`, `_crmTodaySave`, `_crmSaveStep`, `_crmApproveStep`, `_crmToggleSequence`, `_crmEnrolDo` | Leads CRM. list, get, today, sequences and systems are reads; update is recorded as status (drag) or update (panel), note as comment, call_outcome / step_approve / sequence_toggle as status, step_edit / enrol / enrolment as update. |
| `431-phone-job.js` | `_svpBriefRead` | `PROD_WRITE_EF_URL` POST | read |  | The brief of an editor's work item on the opened post of the phone interface (description_read). It saves nothing. |
| `465-phone-undo.js` | `send` | `CALENDAR_CARD_WRITE_EF_URL` POST | reports | `svpUndoText` | A client's ten minute undo of an approved caption or title on the phone interface. The server decides; nothing is kept to be sent later. |
<!-- inventory:end -->

## 5. Proof

- `test/write-path-refusal-coverage.js`: the scan and this table cannot drift apart from the
  code, each "reports" decision is backed by a recorder call in the named function, and the
  helpers behave as described above.
- `test/client-review-requests-unchanged-browser.js`: the client approve and request-changes
  requests, and the source of the functions behind them, equal what `main` sent and holds.
- `docs/syncview-design/tests/failed-saves-beacon-browser.js`: in a real browser, a refused
  Templates save, Filming plan save and caption prompt save each send one report with the
  operation name, the status, the staff-page tag, and no free text; the save behaves as before.

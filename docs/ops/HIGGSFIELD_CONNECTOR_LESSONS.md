# Higgsfield connector: mistakes made and the rule each one taught

Read this before changing `supabase/functions/higgsfield-mcp`. Append a row
every time a bug reaches the team; never rewrite old rows.

## The rules

1. **After changing any model, provider or request setting, make one real,
   cheap call on the live connector before handing it over** (a low quality
   image costs about one cent). Unit tests and CI never talk to OpenAI or
   Higgsfield, so a green PR proves nothing about whether the provider
   accepts the request.
2. **Check the provider's current docs, not memory.** Model names, sizes and
   supported settings change monthly. Memory has been wrong twice here.
3. **Test every tool shape the change touches**: a plain create, an edit with
   input images, and every recipe that uses the model. A fix to one path has
   broken another more than once.
4. **Claude caches tool definitions.** Any change to tool names, descriptions
   or viewer metadata needs "Refresh tool list" in the connector's settings
   (then a new chat) before testing; removing and re-adding also works but is
   never needed (2026-10-17). The `start` guide tells the team the same.
5. **When a price estimate comes back as text instead of a number, treat it
   as unsupported until measured**; never show a guessed price.
6. **For anything the connector picks on its own (a Canva file, a model),
   write the rule down in the connector text with the real naming patterns,
   and exclude test files explicitly.**

7. **After any pricing change, run `node scripts/higgsfield-price-sweep.js`** (free; it
   asks the live connector to price every model and lists any it cannot read).
   When a new price shape appears, Claude can still quote a worked-out price
   (`quoted_usd`) instead of refusing or switching models.
8. **Never cut a reply silently.** When a tool's answer must be shortened,
   name what was left out and say how to ask for it (as `client_brain` does
   with its `topic`). A bare "[cut here]" reads to Claude as "that is all".
9. **When a save must say who made it, refuse without the name instead of
   falling back to the link's name.** An optional argument is one Claude
   often leaves out; a plain refusal that asks for the name gets it every time.
10. **Match what people type, not only the exact key.** Topic names are typed
    from memory ("broll", "b roll"), so lookups ignore case, spaces and dashes.

11. **A number that reads cleanly can still be wrong, so a price has a ceiling.**
    A described price above $2.50 per second of video is refused with
    Higgsfield's sentence shown (the dearest real tier, Seedance 2.0 4K, is about
    $1.7). And `.github/workflows/higgsfield-catalog-watch.yml` compares the model
    list and settings with Higgsfield's live docs when run (by hand or by the daily
    learning check) and goes red on any difference; fix with `node scripts/higgsfield-catalog.js`. The connector also
    re-reads those docs itself every few hours (`catalogparse.mjs`), so a new model
    or setting reaches the team without a deploy; the watch then only says the
    starting copy in `catalog.ts` is behind. Prices were never stored: every quote
    asks Higgsfield live.

12. **The database answers at most 1000 rows per request, whatever `.limit()` asks for, and says nothing when it cuts.**
    Any read that can pass 1000 rows (calendar cards, work items, notes, activity) pages through every row in a stable
    order (`readAllPages` in `videocards.mjs`). A test client with about 18,000 cards made `review_notes` report that
    work items and cards did not point at each other, because the cards it needed were never read.

## Log

| Date | What broke | Why | Rule |
|---|---|---|---|
| 2026-09 | Seedance video edit had no price | Higgsfield returned a per second rate as text | 5 |
| 2026-09 | GPT Image limited to a few fixed sizes | Worked from out of date memory of the API | 2 |
| 2026-09 | B-roll photo step took about 10 minutes | Used a Higgsfield queued model for a step a direct model does in seconds | 1 |
| 2026-09 | In-chat viewer did not appear | Claude had cached the old tool definitions | 4 |
| 2026-09 | Recipe plan card showed up blank | Claude shows the model only the structured result, which lacked the text | 3 |
| 2026-09 | A test Canva design was picked instead of the client's real file | Selection rule did not know the naming patterns or exclude tests | 6 |
| 2026-09-30 | Every GPT Image edit (expression fix recipe) failed | Kept sending `input_fidelity`, which the 2.5 models refuse; no live edit was made after the model switch | 1, 3 |
| 2026-10-01 | Seedance 2.0 (and 9 other models) could not be priced, so Claude suggested switching models | Higgsfield describes their prices in new sentence shapes (per generated second, video tokens, image tokens); the connector read only one shape | 7 |
| 2026-10-10 | `client_style` said the one client whose short name has "&" had no Synchro Brain folder, so its voice never reached thumbnail titles (or the caption writer) | Brain folders spell "&" as "and"; the folder match dropped the "&" instead, so the two names never met (found in a site check, OPEN_REPAIRS 400) | 6 |
| 2026-10-16 | Every Nano Banana (Google) image ever asked for failed: 7 calls from 2026-10-09 to 2026-10-16, and the team saw Google's raw English error "You exceeded your current quota" | The `GOOGLE_AI_KEY` account never had quota, so the model never worked once, and no live call was made after it was added. Owner's decision: the team uses GPT Image instead. Both Google models are switched off behind `GOOGLE_IMAGE_ENABLED` in `direct.ts` (not offered anywhere, never called); an ask by name gets a plain English "switched off" line and a GPT Image price card, never a silent switch | 1 |
| 2026-10-17 | `client_brain` hid the end of 11 of 32 clients' brains behind a bare "[cut here]": 188 facts whole and 11 in part, the audience facts always first to go | One 60,000 character cut on the whole text, with no list of what fell off. Now it sends the whole brain when it fits in 60,000 characters, otherwise the brief plus each fact's first paragraph (largest client about 40,000), any fact in full by `topic`, and names anything left out | 8 |
| 2026-10-17 | 4 brain saves from the shared Team link were signed only "Team", with no person | `who` was optional, and Claude often left it out. Now `brain_change` and `studio_profile_save` on the Team link refuse without `who` ("Tell me your first name first...") and nothing is written; the Team link's copy of those two descriptions says so (remove and re-add the connector to see it, rule 4) | 9, 4 |
| 2026-10-16 | `guide("broll")` answered "No guide called" | The live topic is `b-roll`; the lookup only folded case and spaces. Now a topic that matches with the dashes left out (exactly one) is found too | 10 |
| 2026-10-17 | Found in review, not reached by the team: a compressed audio stream (MP3, format 0x55) inside a RIFF/WAVE file, with a PCM-looking byte rate written in the header, was measured by `parseWavHeader` as whatever length the header claimed, so `voice_cleanup` (and the coming `studio_transcribe`) would price it far shorter than the provider bills | The parser took the header's byte rate on trust and never read the format code. Now only PCM (1) or float (3), directly or in WAVE_FORMAT_EXTENSIBLE, with a byte rate and block size that match rate x channels x bits, is measured; anything else is refused in plain words | 1 |
| 2026-10-17 | A GPT Image result was charged ($0.01) but not saved: the person got "made and charged but could not be saved" | OpenAI returned the image, then the upload to the file host got a one-off Cloudflare 5xx and the job went straight to delivery_failed. Now the store step is tried three times, 0, 2 and 6 seconds apart (#2163). The charge stays, since OpenAI bills on generation | 1 |
| 2026-10-22 | Seedance 2.5 was quoted at $54.91 for a 5 second clip (about 30 times its sibling), and 1080p was missing from its options; the AI editor lane refused a good model because of the price | The catalog is generated from Higgsfield's docs; the docs changed shape (schema inside a quoted block), the generator then read no models, and the catalog went stale unnoticed, so settings and 1080p were behind. The price sentence was read with no sanity limit | 11 |
| 2026-10-22 | After the ceiling shipped, the first live read of Seedance 2.5's price sentence showed why it was $54.91: the sentence has a per second summary naming 480p, 720p and 1080p, then the token rates; the connector took the highest dollar figure in the clause and used it as the per 1,000 tokens rate | The token rate is now read only from the "Each 1,000 video tokens costs" sentence, by resolution; 5 s at 720p is now about $2.54 with our 10% margin (Higgsfield's own rate: $0.4622 a second) | 11 |
| 2026-11-17 | `studio_action review_notes` said "the work item and its Calendar card do not point at each other" and left out the Frame.io link and card notes for a client with many cards (the test client's Video 1 to 4) | The calendar cards read was cut at 1000 rows by the database, so the four cards were never read although the data matched. Fixed by !37 (all pages read), LIVE and checked 2026-11-18 on the same four videos | 12 |
| 2026-11-23 | Tweak runs rarely saved the look, and a refused save kept only its first log line | Saving was a polite reminder, a save was never read back, and the log cut a multi-line refusal to "Fix these before saving:" | Saving is now stated as a required last step, the next review_notes call for that client opens with a SAVE STILL MISSING note when tweak work has no ok save after it, every save is read back and says "Could not confirm the save" if it did not show, and the log keeps the full refusal reason (600 characters) |
| 2026-11-23 | The team budget shown on price cards fell short of the real spend (it read $232.47 while the log held $249.40, and once even went down day on day); the cap itself held because the reservation adds up in the database | `monthSpend` used one select, which the database cuts at 1000 rows; the month passed 1000 jobs on about 19 Nov. Fixed by reading every page, like the !37 fix for the calendar cards. Lesson: any sum over a table that can pass 1000 rows must page or add up in the database | 1 |
| 2026-11-24 | ElevenLabs work ate the dollar cap although it is a prepaid 300,000 credit plan | Transcribe, voice clean-up and music wrote dollar estimates into est_cost_usd, which the cap adds up | ElevenLabs rows now reserve and store $0; the estimate sits in params.est_credits (credits.mjs, about $0.30 per 1,000 credits, an estimate), cards say credits, team_usage and the budget line show credits against 300,000 (setting SYNCMATE_MONTHLY_CREDITS) with a warning at 80 percent. Music's own day and month dollar limits no longer count anything. ElevenLabs reserves are checked against a huge ceiling (NO_DOLLAR_CAP), so a fully spent dollar cap no longer blocks ElevenLabs. |
| 2026-11-24 | A busy client's video profile outgrew the size limit and every new lesson was refused | Profile cap was 7000 characters (brain change cap 8000) and one note 600; Helen's profile reached 7000+, seven saves refused in one day | Profile cap now 15000, note cap 1500, brain change cap 20000 (Sidney approved). Watch: a profile near the cap should be trimmed, not raised again |
| 2026-11-25 | The new save read-back said "Could not confirm the save" about half the time for a busy client, so people resent the same save | The read-back lists inputs/syncview-changes through the contents API, which stops at 1000 files (oldest first), so the newest changes were missed (likely cause, not measured live) | Listing now uses the git tree API (no 1000 limit) with the old listing as fallback; the money refusal now names the word that tripped it. Check live: a Helen save must read back as confirmed. |
| 2026-11-29 | A busy client's video profile kept growing and, once over the 15000 cap, every new lesson was refused | Profiles only grow; the cap refused the save instead of making room | When a save would pass the cap, the oldest notes (`lessons`, `notes`; by their own dates, else insertion order) move to `video-profile-older.json` in the same brain folder (`splitProfileForCap` in profile.mjs), the look fields never move, and the reply says in one line what moved. `studio_profile` says an older file exists; ask for it with the client as "<name> older notes" (no new argument, no tool refresh). The older file is filed first, then the profile, both read back (the MR 94 read-back still applies). Watch: a profile whose look fields alone exceed the cap is still refused |

## Trial reel request queue (2026-11-29, step 2 of automatic trial reels)

Not a bug row, a design note. `studio_action` has two more actions, `request_trials` (store a request) and `trial_requests` (list or show), logic in `trialrequests.mjs`, table `studio_trial_requests` (service role only, migration `20261129120000_studio_trial_requests.sql`, marked as one the function copes without: until it is applied both actions answer "not set up yet"). They only STORE a row with status `queued` and the member name; nothing is made, uploaded or sent. The runner that picks queued rows up (step 3) is separate. Open to every client since 2026-12-03 (Sidney's go; the old test client gate is removed from these actions); a second queued request for the same client and link is refused. No new tool and no new argument, so nobody needs to refresh the tool list (rule 4). After the migration is applied, make one real `request_trials` call on the live connector and read it back with `trial_requests` (rule 1).

## Frame.io upload actions (2026-11-30)

Not a bug row, a design note. `studio_action` has four more actions, `frame_plan` (read only), `frame_upload` (card first, then `go: true`), `frame_version` and `frame_finish`, logic in `frameupload.mjs`, built on `frameuploadtest.mjs` and the existing `frameWriteDeps` (`call` and `allowed`; no index.ts change). The cloud never receives file bytes: `frame_upload` returns one-time upload addresses and the PC helper PUTs the bytes. Nothing in Frame.io is deleted, renamed or overwritten; a same-name file is stacked only when the person chose "stack", and `frame_version` stacks once per old file, paced under Frame.io's 10 a minute (answers "Paused, call again"). `frame_finish` returns only a folder share's short f.io link. Only Sidney's and Kasper's own links. No new tool, so no tool list refresh (rule 4). The V4 stack, file status, file parent and share field names are listed at the top of `frameupload.mjs` as not yet confirmed live: make the first real run on the test client (rule 1) and fix the one small function that fails.

## Profile saves refused for size, rules now overflow (2026-12-01)

Bug that reached the team: a video profile with many extra rule fields and no notes or lessons could not be saved (over 15,000 characters), because the older-notes overflow only moved the `lessons` and `notes` fields. Cause: saves kept inventing new fields (a topic got `music`, then `music_latest`, then `music_audition`) instead of editing the old one. Fix in `profile.mjs`: when notes run out, the biggest extra rule fields move to the same older file (entries marked `rule: true`, listed by name in the profile's `older_notes.rules` so sessions know to read them); the standard look fields and any rule starting FUNDAMENTAL never move. A save puts moved rules back first (`hydrateMovedRules`), so editing one merges normally; replaced or removed ones stay as `archived: true` versions, dropped oldest first only when the older file is full (the brain's history keeps every version). The older file ceiling is now 19,000 (the brain change limit is 20,000). The save reply hints when a new field repeats an existing topic, and the save reminder says to merge into the existing field. The money refusal now says an amount is refused and to leave the number out; the rule itself is the brain's and stays the same.
| 2026-12-01 | Not a bug that reached the team: account manager check-ins (hf_checkins) were built so nobody has to chase who has the routines | Design rules kept: no new tool and no new argument (studio_action actions plus a note added to replies, so nobody refreshes the tool list); the lookup is by first name only, so two people with one first name share a row; the quiet lookup never fails or slows a tool (a missing table or a failed read says nothing); a routine that is not listed is never recorded as checked in | 4, 9 |

## Trial reel runner steps (2026-12-02, step 3 of automatic trial reels)

Design note. `studio_action` has one more action, `trial_runner` (logic in `trialrequests.mjs`), the runner's side of the request queue: `claim` (oldest queued row becomes working in one guarded update, so two runners never take the same row), `finish` (working to done, needs a short f.io folder link, answers with the direct message to send to the person who asked), `fail` (working to failed, with a reason). It makes, uploads and sends nothing itself: the runner session does the making with the studio tools, the Frame.io upload with `frame_plan`, `frame_upload` and `frame_finish`, and the Slack message. Open to every client since 2026-12-03, same as the queue. The sibling actions `trial_reels` (log) and `frame_upload` keep their own test client gate until separately approved. No new tool and no new table, so no refresh of the tool list and no migration. After the merge deploys, check on the test client: `request_trials`, `trial_runner` claim, then finish, then read back with `trial_requests` (rule 1).

## Cloud-edit footage helper needs the pass (2026-12-02)

Design note. `cloud-edit-links` (the signed upload and download links for the cloud-edit footage bucket) was deployed by hand with no sign-in at all, so anyone who knew its address could ask for links. It is now in the repo (`supabase/functions/cloud-edit-links`) and every action, `new_job`, `upload_link`, `download_link`, `list`, `delete_job` and `usage`, needs the caller's personal SyncMate pass: send it in the request header `x-syncmate-key` (the body field `key` is also accepted). The check is the connector's own (`memberForPass` in `higgsfield-mcp`): the pass must match an active `hf_team_members` row, looked up with the service role client. A missing, unknown or inactive pass answers 401 `{"error":"sign in needed"}` and nothing else. The pass is never logged or echoed. `OPTIONS` stays open and the CORS allow-headers list now includes `x-syncmate-key`. Anything that calls the helper (the connector's footage steps, a browser page, a script) must send the pass, or it gets the 401. Logic in `cloud-edit-links/signin.mjs`, proof in `test/cloud-edit-links-signin.js`.

## Trial reels open to every client, Trials folders in Frame.io (2026-12-03)

Design note. Two changes. (1) `trial_reels` (the log: log, list, update) no longer refuses clients other than the test client; every other check (letters A to E, card gates, no winner written by the studio) is unchanged. `TEST_CLIENT_RE` stays exported because `trial_requests` and the Frame.io write test still use it. `frame_plan`, `frame_upload`, `frame_version` and `frame_finish` never had a test client gate (only the "own links, not the shared team link" check), so nothing was removed there. (2) New optional argument `trial_of` (the source video's label, e.g. "Video 1"; a bare number becomes "Video 1") on `frame_plan`, `frame_upload` and `frame_finish`. Layout: inside the client's batch folder, next to the batch videos, a folder "Trials", and inside it one subfolder per source video holding that video's trial versions. `frame_upload` with `go: true` makes "Trials" and the video subfolder when missing and reuses them when present (names matched ignoring case); the plan card names each folder as existing or "will be created". Same-name files are checked inside the video subfolder only, so the stack question works per video. The upload reply gives `folder_id` of the video subfolder plus `client_folder_id` and `trial_of`, and `frame_finish` with `trial_of` checks the folder is named that label before sharing it. No new tool, nothing deleted, renamed or overwritten. Offline tests: `test/higgsfield-frame-upload.js` and `test/higgsfield-trial-reels.js`.

## Cloud-edit footage helper open again, no pass (2026-12-03)

Design note. Sidney decided the footage helper `cloud-edit-links` needs no pass ("loose, I believe in my team"); the cloud edit bot could not upload with the pass check. The check is removed from `index.ts`; a pass sent in `x-syncmate-key` is ignored. Unchanged: the 20 GB bucket cap, the job and file name patterns, and short-lived signed links. `signin.mjs` stays in the folder (unused) so the check can return. Anyone who knows the address can now ask for links, so watch bucket size (`usage` action).

## A profile read applies a save that is still being filed (2026-12-04)

Bug that reached the team: a fresh session read `studio_profile` (and the SAVED VIDEO LOOK block in `client_brain`) about 30 minutes after a save and got the old look, because the save sits in the brain's change inbox until its workflow writes the file. Both readers now go through `readLiveProfile`, which uses the newest not-yet-filed save (the same `readPendingProfile` the save path already used) and falls back to the file on any doubt. The look in `client_brain` stays; moving it out is Sidney's call.

## Trial runner returns the card id; hook_style may be an object (2026-12-04)

Design note. (1) `trial_runner` claim now says "Card post_id: ..." when the request row has a `post_id` (the SyncView button writes it), and the guide tells the bot to log versions with it; with none, the review_notes lookup stays. The claim reads the row with `select *`, so it also works while the column is missing. (2) `studio_profile_save` accepts `hook_style` as text or as an object of single values (font, size, colour, box, box_colour, y, seconds, case), because the trial reels tool reads the object form. An object replaces an old sentence and the other way round; nothing else about merging changed.

## Trial reel Ready and Failed messages post as the Trial Reels Slack app (2026-12-04)

Design note. The trial bot posted through Sidney's own Slack connector, so the @Sidney was a self-mention and he was never pinged. `trial_runner` `finish` and `fail` now post the message themselves (`trialslack.mjs`) as the Trial Reels app and tell the bot "already posted, do not post it yourself". Needs the function secret `TRIAL_REELS_SLACK_TOKEN` (the app's bot token, added by Sidney himself) and the settings row `fp_settings` key `trial_reels_slack` ({channel, owner}). The message is only the tag, "finished" and the Frame link (Sidney, 2026-12-04, after seeing a long bot report); the guide forbids any extra report in Slack. The requester is looked up by name with `users.list` (full or display name, or a first name only one person has); if that fails (missing scope, no match) the owner is tagged and the requester named. Failed also tags the owner. Message text is stripped of `<`, `>` and `&` so a reason cannot ping the channel. A failed post never blocks the request: the answer says it could not post and the bot shows a draft. The token is never logged or returned.
## A trial bot retry replaces its own waiting versions (2026-12-04)

Bug that reached Sidney: a retried trial run could not log its new versions because the first run's versions were still on the card ("already logged; a new cut needs replace after a change was asked"), and the bot told Sidney to clear them by hand. `trial_reels log` with `"replace": true` now also replaces a version that is still `waiting` when the same member logged it (found by the card's post_id first, as the add path does). Approved, dropped, change-asked-by-someone-else or other members' versions are unchanged: an approved version is never replaced, and a waiting one logged by someone else is refused as before. Only the hook, hook type and other change are rewritten; the Frame link on the card is still set on SyncView.

## Pizarra boards in Supabase (2026-12-09)

Design note. `studio_action` has six more actions for the graphics page's design boards: `pizarra_list`, `pizarra_get`, `pizarra_save` (the whole board as a new version, up to about 1 MB, old versions kept), `pizarra_upload_link` (2 hour upload link into the private graphic-kits bucket under `pizarra/<client_slug>/`, a safe file name with a known picture or font type) and `pizarra_image` (1 hour signed link; the path must be exactly `pizarra/<slug>/<file>`). Logic in `pizarra.mjs`, tables `pizarra_boards` (the list) and `pizarra_board_versions` (every save), service role, select and insert only, migration `20261209190200_pizarra_boards.sql` (the function copes without it). No new tool, so nobody refreshes the tool list. Access: personal links only for the member names in fp_settings key `pizarra_members` (empty or missing = off, names live in the database, not in code); the team link works with `who` (who.mjs refuses the pizarra actions there without a name). Pictures stay out of the board JSON: the board holds their paths. Claude pages cannot reach outside links (only their own and data), so `pizarra_upload` takes the file as base64 (same path and type rules, up to 6 MB) and `pizarra_image` with `as_data: true` answers base64 plus content type instead of a link; the link forms stay for chats.

## Graphic kit versions (2026-12-09)

Design note. `studio_action` has four more actions, `graphic_kit` (read the live kit and its version, or an old version), `graphic_kit_save` (the whole kit as a new version, live at once), `graphic_kit_history` and `graphic_kit_undo` (an old version saved again as the newest), logic in `graphickit.mjs`, tables `graphic_kits` (the live kit) and `graphic_kit_versions` (every save; service role only, no update or delete grant; migration `20261210000000_graphic_kit_versions.sql`, marked as one the function copes without). No new tool and no new argument, so nobody refreshes the tool list. Saves and undos refuse without the person's name (rule 9) and an empty or non-object kit (a save replaces the whole kit). Two saves at once cannot overwrite each other: the version number is unique and the loser retries with the next number.

## Client Vault activity line (2026-12-10)

Design note (Sidney said yes, 2026-12-10). Every connector call that names one client adds one line to that client's `context/activity-log.md` in the Client Vault: time (UTC), who, tool and action, and a fixed-words summary. Logic in `vaultlog.mjs`, hooked in `callTool` in `index.ts`. Rules kept: no new tool and no migration; it goes through `vault.mjs` with the caller's own pass (never a service key); it runs in the background after the answer is ready, with an 8 second limit, and every failure is swallowed, so it can never delay or break a call; a file it cannot read is never overwritten; the line holds no arguments, links, file contents or money; vault calls and check-ins are never logged (no loop). Since 2026-12-11 the lines go to one file per month, `context/activity/activity-log-YYYY-MM.md`, never trimmed; the old `context/activity-log.md` (last 150 lines) is left as it was and no longer written. Known limit: two calls for one client in the same second can lose one line (read then write, no lock). `HF_VAULT_ACTIVITY=off` (function secret) turns it off.

## A duplicate import took the whole connector down (2026-12-10)

Bug that reached the team: MR 293 (vault activity line) imported the name `logActivity` from `vaultlog.mjs` while `index.ts` already imported a `logActivity` from `who.mjs`. Deno refused to start the function (BOOT_ERROR) and every call answered 503 from the deploy at about 02:13 UTC until the fix. CI was green because no unit test loads `index.ts`. Rule 13: when a change adds an import to `index.ts`, the name must not already exist there (alias it, as `logVaultActivity`); `test/higgsfield-vault-activity.js` now fails when `index.ts` imports a name twice. After EVERY deploy, one real call on the live connector, before telling anyone it is live.

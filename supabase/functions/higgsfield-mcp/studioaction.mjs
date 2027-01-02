// The connector's studio_action tool: ONE tool for every studio feature, so a
// new studio feature is a new action here and never a new tool (a new tool
// needs every teammate to press "Refresh tool list"; lessons rule 4).
//
//   studio_action(action, args)
//
// Each action has a name, a plain English line saying what it does, its
// arguments, and run(deps, args). An unknown or missing action answers with
// the list (and is logged as not done: the reply opens with "Unknown " or
// "Give ", both refusal openings in who.mjs). Plain JavaScript with no Deno
// parts, so a unit test can run it; index.ts passes in each action's deps.

import { saveGaps } from "./savegaps.mjs";
import { lookLearned, noteLooks } from "./lookauto.mjs";
import { storageReport } from "./storagereport.mjs";
import { planLog, planLogReportRun } from "./planlog.mjs";
import { videoCards } from "./videocards.mjs";
import { toolGet, toolHistory, toolList, toolSave, toolUndo } from "./sharedtools.mjs";
import { guideHistory, guideSave } from "./guidesave.mjs";
import { checkinDecline, checkinInstall, checkinReport, checkinRun } from "./checkins.mjs";
import { trialReels } from "./trialreels.mjs";
import { requestTrials, trialRequests, trialRunner } from "./trialrequests.mjs";
import { watchVideo } from "./watchvideo.mjs";
import { vidiq } from "./vidiq.mjs";
import { vault, vaultUnlink } from "./vault.mjs";
import { makeMusic } from "./music.mjs";
import { soundBank } from "./soundbank.mjs";
import { frameComment } from "./framecomment.mjs";
import { frameUploadTest } from "./frameuploadtest.mjs";
import { frameFinish, framePlan, frameUpload, frameVersion } from "./frameupload.mjs";
import { reviewQueue } from "./reviewqueue.mjs";
import { calendarSummary } from "./calendarsummary.mjs";
import { calendarRead } from "./calendarread.mjs";
import { slackRead } from "./slackread.mjs";
import { calendarCaption, calendarMove } from "./calendaredit.mjs";
import { calendarDayLabel, calendarPlaceholder } from "./calendarplace.mjs";
import { calendarTrialOnly } from "./calendartrial.mjs";
import { changeHistory } from "./changelog.mjs";
import { cardEdit, workItems } from "./cardedit.mjs";
import { watchOrder } from "./watchorder.mjs";
import { reviewDecide } from "./reviewdecide.mjs";
import { pizarraGet, pizarraImage, pizarraList, pizarraSave, pizarraUpload, pizarraUploadLink } from "./pizarra.mjs";
import { graphicKit, graphicKitHistory, graphicKitSave, graphicKitUndo } from "./graphickit.mjs";
import { graphicBotClaim, graphicBotFinish, graphicBotQueue } from "./graphicbot.mjs";
import { BOT_LABEL, editBotAsk, editBotClaim, editBotFinish, editBotQueue } from "./editbot.mjs";

export const STUDIO_ACTIONS = {
  review_notes: {
    does: "Everything needed to do a client's tweaks, read from SyncView: per video its batch, number, title, brief (usually the script), status, every note and change request (Frame.io ones with the time in the video), the latest edit link, the raw footage folder, the filming plan Doc, card links and a download link for the latest edit. Read only.",
    args: {
      client: "the client's name as SyncView shows it (required)",
      videos: "the video numbers, e.g. [7, 8, 12] (optional; leave out for the whole newest batch)",
      batch: "which batch, by words from its name or date (e.g. \"19 Oct\") or \"latest\" (optional)",
      post_id: "the Calendar card's id (post_id): finds that one video whatever its batch name or number, so repeated batch names and video numbers never mix (optional)",
      frameio: "false for a quicker answer without Frame.io notes and download link (optional, default true)",
      as_link: "true to get the JSON as a 1 hour download link instead of typed out (optional)",
    },
    run: (deps, args) => videoCards(deps.reviewNotes(), args),
  },
  hook_brief: {
    does: "Everything needed to write opening hooks for one client, in one answer. It holds the brain's current focus, audience (who, problems, wants, what loses them), identity, voice in their own words, the editing notes about hooks, the saved hook look, and the company hook rules. Call it before writing any hook. Read only.",
    args: {
      client: "the client's name as SyncView shows it (required)",
      video: "what the video is about, or its script line (optional)",
    },
    run: (deps, args) => deps.hookBrief(args),
  },
  watch_order: {
    does: "The videos of one batch in the order SyncView's Calendar shows them (due date first, undated last, then position), so a watch list never guesses the order: per video its number, title, due date, position, status and latest edit link. Read only.",
    args: {
      client: "the client's name as SyncView shows it (required)",
      batch: "which batch, by words from its name or date (e.g. \"19 Oct\") or \"latest\" (optional; default the newest batch)",
    },
    run: (deps, args) => watchOrder(deps.watchOrder(), args),
  },
  calendar_summary: {
    does: "How a client's Calendar stands, to tell when a shoot is needed: video cards counted as waiting (not scheduled yet), scheduled and live, by status, plus how many days ahead are dated, cards with no date, cards past their date and week by week counts. Read only.",
    args: { client: "the client's name as SyncView shows it (required)" },
    run: (deps, args) => calendarSummary(deps.calendar(), args),
  },
  calendar_read: {
    does: "A client's Calendar cards one by one: date, name, stage (waiting, scheduled or live), video status, caption status and the caption text, soonest first, so you can see what is planned to post and when. Also lists the client's placeholders (with their ids) and day labels for the same date range. Read only. Open to everyone on the team (on the shared team link, give who: your first name).",
    args: {
      client: "the client's name as SyncView shows it (required)",
      show: "\"upcoming\" (today on, undated last; the default), \"past\" (before today, newest first) or \"all\" (optional)",
      from: "only cards dated on or after this day, e.g. 2026-12-20 (optional)",
      to: "only cards dated on or before this day (optional)",
      status: "\"waiting\", \"scheduled\" or \"live\" (optional)",
      limit: "how many cards to list (optional, default 40, most 100)",
      offset: "start after this many matches, to get the next page (optional)",
    },
    run: (deps, args) => calendarRead(deps.calendarRead(), args),
  },
  client_slack: {
    does: "Read a client's Slack channels (their own and the creative one) through the team's Slack bot: what is new, what is waiting for an answer, search, or open one thread. Read only: it never posts, reacts or reads a DM or any other channel. Each message says who wrote it (team, client or bot), when, its link and attached file names (not their contents). Open to everyone on the team (on the shared team link, give who: your first name); can be switched off.",
    args: {
      client: "the client's name as SyncView shows it (required); with what=waiting, up to 10 names separated by commas",
      what: "\"recent\" (default), \"waiting\", \"search\" or \"thread\" (optional)",
      days: "how many days back (optional: recent 7, waiting 14, search 30; most 90)",
      word: "what to look for, with what=search (optional)",
      link: "a message's Slack link, with what=thread (optional)",
    },
    run: (deps, args) => slackRead(deps.slackRead(), args),
  },
  calendar_move: {
    does: "Move Calendar cards to a new date, or take them off the calendar (\"unscheduled\"). Up to 10 cards a call. The first call only previews old and new dates and saves nothing; save by repeating the call with confirm true and the check code the preview gave. Saved through SyncView's own card writer under the asking person's name. Refuses archived, N/A and already posted cards. Logged with who asked, and comes back with an undo. Open to everyone on the team (on the shared team link, give who: your first name); can be switched off.",
    args: {
      client: "the client's name as SyncView shows it (required)",
      moves: "a list of { id, date } (required, up to 10): id from calendar_read, date like 2026-12-20 or \"unscheduled\"",
      confirm: "true to save, with check (optional; leave out to preview)",
      check: "the check code from the preview, needed with confirm (optional)",
    },
    run: async (deps, args) => JSON.stringify(await calendarMove(deps.calendarEdit(), args), null, 2),
  },
  calendar_caption: {
    does: "Edit the caption and/or alternate caption of Calendar cards. Up to 10 cards a call. The first call only previews old and new text and saves nothing; save by repeating the call with confirm true and the check code the preview gave. Saved through SyncView's own card writer under the asking person's name; the caption's status is not changed. Refuses archived, N/A and already posted cards. Logged with who asked, and comes back with an undo. Open to everyone on the team (on the shared team link, give who: your first name); can be switched off.",
    args: {
      client: "the client's name as SyncView shows it (required)",
      edits: "a list of { id, caption, caption_alt } (required, up to 10): id from calendar_read; give the whole new text of whichever you change (an empty string clears it)",
      confirm: "true to save, with check (optional; leave out to preview)",
      check: "the check code from the preview, needed with confirm (optional)",
    },
    run: async (deps, args) => JSON.stringify(await calendarCaption(deps.calendarEdit(), args), null, 2),
  },
  calendar_placeholder: {
    does: "Create, change or delete Calendar placeholders (\"a Reel is planned for this day\"). Up to 10 entries a call. The first call only previews and saves nothing; save by repeating the call with confirm true and the check code the preview gave. Saved through SyncView's own placeholder writer under the asking person's name; a delete archives the placeholder. Refuses clearly when SyncView's placeholder switch is off. Logged with who asked, and comes back with an undo. Open to everyone on the team (on the shared team link, give who: your first name); can be switched off.",
    args: {
      client: "the client's name as SyncView shows it (required)",
      changes: "a list of { op, id, title, kind, date } (required, up to 10): op is create, update or delete; id (starts ph_, from calendar_read) for update and delete; create needs title and date; kind is Reel, Carousel, Talking head, Podcast, Photo, Story or Other; date like 2026-12-20; title up to 80 characters",
      confirm: "true to save, with check (optional; leave out to preview)",
      check: "the check code from the preview, needed with confirm (optional)",
    },
    run: async (deps, args) => JSON.stringify(await calendarPlaceholder(deps.calendarMarks(), args), null, 2),
  },
  calendar_day_label: {
    does: "Set or clear the short label on a day of a client's Calendar (for example a holiday or shoot day). Up to 10 days a call. The first call only previews old and new labels and saves nothing; save by repeating the call with confirm true and the check code the preview gave. Saved through SyncView's own writer under the asking person's name. Refuses clearly when SyncView's marks switch is off. Logged with who asked, and comes back with an undo. Open to everyone on the team (on the shared team link, give who: your first name); can be switched off.",
    args: {
      client: "the client's name as SyncView shows it (required)",
      labels: "a list of { date, label } (required, up to 10): date like 2026-12-20; label up to 40 characters, or \"clear\" to remove it",
      confirm: "true to save, with check (optional; leave out to preview)",
      check: "the check code from the preview, needed with confirm (optional)",
    },
    run: async (deps, args) => JSON.stringify(await calendarDayLabel(deps.calendarMarks(), args), null, 2),
  },
  calendar_trial_only: {
    does: "Turn \"trial only\" on or off for Calendar cards (a marker for the team and the client: the card's trial is tested as trial reels and never posted to the feed; it moves no status). Up to 10 cards a call. The first call only previews old and new values and saves nothing; save by repeating the call with confirm true and the check code the preview gave. Saved through SyncView's own trial writer under the asking person's name, then read back. Refuses archived, N/A and already posted cards, and cards whose trial is not turned on. SyncView lets only social media managers change it, so an editor or designer is refused. Logged with who asked, and comes back with an undo. On the shared team link, give who: your first name; can be switched off.",
    args: {
      client: "the client's name as SyncView shows it (required)",
      cards: "a list of { id, trial_only } (required, up to 10): id from calendar_read; trial_only true for trial only, false to send it back to the feed",
      confirm: "true to save, with check (optional; leave out to preview)",
      check: "the check code from the preview, needed with confirm (optional)",
    },
    run: async (deps, args) => JSON.stringify(await calendarTrialOnly(deps.calendarTrial(), args), null, 2),
  },
  change_history: {
    does: "Who changed what on SyncView cards and calendars through SyncMate, and how to put it back: newest first, by client, person or days. With an id it gives the full change and the exact call that undoes it. Read only. Open to everyone on the team (on the shared team link, give who: your first name).",
    args: {
      id: "one change's id, for its full old and new values and its undo (optional)",
      client: "only this client (optional)",
      person: "only changes by this person (optional)",
      days: "how many days back (optional, default 7, most 90)",
      limit: "how many to list (optional, default 20, most 50)",
    },
    run: (deps, args) => changeHistory(deps.changes(), args),
  },
  work_items: {
    does: "Find SyncView work items (the videos, thumbnails and other parts behind the cards): one client's, or across every client what is on one person's plate, sits at one status or matches words in its title. Gives each item's id (card_edit needs it), batch, status, who it is assigned to, due date, finished file and link. Read only. Open to everyone on the team (on the shared team link, give who: your first name).",
    args: {
      client: "the client's name as SyncView shows it (leave it out to look across every client, with assignee, status or search)",
      assignee: "only items assigned to this person, or \"unassigned\" (optional)",
      status: "only items at this status, e.g. \"Tweaks needed\" (optional)",
      batch: "only this batch, by words from its name or date (e.g. \"19 Oct\"), or \"latest\" (optional)",
      videos: "only these video or thumbnail numbers, e.g. [3, 4] (optional)",
      search: "only items with these words in the title (optional)",
      kind: "video, thumbnail and so on (optional)",
      team: "only this team's items (optional)",
      open: "true leaves out finished work (approved, scheduled, posted); that is already so across every client, where false includes it (optional)",
      limit: "how many to list (optional, default 40, most 100)",
      offset: "start after this many matches, to get the next page (optional)",
    },
    run: (deps, args) => workItems(deps.cardEdit(), args),
  },
  card_edit: {
    does: "Change SyncView work items: who they are assigned to (or \"unassigned\"), status, due date, name, brief, labels, and links (finished file, raw footage folder, delivery folder). Up to 25 items a call, any mix of changes per item. The first call only previews old and new values and saves nothing; save by repeating the call with confirm true and the check code the preview gave. Saved through SyncView's own writer, so its rules still apply (for example the person's role must fit the work). Each saved item comes back with an undo list that puts the old values back. Not for comments, creating cards, or archiving. Open to everyone on the team (on the shared team link, give who: your first name).",
    args: {
      client: "the client's name as SyncView shows it (required)",
      changes: "a list of { id, assignee, status, due, title, description, labels, links } (required, up to 25): id from work_items; give only what you change. title is the NAME part: for a numbered item like \"Video 3\", title \"final\" makes \"Video 3 \u2014 final\" (empty clears the name). assignee is a name or \"unassigned\"; status is a name like \"In progress\" or \"Tweaks needed\"; due is like 2026-12-24 or \"clear\"; labels is { add: [names], remove: [names] } or { set: [names] }; links is { final_file, raw_footage, delivery_folder } with a https address or \"clear\" (the two folders are shared by every part of the post; final_file can be swapped, never emptied)",
      confirm: "true to save, with check (optional; leave out to preview)",
      check: "the check code from the preview, needed with confirm (optional)",
    },
    run: async (deps, args) => JSON.stringify(await cardEdit(deps.cardEdit(), args), null, 2),
  },
  graphic_bot_queue: {
    does: "For the Graphics Bot only: its open thumbnail cards (assigned to the Graphics Bot team member, not yet in Rocio Approval), every client. The 6 hourly sweep reads this.",
    args: {},
    run: async (deps) => JSON.stringify(await graphicBotQueue(deps.graphicBot()), null, 2),
  },
  graphic_bot_claim: {
    does: "For the Graphics Bot only: take a thumbnail card, which sets it In Progress (answers already_claimed when another run has it). A card already In Progress answers already_claimed, unless that claim is over an hour old: then it is taken back. Returns the client, title, brief, any tweaks, the id of your own Drive root folder (Graphics Bot) and a suggested file name. Save your PNG in Graphics Bot / <client> / <batch> / yourself.",
    args: { deliverable_id: "the work item id from the wake or the queue (required)" },
    run: async (deps, args) => JSON.stringify(await graphicBotClaim(deps.graphicBot(), args), null, 2),
  },
  graphic_bot_finish: {
    does: "For the Graphics Bot only: hand in the finished thumbnail you uploaded under your own Drive root (Graphics Bot / <client> / <batch> /). Points the card at that Drive file (thumbnail_url and the work item's file_url) and moves it to Rocio Approval (graphic status and work item status rocio_approval).",
    args: { deliverable_id: "the work item id (required)", drive_file_url: "the Google Drive link of the file you uploaded under the Graphics Bot folder (required)", drive_folder: "the batch folder id you used (optional)", image_url: "an https link to the PNG, copied to the private graphic-kits bucket as a backup (optional)", note: "a short note for the activity log (optional)" },
    run: async (deps, args) => JSON.stringify(await graphicBotFinish(deps.graphicBot(), args), null, 2),
  },
  edit_bot_queue: {
    does: "For the edit bot only: its open video cards (Tweaks Needed first), each marked free or busy. The 6 hourly sweep reads this.",
    args: {},
    run: async (deps) => JSON.stringify(await editBotQueue(deps.editBot()), null, 2),
  },
  edit_bot_claim: {
    does: "For the edit bot only: take a video card, which sets it In Progress and locks it to this run (answers already_claimed when another run has it). Returns a run_id; call again with it to keep the lock during long work. A lock untouched for 2 hours can be taken over.",
    args: { deliverable_id: "the work item id (required)", run_id: "leave out the first time; afterwards the run_id the claim answered (optional)" },
    run: async (deps, args) => JSON.stringify(await editBotClaim(deps.editBot(), args), null, 2),
  },
  edit_bot_finish: {
    does: "For the edit bot only: hand in the finished video. Puts the Frame link on the card and moves it to Video Review, where the team looks at it on the /video_review board. Answers new_notes instead when a tweak note arrived during the run, and leaves the card alone when a person moved it on.",
    args: { deliverable_id: "the work item id (required)", run_id: "the run_id from edit_bot_claim (required)", frame_url: "the Frame.io link of this one file (required)", note: "a short team-only note for the card: what was done or not done, up to 2000 characters (optional)" },
    run: async (deps, args) => JSON.stringify(await editBotFinish(deps.editBot(), args), null, 2),
  },
  edit_bot_ask: {
    does: "For the edit bot only: when its video is back at Tweaks Needed with no note anywhere, post one Frame.io comment asking what to change. Checks that itself, asks once per return, waits until the card has been back 5 minutes, and changes nothing on the card.",
    args: { deliverable_id: "the work item id (required)" },
    run: async (deps, args) => JSON.stringify(await editBotAsk({ ...deps.editBot(), comment: (video, text) => frameComment(deps.frameWrite(), { video, text, label: BOT_LABEL }) }, args), null, 2),
  },
  review_decide: {
    does: "Save a decision on a video, thumbnail, caption or title waiting at Alfred Review (or, with stage kasper, at Kasper Approval), the same way the SyncView page does: approve (sends it to Kasper), ask_change (saves your note as a tweak and moves the video to Tweaks Needed) or comment (a team-only note, no status change). Answers saved true only when every write landed; otherwise it says which step failed and where the card is. Only for keys switched on for review decisions.",
    args: {
      deliverable_id: "a video or thumbnail's deliverable_id from review_queue's waiting list (use this, or card_id with part)",
      card_id: "a part from review_queue's other_parts: its card_id (with part). Parts with a work item are saved the work-item way automatically",
      part: "with card_id: video, thumbnail, caption or title",
      letter: "only for a card on trial: which version, from review_queue's trial_versions (e.g. B). Give card_id, letter, part and revs; approve without part approves every part of that version that waits",
      revs: "only with letter: the revs of that version exactly as review_queue showed it, e.g. { \"video\": 3 }. If a newer cut came in since, nothing is saved",
      stage: "alfred (the default: parts waiting at Alfred Review) or kasper (parts waiting at Kasper Approval: approve sends the part to the client, ask_change sends it to Tweaks Needed). kasper works only on keys switched on for it, never the team link",
      decision: "approve, ask_change or comment (required)",
      text: "the note: required for ask_change and comment, up to 2000 characters",
      request_id: "leave out on the first try. If a try fails or times out, send back the request_id the answer gave you, so nothing is saved twice. Any other value is refused (optional)",
    },
    run: async (deps, args) => JSON.stringify(await reviewDecide(deps.reviewDecide(), args), null, 2),
  },
  pizarra_list: {
    does: "The graphics page's design boards (Pizarra): every client that has a board, with its version and when it was saved. Read only. Only on Rocio's and Sidney's own links, or the team link with who.",
    args: {},
    run: async (deps) => JSON.stringify(await pizarraList(deps.pizarra()), null, 2),
  },
  pizarra_get: {
    does: "One client's Pizarra board (brief, references and tags, fonts, palette, layout per format, samples) and its version number, or null when the client has none. Read only.",
    args: { client_slug: "the client's name or slug (required)" },
    run: async (deps, args) => JSON.stringify(await pizarraGet(deps.pizarra(), args), null, 2),
  },
  pizarra_save: {
    does: "Save a client's whole Pizarra board as a NEW version (every old version is kept). The board replaces the whole board, so read it with pizarra_get first and send it back complete with your change. Up to about 1 MB of JSON: keep pictures and fonts as uploaded files and put only their paths in the board.",
    args: { client_slug: "the client's name or slug (required)", board: "the whole board as one JSON object (required)", made_by: "the person's first name (required; ask if you do not know it)" },
    run: async (deps, args) => JSON.stringify(await pizarraSave(deps.pizarra(), args), null, 2),
  },
  pizarra_upload_link: {
    does: "A 2 hour upload link for a reference picture or a font, into the private graphic-kits bucket under pizarra/<client_slug>/. Returns the storage path to put in the board.",
    args: { client_slug: "the client's name or slug (required)", name: "the file's name with its type, e.g. look.png or brand.woff2 (required; png, jpg, jpeg, webp, gif, ttf, otf, woff, woff2)" },
    run: async (deps, args) => JSON.stringify(await pizarraUploadLink(deps.pizarra(), args), null, 2),
  },
  pizarra_upload: {
    does: "Store a reference picture or font straight from the call, for pages that cannot reach an upload link: same place and file types as pizarra_upload_link, up to about 6 MB. Returns the storage path to put in the board.",
    args: { client_slug: "the client's name or slug (required)", name: "the file's name with its type, e.g. look.jpg (required)", data_base64: "the file's bytes as base64 text (required)", content_type: "the file's type, e.g. image/jpeg (optional)" },
    run: async (deps, args) => JSON.stringify(await pizarraUpload(deps.pizarra(), args), null, 2),
  },
  pizarra_image: {
    does: "A 1 hour link to show a stored Pizarra picture or font; with as_data true it returns the file itself as base64 text instead (up to about 6 MB), for pages that cannot open links. Read only.",
    args: { path: "the storage path from pizarra_upload_link or the board, starting with pizarra/ (required)", as_data: "true to get data_base64 and content_type instead of a link (optional)" },
    run: async (deps, args) => JSON.stringify(await pizarraImage(deps.pizarra(), args), null, 2),
  },
  graphic_kit: {
    does: "A client's graphic kit (fonts, colours, title spec, photo sources, title rules): the kit that is live now and its version number, or null when the client has none. Pass version to read an old version instead. Read only.",
    args: { client_slug: "the client's name or slug (required)", version: "an old version number to read instead (optional)" },
    run: async (deps, args) => JSON.stringify(await graphicKit(deps.graphicKit(), args), null, 2),
  },
  graphic_kit_save: {
    does: "Save a client's whole graphic kit as a NEW version. It is live at once, with no review, and every old version is kept so it can be undone. The kit replaces the whole kit, so read it with graphic_kit first and send it back complete with your change. Returns the version number.",
    args: { client_slug: "the client's name or slug (required)", kit: "the whole kit as one JSON object (required)", note: "what changed, one short sentence (optional)", made_by: "the person's first name (required; ask if you do not know it)" },
    run: async (deps, args) => JSON.stringify(await graphicKitSave(deps.graphicKit(), args), null, 2),
  },
  graphic_kit_history: {
    does: "The versions of a client's graphic kit, newest first: number, when, who saved it and the note. Read only.",
    args: { client_slug: "the client's name or slug (required)", limit: "how many versions to list (optional, default 20, most 100)" },
    run: async (deps, args) => JSON.stringify(await graphicKitHistory(deps.graphicKit(), args), null, 2),
  },
  graphic_kit_undo: {
    does: "Go back to an earlier version of a client's graphic kit: that version is saved again as the newest, so nothing is deleted and the undo can itself be undone.",
    args: { client_slug: "the client's name or slug (required)", to_version: "the version number to bring back, from graphic_kit_history (required)", note: "why (optional)", made_by: "the person's first name (required)" },
    run: async (deps, args) => JSON.stringify(await graphicKitUndo(deps.graphicKit(), args), null, 2),
  },
  review_queue: {
    does: "Everything waiting on Kasper's approval (or, with stage \"alfred\", on Alfred's review), across every client: client, batch, video number, title, how long it has waited, the latest edit link, the SyncView and SyncLinear links, and Frame.io download links for the first 10 (ask again for more). Cards on trial come in trial_versions, one line per version, each decided on its own with review_decide and letter. Read only. Open to everyone on the team (on the shared team link, give who: your first name).",
    args: {
      client: "only this client (optional)",
      stage: "\"alfred\" for the cards the SMM sent to Alfred Review (what Alfred works from); leave out for the cards waiting on Kasper (optional)",
      downloads_from: "start the 10 download links at this item number, to get the rest of a long list (optional, default 0)",
      downloads: "false for a quicker answer with no download links (optional)",
      parts: "false to leave out the thumbnails, titles, captions and card-only videos waiting on Kasper (optional)",
      versions_from: "start the 10 download links of trial_versions at this number (optional, default 0). Cards on trial are listed there, one line per version",
      include_old: "true to also list old items with no card that have waited over 60 days (hidden by default; optional)",
    },
    run: (deps, args) => reviewQueue(deps.queue(), args),
  },
  plan_log: {
    does: "Write down who made a video on the Higgsfield plan and with which model, so we can answer who used the credits. Call it ONCE after every video made on the plan, with no price talk and no warning about credits. Nothing else is saved.",
    args: {
      model: "the model that made it, e.g. Kling 3.0 Turbo or Seedance 2.0 (required)",
      client: "the client it was made for, or \"internal\" (required)",
      credits: "what it cost in plan credits, a plain number, if the plan showed it (optional)",
      job_id: "the Higgsfield job id (optional)",
      made: "what it is, a few words, e.g. reel 4 b-roll (optional)",
    },
    run: (_deps, args) => planLog(args),
  },
  plan_log_report: {
    does: "Who made how many Higgsfield plan videos, grouped by model and by person, from the plan_log entries. Read only. Only on Sidney's and Kasper's own links, never the shared team link.",
    args: { hours: "how far back to look (optional, default 24, most 1080 = 45 days)" },
    run: (deps, args) => { const g = deps.gaps(); return planLogReportRun({ allowed: g.allowed, rows: g.planLogRows }, args); },
  },
  save_gaps: {
    does: "Which clients had work in the last day (or the last hours you ask for) but no save: nothing saved at all, and video work with no video profile save, and look_trouble: looks that refused a save or are getting big. Names, how many calls and who, never any content. Read only. Only on Sidney's and Kasper's own links, never the shared team link. The daily connector check uses it.",
    args: { hours: "how far back to look (optional, default 24, most 72)", skip: "client names to leave out, comma separated, e.g. a test client (optional)" },
    run: async (deps, args) => JSON.stringify(await saveGapsRun(deps.gaps(), args), null, 2),
  },
  guide_save: {
    does: "Save a new version of a team guide so everyone gets it on their next call. Only the guide \"pizarra\" can be saved this way; any other topic is refused. Send the WHOLE new text. Old versions are kept (see guide_history).",
    args: {
      topic: "the guide's topic: pizarra (required)",
      body: "the whole new guide text, up to 20,000 characters (required)",
      written_by: "who is changing it, up to 80 characters (required)",
    },
    run: (deps, args) => guideSave(deps.guides(), args),
  },
  guide_history: {
    does: "List the last 10 versions of the guide \"pizarra\": when, by whom and how long, newest (live) first. Read only.",
    args: { topic: "the guide's topic: pizarra (required)" },
    run: (deps, args) => guideHistory(deps.guides(), args),
  },
  tool_save: {
    does: "Save a client kit or a tool you made so every teammate's Claude gets it. Saving the same name again replaces the live version and the old one is kept (see tool_history); a client kit named kit-<client> can be updated by anyone on the team, any other name only by its maker. Refused if the text looks like it holds a key. On the shared team link, pass who (first name) or nothing is saved.",
    args: {
      name: "short lowercase name, e.g. kit-<client> (required)",
      what: "one line saying what it is (required)",
      use: "when and how to use it (required)",
      client: "the client it is for (optional)",
      bundle: "the tool's text, up to 20,000 characters (required)",
    },
    run: (deps, args) => toolSave(deps.tools(), args),
  },
  tool_history: {
    does: "List the saved versions of a shared tool or client kit: version number, when, who, size, newest (live) first. Every save is kept. Read only.",
    args: { name: "the tool's name from tool_list (required)", limit: "how many versions to show, up to 100 (optional, default 20)" },
    run: (deps, args) => toolHistory(deps.tools(), args),
  },
  tool_undo: {
    does: "Bring an old version of a shared tool or client kit back (a kit-<client> by anyone, any other tool only its maker): it is saved again as the newest version and nothing is deleted. On the shared team link, pass who (first name) or nothing is changed.",
    args: { name: "the tool's name (required)", to_version: "the version number to bring back, from tool_history (required)" },
    run: (deps, args) => toolUndo(deps.tools(), args),
  },
  tool_list: {
    does: "List the shared tools and client kits: name, what it is, when to use it, client, who made it, status, when. Read only.",
    args: { client: "only tools for this client (optional)", offset: "start from this number when the list says there are more (optional)" },
    run: (deps, args) => toolList(deps.tools(), args),
  },
  tool_get: {
    does: "Get one shared tool's full text (the latest version). Read only.",
    args: { name: "the tool's name from tool_list (required)" },
    run: (deps, args) => toolGet(deps.tools(), args),
  },
  trial_reels: {
    does: "Trial reels: one finished video becomes versions with different text hooks, all posted as Instagram trial reels. step \"guide\" gives the steps (start there); \"log\" saves the versions, one row each; \"list\" shows them; \"update\" sets a version's status or its 24 hour numbers. Never posts anything.",
    args: {
      step: "guide, log, list or update (default guide)",
      rows: "log: the versions from trial_reels.py rows",
      client: "list: the client (leave out for every client's unfinished versions)",
      batch: "list: the batch (optional)",
      video: "list: the video number (optional)",
      id: "update: the version's id from list",
      status: "update: waiting, approved, change asked, dropped, on trial, winner, lost or no clear winner",
      views: "update: 24 hour numbers, also watch_time_s, shares, saves, follows (optional)",
    },
    run: (deps, args) => trialReels(deps.trials(), args),
  },
  request_trials: {
    does: "Ask for trial reels of a video: the request goes into a queue and NOTHING is made yet; a later step makes the trial versions and sends the link. Answers with the request id.",
    args: {
      client: "the client's name as SyncView shows it (required)",
      video_link: "link to the finished video, starting with http or https (required)",
      note: "anything the maker should know (optional, up to 500 characters)",
      versions: "how many trial versions, 2 to 6 (optional, default 3)",
    },
    run: (deps, args) => requestTrials(deps.trialRequests(), args),
  },
  trial_requests: {
    does: "List recent trial reel requests (newest first, up to 20) or show one by its id: status, client, video, who asked, result link or error. Read only.",
    args: {
      id: "one request's id from request_trials (optional)",
      status: "only this status: queued, working, done, failed or cancelled (optional)",
    },
    run: (deps, args) => trialRequests(deps.trialRequests(), args),
  },
  trial_runner: {
    does: "For the trial reel runner only: step \"guide\" gives the steps; \"claim\" takes the oldest queued request and marks it working; \"finish\" marks it done with the Frame.io folder link and gives the message to send; \"fail\" marks it failed with a reason. Makes and sends nothing itself.",
    args: {
      step: "guide, claim, finish or fail (default guide)",
      id: "finish or fail: the request id from claim",
      result_link: "finish: the short Frame.io folder link (https://f.io/...)",
      error: "fail: a plain reason",
    },
    run: (deps, args) => trialRunner(deps.trialRequests(), args),
  },
  sound_bank: {
    does: "Search the team's Sound Bank (Google Sheet): finished film-score music, layers, risers and hits (Film Score), trending songs (Viral Songs) and sound effects (SFX), by feel, type, who it suits, energy, length. Use it BEFORE making AI music: it is free and usually better. Read only.",
    args: {
      tab: "film_score (default), viral_songs or sfx",
      feel: "e.g. Techy, Soft, Hopeful (any column name works as a filter: type, best_for, energy, vibe, pack...)",
      type: "e.g. Story loop, Full track, Riser, Hit",
      best_for: "the kind of video, e.g. Coaching & mindset",
      find: "any word to look for in any column (optional)",
      limit: "how many rows, up to 100 (optional, default 40)",
      offset: "start from this row of the result, to see more (optional)",
    },
    run: (deps, args) => soundBank(deps.sounds(), args),
  },
  frame_comment: {
    does: "Post a comment on a Frame.io video, at a time in the video if you give one, labelled [ALFRED] so nobody takes it for a person. Frame.io only: no SyncView card or status changes. Open to everyone on the team (on the shared team link, give who: your first name; without a name it is refused). Posts for real, so call it once per comment.",
    args: {
      video: "the Frame.io link to the video, e.g. a card's latest_edit (required)",
      text: "the comment, up to 2000 characters (required)",
      time: "where in the video: seconds (75.5) or minutes and seconds (1:15) (optional; leave out for a general comment)",
      label: "the name shown in front of the comment (optional, default ALFRED)",
    },
    run: (deps, args) => frameComment(deps.frameWrite(), args),
  },
  frame_upload_test: {
    does: "Frame.io write test, test client only: finds the test client's folder (CLIENTS > 2026 > the newest month folder holding it), makes a \"Connector test\" subfolder there (reused if it exists), puts one tiny text file in it and returns the folder link, or the exact reason it failed. Never deletes or renames anything. Open to everyone on the team (on the shared team link, give who: your first name; without a name it is refused).",
    args: { client: "the test client's name (required; any other client is refused)" },
    run: (deps, args) => frameUploadTest(deps.frameWrite(), args),
  },
  frame_plan: {
    does: "Frame.io upload plan, read only: finds the client's folder (CLIENTS > the year > the newest month folder holding it, or the month you name), says what is in it and which files in your list have the same name as an old file (stack candidates). Open to everyone on the team (on the shared team link, give who: your first name; without a name it is refused).",
    args: { client: "the client's name (required, unless folder_id or old_file_id is given)", folder_id: "any folder in the CLIENTS project, subfolders included: read that folder instead of searching by client (optional)", old_file_id: "an old file or version stack: reports the folder it is in and that a new file uploaded there stacks on it (optional)", month: "a month number or name, e.g. 11 or November (optional; default newest month that has the client; name the month for a new batch)", files: "[{name, size}] to check against old files (optional)", trial_of: "trial versions only: the source video's label, e.g. Video 1. Puts them in the client folder > Trials > that label (made if missing), next to the batch videos (optional)" },
    run: (deps, args) => framePlan(deps.frameWrite(), args),
  },
  frame_upload: {
    does: "Upload finished videos to a client's Frame.io folder (or, with trial_of, a video's trial versions into Trials > Video N inside it). Without go it shows the plan card (exact folder, exact files, the stack question) and changes nothing. With go: true (only after the person said go) it makes the client folder if missing (in this month's folder, or the month you name, made too when missing) and one Frame.io file per video, and returns one-time upload addresses: the PC helper sends the bytes, the cloud never gets them. Never deletes, renames or overwrites. Open to everyone on the team (on the shared team link, give who: your first name; without a name it is refused).",
    args: { client: "the client's name (required, unless folder_id or old_file_id is given)", folder_id: "upload into this exact folder: any folder in the CLIENTS project, subfolders included (optional; folder_id from frame_plan)", old_file_id: "upload ONE new file into the folder of this old file (or version stack) and stack it on top of it (optional; stack is then yes)", files: "[{name, size in bytes, type (optional)}] (required)", stack: "ask (default), yes (new file on top of the old same-name one) or no (separate files)", month: "the batch's month, number or name: give it for a new batch, or an older month's folder of this client is used (optional)", go: "true only after the person said go (optional)", look: "sent by the video studio, not typed: {settings, video, card, who, count} or a list of them, the look lines this video did differently (optional)", trial_of: "trial versions only: the source video's label, e.g. Video 1. Puts them in the client folder > Trials > that label (made if missing), next to the batch videos (optional)" },
    run: async (deps, args) => {
      const out = await frameUpload(deps.frameWrite(), args);
      if (!(args?.go === true && args.look && String(out).startsWith("Frame.io is ready"))) return out;
      // Never lets the look get in the way of an upload that worked.
      const note = await noteLooks(deps.looks(), String(args.client || ""), args.look, deps.looks().by).catch(() => "Look not noted this time. The upload is not affected.");
      return note ? `${out}\n${note}` : out;
    },
  },
  look_learned: {
    does: "What the client's video look learned by itself from approved videos, and undo. A line becomes the usual look when the newest two approved videos share it; this lists those changes with their videos, and undo: an id puts the old value back.",
    args: { client: "the client's name (required)", undo: "the id of a change to undo (optional)" },
    run: (deps, args) => lookLearned(deps.looks(), args, deps.looks().by),
  },
  frame_version: {
    does: "Stack a new Frame.io file on top of an old one as a version stack (old kept underneath), once per old file. If the old one is already a version stack (or a file inside one), the new file is added to that stack as the newest version instead; if Frame.io refuses, it says so and nothing is changed. If the new file sits in another folder than the old one (anywhere in the CLIENTS project), it is first moved into the old file's folder, then stacked; nothing is deleted or renamed. Frame.io allows 10 a minute: when paused it says so, call again. Open to everyone on the team (on the shared team link, give who: your first name; without a name it is refused).",
    args: { old_file_id: "the old file's Frame.io id, or the id of the version stack it is in (stack_id from frame_plan) (required)", new_file_id: "the new file's id, file_id from frame_upload (required)" },
    run: (deps, args) => frameVersion(deps.frameWrite(), args),
  },
  frame_finish: {
    does: "After uploading: checks every file in the client's folder is processed, then reuses (or, with share: true, makes) one share on the folder and returns Frame.io's SHORT link (f.io/...). With file_id instead of folder_id: the same for ONE file, a link that shows nothing else. Does not write to SyncView. Open to everyone on the team (on the shared team link, give who: your first name; without a name it is refused).",
    args: { client: "the client's name (required)", folder_id: "the client folder's id from frame_plan or frame_upload (required unless file_id)", file_id: "one file's id from frame_upload, for a link to that file only (optional)", share: "true to make a share when there is none (optional)", trial_of: "for a trial folder: its label, e.g. Video 1, and folder_id is that Trials subfolder (optional)" },
    run: (deps, args) => frameFinish(deps.frameWrite(), args),
  },
  make_music: {
    does: "Make a music track with ElevenLabs Music. Only when the person says yes: the Sound Bank (sound_bank action, free and usually better) comes first, then Music Bank. First call shows the card and changes nothing; call again with go: true after they say go. Tracks run 3 seconds to 5 minutes; a daily and monthly money guard for the whole team stops anyone using up a batch of credits. Returns a job_id: wait_for_job gives the MP3 link.",
    args: {
      prompt: "what the music should feel like: style, mood, instruments (required)",
      seconds: "length in seconds, 3 to 300 (optional, default 30)",
      instrumental: "false to allow vocals (optional, default true: no singing)",
      go: "true only after the person said go (optional)",
    },
    run: (deps, args) => makeMusic(deps.music(), args),
  },
  watch_video: {
    does: "Google's Gemini Flash-Lite watches and hears a video and answers about it: feedback on an edit, what is said and shown, timings. Costs about 2 cents per 10 minutes of video, logged and inside a monthly Gemini cap. Use it to check your own edits too.",
    args: {
      video: "link to the video: get_upload_link's public_url, a Drive or Dropbox link shared as anyone with the link, a Frame.io link to one video (f.io/... works), or a YouTube link (required)",
      question: "what to look for or ask (optional; default is full edit feedback with times)",
      detail: "\"high\" to read small on-screen text better, at about 3 times the price (optional)",
      client: "the client it is for (optional, for the log)",
    },
    run: (deps, args) => watchVideo(deps.watch(), args),
  },
  vidiq: {
    does: "The team's shared vidIQ for YouTube research: topic and title ideas, keyword and competition numbers, channel and video stats. Read only, one shared key, nobody signs in. Use it on your own whenever it helps (picking a topic, title or hook, checking what works in a niche), then say what you used. Costs vidIQ credits (about 5 per research call, free for lookups) inside a monthly team cap. Call it with no tool to list vidIQ's tools and what they need.",
    args: {
      tool: "the vidIQ tool name (optional; leave empty to list the tools)",
      arguments: "the tool's inputs as a JSON object (optional)",
      client: "the client it is for (optional, for the log)",
    },
    run: (deps, args) => vidiq(deps.vidiq(), args),
  },
  checkin_install: {
    does: "Record that an account manager has the team's daily check-ins, then tells you how to create the two routines (8:30 am and 4:30 pm US Eastern, Monday to Friday). Call it only after the person said yes. Pass the person's first name as who (or name).",
    args: { name: "the person's first name (optional when who is passed)" },
    run: (deps, args) => checkinInstall(deps.checkins(args)),
  },
  checkin: {
    does: "A check-in routine reports in: records the time of this person's latest check-in. Run by the two daily routines, never by hand.",
    args: { name: "the person's first name (optional when who is passed)" },
    run: (deps, args) => checkinRun(deps.checkins(args)),
  },
  checkin_decline: {
    does: "Record that this person said they are not an account manager and do not need the check-ins, so they are not asked again.",
    args: { name: "the person's first name (optional when who is passed)" },
    run: (deps, args) => checkinDecline(deps.checkins(args)),
  },
  checkin_report: {
    does: "How many account managers have the daily check-ins and who has been quiet for 2 or more workdays (first names only). Read only. For the daily report.",
    args: {},
    run: (deps, _args) => checkinReport(deps.checkins({})),
  },
};

// Client Vault (edge function client-vault, built by the AI editor lane): one vault per client in Supabase storage.
// Each action forwards with the caller's own pass; the vault checks it.
const VAULT_ARGS = {
  client: "the client's name or slug as SyncView shows it",
  area: "context, footage, brain, kits or smm",
  name: "file name",
  text: "the text to save (up to 1 MB)",
  path: "a file's path as list or everything shows it",
  shoot: "the shoot folder name (footage)",
  videos: "video numbers or card ids, e.g. [\"13\", \"Video 14\"]",
};
const vaultAction = (does, keys) => ({
  does,
  args: Object.fromEntries(keys.map((k) => [k, VAULT_ARGS[k]])),
  run: (deps, args, name) => vault(deps.vault(), name, args),
});
Object.assign(STUDIO_ACTIONS, {
  vault_everything: vaultAction("Client Vault: one client's whole vault in one answer: every file by area with sizes, footage folders with their linked videos and delete date. Read only.", ["client"]),
  vault_list: vaultAction("Client Vault: the files in one area of a client's vault. Read only.", ["client", "area"]),
  vault_save: vaultAction("Client Vault: save a text file (up to 1 MB) into the client's context area or your own smm space.", ["area", "client", "name", "text"]),
  vault_read: vaultAction("Client Vault: read a text file from the vault, by its path, or by client and name (context files unless area is given). Read only.", ["path", "client", "name", "area"]),
  vault_upload_link: vaultAction("Client Vault: a 2 hour link to upload any file (up to 5 GB) to context, footage/<shoot> or your smm space. Ask the person which video numbers the footage is for, then vault_link_videos.", ["area", "client", "name", "shoot"]),
  vault_download_link: vaultAction("Client Vault: a 1 hour link to download one file.", ["path"]),
  vault_link_videos: vaultAction("Client Vault: say which videos a shoot's footage is for (numbers like \"13\" or \"Video 14\", or card ids). A name that fits several cards links nothing and lists their ids to pick from. Footage is deleted 30 days after the video posts.", ["client", "shoot", "videos"]),
  vault_unlink_videos: {
    does: "Client Vault: take cards off a shoot's footage folder when they were linked by mistake. Card ids only (vault_everything lists them). Logged, and undone with restore: true.",
    args: { client: VAULT_ARGS.client, shoot: VAULT_ARGS.shoot, videos: "card ids to unlink", restore: "true puts those cards back (the undo)" },
    run: (deps, args) => vaultUnlink(deps.vault(), args),
  },
  vault_delete: vaultAction("Client Vault: delete a file (context, footage, or your own smm space only; brain and kits are read-only copies).", ["path"]),
  vault_usage: vaultAction("Client Vault: how much storage the vault uses. Read only.", []),
  storage_report: {
    does: "How storage is (\"how is storage?\"): total and growth this week, size by client, by who saved it and by file type, footage that will be deleted in 7 days, footage with no delete date, and who used the Vault. Read only.",
    args: {},
    run: (deps) => storageReport(deps.storage()),
  },
});

// studio_action actions that work on one client: index.ts puts the client card in front of their answer.
export const CARD_ACTIONS = ["review_notes", "calendar_read", "calendar_caption"];

export const ACTION_NAMES = Object.keys(STUDIO_ACTIONS);

// "Review notes", "review-notes" -> "review_notes".
export function actionName(raw) {
  return String(raw == null ? "" : raw).trim().toLowerCase().replace(/[\s-]+/g, "_");
}

// args may arrive as an object or, from some chat apps, as JSON text.
export function actionArgs(raw) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
  if (typeof raw === "string" && raw.trim().startsWith("{")) {
    try { const v = JSON.parse(raw); if (v && typeof v === "object" && !Array.isArray(v)) return v; } catch { /* below */ }
  }
  return {};
}

// Everything about one action: what it does and each argument.
export function actionHelp(n) {
  const a = STUDIO_ACTIONS[n];
  const args = Object.entries(a.args);
  return `${n}: ${a.does}\n  args: ${args.length ? args.map(([k, v]) => `${k} (${v})`).join("; ") : "none"}`;
}

export function actionList() {
  return ACTION_NAMES.map((n) => `- ${actionHelp(n)}`).join("\n");
}

// Claude is shown only about the first 16,384 characters of a tool's description. The full list is over 34,000, so every
// Frame.io, vault, trial and tool action sat past the cut and was called blind (21 Dec 2026). The description now
// has one short line per action, with its argument names (* = required); the "help" action gives the rest.
export const DESCRIPTION_MAX = 14000;
const LINE_MAX = 130;
export function shortLine(n) {
  const a = STUDIO_ACTIONS[n];
  const whole = a.does.split(/(?<=[^.]{12}\.)\s/)[0].replace(/\.$/, "");
  const head = whole.split(/:\s/)[0];
  const first = head.length >= 30 ? head : whole; // "Client Vault: ..." alone would say nothing
  const does = first.length > LINE_MAX ? first.slice(0, LINE_MAX).replace(/[\s,(]+\S*$/, "") + "..." : first;
  const args = Object.entries(a.args).map(([k, v]) => k + (/\(required/.test(v) || /\(.*required\b/.test(v) && !/optional/.test(v) ? "*" : ""));
  return `- ${n}(${args.join(", ")}): ${does}`;
}

export const TOOL_DESCRIPTION = "One tool for the Synchro video studio, SyncView cards, calendars, Frame.io and the client Vault: pass action (which feature) and args (its arguments). New studio features are added here as actions, so no tool list refresh is needed. "
  + "Before the first use of an action in a chat, call action \"help\" with args { about: \"<action>\" } to read exactly what it does, its rules and its arguments. "
  + "Everyday SyncView work: find cards with work_items, change them with card_edit (assign, status, due date, name, brief, labels, links; preview first, undo after), read and change the Calendar with the calendar_ actions, see or undo earlier changes with change_history, read notes and tweaks with review_notes, upload finished videos with frame_plan then frame_upload.\n"
  + "Actions (argument names in brackets, * = required):\n" + ACTION_NAMES.map(shortLine).join("\n") + "\nAn unknown action answers with the full list.";

// A refusal for a missing argument also says what the action takes, so the next call is right.
const withArgsHelp = (name, out) => (typeof out === "string" && /^Give /.test(out) ? `${out}\n\nHow to call it:\n${actionHelp(name)}` : out);

export async function studioAction(deps, rawAction, rawArgs) {
  const name = actionName(rawAction);
  const args = actionArgs(rawArgs);
  if (!name) return `Give an action. Studio actions:\n${actionList()}`;
  if (name === "help") {
    const asked = [args.about, args.action].flat().map(actionName).filter((n) => Object.prototype.hasOwnProperty.call(STUDIO_ACTIONS, n));
    return asked.length ? asked.map(actionHelp).join("\n\n") : `Studio actions:\n${actionList()}`;
  }
  const action = Object.prototype.hasOwnProperty.call(STUDIO_ACTIONS, name) ? STUDIO_ACTIONS[name] : null;
  if (!action) return `Unknown studio action "${String(rawAction).trim().slice(0, 60)}". Studio actions:\n${actionList()}`;
  return withArgsHelp(name, await action.run(deps, args, name));
}

// save_gaps: the gate and the read come from index.ts (deps.gaps: allowed(), rows(sinceIso)); the sorting is savegaps.mjs.
export async function saveGapsRun(deps, args) {
  if (!(await deps.allowed())) return { ok: false, error: "Not allowed: this list is only for Sidney and Kasper's own links. Nothing was read." };
  const a = args && typeof args === "object" ? args : {};
  const hours = Math.min(Math.max(Math.floor(Number(a.hours)) || 24, 1), 72);
  const since = new Date(Date.now() - hours * 3600 * 1000).toISOString();
  const skip = String(a.skip || "").split(",").map((x) => x.trim()).filter(Boolean);
  const rows = await deps.rows(since);
  return { ok: true, hours, ...saveGaps(rows, skip) };
}

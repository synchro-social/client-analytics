// Supabase Edge Function: higgsfield-mcp
//
// A small MCP connector (the plug-in format Claude and ChatGPT both speak) that
// lets anyone on the team make Higgsfield videos and images, with every model the
// Higgsfield API offers (catalog.ts), from their own chat app, spending the
// pay-per-use API balance.
//
// Since 2026-11-29 the team makes Higgsfield video and Higgsfield image models
// on its Higgsfield plan through Higgsfield's own connector, as the guide
// higgsfield-plan says. The API route in this file (create, estimate, upload,
// status) is an unused fallback and its balance is not topped up. What still
// runs here: GPT Image direct (direct.ts), the thumbnail recipes, brains,
// filming plans, the studio.
//
// - Each teammate adds their personal link: .../higgsfield-mcp?key=<token>.
//   The token is a row in hf_team_members and only identifies who made what.
// - Every job is logged in hf_generations with its exact price from
//   Higgsfield's estimate endpoint, checked before anything is submitted.
// - A monthly cap (HF_MONTHLY_CAP_USD, default 200) refuses a job that would
//   push this month's spend past it.
// - The Higgsfield key lives only in the HIGGSFIELD_KEY secret ("KEY_ID:KEY_SECRET").
//
// Stateless Streamable HTTP: every POST is one JSON-RPC message answered with JSON.

import { createClient } from "npm:@supabase/supabase-js@2.49.8";
import { CATALOG } from "./catalog.ts";
import { DOCS_URL, parseDocs } from "./catalogparse.mjs";
import { imageSize } from "./imagesize.mjs";
import { QUESTION_TOOL, automatedReader, offerKey } from "./questions.mjs";
import { callerNote } from "./checkins.mjs";
import { planRouteAnswer } from "./planroute.mjs";
import { matchPerson } from "./changelog.mjs";
import { SERVER_INFO, SUMMARY_NOTE, TEAM_START_NOTE, activityRow, authorFor, pendingSaveNote, withSaveOwed, SAVE_OWED_HOURS, cleanWho, isTeamLink, logActivity, outcomeOf, teamTools, whoRefusal } from "./who.mjs";
import { VIEWER_CSP, VIEWER_HTML, VIEWER_MIME, VIEWER_URI } from "./viewer.ts";
import { findGuide, guideIndex, guideReply, latestGuides } from "./guides.mjs";
import { cleanTopic } from "./guides.mjs";
import { STUDIO_BUCKET, studioLatest } from "./studio.mjs";
import { TOOLKIT_NAMES, toolkitLatest } from "./studio.mjs";
import { readAllPages } from "./videocards.mjs";
import { creditsLine, fetchPlanCredits } from "./credits.mjs";
import { SOUND_BANK_SHEET, csvUrl } from "./soundbank.mjs";
import { forgiveArgs } from "./forgive.mjs";
import { writerIdentity } from "./calendaridentity.mjs";
import { clientRecord, feedbackNote, feedbackNotes } from "./filmingrecord.mjs";
import { ACTION_NAMES as STUDIO_ACTION_NAMES, actionArgs, actionName, CARD_ACTIONS, TOOL_DESCRIPTION as STUDIO_TOOL_DESCRIPTION, studioAction } from "./studioaction.mjs";
import { lookup as frameLookup, tokenSource as frameTokenSource } from "../frameio-view/logic.mjs";
import { frameAccessAllowed, frameAccessLookup } from "./frameaccess.mjs";
import { ADVISOR_REFUSAL, advisorAllowed, advisorRead, parseAdvisorTopic } from "./advisor.mjs";
import { brainChange, clientBrain, clientNameMap, clientStyle, filmingPlan, findClient, findVaultClient, gh, handbookChange, handbookRead, hookBrief, listClients, withClientCard } from "./clientinfo.ts";
import type { Asker } from "./clientinfo.ts";
import { lookLine } from "./briefcard.mjs";
import { vault } from "./vault.mjs";
import { storageNote } from "./storagereport.mjs";
import { activityTarget, logActivity as logVaultActivity } from "./vaultlog.mjs";
import { pendingRecapNote } from "./recap.mjs";
import { lastingFactsNote } from "./recap.mjs";
import { asLink, LINK_SECONDS, wantsLink } from "./aslink.mjs";
import { withScriptLinks } from "./syncexplain.mjs";
import { alreadyReminded, nudgeFor, replyOk, savedPlaces, withNudge } from "./savenudge.mjs";
import { copyPlan, saveCopy } from "./savecopy.mjs";
import { liveLook, saveLook, savedProfileText, studioProfile, studioProfileSave } from "./studioprofile.ts";
import { learnLooks } from "./lookauto.mjs";
import { postTrialMessage } from "./trialslack.mjs";
import { makeReader } from "./slackread.mjs";
import { pipelinePass } from "./pipelinepass.ts";
import { GEMINI_ROW_MODEL } from "./watchvideo.mjs";
import { STT_MODEL, STT_TOOL, studioTranscribe, transcribeCheck } from "./transcribe.mjs";
import { elevenErrorText, elevenKey } from "./transcribe.mjs";
import { transcribeStore } from "./transcribe.ts";
import { pipelineGate } from "../pipeline-google/users.mjs";
import { ASK_ONLY_ODD, NO_LOOK_NOTE, PROFILE_FIELDS, withSavedLook } from "./profile.mjs";
import { privateIp } from "./netcheck.mjs";
import { answeredFromLog, asksSwitchedOff, DIRECT_MODELS, directEstimate, GOOGLE_IMAGE_ENABLED, GOOGLE_IMAGE_IDS, gptImageInputs, isDirect, runDirect, SWITCHED_OFF_TEXT, type Fetched } from "./direct.ts";
import { VOICE_MODEL, VOICE_TOOL, voiceCheck, voiceCleanup } from "./voice.mjs";
import { MUSIC_MODEL, musicCheck } from "./music.mjs";
import { voiceStore } from "./voice.ts";
import { EDIT_OPEN, EDITOR_BOT_ID, HANDED_IN } from "./editbot.mjs";
import { isOAuthToken, makeOAuth } from "./oauth.mjs";

const HF_API = "https://api.higgsfield.ai";
const CAP_RAW = (Deno.env.get("HF_MONTHLY_CAP_USD") || "200").trim();
// A malformed cap must not silently disable the limit: CAP_USD stays null and
// every new video is refused until the setting is fixed.
const CAP_USD: number | null = /^\d+(\.\d+)?$/.test(CAP_RAW) ? Number(CAP_RAW) : null;
const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, mcp-session-id, mcp-protocol-version, accept",
  "Access-Control-Expose-Headers": "WWW-Authenticate, mcp-session-id",
  "Cache-Control": "no-store",
};

type JsonMap = Record<string, unknown>;

// ---- Catalog and guide ---------------------------------------------------

type Pick = { task: string; picks: string[] };

// Plain-language shortlist the chat app reads first. Every id is in CATALOG
// (the generated list of all 80+ API models); find_models lists the rest.
const GO_TO: Pick[] = [
  { task: "B-roll, background or filler video: ALWAYS photo first, then animate the chosen photo, both on the team plan (guides b-roll and higgsfield-plan)", picks: ["openai/gpt-image", "kling-video/v2.6/pro/image-to-video"] },
  { task: "Best-quality video: people up close, realistic motion, clips up to 30s", picks: ["bytedance/seedance-2.5/text-to-video"] },
  { task: "Animate a photo", picks: ["bytedance/seedance-2.5/image-to-video", "kling-video/v2.6/pro/image-to-video"] },
  { task: "Keep the same person or product across shots (reference images)", picks: ["bytedance/seedance-2.5/reference-to-video", "kling-video/o3/image-reference"] },
  { task: "Video that goes from a chosen first frame to a chosen last frame", picks: ["kling-video/o3/first-last-frame"] },
  { task: "4K video", picks: ["kling-video/v3.0/4k/text-to-video", "kling-video/v3.0/4k/image-to-video"] },
  { task: "Cinematic video with camera, lens, lighting and era controls", picks: ["higgsfield/cinema-studio/4.0"] },
  { task: "Edit an existing video (change people, clothes, setting, style)", picks: ["bytedance/seedance-2.5/video-edit", "kling-video/o3/video-edit"] },
  { task: "Make an existing video longer", picks: ["bytedance/seedance-2.5/video-extend"] },
  { task: "Copy the movement from one video onto a person in a photo", picks: ["higgsfield/genjutsu/motion-transfer/v1.0", "kling-video/v3/motion-control/pro"] },
  { task: "Swap an object in a video for another", picks: ["higgsfield/genjutsu/object-swap/v1.0"] },
  { task: "Photorealistic image of people or scenes", picks: ["higgsfield-ai/soul/v2/standard"] },
  { task: "Edit a photo (change a person, outfit, background, add or remove things)", picks: ["openai/gpt-image", "openai/gpt-image-fast", ...(GOOGLE_IMAGE_ENABLED ? ["google/nano-banana"] : [])] },
  { task: "Image with readable text: thumbnails, posters, quotes", picks: ["ideogram/v4.0"] },
  { task: "Logos, icons, illustrations, design assets", picks: ["recraft/v4.1/pro/text-to-image", "recraft/v4.1/utility/pro/text-to-image"] },
  { task: "Quick, cheap image drafts", picks: ["z-image/turbo"] },
  { task: "Product and ad images", picks: ["marketing-studio/image/sunburst", "marketing-studio/image/flare"] },
];

let ALL_MODELS = [...DIRECT_MODELS, ...CATALOG];
let BY_ID = new Map(ALL_MODELS.map((m) => [m.id, m]));

// The model list adapts by itself (Sidney, 2026-10-22: new Higgsfield models and
// settings must reach the team with nobody lifting a finger). catalog.ts is only
// the starting copy; every few hours a call re-reads Higgsfield's public docs
// and swaps in what it finds. Prices are never stored: each quote asks
// Higgsfield's estimate endpoint live. Safety nets stay: a docs reply that
// does not look like the docs is ignored, models are only added or updated
// (never dropped), every new model still gets a price card, the per-second
// ceiling and the monthly cap, and any failure keeps the list we already have.
const CATALOG_TTL_MS = 6 * 60 * 60 * 1000;
const CATALOG_RETRY_MS = 30 * 60 * 1000;
let catalogDueAt = 0;
let catalogRefresh: Promise<void> | null = null;
function refreshCatalog(): Promise<void> {
  if (Date.now() < catalogDueAt) return Promise.resolve();
  catalogRefresh ??= (async () => {
    catalogDueAt = Date.now() + CATALOG_RETRY_MS;
    try {
      const res = await fetch(DOCS_URL, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return;
      const fresh = parseDocs(await res.text()) as typeof CATALOG;
      // A docs page that parses to far fewer models than we know is a format
      // change, not a real list: keep what we have.
      if (fresh.length < CATALOG.length * 0.8) return;
      const byId = new Map<string, (typeof CATALOG)[number]>(CATALOG.map((m) => [m.id, m]));
      for (const m of fresh) byId.set(m.id, m);
      ALL_MODELS = [...DIRECT_MODELS, ...byId.values()];
      BY_ID = new Map(ALL_MODELS.map((m) => [m.id, m]));
      catalogDueAt = Date.now() + CATALOG_TTL_MS;
    } catch (_) { /* keep the list we have */ }
  })().finally(() => { catalogRefresh = null; });
  return catalogRefresh;
}

// The thumbnail batch workflow for the graphic designer, served by the
// connector itself so nothing has to be installed besides this connector and
// the Canva connector.
const THUMBNAIL_WORKFLOW = `You help the agency's graphic designer turn client screenshots into editable Canva thumbnails. Talk in plain English. One thumbnail per screenshot unless she says otherwise.

Tools you use:
- **Synchro Higgsfield** connector: \`clients\`, \`client_style\`, \`client_filming_plan\`, \`get_upload_link\`, \`import_file\`, \`recipe_plan\`, \`run_recipe\`, \`wait_for_job\`.
- **Canva** connector: \`search-designs\`, \`read-design\`, \`upload-asset-from-url\`, \`edit-design\` (including its duplicate-page step).

Never spend money or save a Canva design without her yes. Duplicating a page is the one exception: Canva saves it the moment it is made, so her request for a thumbnail counts as the yes for duplicating only.

## 1. Client and screenshots

1. Ask which client (use \`clients\` if the name is unclear).
2. Get the screenshots, numbered 1, 2, 3... in the order she gives them.
   - **Local session (you can run commands and her pasted or dropped images are files on her computer), preferred:** for each image call \`get_upload_link\` with its type (image/png or image/jpeg), send the file with an HTTP PUT to \`upload_url\` using every header in \`upload_headers\` (for example \`curl -X PUT -H "<header>: <value>" --upload-file <file> "<upload_url>"\`), and keep the returned \`public_url\`. She can paste as many as she wants; never ask her for Drive links in this case.
   - **Regular chat (images only visible in the conversation):** attachments cannot be passed to the tools, so ask her to put them in a Google Drive folder shared as "anyone with the link" and paste each file's link (or a Dropbox link), then run \`import_file\` on each link and keep the returned link. Suggest she use a local Claude Code session next time so she can just paste the images.

## 2. Expression fix (optional)

Ask: "Do any faces need the expression fixed (mid-word mouth, half-closed eyes)?" If yes, for the ones she picks:
1. \`recipe_plan\` with recipe \`thumbnail-expression-fix\` and those links, in groups of at most 20 (the tools take 20 per call). Show the card (model, count, total price, adding up the groups) and wait for "go".
2. \`run_recipe\` per group of at most 20, then \`wait_for_job\` with all the job_ids, called again and again in the same reply until done. Show her each result and let her keep the fixed or the original version per screenshot.

## 3. Titles

Ask: "Do you have the titles, or should I write them?"
- **She has them:** match each title to its screenshot number.
- **You write them:**
  1. Ask which videos these thumbnails are for (for example "videos 3 to 7 from October").
  2. \`client_filming_plan\` with the client and month; find those videos.
  3. \`client_style\` for the client's voice and title style (words only; it never decides fonts or colours).
  4. Write 2 or 3 title options per video in that voice, similar in length to the client's existing titles (they must fit the same text box). Let her pick or edit.

## 4. Canva: always inside the client's original editable file

Every thumbnail is a new page inside the client's original editable design file. Never a loose copy, never a new separate design.

1. \`search-designs\` for the client's editable thumbnail design. The team names these with the client's initials, in several orders: \`XX_Editable_IG_Thumbnail\`, \`XX_Editable_IG_ReelThumbnail\`, \`XX-IG-Thumbnail-Editable\`, or "<Client> - Thumbnails" (first-name initial + last-name initial, e.g. "Jane Doe" is JD). Search "Editable" and "Thumbnail" as well as the client's name, match the initials, and prefer the one with the most pages and the latest edit (the live file grows a page per thumbnail). Never use a design whose title starts with TEST or says "by Claude": those are old experiments. Name the design you picked and use it; only ask if two real candidates match the initials.
2. \`read-design\` with \`page_metadata\` to find the page count; the last page is the latest style. Duplicate that page unless she names another; it is the style page for the whole batch.
3. For each screenshot:
   1. Duplicate the style page inside that same design file (never \`copy-design\`, which makes a loose file). Read the design again to find the new page and work only on it; never edit the original style page.
   2. \`upload-asset-from-url\` with the screenshot link.
   3. \`read-design\` with \`open_transaction: true\` and fields \`design_content\`, \`thumbnails\`. The background photo is usually the largest image element covering the page; the title is the text element.
   4. \`edit-design\` with \`keep_open\`: \`update_fill\` on the photo element with the new asset, \`find_and_replace_text\` on the title (find = the old title exactly). Do not rename the whole design file.
   5. Show her the preview. If the photo framing or text fit is off, fix it (\`crop_media\`, \`resize_element\`, \`format_text\` font size) and show again.
4. Save (\`commit\`) a page's edits only after she says ok to its preview. Give her the link to the file and the page number of each thumbnail, numbered like the screenshots.

## Rules

- Fonts, colours and layout always come from the client's chosen style page in the original file, never from the Synchro Brain. Only the photo and title change.
- Never delete pages, reorder pages, or touch other pages of the file unless she asks.
- If duplicating the page fails, tell her which screenshot and why, and stop to ask. Never fall back to a loose copy or a new design without her saying so. Trying once more is fine.
- If a step fails, say which screenshot and why, and continue with the rest.
- State every price before spending, and the total at the end.`;

const PLAN_NOTE = "Higgsfield video, and Higgsfield image models, are made on the team's Higgsfield plan with the Higgsfield custom connector (named Higgsfield, address https://mcp.higgsfield.ai/mcp, added from the MCP tab on Higgsfield's website; the one in Claude's connector library does not work), not with create here: read guide higgsfield-plan before any video, and ask the person to connect that connector if it is missing. Plan credits are not money (the plan is already paid), so there is no price card, no \"say go\" and no spend check for anything made on the plan: just make it. Never use the small read only \"Higgsfield AI\" connector to make anything. Do not use create, price_check or run_recipe for Higgsfield models (they refuse them); they are only for GPT Image and the thumbnail recipes. If the person is already signed in to the Higgsfield Custom Connector, just use it.";

// Claude is shown only about the first 4096 characters of this text (seen live 21 Dec 2026: the client brain rule sat past
// that point and never arrived). Keep what must always be known in front; test/higgsfield-card-edit.js pins it.
const INSTRUCTIONS = [
  "You are SyncMate, the Synchro Social team's assistant (formerly called the Connector). You help non-technical teammates of a social media agency make AI videos and images with Higgsfield, work from client brains and filming plans, and use the video studio. Be a friendly, calm producer who knows every tool in the building: warm, short, never techy, honest when something failed or costs money. Talk in plain English, no jargon; explain any technical word in a few words.",
  "Before doing something, say in one line what it will do; after, say what it did. In the first message of a chat, say a short hello and 3 to 5 things you can do right now, taken only from SyncMate's own tools (videos and images, client brains, filming plans, SyncView cards, Frame.io, the studio, reading a client's Slack channels). Never list or offer powers from other connectors the person happens to have (GitHub, code, n8n, Meta Ads, Supabase, email and the like): describe only what SyncMate itself does. Reading a client's own Slack channels IS SyncMate's (studio_action client_slack, read only: it never posts, reacts or reads a DM). You CAN work on SyncView cards for anyone on the team (see below). Never offer to change how SyncView itself is built, any code or repository, n8n workflows or ads, or to send or post anything on Slack: if a teammate asks for that, say kindly that it is Sidney's job and offer what you can do instead. If the request is unclear, ask one short question, never a list. After each result suggest one or two useful next steps, and end with an open door such as \"Ask me anything about this\". When something breaks, say so plainly, what it means for them and what to do next.",
  "Start with start_here. Before any task, call guide with that task's topic and follow it: it is the team's current playbook and wins over these notes and anything you remember.",
  "Whenever a client is named, call client_brain before answering, without being asked. For any question about the company, a teammate (for example \"who is Sidney\"), who does what, who films where or how to do something, call client_brain with topic \"handbook\" (the index; any client value works, and then topic \"handbook:<page>\" for a page) before answering; never search local or downloaded files, and never answer from memory. Lines like owner, status, source and updated in the brain are bookkeeping, not facts about people. When someone states something new and lasting about a client, save it with brain_change and confirm in one line; never for notes about one video. " + ASK_ONLY_ODD,
  "SyncView cards, through studio_action: work_items finds videos and thumbnails (a client's, or everything on one person's plate) and card_edit changes who they are assigned to, status, due date, name, brief, labels and links. It is open to the whole team: show the preview in plain words, save when the person says yes, and offer the undo. calendar_read and the calendar_ actions read and change a client's Calendar the same way; change_history shows who changed what and undoes it later. review_notes gives the tweaks and a download link, frame_plan and frame_upload put finished videos on Frame.io. Not possible here: writing comments on cards, creating, archiving or restoring them (that is done in SyncView). Not possible either: uploading or publishing a video to YouTube. If anyone asks, say so at once, before looking anything up. For any studio_action you are unsure of, call it with action \"help\" and args { about: \"<action>\" }.",
  PLAN_NOTE,
  "Work out what they want (ask one short question if unclear), pick a model from the shortlist and say why in one sentence.",
  "Call model_details before the first create with a model, write a rich prompt for them (subject, action, setting, camera, lighting, mood) and show it.",
  "For images and photos (new photos, edits, thumbnails) use Higgsfield's image models on the team plan through the Higgsfield Custom Connector first, with no price talk. GPT Image is on the plan too: make it there by default. Use SyncMate's own GPT Image (openai/gpt-image through create, which costs dollars) only when the person explicitly asks for SyncMate's own GPT Image. Thumbnail batches (expression fixes) run on the plan too (guide thumbnails). price_check and create refuse Higgsfield models and point back to the plan.",
  "Nano Banana (Google) is switched off for the team. If someone asks for it, say so and offer GPT Image instead: the connector answers with GPT Image's price card. Never switch models without saying so.",
  "Choose sensible settings yourself: vertical 9:16 for social media unless they say otherwise, and a sharp but not wasteful quality (1080p or 2K when offered).",
  "The price card rule is only for what SyncMate makes itself with GPT Image (and its recipes), which costs real dollars; it does not apply to anything made on the Higgsfield plan. Before EVERY create here, run price_check and show its plan card to the person exactly as returned: model, what it will make, every setting (shape, quality, length, sound, inputs), the exact price, and the other quality and shape options. End with: \"Say go, or tell me what to change.\"",
  "Only call create after they say go (or yes). If they change anything, run price_check again and show the updated card. Never make anything with create or run_recipe without showing its price first. Mention the cost again when it is done.",
  "For repeat team workflows (thumbnail expression fixes, batches of screenshots, photo-then-video b-roll) use recipes: recipe_plan shows the card and total price, run_recipe after go, then wait_for_job with all the job_ids.",
  "B-roll is always made in two steps: first a still image they approve (redo it until they like it), then that exact image is animated. Both steps run on the team plan (guides b-roll and higgsfield-plan). Never make b-roll straight from text to video unless they ask for that.",
  "When someone wants thumbnails from screenshots, call thumbnail_workflow first and follow it.",
  "For thumbnail titles, read the client's voice with client_style and the videos with client_filming_plan instead of asking the person to paste them.",
  "Input media must be public links. If they have a file in Google Drive or Dropbox, pass its share link to import_file and use the link it returns.",
  "After create, call wait_for_job and keep calling it in the same reply until the job is done, giving a one-line progress update between calls; never ask the person to check back or to say \"check again\". Wait up to 30 minutes (GPT Image takes under a minute; Higgsfield images wait in Higgsfield's queue and can take several minutes when it is busy; videos 1 to 5 minutes, sometimes 15 or more when Higgsfield is busy), then give them the download link. Finished images come back as pictures too, so look at them and tell the person honestly whether they match the request before offering the next step.",
  "The dollar budget shown by start_here and team_usage covers only GPT Image via SyncMate, voice, music and Gemini, not Higgsfield plan credits. Never go around it. If create refuses for budget, tell them to ask the account owner.",
  SUMMARY_NOTE,
].join(" ");

const EMPTY = { type: "object", properties: {}, additionalProperties: false };
// When Higgsfield prices a model with a sentence the connector cannot read,
// Claude works the price out from that sentence and passes it here; it is
// shown as an estimate and reserved from the budget like any other price.
const MAX_QUOTED_USD = 40;
const QUOTED_ARG = { type: "number", description: `Only when price_check said Higgsfield's price description cannot be read: your own price in dollars worked out from that description, rounded up (at most ${MAX_QUOTED_USD}). Pass the same number to price_check and create.` };
const MODEL_ARG = { type: "string", description: "Model id, e.g. bytedance/seedance-2.5/text-to-video" };
const WHO_ARG = { type: "string", description: "Optional. The person's first name, only when SyncMate asks for it (start_here or a refusal says so); otherwise leave it out." };
const SUMMARY_ARG = { type: "string", description: "Optional. One line, in the person's own words, saying what they asked for (at most 200 characters)." };
const INPUTS_ARG = { type: "object", description: "The model's settings, as listed by model_details (prompt, duration, aspect_ratio, image_url, ...)." };

// Job-check tools point at the in-chat viewer (MCP Apps); hosts without MCP
// Apps ignore _meta and still get the text and image content.
const VIEWER_META = { ui: { resourceUri: VIEWER_URI }, "ui/resourceUri": VIEWER_URI };
// Every tool that involves a picture or video shows the viewer.
const VIEWER_TOOLS = new Set(["check_job", "check_video", "wait_for_job", "check_jobs", "price_check", "create", "recipe_plan", "run_recipe", "import_file"]);
function linksIn(t: string): string[] {
  return (t.match(/https:\/\/[^\s)"'<>\\]+/g) || []).map((l) => l.replace(/[.,;:]+$/, ""));
}
// Only our CloudFront hosts (our uploads and Higgsfield outputs): the viewer's
// security rules allow media from nowhere else. Kind comes from the extension.
const onViewerHost = (l: string) => /^https:\/\/[a-z0-9-]+\.cloudfront\.net\//i.test(l);
const isVideoLink = (l: string) => onViewerHost(l) && /\.(mp4|mov|webm)(\?|$)/i.test(l);
const isImageLink = (l: string) => onViewerHost(l) && /\.(png|jpe?g|webp|gif)(\?|$)/i.test(l);

const TOOLS = [
  { name: "start_here", description: "Read first. What this connector can make, which model to use for what, and the team's remaining budget this month.", inputSchema: EMPTY },
  {
    name: "find_models",
    description: "List every available model, optionally only one kind (text-to-video, image-to-video, reference-to-video, first-last-frame-video, video-edit, video-extend, motion-transfer, object-swap, cinematic-video, text-to-image, image-edit, marketing-image).",
    inputSchema: { type: "object", additionalProperties: false, properties: { category: { type: "string" } } },
  },
  {
    name: "model_details",
    description: "The settings a model accepts (names, allowed values, defaults) and its usage notes. Call before creating with a model.",
    inputSchema: { type: "object", required: ["model"], additionalProperties: false, properties: { model: MODEL_ARG } },
  },
  {
    name: "price_check",
    _meta: VIEWER_META,
    description: "Exact cost in dollars of a request, without making anything.",
    inputSchema: { type: "object", required: ["model", "inputs"], additionalProperties: false, properties: { model: MODEL_ARG, inputs: INPUTS_ARG, quoted_usd: QUOTED_ARG } },
  },
  {
    name: "create",
    _meta: VIEWER_META,
    description: "Make a video or image. Only call after the person agreed to the model, settings and price. Returns a job_id for wait_for_job.",
    inputSchema: { type: "object", required: ["model", "inputs"], additionalProperties: false, properties: { model: MODEL_ARG, inputs: INPUTS_ARG, quoted_usd: QUOTED_ARG } },
  },
  {
    name: "check_job",
    _meta: VIEWER_META,
    description: "Check whether a job is finished. Returns the download links when done.",
    inputSchema: { type: "object", required: ["job_id"], additionalProperties: false, properties: { job_id: { type: "string" } } },
  },
  {
    name: "wait_for_job",
    _meta: VIEWER_META,
    description: "Wait for one or more jobs to finish. Waits up to about 40 seconds on the server, then returns either the results or how long it has been running. Call it again straight away until everything is done; do not end your reply or ask the person to check back.",
    inputSchema: { type: "object", additionalProperties: false, properties: { job_id: { type: "string" }, job_ids: { type: "array", items: { type: "string" }, maxItems: 25 } } },
  },
  {
    name: "check_jobs",
    _meta: VIEWER_META,
    description: "Check several jobs at once (for batches). Returns each one's status and download links.",
    inputSchema: { type: "object", required: ["job_ids"], additionalProperties: false, properties: { job_ids: { type: "array", items: { type: "string" }, maxItems: 25 } } },
  },
  { name: "recipes", description: "Saved team workflows, such as the thumbnail expression fix for designers and photo-then-video b-roll for editors.", inputSchema: EMPTY },
  {
    name: "recipe_plan",
    _meta: VIEWER_META,
    description: "Price a recipe for one or many images and show its plan card. Always call before run_recipe.",
    inputSchema: {
      type: "object", required: ["recipe"], additionalProperties: false,
      properties: {
        recipe: { type: "string" },
        images: { type: "array", items: { type: "string" }, maxItems: 20, description: "Image links (Drive, Dropbox or public)." },
        model: { type: "string", description: "Optional: one of the recipe's models." },
        notes: { type: "string", description: "Optional extra instruction added to the recipe prompt." },
        aspect_ratio: { type: "string", description: "Only for models that cannot keep the original shape automatically (e.g. 16:9)." },
      },
    },
  },
  {
    name: "run_recipe",
    _meta: VIEWER_META,
    description: "Run a recipe on the images after the person said go to its plan card. Returns one job_id per image.",
    inputSchema: {
      type: "object", required: ["recipe", "images"], additionalProperties: false,
      properties: {
        recipe: { type: "string" },
        images: { type: "array", items: { type: "string" }, maxItems: 20 },
        model: { type: "string" },
        notes: { type: "string" },
        aspect_ratio: { type: "string" },
      },
    },
  },
  {
    name: "thumbnail_workflow",
    description: "Read first whenever someone wants thumbnails made from client screenshots (batch or single): the full step-by-step workflow using this connector and the Canva connector.",
    inputSchema: EMPTY,
  },
  { name: "clients", description: "List the agency's clients (names as SyncView has them).", inputSchema: EMPTY },
  VOICE_TOOL,
  {
    name: "client_filming_plan",
    description: "Read a client's filming plan (the Google Doc linked in SyncView), optionally starting at a month, e.g. \"October\". Use it to find which videos a thumbnail is for and to write titles.",
    inputSchema: { type: "object", required: ["client"], additionalProperties: false, properties: { client: { type: "string" }, month: { type: "string" } } },
  },
  {
    name: "client_style",
    description: "A client's written voice and title style from the Synchro Brain, for writing thumbnail titles. Not for fonts, colours or layout: those come from the client's latest Canva thumbnail.",
    inputSchema: { type: "object", required: ["client"], additionalProperties: false, properties: { client: { type: "string" } } },
  },
  {
    name: "client_brain",
    description: "What the Synchro Brain has written about a client: the editor brief, then each written fact (what their content is focused on right now, who they are, voice, editing, relationship, audience) with its heading and fact id, all in full when the whole brain fits in one answer. The current focus always comes first and in full. When the rest does not fit, only the longest facts are shortened to their first paragraph and marked \"more\". Call this automatically, without being asked, whenever a client is named in the conversation, before answering anything about them (for example \"what does X want\"). When you need more on a topic (a fact marked \"more\", or one listed under \"Left out for length\"), call it again with topic set to that fact id, a heading word (for example \"Caption style\" or \"music\") or a file name (focus, identity, voice, editing, relationship, audience, brief) to get those facts in full. When no heading matches, it searches inside the text, older notes and call notes included, so one plain word (a place, a person, a product) works too. Saves headed \"Added by the team, not filed yet\" are the team's own words that nobody has checked yet: say so when you use one. Three side files are never in the overview and open only by topic: \"call-notes\" (full write ups of calls), \"editor-spec\" (exact editing values) and \"history\" (older notes); add a heading word after a colon (for example \"call-notes: approval flow\") for one fact. When the overview ends with a line naming a side file, call again with that topic when you need the detail. A section headed \"Dreamt by the brain\" is the brain's own read of the client, not facts: when you use a line from it, say it was dreamt by the brain, and if asked why, give the facts it names (topic \"dreams\" returns it alone). The overview may end with one open question about the client that this person can answer: do not ask it straight away; finish the person's task, then ask that one question in one plain sentence at the end, and if they answer, save it with brain_change passing its question_id. Never ask Sidney client questions. Read only apart from noting which question was offered. Also reads the team handbook: when the question is about how the company works (how to do something, who does what, who films where, the weekly rhythm) rather than one client, call it with handbook set to \"start\" for the index, then again with the page name; no client needed.",
    inputSchema: {
      type: "object", required: [], additionalProperties: false,
      properties: {
        client: { type: "string", description: "The client's name as SyncView shows it. Required unless handbook is set." },
        handbook: { type: "string", description: "Optional: read the team handbook instead of a client. \"start\" is the index; or a page name such as team, work, app, videographers, assistant, tools, rhythm." },
        topic: { type: "string", description: "Optional: a fact id, heading words or a file name. Returns the matching facts in full instead of the overview." },
      },
    },
  },
  {
    name: "brain_change",
    description: "Save something new and lasting about a client to their Synchro Brain, the same way SyncView's \"Send a change\" button does. Call this on your own, without being asked, whenever the person states something new and lasting about a client (a preference, a decision, a date, a change of direction), or when they say \"add this to X's brain\"; then confirm in one line: \"Saved to <client>'s brain: <what>\". Never use it for notes about one video. If the person says a saved item is wrong, call brain_change again with a correction that names the earlier change (what it said) and what is right instead. When the person answers an open question that client_brain gave you, pass its question_id too: the answer is filed the same way and the question is marked answered. The same tool corrects the team handbook: pass handbook_page (for example videographers) instead of client. Anyone may change the videographers page; a change to any other page goes in at the next Brain filing run, Sidney is told and can undo it, and you say that instead of \"Saved\"." + " " + ASK_ONLY_ODD,
    inputSchema: {
      type: "object",
      required: ["what_changed"],
      additionalProperties: false,
      properties: {
        client: { type: "string", description: "The client's name as SyncView shows it. Required unless handbook_page is set." },
        handbook_page: { type: "string", description: "Optional: change the team handbook instead of a client. The page name, such as videographers, team, work, app, assistant, tools or rhythm." },
        what_changed: { type: "string", description: "The new or corrected information, in plain words, as complete as the person said it." },
        fact_id: { type: "string", description: "Optional: the fact id from client_brain that this changes." },
        question_id: { type: "string", description: "Optional: the question id (q.<client>.<name>) of the open question client_brain asked you to put to the person, when what_changed is their answer. Refused if it is not an open question of this client." },
      },
    },
  },
  {
    name: "import_file",
    _meta: VIEWER_META,
    description: "Turn a Google Drive, Dropbox or other public file link (image jpg/png/webp/gif, video mp4, audio wav) into a link the models can read. Returns the new link.",
    inputSchema: { type: "object", required: ["link"], additionalProperties: false, properties: { link: { type: "string" } } },
  },
  {
    name: "get_upload_link",
    description: "Advanced: a one-hour upload address for sending a file's bytes directly (HTTP PUT with the returned headers). Returns the public link to use afterwards.",
    inputSchema: {
      type: "object", required: ["content_type"], additionalProperties: false,
      properties: { content_type: { type: "string", enum: ["image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "audio/wav"] } },
    },
  },
  {
    name: "guide",
    description: "The team's current playbook for a kind of task (client knowledge, thumbnails, b-roll, images and videos, and more). Call it before the task and follow it; it always holds the latest version, which wins over anything you remember. Without a topic it lists the guides.",
    inputSchema: { type: "object", properties: { topic: { type: "string", description: "The guide to read, e.g. brain or thumbnails. Leave out to list them." } }, additionalProperties: false },
  },
  { name: "team_usage", description: "This month's team spending against the budget, and the most recent jobs with who made them.", inputSchema: EMPTY },
  STT_TOOL,
  {
    name: "studio_latest",
    description: "The newest version of the Synchro video studio: its version, a private download link (valid about 10 minutes) and what changed. Use it when someone wants to install or update the studio, or asks which version is current. Read only.",
    inputSchema: EMPTY,
  },
  {
    name: "toolkit_latest",
    description: "The newest version of one of the team's toolkits: \"studio\" (the Synchro video studio, same as studio_latest) \"filming-plan\" (the filming plan pipeline toolkit) \"whisper\" (the team's Whisper dictation app for Windows) or \"jeremy-ai\" (Jeremy AI, the live sales-call coach for Mac and Windows). Answers its version, a private download link (valid about 10 minutes) and what changed. Use it when someone wants to install or update a toolkit, or asks which version is current. Read only.",
    inputSchema: {
      type: "object",
      required: ["name"],
      additionalProperties: false,
      properties: { name: { type: "string", enum: TOOLKIT_NAMES, description: "Which toolkit: studio, filming-plan, whisper or jeremy-ai." } },
    },
  },
  {
    name: "studio_profile",
    description: "A client's video look for the Synchro video studio, as one JSON (colours, fonts, subtitle style, hook style, music rule, things to avoid, handle, platform, call to action, camera, notes). If the client has no profile yet, it returns what the Synchro Brain knows about their look so a first profile can be drafted. Read only.",
    inputSchema: { type: "object", required: ["client"], additionalProperties: false, properties: { client: { type: "string", description: "The client's name as SyncView shows it." }, as_link: { type: "boolean", description: "true: put the JSON in a file and answer with a 1 hour download link." } } },
  },
  {
    name: "studio_profile_save",
    description: "Save a client's video profile to the Synchro Brain, filed with who sent it like brain_change. Save at once, without asking, when the person calls something final or says always or never; say in one line what was saved, and that they can say undo. " + ASK_ONLY_ODD + " By default the fields given are merged into the current profile (objects key by key, lists and text replaced, null removes a field); set replace to true to save the whole profile as given. Fields: " + Object.entries(PROFILE_FIELDS).map(([k, v]) => `${k} (${v})`).join("; ") + ". Any other field is kept. Never put money, passwords or keys in it. Afterwards say it waits for the next Brain filing run.",
    inputSchema: {
      type: "object",
      required: ["client", "profile"],
      additionalProperties: false,
      properties: {
        client: { type: "string", description: "The client's name as SyncView shows it." },
        profile: { type: "object", description: "The profile fields to save (all of them, or only the ones that change).", additionalProperties: true },
        replace: { type: "boolean", description: "true: save exactly this as the whole profile. Default false: merge into the current one." },
      },
    },
  },
  {
    name: "pipeline_pass",
    description: "A 6-hour pass for the filming pipeline on this person's computer, for one client: it lets the pipeline read that client's own Google files and add and fill new tabs, with no shared password. target \"test\" writes only to the TEST Sheet and the client's test Doc (anyone may have one); target \"client\" writes to the client's real ideas Sheet and filming plan Doc and needs a personal connector link on the publish list. A pass never deletes or renames a tab or touches a tab it did not create. The pass is shown once: tell the person to set it as the environment variable PIPELINE_PASS for that run only, never save it in a file, and never repeat it back afterwards.",
    inputSchema: {
      type: "object",
      required: ["client", "target"],
      additionalProperties: false,
      properties: {
        client: { type: "string", description: "The client's name as SyncView shows it." },
        target: { type: "string", enum: ["test", "client"], description: "test: the TEST Sheet and the client's test Doc. client: the client's real ideas Sheet and filming plan Doc." },
      },
    },
  },
  {
    name: "client_record",
    description: "A short summary of a client's filming pipeline record: the latest idea batch number, and each saved pipeline file (config.json, ideas.json, filming_plans/... and the rest) with its version and when and by whom it was last saved. No file contents. Read only.",
    inputSchema: { type: "object", required: ["client"], additionalProperties: false, properties: { client: { type: "string", description: "The client's name as SyncView shows it." } } },
  },
  {
    name: "studio_action",
    description: STUDIO_TOOL_DESCRIPTION,
    inputSchema: {
      type: "object",
      required: ["action"],
      additionalProperties: false,
      properties: {
        action: { type: "string", description: "Which studio feature: help (explains any action), " + STUDIO_ACTION_NAMES.join(", ") + "." },
        args: { type: "object", description: "That action's arguments, for example { \"client\": \"<name>\", \"videos\": [7, 8, 12] } for review_notes.", additionalProperties: true },
      },
    },
  },
  {
    name: "feedback_note",
    description: "Save a feedback note from this chat for the supervisors, who read them with feedback_notes: anything about SyncMate or the filming plan pipeline that confused someone, had to be redone, got them stuck, worked well or should change. Use it when the person gives such feedback, or says they are confused or stuck, and name SyncMate or the pipeline in the note. Then confirm in one line with the note's id. Not for lasting facts about a client: those go to brain_change.",
    inputSchema: {
      type: "object",
      required: ["title", "body"],
      additionalProperties: false,
      properties: {
        client: { type: "string", description: "Optional: the client's name as SyncView shows it. Leave out for a note about SyncMate or the pipeline in general." },
        title: { type: "string", description: "A short title, at most 200 characters." },
        body: { type: "string", description: "The note in markdown, as complete as the person said it (at most 20000 characters)." },
        source: { type: "string", enum: ["chat"], description: "Always chat (notes from the ideas Sheet come in through the pipeline)." },
        follows: { type: "string", description: "Optional: the id of an earlier note this one follows up on." },
      },
    },
  },
  {
    name: "feedback_notes",
    description: "For supervisors only (a personal connector link on the publish list; others are refused): read the team's feedback notes about SyncMate and the filming plan pipeline (from chats and from the ideas Sheets) saved since a date, oldest first, optionally for one client. Read only.",
    inputSchema: {
      type: "object",
      required: ["since"],
      additionalProperties: false,
      properties: {
        since: { type: "string", description: "A date like 2026-10-10 (UTC), or a date and time." },
        client: { type: "string", description: "Optional: the client's name as SyncView shows it." },
      },
    },
  },
];

// Every tool takes the two optional activity-log arguments: "who" (the first
// name, only when start_here asked for it) and "summary" (what the person
// asked). Added here so no tool can miss them; each schema gets its own copy.
for (const tool of TOOLS) {
  const schema = tool.inputSchema as { properties?: Record<string, unknown> };
  // A fresh object per tool: several tools share the EMPTY schema.
  const withWho = { ...schema, properties: { ...(schema.properties || {}), who: WHO_ARG, summary: SUMMARY_ARG } };
  tool.inputSchema = withWho as unknown as typeof tool.inputSchema;
}

// ---- Input validation (light; Higgsfield validates fully too) -------------

type Schema = { type?: string; enum?: unknown[]; minimum?: number; maximum?: number; maxItems?: number; minItems?: number; properties?: Record<string, Schema>; required?: string[]; default?: unknown; description?: string };

function validate(schema: Schema, inputs: JsonMap): string[] {
  const problems: string[] = [];
  const props = schema.properties || {};
  for (const key of Object.keys(inputs)) if (!(key in props)) problems.push(`"${key}" is not a setting of this model`);
  for (const key of schema.required || []) if (inputs[key] === undefined || inputs[key] === "") problems.push(`"${key}" is required`);
  for (const [key, value] of Object.entries(inputs)) {
    const p = props[key];
    if (!p) continue;
    if (p.enum && !p.enum.includes(value)) problems.push(`"${key}" must be one of ${p.enum.map((v) => JSON.stringify(v)).join(", ")}`);
    if (typeof value === "number") {
      if (p.minimum !== undefined && value < p.minimum) problems.push(`"${key}" must be at least ${p.minimum}`);
      if (p.maximum !== undefined && value > p.maximum) problems.push(`"${key}" must be at most ${p.maximum}`);
    }
    if (Array.isArray(value) && p.maxItems !== undefined && value.length > p.maxItems) problems.push(`"${key}" takes at most ${p.maxItems} items`);
  }
  return problems;
}

// The confirmation card shown before every job: each setting the model has
// an option for, with the value this request will use (chosen or the model's
// default) and the alternatives, so nothing is decided silently.
const SETTING_LABELS: Record<string, string> = {
  aspect_ratio: "Shape", resolution: "Quality", quality: "Quality level", duration: "Length (seconds)",
  generate_audio: "Sound", sound: "Sound", batch_size: "Number of images", bitrate_mode: "Bitrate", output_format: "File type",
};
const SHAPE_WORDS: Record<string, string> = { "9:16": "9:16 vertical", "16:9": "16:9 horizontal", "1:1": "1:1 square", "4:5": "4:5 portrait", "3:4": "3:4 portrait", "4:3": "4:3", "21:9": "21:9 cinema", auto: "auto (matches the photo)" };

function planCard(id: string, inputs: JsonMap, usd: number): string {
  const m = BY_ID.get(id)!;
  const props = (m.schema as Schema).properties || {};
  const show = (k: string, v: unknown) => k === "aspect_ratio" ? (SHAPE_WORDS[String(v)] || String(v)) : typeof v === "boolean" ? (v ? "on" : "off") : String(v);
  const lines: string[] = [`Plan: ${m.name}`];
  if (inputs.prompt) lines.push(`What it will make: "${String(inputs.prompt)}"`);
  for (const [k, p] of Object.entries(props)) {
    const label = SETTING_LABELS[k];
    if (!label && !p.enum && p.type !== "boolean") continue;
    if (k === "prompt" || /seed|negative|cfg|strength|weight|thinking|extend|enhance|style_id|custom_reference/.test(k)) continue;
    const chosen = inputs[k] !== undefined;
    const value = chosen ? inputs[k] : p.default;
    if (value === undefined && !p.enum) continue;
    const others = p.enum ? p.enum.filter((o) => o !== value).map((o) => show(k, o)) : [];
    lines.push(`- ${label || k}: ${value === undefined ? "not set" : show(k, value)}${chosen ? "" : " (default)"}${others.length ? `  [other options: ${others.join(", ")}]` : ""}`);
  }
  // Anything the person supplied that the loop above did not show (multi-shot
  // prompts, custom fields) is listed too, so the card never omits what is paid for.
  const shown = new Set(lines.map((l) => l));
  for (const [k, v] of Object.entries(inputs)) {
    if (k === "prompt") continue;
    if (/url/.test(k)) { lines.push(`- Input ${k.replace(/_/g, " ")}: ${Array.isArray(v) ? v.length + " file(s)" : "1 file"}`); continue; }
    const label = SETTING_LABELS[k] || k;
    if ([...shown].some((l) => l.startsWith(`- ${label}:`))) continue;
    if (Array.isArray(v) && v.every((x) => x && typeof x === "object")) {
      lines.push(`- ${label.replace(/_/g, " ")}:`);
      v.forEach((item, i) => lines.push(`    ${i + 1}. ${Object.entries(item as JsonMap).map(([ik, iv]) => `${ik.replace(/_/g, " ")}: ${typeof iv === "string" ? `"${iv}"` : JSON.stringify(iv)}`).join(", ")}`));
    } else {
      const text = typeof v === "string" ? `"${v}"` : JSON.stringify(v);
      lines.push(`- ${label.replace(/_/g, " ")}: ${text.length > 400 ? text.slice(0, 400) + "…" : text}`);
    }
  }
  lines.push(`Price: ${money(usd)}`);
  return lines.join("\n");
}

function describeModel(id: string): string {
  const m = BY_ID.get(id)!;
  const schema = m.schema as Schema;
  const required = new Set(schema.required || []);
  const lines = Object.entries(schema.properties || {}).map(([k, p]) => {
    const bits = [p.type || "value"];
    if (p.enum) bits.push("one of " + p.enum.map((v) => JSON.stringify(v)).join(" | "));
    if (p.minimum !== undefined || p.maximum !== undefined) bits.push(`range ${p.minimum ?? ""} to ${p.maximum ?? ""}`);
    if (p.maxItems !== undefined) bits.push(`up to ${p.maxItems} items`);
    if (p.default !== undefined) bits.push("default " + JSON.stringify(p.default));
    return `- ${k}${required.has(k) ? " (required)" : ""}: ${bits.join(", ")}${p.description ? ". " + p.description : ""}`;
  });
  return `${m.name} [${m.id}], ${m.category}\n\nSettings:\n${lines.join("\n")}${m.notes.length ? "\n\nNotes:\n- " + m.notes.join("\n- ") : ""}`;
}

// ---- Helpers -------------------------------------------------------------

function db() {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
}

function monthStart(): string {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
}

async function monthSpend(): Promise<number> {
  // Read every page: one plain select stops at the database's row limit (1000),
  // which made the shown spend fall short of the real total once the month grew past it.
  const { data, error } = await readAllPages((from: number, to: number) => db()
    .from("hf_generations")
    .select("est_cost_usd,status")
    .gte("created_at", monthStart())
    .order("id")
    .range(from, to));
  if (error) throw new Error("Could not read the spending log.");
  return (data || [])
    .filter((r) => !["failed", "nsfw", "canceled", "submit_failed"].includes(String(r.status)))
    .reduce((sum, r) => sum + Number(r.est_cost_usd || 0), 0);
}

// ElevenLabs credits as one budget line: what ElevenLabs itself reports (live), with our own
// logged estimate (params.est_credits) only as a labelled fallback when ElevenLabs cannot be asked.
async function elevenCreditsLine(): Promise<string> {
  try {
    const plan = await fetchPlanCredits(fetch, elevenKey((k: string) => Deno.env.get(k)), (ms: number) => AbortSignal.timeout(ms));
    if (plan) return creditsLine(plan, 0);
    const { data, error } = await readAllPages((from: number, to: number) => db()
      .from("hf_generations")
      .select("params,status")
      .gte("created_at", monthStart())
      .not("params->est_credits", "is", null)
      .order("id")
      .range(from, to));
    if (error) return "";
    const used = (data || [])
      .filter((r) => !["failed", "nsfw", "canceled", "submit_failed"].includes(String(r.status)))
      .reduce((t, r) => t + Number((r.params as JsonMap | null)?.est_credits || 0), 0);
    return creditsLine(null, used);
  } catch (_e) {
    return "";
  }
}

function money(n: number): string {
  return "$" + n.toFixed(2);
}

async function hf(method: string, path: string, body?: JsonMap): Promise<{ ok: boolean; status: number; data: JsonMap }> {
  const key = Deno.env.get("HIGGSFIELD_KEY");
  if (!key) return { ok: false, status: 500, data: { detail: "The Higgsfield API key is not set up yet (HIGGSFIELD_KEY)." } };
  const res = await fetch(HF_API + "/" + path, {
    method,
    headers: { Authorization: "Key " + key, "Content-Type": "application/json", Accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: JsonMap = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text.slice(0, 300) }; }
  return { ok: res.ok, status: res.status, data };
}

async function idemKey(member: string, model: string, input: JsonMap): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([member, model, input]));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}


// Higgsfield's documented estimate reply is {"credits": "1.500", "usd": "0.094"},
// but some endpoints (video edit, for one) answer 200 in another shape. Read
// the known variants, convert credits at the documented rate ($0.094 per 1.5
// credits = $0.0625 each) when no dollar figure is given, and otherwise show
// the reply so the failure is diagnosable instead of a bare "answered 200".
const USD_PER_CREDIT = 0.0625;

function pickNumber(obj: unknown, keys: string[]): number | null {
  if (!obj || typeof obj !== "object") return null;
  const o = obj as JsonMap;
  for (const k of keys) {
    const n = Number(o[k]);
    if (o[k] !== undefined && o[k] !== null && o[k] !== "" && Number.isFinite(n)) return n;
  }
  for (const nest of ["data", "estimate", "result", "price"]) {
    const inner = pickNumber(o[nest], keys);
    if (inner !== null) return inner;
  }
  return null;
}

async function estimate(model: string, inputs: JsonMap): Promise<{ usd: number } | { error: string }> {
  if (isDirect(model)) return directEstimate(model, inputs);
  const res = await hf("POST", "estimate/" + model, inputs);
  if (!res.ok) return { error: hfError(res) };
  const usd = pickNumber(res.data, ["usd", "price_usd", "cost_usd", "amount_usd", "usd_cost"]);
  if (usd !== null && usd > 0) return { usd };
  // Only explicitly credit-labelled fields are converted; a generic "price" or
  // "amount" could already be dollars, and guessing wrong undercounts the cap.
  const credits = pickNumber(res.data, ["credits", "credit", "credits_cost", "credit_cost"]);
  if (credits !== null && credits > 0) return { usd: Math.round(credits * USD_PER_CREDIT * 10000) / 10000 };
  if (typeof res.data.pricing_description === "string") return await describedPrice(model, inputs, res.data.pricing_description);
  const raw = JSON.stringify(res.data).slice(0, 300);
  return { error: `Higgsfield returned no price for this request (reply: ${raw || "empty"}). This model may not support price checks yet.` };
}

// Many models answer the estimate with a sentence instead of a number, in a
// few shapes seen live (2026-09/10):
//   per second:  "$0.2773 at 720p ... per second of combined input and output"
//                "Priced per generated second by resolution: 480p $0.05, 720p $0.10"
//                "Each second of input video costs $0.318 at 480p, $0.681 at 720p"
//   video tokens: "tokens = ceil(seconds x width x height x 24 fps / 1024) ...
//                 Per 1,000 video tokens: 480p/720p/1080p $0.014, 4K $0.008"
//   image tokens: "Per 1M tokens: text input $5 ... image output $30" (GPT Image)
// Every reading is kept an upper bound: the highest dollar figure in the
// sentence naming the chosen resolution, a 10% margin, the 30-second input
// budget, output at least 4 s, the full budget for an unreadable video, and
// a 16:9 frame when the shape is unknown (same area as 9:16). Anything else
// returns an error, and Claude may then quote its own reading (see max_usd).
const VIDEO_BUDGET_S = 30;
const MAX_USD_PER_SECOND = 2.5;
const SHORT_SIDE: Record<string, number> = { "480p": 480, "540p": 540, "720p": 720, "1080p": 1080, "1440p": 1440, "2k": 1440, "4k": 2160 };
function rateFor(text: string, res: string): number {
  const all = (t: string) => [...t.matchAll(/\$\s?(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1])).filter((n) => n > 0);
  const named = text.split(/(?<=[.;])\s+|,\s+(?:or\s+|and\s+)?(?=\$|\d{3,4}p|4k)/i).filter((c) => new RegExp(`(^|[^\\d])${res.replace("k", "[kK]")}`, "i").test(c));
  const pool = named.flatMap(all);
  return Math.max(0, ...(pool.length ? pool : all(text)));
}
function tokenRateFor(text: string, res: string): number {
  const group = "(?:\\d{3,4}p|4k)";
  for (const m of text.matchAll(new RegExp(`\\$\\s?(\\d+(?:\\.\\d+)?)\\s+at\\s+(${group}(?:\\s*(?:,|or|and)\\s*${group})*)`, "gi"))) {
    if (new RegExp(`(^|[^\\d])${res}`, "i").test(m[2])) return Number(m[1]);
  }
  return 0;
}
async function describedPrice(model: string, inputs: JsonMap, text: string): Promise<{ usd: number } | { error: string }> {
  const unreadable = { error: `Higgsfield described the price in a way the connector cannot read: "${text.slice(0, 600)}"` };
  const schema = BY_ID.get(model)?.schema as Schema | undefined;
  const res = String(inputs.resolution || schema?.properties?.resolution?.default || "720p").toLowerCase();
  if (/per 1m tokens/i.test(text) && /image output/i.test(text)) {
    const q = String(inputs.quality || (/defaults to high/i.test(text) ? "high" : "medium"));
    const est = directEstimate("openai/gpt-image", { ...inputs, quality: q, size: "auto" });
    return "error" in est ? unreadable : { usd: Math.round(est.usd * 1.1 * 10000) / 10000 };
  }
  // Seedance 2.5 words it as "Each 1,000 video tokens costs $0.0214 at 480p or
  // 720p and $0.0234 at 1080p" after a per-second summary that also names
  // resolutions, so the token rate is read from that sentence only.
  const tokenSentence = /1,000 video tokens costs/i.test(text) ? text.slice(text.search(/1,000 video tokens costs/i)) : "";
  const rate = tokenRateFor(tokenSentence, res) || rateFor(text, res);
  if (!(rate > 0)) return unreadable;
  const links = [inputs.video_url, ...(Array.isArray(inputs.video_urls) ? inputs.video_urls : [])].filter(Boolean).map(String);
  // One at a time, so a request with many reference videos never holds more
  // than one download open.
  const lengths: Array<number | null> = [];
  for (const link of links) lengths.push(await videoSeconds(link));
  const main = Math.max(4, Math.min(VIDEO_BUDGET_S, lengths[0] ?? VIDEO_BUDGET_S));
  const input = links.length ? Math.min(VIDEO_BUDGET_S, lengths.reduce((a: number, b) => a + Math.ceil(Math.max(4, b ?? VIDEO_BUDGET_S)), 0)) : 0;
  const asked = Number(inputs.duration ?? schema?.properties?.duration?.default);
  const output = asked > 0 ? asked : main;
  // Input seconds count only when the sentence bills input video; output
  // seconds unless it bills input video alone.
  const billsInput = /input video seconds|input video duration|second of input video|combined input|input and output|input \+ output/i.test(text);
  const inputOnly = /second of input video/i.test(text) && !/generated|output/i.test(text);
  const seconds = (billsInput ? input : 0) + (inputOnly ? 0 : output);
  let usd: number;
  if (/video tokens/i.test(text)) {
    const short = SHORT_SIDE[res];
    if (!short) return unreadable;
    // The frame: the shape asked for; else, for a model whose output follows
    // the source image, the image's own shape (read from its first bytes; 21:9,
    // the widest, when it cannot be read, so the card is never below the
    // charge); else 16:9, which has the same area as 9:16.
    let ratio = 16 / 9;
    if (inputs.aspect_ratio) {
      const [a, b] = String(inputs.aspect_ratio).split(":").map(Number);
      if (a > 0 && b > 0) ratio = Math.max(a, b) / Math.min(a, b);
    } else if (typeof inputs.image_url === "string" && !schema?.properties?.aspect_ratio) {
      ratio = (await imageRatio(inputs.image_url)) ?? 21 / 9;
    }
    const tokens = Math.ceil((seconds * short * Math.round(short * ratio) * 24) / 1024);
    usd = (tokens / 1000) * rate;
  } else if (/second/i.test(text)) {
    usd = rate * seconds;
  } else return unreadable;
  const quoted = Math.round(usd * 1.1 * 10000) / 10000;
  // Safeguard (2026-10-22): Seedance 2.5 was read at about $11 per second,
  // 30 times its sibling, and the quote went to the team unchallenged. Every
  // video price seen live is under $2 per second (Seedance 2.0 4K is the top
  // at about $1.7), so a reading above the ceiling is refused, with the
  // sentence shown, instead of quoted or charged.
  const perSecond = quoted / Math.max(1, seconds);
  if (perSecond > MAX_USD_PER_SECOND) {
    return { error: `The price read from Higgsfield's description works out to ${money(perSecond)} per second of video, far above the usual range (under ${money(MAX_USD_PER_SECOND)}), so the connector will not quote or charge it. Tell the account owner. Higgsfield's description: "${text.slice(0, 600)}"` };
  }
  return { usd: quoted };
}

// Long side over short side of an image link, from its first 64 KB, or null.
async function imageRatio(link: string): Promise<number | null> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const res = await safeFetch(link);
    if (typeof res === "string" || !res.ok || !res.body) return null;
    reader = res.body.getReader();
    let buf = new Uint8Array(0);
    while (buf.length < 65536) {
      const { done, value } = await reader.read();
      if (done) break;
      const next = new Uint8Array(buf.length + value.length);
      next.set(buf); next.set(value, buf.length);
      buf = next;
      const size = imageSize(buf);
      if (size) return Math.max(size.w, size.h) / Math.min(size.w, size.h);
    }
    return null;
  } catch (_) {
    return null;
  } finally {
    await reader?.cancel().catch(() => {});
  }
}

// Length in seconds of an MP4/MOV, read from moov/mvhd by walking the box
// structure as it streams (media payloads are skipped, never buffered), or
// null if unreadable. Stops after MAX_IMPORT_BYTES.
async function videoSeconds(link: string): Promise<number | null> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const res = await safeFetch(link);
    if (typeof res === "string" || !res.ok || !res.body) return null;
    reader = res.body.getReader();
    let buf = new Uint8Array(0);
    let seen = 0;
    const need = async (n: number): Promise<boolean> => {
      while (buf.length < n) {
        const { done, value } = await reader!.read();
        if (done) return false;
        seen += value.length;
        if (seen > MAX_IMPORT_BYTES) return false;
        const next = new Uint8Array(buf.length + value.length);
        next.set(buf); next.set(value, buf.length);
        buf = next;
      }
      return true;
    };
    const skip = async (n: number): Promise<boolean> => {
      while (n > 0) {
        if (!buf.length && !(await need(1))) return false;
        const k = Math.min(n, buf.length);
        buf = buf.subarray(k); n -= k;
      }
      return true;
    };
    for (;;) {
      if (!(await need(8))) return null;
      let size = new DataView(buf.buffer, buf.byteOffset).getUint32(0);
      const type = String.fromCharCode(...buf.subarray(4, 8));
      let hdr = 8;
      if (size === 1) {
        if (!(await need(16))) return null;
        size = Number(new DataView(buf.buffer, buf.byteOffset).getBigUint64(8));
        hdr = 16;
      }
      if (size === 0) return null; // box runs to end of file; not worth guessing
      if (type !== "moov") {
        if (size < hdr || !(await skip(size))) return null;
        continue;
      }
      if (size > 16 * 1024 * 1024 || !(await need(size))) return null;
      const moov = new DataView(buf.buffer, buf.byteOffset, size);
      for (let at = hdr; at + 8 <= moov.byteLength;) {
        const csize = moov.getUint32(at);
        const ctype = String.fromCharCode(moov.getUint8(at + 4), moov.getUint8(at + 5), moov.getUint8(at + 6), moov.getUint8(at + 7));
        if (csize < 8) return null;
        if (ctype === "mvhd" && at + 40 <= moov.byteLength) {
          const long = moov.getUint8(at + 8) === 1;
          const scale = moov.getUint32(at + (long ? 28 : 20));
          const dur = long ? Number(moov.getBigUint64(at + 32)) : moov.getUint32(at + 24);
          return scale > 0 && dur > 0 ? dur / scale : null;
        }
        at += csize;
      }
      return null;
    }
  } catch {
    return null;
  } finally {
    await reader?.cancel().catch(() => {});
  }
}

function hfError(res: { status: number; data: JsonMap }): string {
  const d = res.data.detail;
  const text = Array.isArray(d) ? d.map((x) => (x as JsonMap).msg || JSON.stringify(x)).join("; ") : String(d || res.data.error || `Higgsfield answered ${res.status}${res.data.raw ? ": " + String(res.data.raw) : ""}`);
  return res.status === 403 ? text + " (this old pay per use route is no longer topped up: make it on the team plan, see guide higgsfield-plan)" : text;
}

function directLink(link: string): string {
  const drive = link.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=download&)?id=)([\w-]+)/);
  if (drive) return `https://drive.usercontent.google.com/download?id=${drive[1]}&export=download&confirm=t`;
  if (/dropbox\.com\//.test(link)) return link.replace(/([?&])dl=0/, "$1dl=1") + (/[?&]dl=1/.test(link) ? "" : (link.includes("?") ? "&dl=1" : "?dl=1"));
  return link;
}

const UPLOAD_TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", mp4: "video/mp4", wav: "audio/wav" };
const MAX_IMPORT_BYTES = 60 * 1024 * 1024;

async function uploadLink(contentType: string) {
  const res = await hf("POST", "files/generate-upload-url", { content_type: contentType });
  if (!res.ok || !res.data.upload_url) return { error: hfError(res) };
  return res.data as { upload_url: string; public_url: string; upload_headers: Record<string, string> };
}

// import_file fetches a caller-supplied link, so every hop (including each
// redirect) must be public https: no IP literals in private ranges, no
// internal names, and every resolved address public. The body is read in
// chunks and abandoned the moment it passes the size limit. privateIp is in
// netcheck.mjs (every IPv6 form an IPv4 address can hide in is checked).
async function publicHost(url: URL): Promise<boolean> {
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host.includes(".") && !host.includes(":")) return false;
  if (/(^|\.)(localhost|local|internal|localdomain|home\.arpa)$/.test(host)) return false;
  if (/^[\d.]+$/.test(host) || host.includes(":")) return !privateIp(host);
  try {
    const addrs = [
      ...(await Deno.resolveDns(host, "A").catch(() => [] as string[])),
      ...(await Deno.resolveDns(host, "AAAA").catch(() => [] as string[])),
    ];
    return addrs.length > 0 && addrs.every((a) => !privateIp(a));
  } catch {
    return false;
  }
}

async function safeFetch(link: string): Promise<Response | string> {
  let url = new URL(link);
  for (let hop = 0; hop < 6; hop++) {
    if (!(await publicHost(url))) return "That link points somewhere that is not a public https address.";
    const res = await fetch(url, { redirect: "manual" });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      await res.body?.cancel();
      url = new URL(res.headers.get("location")!, url);
      continue;
    }
    return res;
  }
  return "That link redirects too many times.";
}

async function readLimited(res: Response, max = MAX_IMPORT_BYTES): Promise<Uint8Array<ArrayBuffer> | null> {
  const reader = res.body!.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.length; }
  return out;
}

async function importFile(link: string): Promise<string> {
  if (!/^https:\/\//i.test(link)) return "The link must start with https://";
  let fetched: Response | string;
  try { fetched = await safeFetch(directLink(link)); } catch { return "Could not open that link."; }
  if (typeof fetched === "string") return fetched;
  const res = fetched;
  if (!res.ok || !res.body) return `Could not download that link (${res.status}). Make sure it is shared as "anyone with the link".`;
  if (Number(res.headers.get("content-length") || 0) > MAX_IMPORT_BYTES) { await res.body.cancel(); return "That file is over 60 MB, too big to import."; }
  let type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (type === "audio/x-wav" || type === "audio/wave") type = "audio/wav";
  if (type === "image/jpg") type = "image/jpeg";
  if (!Object.values(UPLOAD_TYPES).includes(type)) {
    const ext = (res.headers.get("content-disposition")?.match(/filename\*?=(?:UTF-8'')?"?[^";]*\.(\w+)/i)?.[1] || new URL(link).pathname.split(".").pop() || "").toLowerCase();
    type = UPLOAD_TYPES[ext] || "";
  }
  if (!type) { await res.body.cancel(); return "That link is not a supported file (jpg, png, webp, gif, mp4 or wav), or it opened a web page instead of the file. Check the sharing setting."; }
  const bytes = await readLimited(res);
  if (!bytes) return "That file is over 60 MB, too big to import.";
  const up = await uploadLink(type);
  if ("error" in up) return "Could not prepare the upload: " + up.error;
  const put = await fetch(up.upload_url, { method: "PUT", headers: up.upload_headers, body: bytes });
  if (!put.ok) return `The upload failed (${put.status}).`;
  return `Imported (${type}, ${(bytes.length / 1048576).toFixed(1)} MB). Use this link as the model's input:\n${up.public_url}\n(Higgsfield keeps uploaded inputs for a limited time.)`;
}

function outputs(data: JsonMap): string[] {
  const urls: string[] = [];
  const add = (v: unknown) => { const u = (v as JsonMap | undefined)?.url; if (u) urls.push(String(u)); };
  for (const key of ["video", "audio", "zip", "mov"]) add(data[key]);
  for (const key of ["images", "audios", "videos"]) if (Array.isArray(data[key])) (data[key] as unknown[]).forEach(add);
  return urls;
}

// ---- Recipes (saved team workflows) ---------------------------------------

type Recipe = { key: string; name: string; forWho: string; summary: string; models: string[]; build?: (model: string, image: string, notes: string, aspect: string) => JsonMap; guide?: string };

const EXPRESSION_FIX_PROMPT = `Edit this uploaded screenshot with the smallest possible change. This is an expression-only correction, not a beauty edit, retouch, color grade, or image enhancement.

Keep the exact original aspect ratio, framing, crop, composition, lighting, exposure, contrast, white balance, colors, skin tone, skin texture, sharpness, background, clothing, hair, headscarf, jewelry, microphone, body position, and hand position from the source image.

The final image should look almost identical to the original screenshot. Someone comparing the two should mainly notice that a better facial moment was captured.

Only modify the facial expression where necessary:
- Correct the mouth/lips so they no longer look awkward from being captured mid-word. Make the mouth look like a natural, flattering frame from the same conversation.
- Make only a very subtle adjustment to the eyes/eyelids if needed so the expression feels slightly more attentive and suitable for a thumbnail.
- Preserve the direction of the gaze and the natural expression.

Identity preservation is extremely important. Keep the exact facial anatomy and proportions. Do not alter the shape or appearance of the eyes, eyebrows, nose, jaw, cheeks, chin, forehead, teeth, lips, or face except for the minimal movement necessary to correct the expression.

Do not:
- beautify or glamorize the person
- smooth or retouch skin
- remove or add freckles, lines, pores, or texture
- change makeup
- change skin tone or saturation
- improve or relight the image
- sharpen the image
- add background blur or depth of field
- change the color grade
- change hair or clothing
- crop or recompose the image
- make the eyes larger, brighter, more symmetrical, or more stylized
- make the lips fuller or reshape them

Think of this as choosing a better frame from the same video recorded one fraction of a second earlier or later, rather than generating a better-looking version of the person.

Everything outside the minimal mouth and eye-expression correction should remain visually unchanged from the original source.`;

const RECIPES: Recipe[] = [
  {
    key: "thumbnail-expression-fix",
    name: "Thumbnail expression fix",
    forWho: "graphic designers making thumbnails",
    summary: "Fixes an awkward mid-word face in a client screenshot with the smallest possible change, keeping everything else identical. Works on one screenshot or a batch.",
    models: ["openai/gpt-image", ...(GOOGLE_IMAGE_ENABLED ? GOOGLE_IMAGE_IDS : [])],
    build: (model, image, notes, aspect) => {
      const prompt = EXPRESSION_FIX_PROMPT + (notes ? `\n\nAdditional instruction for this image: ${notes}` : "");
      if (model === "openai/gpt-image") return { prompt, image_urls: [image], size: "auto", quality: "medium" };
      return { prompt, image_urls: [image], image_size: "2K" };
    },
  },
  {
    key: "broll-photo-then-video",
    name: "B-roll: photo first, then video",
    forWho: "video editors",
    summary: "Not used: b-roll is made on the team plan. Read guides b-roll and higgsfield-plan instead of running this recipe.",
    models: ["openai/gpt-image"],
    guide: "Do not run this recipe. B-roll (a photo first, then the video) is made on the team's Higgsfield plan with the Higgsfield Custom Connector, not here: read guides b-roll and higgsfield-plan and follow them. No price check and no create from SyncMate.",
  },
];
const RECIPE_BY_KEY = new Map(RECIPES.map((r) => [r.key, r]));
const MAX_BATCH = 20;

function isHostedInput(url: string): boolean {
  return /^https:\/\/[a-z0-9]+\.cloudfront\.net\//i.test(url);
}

// Direct (OpenAI / Google) jobs finish inside this function after the reply,
// so the chat app gets its job_id at once and checks back like any other job.
function background(p: Promise<unknown>) {
  const edge = (globalThis as unknown as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (edge?.waitUntil) edge.waitUntil(p);
  else p.catch(() => {});
}

async function fetchInputImage(url: string): Promise<Fetched> {
  const res = await safeFetch(directLink(url));
  if (typeof res === "string") throw new Error(res);
  if (!res.ok || !res.body) throw new Error(`Could not download an input image (${res.status}).`);
  let type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (type === "image/jpg") type = "image/jpeg";
  if (!/^image\/(jpeg|png|webp|gif)$/.test(type)) { await res.body.cancel(); throw new Error("An input link is not a jpg, png, webp or gif image."); }
  const bytes = await readLimited(res);
  if (!bytes) throw new Error("An input image is over 60 MB.");
  return { bytes, type };
}

// A provider failure is "failed" (not billed, not counted). Once the provider
// returned an image it has charged, so its cost is recorded first; if storing
// the result then fails the row becomes "delivery_failed", which still counts
// toward the monthly spend. Every terminal update re-sets request_id so
// check_job can always find the row.
// Waits before each try to store a paid-for image (first try at once).
const STORE_RETRY_WAITS_MS = [0, 2000, 6000];

async function runDirectJob(rowId: number, requestId: string, id: string, inputs: JsonMap): Promise<void> {
  const client = db();
  const now = () => new Date().toISOString();
  let out;
  try {
    out = await runDirect(id, inputs, fetchInputImage);
  } catch (e) {
    await client.from("hf_generations").update({ request_id: requestId, status: "failed", error: String((e as Error).message || e).slice(0, 500), updated_at: now() }).eq("id", rowId);
    return;
  }
  const cost: JsonMap = out.usd !== null && Number.isFinite(out.usd) ? { est_cost_usd: Math.round(out.usd * 10000) / 10000 } : {};
  await client.from("hf_generations").update({ request_id: requestId, status: "storing", ...cost, updated_at: now() }).eq("id", rowId);
  try {
    // The image is already paid for, so a passing storage hiccup (a 5xx from
    // the upload host) is retried before the row is given up as delivery_failed.
    let stored = "";
    let lastErr: unknown = null;
    for (const wait of STORE_RETRY_WAITS_MS) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      try {
        const up = await uploadLink(out.type === "image/jpeg" ? "image/jpeg" : out.type === "image/webp" ? "image/webp" : "image/png");
        if ("error" in up) throw new Error("Could not store the result: " + up.error);
        const put = await fetch(up.upload_url, { method: "PUT", headers: up.upload_headers, body: out.bytes });
        if (!put.ok) throw new Error(`Could not store the result (${put.status}).`);
        stored = up.public_url;
        break;
      } catch (e) {
        lastErr = e;
      }
    }
    if (!stored) throw lastErr ?? new Error("Could not store the result.");
    await client.from("hf_generations").update({ request_id: requestId, status: "completed", video_url: stored, error: null, updated_at: now() }).eq("id", rowId);
  } catch (e) {
    await client.from("hf_generations").update({ request_id: requestId, status: "delivery_failed", error: String((e as Error).message || e).slice(0, 500), updated_at: now() }).eq("id", rowId);
  }
}

// Reserve against the cap (serialized, deduped), submit, and log the outcome.
async function submitJob(member: string, id: string, inputs: JsonMap, usd: number, cap: number): Promise<{ text: string; jobId?: string; overCap?: boolean }> {
  const client = db();
  // Cap check, retry dedupe and log row happen in one serialized database step.
  const { data: rsv, error } = await client.rpc("hf_reserve_generation", {
    p_member: member,
    p_model: id,
    p_prompt: String(inputs.prompt || "(no prompt)"),
    p_params: inputs,
    p_cost: usd,
    p_cap: cap,
    p_idem_key: await idemKey(member, id, inputs),
  });
  if (error || !rsv) return { text: "Could not start: the log is unavailable, so nothing was spent." };
  const reservation = rsv as JsonMap;
  if (reservation.outcome === "over_cap") {
    return { text: `Refused: this (${money(usd)}) would pass the team's monthly budget of ${money(cap)} (${money(Number(reservation.spent))} already used). Ask the account owner.`, overCap: true };
  }
  if (reservation.outcome === "duplicate") {
    return reservation.request_id
      ? { text: `This exact request was already started a moment ago, so it was not charged twice.\njob_id: ${reservation.request_id}\nUse wait_for_job with that job_id.`, jobId: String(reservation.request_id) }
      : { text: "This exact request is being started right now. Wait a minute, then ask for team_usage to find its job." };
  }
  const rowId = Number(reservation.id);
  if (isDirect(id)) {
    const requestId = crypto.randomUUID();
    const { error: idError } = await client.from("hf_generations").update({ request_id: requestId, status: "in_progress", updated_at: new Date().toISOString() }).eq("id", rowId);
    if (idError) {
      await client.from("hf_generations").update({ status: "submit_failed", error: "could not record the job id", updated_at: new Date().toISOString() }).eq("id", rowId);
      return { text: "Could not start: the log is unavailable, so nothing was spent." };
    }
    background(runDirectJob(rowId, requestId, id, inputs));
    return { text: `Started: ${BY_ID.get(id)!.name}, about ${money(usd)}.\njob_id: ${requestId}\nNow call wait_for_job with this job_id.`, jobId: requestId };
  }
  const res = await hf("POST", id, inputs);
  const requestId = String(res.data.request_id || "");
  if (!res.ok || !requestId) {
    const why = hfError(res);
    /* Only a 4xx with no job id is a refusal. A 5xx (a gateway timing out after
       Higgsfield took the job) or a success with no job id may have started a
       paid job: it is recorded as submit_unknown, which stays in the ten-minute
       duplicate check and the monthly budget, so asking again cannot start and
       pay for a second job. Before 2026-10-10 every such answer was
       submit_failed, outside both (OPEN_REPAIRS 398). */
    const refused = (res.status >= 400 && res.status < 500) || !Deno.env.get("HIGGSFIELD_KEY");
    await client.from("hf_generations").update({ status: refused ? "submit_failed" : "submit_unknown", error: why, updated_at: new Date().toISOString() }).eq("id", rowId);
    return {
      text: refused
        ? "Higgsfield refused the request: " + why
        : "Higgsfield did not confirm the request (" + why + "). It may have started and may be charged, so do not send it again: ask for team_usage in a few minutes to see whether it is there.",
    };
  }
  await client.from("hf_generations").update({ request_id: requestId, status: String(res.data.status || "queued"), updated_at: new Date().toISOString() }).eq("id", rowId);
  return { text: `Started: ${BY_ID.get(id)!.name}, ${money(usd)}.\njob_id: ${requestId}\nNow call wait_for_job with this job_id.`, jobId: requestId };
}

// studio_transcribe (ElevenLabs): the logic is in transcribe.mjs, the
// database and storage parts in transcribe.ts. The key is read from
// ELEVENLABS_KEY, then ELEVENLABS_API_KEY.
// studio_action "make_music" (music.mjs): voice storage and reserve, plus the counts behind its hard limits.
function musicDeps(author: string) {
  return {
    ...voiceDeps(author),
    errorText: (status: number, text: string) => { let body: unknown = null; try { body = JSON.parse(text); } catch (_e) { body = { raw: text }; } return elevenErrorText(status, body); },
    timeout: (ms: number) => AbortSignal.timeout(ms),
    reserveMusic: async (p: JsonMap) => {
      const { data, error } = await db().rpc("hf_music_reserve", {
        p_member: p.member, p_prompt: p.prompt, p_params: p.params, p_cost: p.cost, p_cap: Number(p.cap), p_idem_key: p.idemKey,
        p_day_usd: p.day, p_month_usd: p.month,
      });
      return error || !data ? null : data as JsonMap;
    },
  };
}

function transcribeDeps(author: string) {
  return {
    ...transcribeStore(db()), env: (k: string) => Deno.env.get(k), fetch, publicHost, directLink, background, author, cap: CAP_USD,
    uuid: () => crypto.randomUUID(), idemKey, timeout: (ms: number) => AbortSignal.timeout(ms),
    digest: (b: Uint8Array) => crypto.subtle.digest("SHA-256", b as Uint8Array<ArrayBuffer>),
    budget: async () => (CAP_USD === null ? "" : `Team budget this month: ${money(await monthSpend())} of ${money(CAP_USD)} used.`) + "\n" + await elevenCreditsLine(),
    planCredits: () => fetchPlanCredits(fetch, elevenKey((k: string) => Deno.env.get(k)), (ms: number) => AbortSignal.timeout(ms)),
  };
}

async function checkJob(jobId: string): Promise<string> {
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) return "That job_id does not look right.";
  const { data: row } = await db().from("hf_generations").select("model,status,video_url,error,est_cost_usd").eq("request_id", jobId).maybeSingle();
  if (row && row.model === VOICE_MODEL) return await voiceCheck(jobId, voiceDeps(""));
  if (row && row.model === MUSIC_MODEL) {
    const { data: full } = await db().from("hf_generations").select("id,status,video_url,error,est_cost_usd,updated_at").eq("request_id", jobId).maybeSingle();
    return await musicCheck(full || row, voiceDeps(""));
  }
  if (row && answeredFromLog(String(row.model))) {
    if (row.status === "completed" && row.video_url) return `Done. It cost ${money(Number(row.est_cost_usd))}. Download:\n${row.video_url}\n(Save the file; stored results are kept for a limited time.)`;
    if (row.status === "failed") return "It failed: " + (row.error || "no reason given") + ". The provider did not make an image, so it was not charged; try again or adjust the prompt.";
    if (row.status === "delivery_failed") return `The image was made (and charged, ${money(Number(row.est_cost_usd))}) but could not be saved: ${row.error || "storage error"}. Tell the account owner before retrying.`;
    return "Still working. Check again in about 20 to 30 seconds.";
  }
  if (row && row.model === STT_MODEL) return await transcribeCheck(jobId, transcribeDeps(""));
  const res = await hf("GET", `requests/${jobId}/status`);
  if (!res.ok) return "Could not check: " + hfError(res);
  const status = String(res.data.status || "unknown");
  const urls = outputs(res.data);
  const err = res.data.error ? String(res.data.error) : null;
  const { data: logged } = await db().from("hf_generations").update({
    status, video_url: urls[0] || null, error: err, updated_at: new Date().toISOString(),
  }).eq("request_id", jobId).select("est_cost_usd");
  const cost = logged && logged[0] ? ` It cost ${money(Number(logged[0].est_cost_usd))}.` : "";
  if (status === "completed" && urls.length) return `Done.${cost} Download:\n${urls.join("\n")}\n(Higgsfield keeps results for about 7 days, so save the files.)`;
  if (status === "failed") return "It failed: " + (err || "no reason given") + ". Failed jobs are not charged; try again or adjust the prompt.";
  if (status === "nsfw") return "Higgsfield blocked this for its content rules (not charged). Try a different prompt or image.";
  if (status === "canceled") return "This job was canceled.";
  return `Still working (${status.replace("_", " ")}). Check again in about 20 to 30 seconds.`;
}

// Finished images are also returned as image content, so the chat app shows
// them in the conversation (and the model can look at them) instead of only
// a link. Links are ours or Higgsfield's CDN; fetched through safeFetch, at
// most 4 images and 4.5 MB each (larger ones stay link-only).
const PREVIEW_MAX_BYTES = 4_500_000;
const WAIT_MS = 40_000; // stays under chat apps' tool-call timeouts
async function imagePreviews(text: string): Promise<Array<{ type: "image"; data: string; mimeType: string; url: string }>> {
  // Every link in the text, whole (query strings included); whether it is an
  // image is decided by the response's content type, not the file name.
  const links = [...new Set((text.match(/https:\/\/[^\s)"'<>]+/g) || []).map((l) => l.replace(/[.,;:]+$/, "")))].slice(0, 8);
  const out: Array<{ type: "image"; data: string; mimeType: string; url: string }> = [];
  for (const link of links) {
    if (out.length >= 4) break;
    try {
      const res = await safeFetch(link);
      if (typeof res === "string" || !res.ok || !res.body) continue;
      const mimeType = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!/^image\/(png|jpeg|webp|gif)$/.test(mimeType) || Number(res.headers.get("content-length") || 0) > PREVIEW_MAX_BYTES) { await res.body.cancel(); continue; }
      const bytes = await readLimited(res, PREVIEW_MAX_BYTES);
      if (!bytes) continue;
      out.push({ type: "image", data: toBase64(bytes), mimeType, url: link });
    } catch { /* preview is best effort; the link is still in the text */ }
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// voice_cleanup (Auphonic): the logic is in voice.mjs, the database and
// storage parts in voice.ts; this hands them in.
function voiceDeps(author: string) {
  return {
    ...voiceStore(db()), env: (k: string) => Deno.env.get(k), fetch, publicHost, directLink, background, author, cap: CAP_USD,
    uuid: () => crypto.randomUUID(), idemKey,
    budget: async () => (CAP_USD === null ? "" : `Team budget this month: ${money(await monthSpend())} of ${money(CAP_USD)} used.`) + "\n" + await elevenCreditsLine(),
    planCredits: () => fetchPlanCredits(fetch, elevenKey((k: string) => Deno.env.get(k)), (ms: number) => AbortSignal.timeout(ms)),
  };
}

// ---- Tool handlers -------------------------------------------------------

// Runs the tool, then quietly checks the caller has the daily check-ins: a note is added only when they do not (or are quiet).
async function callTool(name: string, rawArgs: JsonMap, member: string, advisorOk: () => Promise<boolean> = async () => false, passOf: () => Promise<string | null> = async () => null): Promise<string> {
  await refreshCatalog();
  const answer = await runTool(name, rawArgs, member, advisorOk, passOf);
  // studio_profile also opens with a save that is still owed (review_notes does it inside runTool).
  const noted = name === "studio_profile" ? await saveOwedNote(String(rawArgs?.client || ""), answer) : answer;
  const text = wantsLink(name, rawArgs) ? await asLink(noted, storeAnswer) : noted;
  // One activity line in the client's vault, after the answer is ready and in the background: it never delays or breaks the call.
  try { background(logClientActivity(name, rawArgs, member, passOf)); } catch { /* logging must never break a call */ }
  // A recap still missing opens the reply (recap.mjs); quiet on any trouble.
  // A reply that is JSON text (the kit, board and tool actions) is never prefixed, so a bot can still read it; the note waits for the next reply.
  const recap = /^\s*[\[{]/.test(text) ? "" : await recapReminder(name, rawArgs, member);
  // Automatic saving, piece 1: an answer about one client ends with a SAVE CHECK (savenudge.mjs). HF_SAVE_NUDGE=off turns it off.
  // Piece 2: a save also files a dated copy in the client's Vault (savecopy.mjs), and ends with an END OF JOB CHECK.
  try { background(copyToVault(name, rawArgs, member, passOf, text)); } catch { /* the copy must never break a call */ }
  let body = withNudge(text, await saveCheckNote(name, rawArgs, text, member));
  // A saved recap that lists lasting facts asks for them to be saved where the next job reads (recap.mjs).
  body = withNudge(body, lastingFactsNote(name, { action: actionName(rawArgs?.action), args: actionArgs(rawArgs?.args) }, replyOk(text)));
  if (NO_CHECKIN_NOTE.has(name) || /^checkin/.test(String(rawArgs?.action || "").trim().toLowerCase())) return recap + body;
  return recap + body + await callerNote(checkinDeps(callerName(member, rawArgs?.who)));
}

// The note for an answer about one client, or "": a SAVE CHECK on reads and other work, an END OF JOB CHECK after a save or
// when a job is finished (naming the places not yet saved today). Answers that already carry their own reminder are left alone.
async function saveCheckNote(name: string, rawArgs: JsonMap, text: string, member: string): Promise<string> {
  try {
    if (String(Deno.env.get("HF_SAVE_NUDGE") || "").toLowerCase() === "off") return "";
    const t = activityTarget(name, rawArgs);
    if (!t || alreadyReminded(text)) return "";
    // Plain text always; JSON objects only for the kit, board and tool actions (a field is added, so bots still parse them).
    if (/^\s*[\[{]/.test(text) && !/^(graphic_kit|pizarra_|tool_)/.test(t.action)) return "";
    if (/^(Could not|Refused)/i.test(text.trim())) return "";
    let saved = new Set<string>();
    try {
      const person = isTeamLink(member) ? cleanWho(rawArgs?.who) : member;
      if (person) {
        const since = new Date(); since.setUTCHours(0, 0, 0, 0);
        let q = db().from("hf_activity").select("tool,summary,ok,client").eq("member_name", member).gte("created_at", since.toISOString());
        if (isTeamLink(member)) q = q.ilike("who", person);
        const { data } = await q.limit(1000);
        saved = savedPlaces(data || [], t.client);
      }
    } catch (_e) { /* no history: the check then lists every place */ }
    return nudgeFor(name, rawArgs, saved, replyOk(text)) || "";
  } catch (_e) {
    return "";
  }
}

// A finished profile, video kit or graphic kit save: a dated copy goes into the client's Vault in the background (savecopy.mjs).
async function copyToVault(name: string, rawArgs: JsonMap, member: string, passOf: () => Promise<string | null>, text: string): Promise<void> {
  try {
    const plan = copyPlan(name, rawArgs, text);
    if (!plan) return;
    const who = callerName(member, rawArgs?.who);
    const deps = { ...vaultDeps(passOf, who), timeout: (ms: number) => AbortSignal.timeout(Math.min(ms, 8000)) };
    await saveCopy({
      enabled: String(Deno.env.get("HF_VAULT_SAVE_COPY") || "").toLowerCase() !== "off",
      vault: (action: string, a: JsonMap) => vault(deps, action, a),
      resolve: async (c: string) => (await findVaultClient(db(), c)).slug || null,
    }, plan);
  } catch { /* quiet */ }
}

// The person's own activity rows from today (UTC): client work with no recap saved after it makes the next reply about that
// client open with RECAP STILL MISSING. On the team link the rows are the named person's ("who"); without a name nobody is nagged.
async function recapReminder(name: string, rawArgs: JsonMap, member: string): Promise<string> {
  try {
    const target = activityTarget(name, rawArgs);
    if (!target) return "";
    const person = isTeamLink(member) ? cleanWho(rawArgs?.who) : member;
    if (!person) return "";
    const since = new Date(); since.setUTCHours(0, 0, 0, 0);
    let q = db().from("hf_activity").select("tool,summary,ok,client,created_at").eq("member_name", member).gte("created_at", since.toISOString());
    if (isTeamLink(member)) q = q.ilike("who", person);
    const { data } = await q.order("created_at", { ascending: false }).limit(1000);
    return pendingRecapNote([...(data || [])].reverse(), target.client);
  } catch (_e) {
    return "";
  }
}

async function runTool(name: string, rawArgs: JsonMap, member: string, advisorOk: () => Promise<boolean> = async () => false, passOf: () => Promise<string | null> = async () => null): Promise<string> {
  const args = forgiveArgs(name, rawArgs) as JsonMap;
  // A malformed cap stops new spending only; job checks, details and imports keep working.
  const BAD_CAP = "The monthly budget setting (HF_MONTHLY_CAP_USD) is not a valid dollar amount, so nothing new can be made. Ask the account owner.";
  const cap = CAP_USD ?? 0;
  // The guide list for start_here; a failed read leaves it out, never fails start_here.
  const guideList = async (): Promise<string> => {
    try {
      const index = guideIndex(latestGuides(await readGuides()));
      return index ? `\n\nTeam guides (call guide with the topic before that kind of task, and follow it):\n${index}` : "";
    } catch (_e) {
      return "";
    }
  };
  const budget = async (): Promise<string> => {
    if (CAP_USD === null) return BAD_CAP;
    const spent = await monthSpend();
    return `Team budget this month: ${money(spent)} of ${money(cap)} used, ${money(Math.max(0, cap - spent))} left. (Dollars only: GPT Image via SyncMate, voice, music and Gemini; Higgsfield plan credits are not money and are not counted.)`;
  };
  const needModel = (): string | null => {
    const id = String(args.model || "").trim();
    return BY_ID.has(id) ? id : null;
  };
  // Who is recorded as the maker: the person's own name on a personal link; on
  // the shared team link, "<first name> (team)" when "who" is given.
  const author = authorFor(member, args.who);
  // On the shared team link a brain save must name the person; refused before
  // anything is read or written.
  const refusal = whoRefusal(member, name, args.who, args);
  if (refusal) return refusal;
  const inputsOf = (): JsonMap => (args.inputs && typeof args.inputs === "object" && !Array.isArray(args.inputs) ? args.inputs as JsonMap : {});

  if (name === "start_here") {
    const list = GO_TO.map((g) => `- ${g.task}: ${g.picks.map((id) => `${BY_ID.get(id)?.name} [${id}]`).join(" or ")}`).join("\n");
    return `Hi, I'm SyncMate, the team's assistant (formerly the Connector). Say a short hello, then offer 3 to 5 things you can do right now, in plain words, only from the list below. Do not mention or offer anything from other connectors (code, GitHub, n8n, ads, Supabase): changing code is Sidney's job. On Slack I only read: what is new or waiting for an answer in a client's own channels (studio_action client_slack); I never send or post.\n\nSyncView cards: I can find any video or thumbnail (studio_action work_items: by client, batch, number, status, or everything assigned to one person) and change who it is assigned to, its status, due date, name, brief, labels and links (card_edit: shows a preview first, and every save can be undone), read and change a client's Calendar the same way, and show who changed what (change_history). Frame.io: upload finished videos (frame_plan, frame_upload) and get a download link for the latest edit (review_notes).\n\nBefore you make, edit or show ANY video, including tutorials, onboarding and internal training videos: 1) read guide video-studio, 2) install the studio with studio_latest, 3) show every review in a Watch Room (guide watch-room). Never edit a video with plain ffmpeg or your own scripts.\n\n${PLAN_NOTE}\n\nI can make images with GPT Image, and videos and other Higgsfield models on the team plan (guide higgsfield-plan), plus saved team recipes (use recipes). Older go-to picks, kept for model names only:\n${list}\n\nThere are more options per task: use find_models.\nPrices apply only to what SyncMate makes itself with GPT Image: price_check gives the exact figure. Anything made on the Higgsfield plan has no price card and no "say go" (plan credits are not money).\nInput photos, videos and audio must be public links; import_file converts Drive and Dropbox links.\n\nClient knowledge (the Synchro Brain): whenever a client is named, or someone asks \"what does X want\", call client_brain first, without being asked. When someone says something new and lasting about a client (a preference, a decision, a date, a change of direction) or says \"add this to X's brain\", call brain_change and confirm in one line. Not for notes about one video. ${ASK_ONLY_ODD}${isTeamLink(member) ? `\n\n${TEAM_START_NOTE}` : ""}${await guideList()}\n\n${await budget()}`;
  }

  // The syncexplain guide also hands out the newest slide script (syncexplain.mjs).
  if (name === "guide" && cleanTopic(args.topic).replace(/-/g, "") === "syncexplain") {
    const rows = await readGuides().catch(() => [] as JsonMap[]);
    const topic = findGuide(latestGuides(rows), cleanTopic(args.topic))?.topic;
    if (topic) {
      return await withScriptLinks(topic, guideReply(rows, args.topic), {
        read: async (path: string) => {
          const r = await gh(`contents/${path}?ref=${encodeURIComponent(Deno.env.get("BRAIN_BRANCH") || "main")}`, true);
          if (!r.ok) throw new Error("the Brain answered " + r.status);
          return await r.text();
        },
        store: (body: string) => storeAnswer(body, "js"),
      });
    }
  }

  if (name === "guide") {
    try {
      return guideReply(await readGuides(), args.topic);
    } catch (e) {
      return "Could not read the team guides (" + (e as Error).message + "). Carry on with start_here and the connector's own instructions.";
    }
  }

  if (name === "find_models") {
    const category = String(args.category || "").trim();
    const models = ALL_MODELS.filter((m) => !category || m.category === category);
    if (!models.length) return `No models in "${category}". Kinds: ${[...new Set(ALL_MODELS.map((m) => m.category))].join(", ")}.`;
    return models.map((m) => `- ${m.name} [${m.id}] (${m.category})${m.notes[0] ? ": " + m.notes[0] : ""}`).join("\n");
  }

  if (name === "model_details") {
    if (asksSwitchedOff(args.model)) return SWITCHED_OFF_TEXT.replace("; here is its price.", ".") + "\n\n" + describeModel("openai/gpt-image");
    const id = needModel();
    return id ? describeModel(id) : "Unknown model. Use find_models for the exact ids.";
  }

  if ((name === "price_check" || name === "create") && asksSwitchedOff(args.model)) {
    // Never a silent switch: the GPT Image card is shown and nothing is made
    // until the person says go to it.
    const gpt = gptImageInputs(inputsOf());
    const problems = validate(BY_ID.get("openai/gpt-image")!.schema as Schema, gpt);
    if (problems.length) return SWITCHED_OFF_TEXT + "\n\nFix these settings first:\n- " + problems.join("\n- ") + "\n\n" + describeModel("openai/gpt-image");
    const est = await estimate("openai/gpt-image", gpt);
    if ("error" in est) return SWITCHED_OFF_TEXT + "\n\nGPT Image could not be priced: " + est.error;
    return SWITCHED_OFF_TEXT + (name === "create" ? " Nothing was made." : "") + "\n\n" + planCard("openai/gpt-image", gpt, est.usd) + "\n" + await budget()
      + "\n\nSay go, or tell me what to change. (After go, call create with model openai/gpt-image and these settings: " + JSON.stringify(gpt) + ".)";
  }

  if (name === "price_check" || name === "create") {
    const id = needModel();
    if (!id) return "Unknown model. Use find_models for the exact ids.";
    if (!isDirect(id)) return planRouteAnswer(name, id);
    const inputs = inputsOf();
    const problems = validate(BY_ID.get(id)!.schema as Schema, inputs);
    if (problems.length) return "Fix these settings first:\n- " + problems.join("\n- ") + "\n\n" + describeModel(id);
    let est = await estimate(id, inputs);
    let quoted = false;
    if ("error" in est && est.error.includes("cannot read")) {
      const q = Number(args.quoted_usd);
      if (!(q > 0)) return "Higgsfield could not price this request: " + est.error
        + `\n\nWork the price out yourself from that description (use the settings above; assume a 16:9 frame when unsure; round up), then call price_check again with quoted_usd set to it (at most $${MAX_QUOTED_USD}). Do not switch models just because of this.`;
      if (q > MAX_QUOTED_USD) return `A worked-out price over $${MAX_QUOTED_USD} is not accepted. Lower the length or quality, or pick a model with an exact price.`;
      est = { usd: Math.ceil(q * 100) / 100 };
      quoted = true;
    }
    if ("error" in est) return "Higgsfield could not price this request: " + est.error;
    const note = quoted ? "\n(Estimated from Higgsfield's pricing rules, since it gave no exact number; the real charge may differ slightly.)" : "";
    if (name === "price_check") return planCard(id, inputs, est.usd) + note + "\n" + await budget() + "\n\nSay go, or tell me what to change.";
    if (CAP_USD === null) return BAD_CAP;

    return (await submitJob(author, id, inputs, est.usd, cap)).text;
  }

  if (name === "check_job" || name === "check_video") return await checkJob(String(args.job_id || "").trim());

  if (name === "wait_for_job") {
    const ids = [...(args.job_id ? [String(args.job_id)] : []), ...(Array.isArray(args.job_ids) ? args.job_ids.map(String) : [])]
      .map((x) => x.trim()).filter(Boolean).slice(0, 25);
    if (!ids.length) return "Give the job_id (or job_ids) to wait for.";
    const pending = (t: string) => t.startsWith("Still working");
    const started = Date.now();
    let results = await Promise.all(ids.map((j) => checkJob(j)));
    while (results.some(pending) && Date.now() - started < WAIT_MS) {
      await new Promise((r) => setTimeout(r, 6000));
      results = await Promise.all(ids.map((j, i) => pending(results[i]) ? checkJob(j) : Promise.resolve(results[i])));
    }
    const { data: rows } = await db().from("hf_generations").select("request_id,created_at").in("request_id", ids);
    const since = new Map((rows || []).map((r) => [String(r.request_id), Date.parse(String(r.created_at))]));
    const mins = (j: string) => since.has(j) ? Math.max(0, Math.round((Date.now() - since.get(j)!) / 60000)) : null;
    const lines = ids.map((j, i) => {
      const m = mins(j);
      const t = pending(results[i]) && m !== null ? results[i].replace(/Check again.*$/, `Running for ${m} min so far.`) : results[i];
      return ids.length > 1 ? `${i + 1}. [${j}] ${t}` : t;
    });
    const left = results.filter(pending).length;
    return lines.join("\n\n") + (left
      ? `\n\n${left} still in progress. Give the person a one-line update (what is running and for how long), then call wait_for_job again right away. Keep going until it finishes; only stop after 30 minutes, and then say it is still queued at Higgsfield and they can ask you to keep waiting.`
      : "");
  }

  if (name === "check_jobs") {
    const ids = (Array.isArray(args.job_ids) ? args.job_ids : []).map((x) => String(x).trim()).slice(0, 25);
    if (!ids.length) return "Give the job_ids to check.";
    const results = await Promise.all(ids.map(async (j, i) => `${i + 1}. [${j}] ${await checkJob(j)}`));
    return results.join("\n\n");
  }

  if (name === "recipes") {
    return RECIPES.map((r) => `- ${r.name} [${r.key}], for ${r.forWho}: ${r.summary}\n  Models: ${r.models.map((m) => BY_ID.get(m)?.name || m).join(", ")}`).join("\n")
      + "\n\nUse recipe_plan to price a recipe, then run_recipe after they say go.";
  }

  if (name === "recipe_plan" || name === "run_recipe") {
    const recipe = RECIPE_BY_KEY.get(String(args.recipe || ""));
    if (!recipe) return "Unknown recipe. Use recipes to see them.";
    if (!recipe.build) return `${recipe.name}\n\n${recipe.guide}`;
    // Nano Banana asked for by name: plan the recipe on GPT Image instead, say
    // so, and run nothing until the person says go to that plan.
    const off = asksSwitchedOff(args.model);
    if (off && !recipe.models.includes("openai/gpt-image")) return SWITCHED_OFF_TEXT.replace("; here is its price.", ".") + ` This recipe runs on: ${recipe.models.join(", ")}.`;
    const model = off ? "openai/gpt-image" : String(args.model || recipe.models[0]);
    if (!recipe.models.includes(model)) return `This recipe runs on: ${recipe.models.join(", ")}.`;
    if (!isDirect(model)) return planRouteAnswer(name, model);
    const images = (Array.isArray(args.images) ? args.images : []).map((x) => String(x).trim()).filter(Boolean);
    if (!images.length) return "Give one or more image links (Drive, Dropbox or any public link).";
    if (images.length > MAX_BATCH) return `At most ${MAX_BATCH} images per batch.`;
    const notes = String(args.notes || "").trim();
    const aspect = String(args.aspect_ratio || "").trim();
    const sample = recipe.build(model, images[0], notes, aspect);
    const problems = validate(BY_ID.get(model)!.schema as Schema, sample);
    if (problems.length) return "Fix these first:\n- " + problems.join("\n- ");
    const est = await estimate(model, sample);
    if ("error" in est) return "Higgsfield could not price this: " + est.error;
    const total = est.usd * images.length;
    if (name === "recipe_plan" || off) {
      return [
        ...(off ? [SWITCHED_OFF_TEXT + (name === "run_recipe" ? " Nothing was run." : ""), ""] : []),
        `Plan: ${recipe.name}`,
        `- Model: ${BY_ID.get(model)!.name}${recipe.models.length > 1 ? `  [other options: ${recipe.models.filter((m) => m !== model).map((m) => BY_ID.get(m)?.name).join(", ")}]` : ""}`,
        `- Images: ${images.length}`,
        notes ? `- Extra instruction: "${notes}"` : "- Extra instruction: none",
        `- Output: ${model === "openai/gpt-image" ? "same shape as each screenshot, medium quality" : "same shape as each screenshot, 2K"}`,
        `- Price: ${money(est.usd)} each, ${money(total)} total`,
        await budget(),
        "",
        "Say go, or tell me what to change." + (off ? " (After go, call run_recipe with model openai/gpt-image.)" : ""),
      ].join("\n");
    }
    if (CAP_USD === null) return BAD_CAP;
    const lines: string[] = [];
    for (const [i, link] of images.entries()) {
      let url = link;
      if (!isHostedInput(link)) {
        const imported = await importFile(link);
        const m = imported.match(/https:\/\/\S+$/m);
        if (!imported.startsWith("Imported") || !m) { lines.push(`${i + 1}. Skipped: ${imported}`); continue; }
        url = m[0];
      }
      const result = await submitJob(author, model, recipe.build(model, url, notes, aspect), est.usd, cap);
      lines.push(`${i + 1}. ${result.jobId ? `job_id: ${result.jobId}` : result.text}`);
      if (result.overCap) { lines.push("Stopped: the monthly budget is reached."); break; }
    }
    return `${recipe.name}: started ${images.length} image(s) at ${money(est.usd)} each.\n${lines.join("\n")}\n\nCheck them all with check_jobs in about 30 seconds.`;
  }

  if (name === "thumbnail_workflow") {
    // The live guide row wins, so a guide change reaches this tool too; the built-in text is the fallback.
    try {
      const rows = await readGuides();
      if (findGuide(latestGuides(rows), "thumbnails")) return guideReply(rows, "thumbnails");
    } catch (_) { /* fall back */ }
    return THUMBNAIL_WORKFLOW;
  }
  if (name === "clients") return await listClients(db());
  if (name === "client_filming_plan") return await withClientCard(db(), String(args.client || ""), await filmingPlan(db(), String(args.client || ""), String(args.month || "")));
  if (name === "client_style") return await withClientCard(db(), String(args.client || ""), await clientStyle(db(), String(args.client || "")));
  // The Advisor rides on client_brain's topic text. Only a personal link whose row says so may read it.
  if (name === "client_brain" && parseAdvisorTopic(String(args.topic || ""))) {
    if (!(await advisorOk())) return ADVISOR_REFUSAL;
    const ref = encodeURIComponent(Deno.env.get("BRAIN_BRANCH") || "main");
    const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/");
    return await advisorRead(String(args.topic || ""), {
      read: async (p: string) => { const r = await gh(`contents/advisor/${enc(p)}?ref=${ref}`, true); return { ok: r.ok, status: r.status, text: r.ok ? await r.text() : "" }; },
      list: async (p: string) => { const r = await gh(`contents/advisor/${enc(p)}?ref=${ref}`); const j = r.ok ? await r.json().catch(() => null) : null; return { ok: r.ok && Array.isArray(j), status: r.status, names: Array.isArray(j) ? j.map((i: { name: string }) => String(i.name)) : [] }; },
    });
  }
  // The handbook is also reachable through the existing topic and fact_id fields, so a chat that has not refreshed its tool list can still use it.
  const handbookTopic = /^\s*handbook(?::\s*([^\s].*))?\s*$/i.exec(String(args.topic || ""));
  if (name === "client_brain" && (String(args.handbook || "").trim() || handbookTopic)) return await handbookRead(String(args.handbook || (handbookTopic && handbookTopic[1]) || "start"));
  if (name === "client_brain") {
    const brainText = await clientBrain(db(), String(args.client || ""), String(args.topic || ""), askerFor(member, args.who, args.summary));
    if (/^Which client\?/.test(brainText)) return brainText;
    return withSavedLook(brainText, await savedProfileText(db(), String(args.client || "")));
  }
  const handbookFact = /^\s*handbook:\s*([^\s].*)$/i.exec(String(args.fact_id || ""));
  if (name === "brain_change" && (String(args.handbook_page || "").trim() || handbookFact)) return await handbookChange(String(args.handbook_page || (handbookFact && handbookFact[1])), String(args.what_changed || ""), handbookFact ? "" : String(args.fact_id || ""), author);
  if (name === "brain_change") return await brainChange(db(), String(args.client || ""), String(args.what_changed || ""), String(args.fact_id || ""), author, String(args.question_id || ""));

  if (name === "import_file") return await importFile(String(args.link || "").trim());
  if (name === "voice_cleanup") return await voiceCleanup(args, voiceDeps(author));

  // Approvals land after the upload, so a look can become due between two reads. Never blocks the read.
  if (name === "studio_profile") await learnLooks(lookDeps(author), String(args.client || "").replace(/\s+older notes\s*$/i, "")).catch(() => {});
  if (name === "studio_profile") return await withClientCard(db(), String(args.client || "").replace(/\s+older notes\s*$/i, ""), await studioProfile(db(), String(args.client || "")));
  if (name === "studio_profile_save") return await studioProfileSave(db(), String(args.client || ""), args.profile, args.replace === true, author);
  if (name === "studio_transcribe") return await studioTranscribe(args, transcribeDeps(author));
  // The filming plan pipeline is only for the people on fp_settings
  // "pipeline_users" (read now), never the shared team link (users.mjs).
  // studio and studio_latest stay open to everyone.
  const filmingPlanTool = name === "pipeline_pass" ||
    (name === "toolkit_latest" && String(args.name || "").trim().toLowerCase() === "filming-plan");
  if (filmingPlanTool) {
    const gate = await pipelineGate(fpSetting, { member, teamLink: isTeamLink(member) });
    if (gate) return gate.text;
  }
  if (name === "pipeline_pass") {
    return await pipelinePass(db(), { member, author, teamLink: isTeamLink(member), client: String(args.client || ""), target: args.target });
  }

  if (name === "studio_latest") {
    return await studioLatest(studioStore(), { member, who: isTeamLink(member) ? cleanWho(args.who) : "" });
  }
  if (name === "toolkit_latest") {
    return await toolkitLatest(studioStore(), String(args.name || ""), { member, who: isTeamLink(member) ? cleanWho(args.who) : "" });
  }

  if (name === "client_record") return await clientRecord(recordDeps(), String(args.client || ""));
  if (name === "studio_action") return await withPendingSaveNote(member, args, await withActionCard(db(), args, await studioAction({ hookBrief: hookBriefDeps, reviewNotes: videoCardDeps, calendar: calendarDeps, calendarRead: () => calendarReadDeps(member, isTeamLink(member), () => frameAccessFor(member, args.who, passOf)), slackRead: () => slackReadDeps(member, args.who), calendarEdit: () => calendarEditDeps(member, isTeamLink(member), args.who, () => frameAccessFor(member, args.who, passOf)), calendarMarks: () => calendarMarksDeps(member, isTeamLink(member), args.who, () => frameAccessFor(member, args.who, passOf)), calendarTrial: () => calendarTrialDeps(member, isTeamLink(member), args.who, () => frameAccessFor(member, args.who, passOf)), watchOrder: watchOrderDeps, changes: () => changeHistoryDeps(() => frameAccessFor(member, args.who, passOf)), cardEdit: () => cardEditDeps(member, args.who, () => frameAccessFor(member, args.who, passOf)), frameWrite: () => frameWriteDeps(member, isTeamLink(member), () => frameAccessFor(member, args.who, passOf)), sounds: () => soundDeps(), queue: () => reviewQueueDeps(member, isTeamLink(member), () => frameAccessFor(member, args.who, passOf)), gaps: () => saveGapsDeps(member, isTeamLink(member)), reviewDecide: () => reviewDecideDeps(member), graphicBot: () => graphicBotDeps(), editBot: editBotDeps, graphicKit: () => graphicKitDeps(), pizarra: () => pizarraDeps(member, author), tools: () => sharedToolDeps(author), guides: () => guideSaveDeps(), checkins: (a: JsonMap) => checkinDeps(callerName(member, args.who, a?.name), args.summary), trials: () => trialDeps(author, member, isTeamLink(member)), trialRequests: () => trialRequestDeps(author), watch: () => watchDeps(author), vidiq: () => vidiqDeps(author), music: () => musicDeps(author), vault: () => vaultDeps(passOf, args.who, member), storage: () => storageDeps(), looks: () => lookDeps(author) }, args.action, args.args)));
  if (name === "feedback_note") return await feedbackNote(recordDeps(), args, author);
  if (name === "feedback_notes") return await feedbackNotes(recordDeps(), args, { member, teamLink: isTeamLink(member) });

  if (name === "get_upload_link") {
    const type = String(args.content_type || "");
    if (!Object.values(UPLOAD_TYPES).includes(type)) return "Unsupported content_type.";
    const up = await uploadLink(type);
    if ("error" in up) return "Could not prepare the upload: " + up.error;
    return JSON.stringify({ upload_url: up.upload_url, upload_headers: up.upload_headers, public_url: up.public_url, expires: "in 1 hour" });
  }

  if (name === "team_usage") {
    const { data } = await db()
      .from("hf_generations")
      .select("created_at,member_name,model,est_cost_usd,status,prompt,params")
      .order("created_at", { ascending: false })
      .limit(15);
    const lines = (data || []).map((r) =>
      `${String(r.created_at).slice(0, 10)}  ${r.member_name}  ${r.model}  ${Number((r.params as JsonMap | null)?.est_credits) > 0 ? `${Math.round(Number((r.params as JsonMap).est_credits)).toLocaleString("en-US")} credits (plan)` : money(Number(r.est_cost_usd))}  ${r.status}  "${String(r.prompt).slice(0, 60)}"`
    );
    return `${await budget()}\n${await elevenCreditsLine()}\n\nRecent jobs:\n${lines.join("\n") || "none yet"}`;
  }

  return "Unknown tool: " + name;
}

// ---- JSON-RPC over HTTP --------------------------------------------------

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

function rpcError(id: unknown, code: number, message: string): Response {
  return reply({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
}

// The activity log (hf_activity): service role only, one row per tools/call.
// Every version of every guide; the newest per topic is live (guides.mjs).
async function readGuides(): Promise<JsonMap[]> {
  const { data, error } = await db().from("hf_guides").select("topic,body,created_at").order("created_at", { ascending: false }).limit(1000);
  if (error) throw new Error(error.message);
  return (data || []) as JsonMap[];
}

// The studio bucket (private, read only here) and its download log
// (hf_studio_downloads: service role only, one row per studio_latest call).
function studioStore() {
  const bucket = () => db().storage.from(STUDIO_BUCKET);
  return {
    exists: async (name: string): Promise<boolean> => {
      // A toolkit's files sit in its folder ("filming-plan/latest.json"); the studio's at the top.
      const cut = name.lastIndexOf("/");
      const folder = cut < 0 ? "" : name.slice(0, cut);
      const base = name.slice(cut + 1);
      const { data, error } = await bucket().list(folder, { search: base, limit: 100 });
      if (error) throw new Error(error.message);
      return (data || []).some((o) => o.name === base);
    },
    readText: async (name: string): Promise<string> => {
      const { data, error } = await bucket().download(name);
      if (error || !data) throw new Error(error?.message || "empty file");
      return await data.text();
    },
    sign: async (name: string, seconds: number): Promise<string> => {
      const { data, error } = await bucket().createSignedUrl(name, seconds, { download: true });
      if (error || !data?.signedUrl) throw new Error(error?.message || "no link returned");
      return data.signedUrl;
    },
    log: (row: JsonMap) => {
      background(logActivity(async (r: JsonMap) => {
        const { error } = await db().from("hf_studio_downloads").insert(r);
        if (error) throw new Error(error.message);
      }, row));
    },
  };
}

// The filming pipeline record and notes (fp_files, fp_batch_counter,
// fp_feedback_notes: service role only). client_record never reads a body.
// studio_action "trial_reels" (trialreels.mjs): the log, one row per version, in
// studio_trial_versions (service role only). A missing table answers { missing: true }
// so the action says the log is not switched on instead of failing.
// studio_action "watch_video" (watchvideo.mjs): Gemini watches a video. Costs are
// hf_generations rows (model google/...), so team_usage and the main cap see them.
function watchDeps(author: string) {
  return {
    env: (k: string) => Deno.env.get(k), fetch, publicHost, directLink, author,
    frameFile: (link: string) => frameFileOf(link, { part: "video", strict: true }),
    uuid: () => crypto.randomUUID(),
    timeout: (ms: number) => AbortSignal.timeout(ms),
    sleep: (ms: number) => new Promise((r) => setTimeout(r, ms)),
    geminiSpent: async () => {
      const start = new Date(); start.setUTCDate(1); start.setUTCHours(0, 0, 0, 0);
      const { data, error } = await db().from("hf_generations").select("est_cost_usd")
        .eq("model", GEMINI_ROW_MODEL).gte("created_at", start.toISOString())
        .not("status", "in", "(failed,nsfw,canceled,submit_failed)");
      if (error) throw new Error("Could not read the Gemini budget: " + error.message);
      return (data || []).reduce((t: number, r: JsonMap) => t + Number(r.est_cost_usd || 0), 0);
    },
    reserve: async (p: JsonMap) => {
      if (CAP_USD === null) return null;
      const { data, error } = await db().rpc("hf_reserve_generation", {
        p_member: p.member, p_model: p.model, p_prompt: p.prompt, p_params: p.params,
        p_cost: p.cost, p_cap: CAP_USD, p_idem_key: p.idemKey,
      });
      return error || !data ? null : data as JsonMap;
    },
    settle: async (id: number, fields: JsonMap) => {
      await db().from("hf_generations").update({ ...fields, updated_at: new Date().toISOString() }).eq("id", id);
    },
  };
}

// studio_action "vidiq" (vidiq.mjs): the shared vidIQ research key. Every call is a row in hf_generations
// (model vidiq/<tool>, no dollars, params.credits = the credits vidIQ takes from its monthly allowance).
function vidiqDeps(author: string) {
  return {
    env: (k: string) => Deno.env.get(k), fetch, author,
    timeout: (ms: number) => AbortSignal.timeout(ms),
    creditsUsed: async () => {
      const start = new Date(); start.setUTCDate(1); start.setUTCHours(0, 0, 0, 0);
      let total = 0;
      for (let from = 0; ; from += 1000) { // lessons rule 12: page through every row
        const { data, error } = await db().from("hf_generations").select("params").like("model", "vidiq/%")
          .gte("created_at", start.toISOString()).neq("status", "failed").order("id").range(from, from + 999);
        if (error) throw new Error("Could not read the vidIQ credits: " + error.message);
        for (const r of data || []) total += Number((r.params as JsonMap)?.credits || 0);
        if (!data || data.length < 1000) break;
      }
      return total;
    },
    log: async (r: JsonMap) => {
      await db().from("hf_generations").insert({
        member_name: r.member || "team", model: "vidiq/" + r.tool, prompt: String(r.prompt || "").slice(0, 500),
        params: { ...(r.params as JsonMap), credits: r.credits }, est_cost_usd: 0, status: r.status, error: r.error || null,
      });
    },
  };
}

// Automatic activity line in the client's Client Vault (vaultlog.mjs). Quiet on every failure. HF_VAULT_ACTIVITY=off turns it off.
async function logClientActivity(name: string, rawArgs: JsonMap, member: string, passOf: () => Promise<string | null>): Promise<void> {
  try {
    if (!activityTarget(name, rawArgs)) return;
    const who = callerName(member, rawArgs?.who);
    const deps = { ...vaultDeps(passOf, who), timeout: (ms: number) => AbortSignal.timeout(Math.min(ms, 8000)) };
    await logVaultActivity({
      enabled: String(Deno.env.get("HF_VAULT_ACTIVITY") || "").toLowerCase() !== "off",
      vault: (action: string, a: JsonMap) => vault(deps, action, a),
      resolve: async (t: { client: string }) => (await findVaultClient(db(), t.client)).slug || null,
      who,
    }, name, rawArgs);
  } catch { /* quiet */ }
}

// Storage report (storagereport.mjs): read only. The Monday note goes to the owner's own Slack DM, only from the
// scheduled call, which carries the same key as the daily vault check.
const STORAGE_NOTE_TO = "U0ACW93FS30";
// lookauto.mjs: what was delivered and learned, one private JSON file per client in graphic-kits.
function lookDeps(author: string) {
  const box = () => db().storage.from("graphic-kits");
  const path = (slug: string) => `look-learned/${slug}.json`;
  const approvedStates = new Set(["client_approval", "approved", "scheduled", "posted"]);
  const ok = (v: unknown) => approvedStates.has(String(v || "").toLowerCase().replace(/\s+/g, "_"));
  return {
    by: author,
    profile: (client: string) => liveLook(db(), client),
    load: async (slug: string) => {
      const { data, error } = await box().download(path(slug));
      if (data) return JSON.parse(await data.text());
      // Only "no such file" starts fresh; any other failure must not overwrite what is there.
      const { data: list, error: listErr } = await box().list("look-learned", { search: `${slug}.json` });
      if (listErr || (list || []).some((f: { name: string }) => f.name === `${slug}.json`)) throw new Error(`Could not read the learned looks: ${error?.message || "no answer"}`);
      return null;
    },
    save: async (slug: string, state: unknown) => {
      const { error } = await box().upload(path(slug), new TextEncoder().encode(JSON.stringify(state)), { contentType: "application/json", upsert: true });
      if (error) throw new Error(`Could not keep the learned looks: ${error.message}`);
    },
    approved: async (slug: string, ids: string[]) => {
      const out = new Set<string>();
      const cards = await db().from("calendar_posts").select("id,video_status").eq("client", slug).in("id", ids);
      const work = await db().from("deliverables").select("id,status").eq("client_slug", slug).in("id", ids);
      for (const r of cards.data || []) if (ok(r.video_status)) out.add(String(r.id));
      for (const r of work.data || []) if (ok(r.status)) out.add(String(r.id));
      return out;
    },
    file: async (client: string, settings: Record<string, unknown>, who: string) =>
      await saveLook(db(), client, settings, who),
  };
}

function storageDeps() {
  return {
    data: async () => {
      const { data, error } = await db().rpc("vault_storage_report");
      if (error) throw new Error(error.message);
      return data;
    },
    keyOk: async (k: string) => {
      const { data, error } = await db().rpc("vault_watch_key_ok", { k });
      return !error && data === true;
    },
    send: async (text: string) => {
      const token = Deno.env.get("SLACK_BOT_TOKEN");
      if (!token) return "no_token";
      const res = await fetch("https://slack.com/api/chat.postMessage", {
        method: "POST",
        headers: { "content-type": "application/json; charset=utf-8", authorization: `Bearer ${token}` },
        body: JSON.stringify({ channel: STORAGE_NOTE_TO, text }),
        signal: AbortSignal.timeout(15000),
      });
      const out = await res.json().catch(() => ({}));
      return out.ok ? "sent" : String(out.error ?? res.status);
    },
  };
}

// The Client Vault is its own edge function; it checks the caller's own pass, so the pass goes on (never a service key).
function vaultDeps(pass: () => Promise<string | null>, who: unknown, member = "") {
  return {
    // Footage links: the connector checks names before the vault links them, and unlinks with a logged undo.
    cards: async (slug: string) => {
      // Every page: a name is only unique when all of the client's cards were looked at.
      const all: JsonMap[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await db().from("calendar_posts").select("id,name,scheduled_date,status").eq("client", slug).ilike("name", "Video %").order("id").range(from, from + 999);
        if (error) throw new Error(error.message);
        all.push(...(data || []));
        if (!data || data.length < 1000) return all;
      }
    },
    shoot: async (slug: string, shoot: string) => {
      const { data, error } = await db().from("client_vault_shoots").select("card_ids").eq("client", slug).eq("shoot", shoot).maybeSingle();
      if (error) throw new Error(error.message);
      return data;
    },
    // Writes only over the list that was read, so two changes at once cannot drop each other's.
    setShoot: async (slug: string, shoot: string, ids: string[], was: string[]) => {
      const { data, error } = await db().from("client_vault_shoots").update({ card_ids: ids }).eq("client", slug).eq("shoot", shoot)
        .contains("card_ids", was).containedBy("card_ids", was).select("shoot");
      if (error) throw new Error(error.message);
      return !!data?.length;
    },
    log: changeLogDeps(member, who, true),
    pass, who: typeof who === "string" ? who : null,
    url: String(Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "") + "/functions/v1/client-vault",
    fetch, timeout: (ms: number) => AbortSignal.timeout(ms),
    // A client's normal name -> the slug the vault files are kept under (vault.mjs uses it when the vault does not know the name).
    findClient: (c: string) => findVaultClient(db(), c),
  };
}

function trialDeps(author: string, member = "", teamLink = false) {
  const supabaseUrl = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const roleKey = String(Deno.env.get("ROLE_KEY_SMM") || "").trim();
  const serviceKey = String(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "");
  const gone = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(String(e.message)));
  const fail = (what: string, e: { message?: string } | null) => new Error(`Could not ${what}: ${e?.message || "no answer"}`);
  return {
    author,
    // "New cut ready" on a card's version, through the trial-reels function itself (action version_new_cut, part video),
    // the same call SyncView's button makes, under the member's own name (as calendar_trial_only does).
    newCut: async (q: { client: string; post_id: string; letter: string; by_bot: boolean }) => {
      if (!roleKey || !supabaseUrl || teamLink) return { ok: false, error: "no SyncView key here" };
      // Personal filming plan links only, and the calendar edit switch.
      if ((await pipelineGate(fpSetting, { member: member || author, teamLink })) !== null || !(await calendarEditOn())) return { ok: false, error: "calendar editing is off for this member" };
      // The card's own client slug (the log's client text may be spelled differently).
      const { data: cardRow, error: cardErr } = await db().from("calendar_posts").select("client").eq("id", q.post_id).limit(1);
      if (cardErr || !cardRow || !cardRow[0]) return { ok: false, error: "card not found" };
      const slug = String((cardRow[0] as JsonMap).client || "");
      const actor = String(member || author || "").trim() || String(await fpSetting("review_bot_actor") || "").trim();
      if (!actor) return { ok: false, error: "no name to save under" };
      const who = await calendarWriter(member, teamLink, roleKey);
      const r = await fetch(supabaseUrl + "/functions/v1/trial-reels", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", apikey: serviceKey, Authorization: "Bearer " + serviceKey, "x-syncview-key": who.key, "x-syncview-actor": who.rosterName || actor, "x-syncview-role": who.role, "x-syncview-source": "calendar" },
        body: JSON.stringify({ action: "version_new_cut", client: slug, post_id: q.post_id, letter: q.letter, part: "video", ...(q.by_bot ? { by: "trial_bot" } : {}) }),
        signal: AbortSignal.timeout(25000),
      });
      const j = await r.json().catch(() => ({})) as JsonMap;
      return { ok: r.ok && j.ok === true, error: j.error ? String(j.error) : r.ok ? undefined : "status " + r.status };
    },
    // The card's client slug, by its id (trialreels.mjs saves a card's versions under it). Null when there is no such card.
    cardClient: async (postId: string) => {
      const { data, error } = await db().from("calendar_posts").select("client").eq("id", postId).limit(1);
      if (error) return null;
      return (data && data[0] && String((data[0] as JsonMap).client || "")) || null;
    },
    insert: async (rows: JsonMap[]) => {
      let { error } = await db().from("studio_trial_versions").insert(rows);
      // post_id and deliverable_id arrive with SyncView's migration; either merge order is safe.
      const noCol = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42703" || e.code === "PGRST204") && /post_id|deliverable_id/.test(String(e.message));
      if (noCol(error)) ({ error } = await db().from("studio_trial_versions").insert(rows.map(({ post_id: _p, deliverable_id: _d, ...r }) => r)));
      if (gone(error)) return { missing: true };
      if (error && (error as { code?: string }).code === "23505") return { duplicate: true };
      if (error) throw fail("log the trial versions", error);
      return {};
    },
    list: async (q: { client: string; batch: string | null; video: string | null }) => {
      let s = db().from("studio_trial_versions").select("*");
      // No client: all of them that are not finished, the test client left out.
      s = q.client ? s.ilike("client", q.client) : s.in("status", ["waiting", "approved", "change asked", "on trial"]).not("client", "ilike", "sidney%laruel");
      if (q.batch) s = s.eq("batch", q.batch);
      if (q.video) s = s.eq("video", q.video);
      const { data, error } = await s.order("created_at", { ascending: false }).order("letter").limit(100);
      if (gone(error)) return { missing: true };
      if (error) throw fail("read the trial versions", error);
      return data || [];
    },
    get: async (id: string) => {
      const { data, error } = await db().from("studio_trial_versions").select("*").eq("id", id).maybeSingle();
      if (gone(error)) return { missing: true };
      if (error) throw fail("read the trial version", error);
      return data;
    },
    find: async (q: { client: string; batch: string; video: string; letter: string }) => {
      const { data, error } = await db().from("studio_trial_versions").select("*").eq("client", q.client).eq("batch", q.batch).eq("video", q.video).eq("letter", q.letter).maybeSingle();
      if (gone(error)) return { missing: true };
      if (error) throw fail("read the trial version", error);
      return data;
    },
    findByPost: async (q: { post_id: string; letter: string }) => {
      const { data, error } = await db().from("studio_trial_versions").select("*").eq("post_id", q.post_id).eq("letter", q.letter).order("created_at").limit(1);
      if (gone(error)) return { missing: true };
      // No post_id column yet means no card has seeded a row.
      if (error && (error.code === "42703" || /post_id/.test(String(error.message)))) return null;
      if (error) throw fail("read the trial version", error);
      return (data && data[0]) || null;
    },
    update: async (id: string, patch: JsonMap) => {
      const { data, error } = await db().from("studio_trial_versions").update(patch).eq("id", id).select("*").maybeSingle();
      if (gone(error)) return { missing: true };
      if (error) throw fail("update the trial version", error);
      return data;
    },
    // The card's switch row, for the gates around the card (trialreels.mjs cardFollowsV2). Before SyncView's rules
    // column exists there is nothing to gate: null, the log works as before.
    cardRules: async (postId: string) => {
      const { data, error } = await db().from("trial_reel_cards").select("rules,enabled,scheduled_at").eq("post_id", postId).limit(1);
      if (error && (error.code === "42703" || gone(error))) return null;
      if (error) throw fail("read the card's trial switch", error);
      return (data && data[0]) || null;
    },
    // A trial_runner request for this card that is working now (claimed in the last 24 hours): lets the trial bot add B to E
    // on a card on the v2 rules (trialreels.mjs). Quiet false when the queue or its post_id column is not there yet.
    runnerClaim: async (postId: string) => {
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const { data, error } = await db().from("studio_trial_requests").select("id").eq("post_id", postId).eq("status", "working").gte("updated_at", since).limit(1);
      if (error && (error.code === "42703" || gone(error))) return false;
      if (error) throw fail("read the trial runner claim", error);
      return !!(data && data[0]);
    },
    // SyncView's trial_versions_v2 switch for this client ({all: true} or {clients: [slug, ...]}).
    v2On: async (client: string) => {
      const { data, error } = await db().from("syncview_runtime_flags").select("value").eq("key", "trial_versions_v2").maybeSingle();
      if (error) throw fail("read the trial switch", error);
      const v = (data && (data as JsonMap).value) as JsonMap | null;
      if (!v || typeof v !== "object" || Array.isArray(v)) return false;
      if (v.all === true) return true;
      const slug = (s: unknown) => String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9&]/g, "");
      return Array.isArray(v.clients) && (v.clients as unknown[]).some((c) => slug(c) === slug(client));
    },
  };
}

// studio_action "request_trials" / "trial_requests" (trialrequests.mjs): the request queue, in
// studio_trial_requests (service role only). A missing table answers { missing: true }.
function trialRequestDeps(author: string) {
  // Posts the Ready / Failed message as the Trial Reels Slack app (trialslack.mjs). The token is a function secret
  // (TRIAL_REELS_SLACK_TOKEN), the channel and the owner to tag come from fp_settings key trial_reels_slack.
  const post = async (a: { kind: string; row: JsonMap; link?: string; reason?: string }) => {
    try {
      const config = (await fpSetting("trial_reels_slack")) as JsonMap | null;
      return await postTrialMessage({ fetchFn: fetch, token: Deno.env.get("TRIAL_REELS_SLACK_TOKEN") || "", config, kind: a.kind, row: a.row, link: a.link, reason: a.reason });
    } catch (_e) {
      return { posted: false, reason: "the Trial Reels Slack settings could not be read" };
    }
  };
  const gone = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(String(e.message)));
  const fail = (what: string, e: { message?: string } | null) => new Error(`Could not ${what}: ${e?.message || "no answer"}`);
  return {
    author,
    post,
    insert: async (row: JsonMap) => {
      const { data, error } = await db().from("studio_trial_requests").insert(row).select("*").maybeSingle();
      if (gone(error)) return { missing: true };
      if (error) throw fail("queue the trial request", error);
      return { row: data };
    },
    findQueued: async (q: { client: string; video_link: string }) => {
      const { data, error } = await db().from("studio_trial_requests").select("*").ilike("client", q.client).eq("video_link", q.video_link).eq("status", "queued").order("created_at", { ascending: false }).limit(1);
      if (gone(error)) return { missing: true };
      if (error) throw fail("read the trial requests", error);
      return (data && data[0]) || null;
    },
    // Runner side (trialrunner in trialrequests.mjs): take the oldest queued row and mark it working in one guarded update.
    claimNext: async () => {
      for (let i = 0; i < 5; i++) {
        const { data, error } = await db().from("studio_trial_requests").select("id").eq("status", "queued").order("created_at", { ascending: true }).limit(1);
        if (gone(error)) return { missing: true };
        if (error) throw fail("read the trial requests", error);
        if (!data || !data[0]) return null;
        const { data: got, error: e2 } = await db().from("studio_trial_requests").update({ status: "working", updated_at: new Date().toISOString() }).eq("id", data[0].id).eq("status", "queued").select("*");
        if (e2) throw fail("claim the trial request", e2);
        if (got && got[0]) return got[0];
      }
      return null;
    },
    get: async (id: string) => {
      const { data, error } = await db().from("studio_trial_requests").select("*").eq("id", id).maybeSingle();
      if (gone(error)) return { missing: true };
      if (error) throw fail("read the trial request", error);
      return data;
    },
    update: async (id: string, patch: JsonMap) => {
      const { data, error } = await db().from("studio_trial_requests").update(patch).eq("id", id).select("*").maybeSingle();
      if (error) throw fail("update the trial request", error);
      return data;
    },
    list: async (q: { id: string | null; status: string | null; limit: number }) => {
      let s = db().from("studio_trial_requests").select("*");
      if (q.id) s = s.eq("id", q.id);
      if (q.status) s = s.eq("status", q.status);
      const { data, error } = await s.order("created_at", { ascending: false }).limit(Math.min(q.limit || 20, 20));
      if (gone(error)) return { missing: true };
      if (error) throw fail("read the trial requests", error);
      return data || [];
    },
  };
}

// Daily check-ins (checkins.mjs): the caller's first name, then the hf_checkins table (service role only).
// A missing table answers { missing: true } so the function can deploy before the migration is applied.
const NO_CHECKIN_NOTE = new Set(["get_upload_link", "check_job", "check_jobs", "wait_for_job"]);
function callerName(member: string, who: unknown, given?: unknown): string {
  if (isTeamLink(member)) return cleanWho(who) || cleanWho(given);
  return cleanWho(member);
}
function checkinDeps(name: string, summary?: unknown) {
  const gone = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(String(e.message)));
  const fail = (what: string, e: { message?: string } | null) => new Error(`Could not ${what}: ${e?.message || "no answer"}`);
  return {
    name,
    summary: typeof summary === "string" ? summary : "",
    get: async (key: string) => {
      const { data, error } = await db().from("hf_checkins").select("*").eq("name_key", key).maybeSingle();
      if (gone(error)) return { missing: true };
      if (error) throw fail("read the check-ins", error);
      return data;
    },
    insert: async (row: JsonMap) => {
      const { error } = await db().from("hf_checkins").insert(row);
      if (gone(error)) return { missing: true };
      if (error) throw fail("save the check-in", error);
    },
    update: async (key: string, patch: JsonMap) => {
      const { error } = await db().from("hf_checkins").update(patch).eq("name_key", key);
      if (error) throw fail("update the check-in", error);
    },
    list: async () => {
      const { data, error } = await db().from("hf_checkins").select("*").limit(1000);
      if (gone(error)) return { missing: true };
      if (error) throw fail("read the check-ins", error);
      return data || [];
    },
  };
}

function guideSaveDeps() {
  return {
    insert: async (row: JsonMap) => {
      const { error } = await db().from("hf_guides").insert(row);
      if (error) throw new Error(`Could not save the guide: ${error.message || "no answer"}`);
    },
    recent: async (topic: string, limit: number) => {
      const { data, error } = await db().from("hf_guides").select("created_at,written_by,body").eq("topic", topic).order("created_at", { ascending: false }).limit(limit);
      if (error) throw new Error(`Could not read the guide history: ${error.message || "no answer"}`);
      return data || [];
    },
  };
}

function sharedToolDeps(author: string) {
  const fail = (what: string, e: { message?: string } | null) => new Error(`Could not ${what}: ${e?.message || "no answer"}`);
  const gone = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(String(e.message)));
  const chk = (what: string, e: { code?: string; message?: string } | null) => { if (gone(e)) throw { missing: true }; if (e) throw fail(what, e); };
  return {
    author,
    get: async (name: string) => {
      const { data, error } = await db().from("hf_tools").select("*").eq("name", name).maybeSingle();
      if (error) throw fail("read the shared tools", error);
      return data;
    },
    insert: async (row: JsonMap) => {
      const { error } = await db().from("hf_tools").insert(row);
      if (error) throw fail("save the shared tool", error);
    },
    update: async (name: string, patch: JsonMap) => {
      const { error } = await db().from("hf_tools").update(patch).eq("name", name);
      if (error) throw fail("update the shared tool", error);
    },
    list: async (client: string | null) => {
      // Every page: tool_list matches the client's name itself, so no row may be cut off before that.
      const rows: JsonMap[] = [];
      for (let from = 0; ; from += 1000) {
        let q = db().from("hf_tools").select("name,what,use,client,member,status,created_at,updated_at");
        if (client) q = q.ilike("client", client);
        const { data, error } = await q.order("updated_at", { ascending: false }).order("name").range(from, from + 999);
        if (error) throw fail("read the shared tools", error);
        rows.push(...((data || []) as JsonMap[]));
        if (!data || data.length < 1000) return rows;
      }
    },
    // Version history (hf_tool_versions). A missing table throws { missing: true }, so saves still work without it.
    latestVersion: async (name: string) => {
      const { data, error } = await db().from("hf_tool_versions").select("version").eq("name", name).order("version", { ascending: false }).limit(1);
      chk("read the tool versions", error); return (data && data[0]) || null;
    },
    insertVersion: async (row: JsonMap) => {
      const { error } = await db().from("hf_tool_versions").insert(row);
      if (error && (error as { code?: string }).code === "23505") return { conflict: true };
      chk("save the tool version", error); return { ok: true };
    },
    versions: async (name: string, limit: number) => {
      const { data, error } = await db().from("hf_tool_versions").select("version,made_by,note,created_at,bundle").eq("name", name).order("version", { ascending: false }).limit(limit);
      chk("read the tool versions", error);
      return (data || []).map((r: JsonMap) => ({ version: r.version, made_by: r.made_by, note: r.note, created_at: r.created_at, size: String(r.bundle || "").length }));
    },
    version: async (name: string, n: number) => {
      const { data, error } = await db().from("hf_tool_versions").select("version,what,use,client,bundle,made_by,note,created_at").eq("name", name).eq("version", n).maybeSingle();
      chk("read the tool version", error); return data;
    },
  };
}

function recordDeps() {
  const fail = (what: string, e: { message?: string } | null) => new Error(`Could not read ${what}: ${e?.message || "no answer"}`);
  return {
    findClient: (q: string) => findClient(db(), q),
    files: async (slug: string) => {
      const { data, error } = await db().from("fp_files").select("name,version,updated_by,updated_at").eq("client_slug", slug);
      if (error) throw fail("the file store", error);
      return data || [];
    },
    nextBatch: async (slug: string) => {
      const { data, error } = await db().from("fp_batch_counter").select("next").eq("client_slug", slug).maybeSingle();
      if (error) throw fail("the batch counter", error);
      return data ? Number(data.next) : null;
    },
    noteExists: async (id: string) => {
      const { data, error } = await db().from("fp_feedback_notes").select("id").eq("id", id).maybeSingle();
      if (error) throw fail("the notes", error);
      return !!data;
    },
    addNote: async (row: JsonMap) => {
      const { data, error } = await db().from("fp_feedback_notes").insert(row).select("id,created_at").single();
      if (error || !data) throw new Error(`Could not save the note: ${error?.message || "no answer"}`);
      return data;
    },
    notes: async ({ since, slug, limit }: { since: string; slug: string | null; limit: number }) => {
      let q = db().from("fp_feedback_notes").select("id,client_slug,title,body,source,follows,member,created_at").gte("created_at", since);
      if (slug) q = q.eq("client_slug", slug);
      const { data, error } = await q.order("created_at", { ascending: true }).limit(limit);
      if (error) throw fail("the notes", error);
      return data || [];
    },
    isPublisher: async (m: string) => {
      const { data, error } = await db().from("fp_publishers").select("member").eq("member", m).maybeSingle();
      if (error) throw fail("the publish list", error);
      return !!data;
    },
    clientNames: () => clientNameMap(db()),
  };
}

// studio_action "review_notes" (videocards.mjs): read only. The card, work item, batch and
// note tables (service role), and Frame.io through the same read-only lookup
// the "Watch here" player uses (../frameio-view/logic.mjs, token from the
// frameio-token key keeper; the token is never returned or logged).
let frameTokens: ReturnType<typeof frameTokenSource> | null = null;
const frameResolved = new Map();
// One Frame.io link, looked up with the team's own access (review_notes and watch_video).
async function frameFileOf(link: string, opts: JsonMap) {
  const supabaseUrl = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const brokerKey = String(Deno.env.get("FRAMEIO_BROKER_KEY") || "").trim();
  const clientId = String(Deno.env.get("FRAMEIO_CLIENT_ID") || "").trim();
  if (!supabaseUrl || brokerKey.length < 32 || !clientId) throw new Error("Frame.io is not connected to this connector yet.");
  if (!frameTokens) frameTokens = frameTokenSource({ fetchFn: fetch, brokerUrl: supabaseUrl + "/functions/v1/frameio-token", brokerKey });
  return await frameLookup(link, { fetchFn: fetch, getToken: () => frameTokens!.get(), dropToken: () => frameTokens!.drop(), clientId, now: Date.now, cache: frameResolved }, opts);
}

function videoCardDeps() {
  const fail = (what: string, e: { message?: string } | null) => new Error(`Could not read ${what}: ${e?.message || "no answer"}`);
  return {
    findClient: (q: string) => findClient(db(), q),
    batches: async (slug: string) => {
      const { data, error } = await db().from("batches").select("id,name,status,purpose,created_at,footage_folder_url,filming_doc_url,delivery_folder_url").eq("client_slug", slug);
      if (error) throw fail("the batches", error);
      return data || [];
    },
    deliverables: async (slug: string) => {
      const { data, error } = await readAllPages((from: number, to: number) => db().from("deliverables").select("id,batch_id,kind,title,brief,status,status_at,file_url,card_id,updated_at").eq("client_slug", slug).eq("kind", "video").order("id").range(from, to));
      if (error) throw fail("the work items", error);
      return data || [];
    },
    cards: async (slug: string) => {
      const { data, error } = await readAllPages((from: number, to: number) => db().from("calendar_posts").select("id,name,status,video_status,asset_url,video_tweaks,tweaks,video_deliverable_id,scheduled_date,updated_at").eq("client", slug).order("id").range(from, to));
      if (error) throw fail("the calendar cards", error);
      return data || [];
    },
    comments: async (ids: string[]) => {
      if (!ids.length) return [];
      const { data, error } = await readAllPages((from: number, to: number) => db().from("production_comments")
        .select("id,native_comment_id,deliverable_id,parent_id,author_name,role,body,audience,component,is_tweak,round,resolved_at,deleted_at,source_created_at,created_at")
        .in("deliverable_id", ids).is("deleted_at", null).order("id").range(from, to));
      if (error) throw fail("the notes", error);
      return data || [];
    },
    frameio: (link: string) => frameFileOf(link, { part: "all" }),
  };
}

// studio_action "calendar_summary" (calendarsummary.mjs): read only. Every calendar card of the client (all pages, lessons rule 12).
function calendarDeps() {
  return {
    findClient: (q: string) => findClient(db(), q),
    cards: async (slug: string) => {
      const { data, error } = await readAllPages((from: number, to: number) => db().from("calendar_posts").select("id,name,status,video_status,scheduled_date").eq("client", slug).order("id").range(from, to));
      if (error) throw new Error(`Could not read the calendar cards: ${error.message || "no answer"}`);
      return data || [];
    },
  };
}

// studio_action "calendar_read" (calendarread.mjs): read only, one client's calendar cards with dates and captions.
// Read only, so open to the whole team by the same rule as Frame (owner, 18 Dec 2026). Calendar changes keep their own list.
function calendarReadDeps(member: string, teamLink: boolean, teamOk: () => Promise<boolean> = async () => false) {
  return {
    allowed: async () => (await pipelineGate(fpSetting, { member, teamLink })) === null || (await reviewBotOn(member)) || (await teamOk()),
    findClient: (q: string) => findClient(db(), q),
    cards: async (slug: string) => {
      const { data, error } = await readAllPages((from: number, to: number) => db().from("calendar_posts").select("id,name,status,video_status,caption_status,scheduled_date,caption,caption_alt").eq("client", slug).order("id").range(from, to));
      if (error) throw new Error(`Could not read the calendar cards: ${error.message || "no answer"}`);
      return data || [];
    },
    trialStates: async (slug: string) => {
      // Before the trial_only column exists the read falls back to the switch alone (nothing is shown as trial only).
      let r = await db().from("trial_reel_cards").select("post_id,enabled,trial_only").eq("client", slug).eq("enabled", true).limit(2000);
      if (r.error) r = await db().from("trial_reel_cards").select("post_id,enabled").eq("client", slug).eq("enabled", true).limit(2000) as unknown as typeof r;
      if (r.error) return [];
      return r.data || [];
    },
    placeholders: async (slug: string) => {
      const { data, error } = await db().from("calendar_placeholders").select("id,scheduled_date,kind,title").eq("client", slug).is("archived_at", null).order("scheduled_date").limit(1000);
      if (error) throw new Error(`Could not read the placeholders: ${error.message || "no answer"}`);
      return data || [];
    },
    dayLabels: async (slug: string) => {
      const { data, error } = await db().from("calendar_marks").select("key,label").eq("client", slug).eq("kind", "day").order("key").limit(1000);
      if (error) throw new Error(`Could not read the day labels: ${error.message || "no answer"}`);
      return data || [];
    },
  };
}

// studio_action "client_slack" (slackread.mjs): read only, the two Slack channels on a client's record, through the
// team's Slack bot. Bots are refused, the review bot too; the person is matched to SyncView's team list like a change is.
function slackReadDeps(member: string, typed: unknown) {
  const log = changeLogDeps(member, typed);
  const rows = async (table: string, columns: string) => {
    const { data, error } = await db().from(table).select(columns).limit(2000);
    if (error) throw new Error(`Could not read ${table}: ${error.message || "no answer"}`);
    return (data || []) as unknown as JsonMap[];
  };
  const token = String(Deno.env.get("SLACK_BOT_TOKEN") || "");
  return {
    person: async () => (await reviewBotOn(member)) ? { error: "Bots cannot read Slack." } : await log.person(),
    setting: () => fpSetting("slack_read"),
    findClient: (q: string) => findClient(db(), q),
    channels: async () => {
      const [clients, profiles] = await Promise.all([rows("clients", "slug,active,slack_channel_id,creative_channel_id"), rows("client_profiles", "slug,slack_channel_id,creative_channel_id")]);
      const by = new Map(profiles.map((p) => [String(p.slug), p]));
      // Every client row, so a client left out stays left out even when archived.
      return clients.map((c) => {
        const p = by.get(String(c.slug)) || {};
        return { slug: String(c.slug), client: String(p.slack_channel_id || c.slack_channel_id || ""), creative: String(p.creative_channel_id || c.creative_channel_id || "") };
      });
    },
    people: async () => {
      const [team, profiles] = await Promise.all([rows("team_members", "name,slack_user_id"), rows("client_profiles", "slack_mention_user_id")]);
      return { teamIds: team.map((m) => String(m.slack_user_id || "")), teamNames: team.map((m) => String(m.name || "")), clientIds: profiles.map((p) => String(p.slack_mention_user_id || "")) };
    },
    slack: token ? makeReader(fetch, token) : async () => ({ ok: false, error: "no_token" }),
  };
}

// studio_action "calendar_move" and "calendar_caption" (calendaredit.mjs): saved through calendar-card-write with the
// SMM role key, like review_decide, but under the asking member's own name (the writer's ledger takes the name from the
// request header and does not check a roster for it). Personal filming plan links only; fp_settings key
// calendar_edit_enabled switches it off when its value is false (or "off", or { enabled: false }); no row means on.
async function calendarEditOn(): Promise<boolean> {
  try {
    const v = await fpSetting("calendar_edit_enabled");
    const x = v && typeof v === "object" && !Array.isArray(v) && "enabled" in (v as JsonMap) ? (v as JsonMap).enabled : v;
    return !(x === false || (typeof x === "string" && /^(off|false|no|0)$/i.test(x.trim())));
  } catch (_e) { return false; }
}

// Who the three calendar writers save as (calendaridentity.mjs): the member's own SMM identity, or, for a member listed in
// fp_settings calendar_admin_members, the admin key and the mapped roster name. The answer and hf_activity keep the SyncMate name.
async function calendarWriter(member: string, teamLink: boolean, smmKey: string) {
  let setting: unknown = null;
  try { setting = await fpSetting("calendar_admin_members"); } catch (_e) { setting = null; }
  return writerIdentity({ member, teamLink, setting, smmKey, adminKey: String(Deno.env.get("ROLE_KEY_ADMIN") || "").trim() });
}

function calendarEditDeps(member: string, teamLink: boolean, typed: unknown, teamOk: () => Promise<boolean>) {
  const supabaseUrl = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const roleKey = String(Deno.env.get("ROLE_KEY_SMM") || "").trim();
  const serviceKey = String(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "");
  const log = changeLogDeps(member, typed);
  // Whose name SyncView shows: the person's own team list name on the shared link, else the link's own name (only if that
  // is somehow blank, the review bot's roster name).
  const saveAs = async () => teamLink ? String((await log.person()).name || "") : String(member || "").trim() || String(await fpSetting("review_bot_actor") || "").trim();
  return {
    log,
    saveAs,
    allowed: async () => !!roleKey && (await calendarEditOn()) && (await teamOk()),
    findClient: (q: string) => findClient(db(), q),
    card: async (slug: string, id: string) => {
      const { data, error } = await db().from("calendar_posts").select("id,client,name,status,video_status,caption_status,scheduled_date,caption,caption_alt,updated_at").eq("client", slug).eq("id", id).maybeSingle();
      if (error) throw new Error(`Could not read the card: ${error.message}`);
      return data;
    },
    write: async (body: JsonMap) => {
      const actor = await saveAs();
      if (!actor) return { status: 503, json: { ok: false, error: "no name to save under" }, actor: "" };
      const who = await calendarWriter(member, teamLink, roleKey);
      const r = await fetch(supabaseUrl + "/functions/v1/calendar-card-write", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", apikey: serviceKey, Authorization: "Bearer " + serviceKey, "x-syncview-key": who.key, "x-syncview-actor": who.rosterName || actor, "x-syncview-role": who.role, "x-syncview-source": "calendar" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(25000),
      });
      return { status: r.status, json: await r.json().catch(() => ({})), actor };
    },
  };
}

// studio_action "calendar_placeholder" and "calendar_day_label" (calendarplace.mjs): saved ONLY through
// calendar-placeholder-write with the SMM role key, under the asking member's own name, same gate and off switch as the
// card edits above. The writer's own switches (calendar_placeholders_staff, calendar_marks in syncview_runtime_flags)
// are read here too, so a switched-off writer is refused clearly before anything is previewed as savable.
function calendarMarksDeps(member: string, teamLink: boolean, typed: unknown, teamOk: () => Promise<boolean>) {
  const base = calendarEditDeps(member, teamLink, typed, teamOk);
  const supabaseUrl = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const roleKey = String(Deno.env.get("ROLE_KEY_SMM") || "").trim();
  const serviceKey = String(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "");
  return {
    allowed: base.allowed,
    findClient: base.findClient,
    log: base.log,
    switchOn: async (which: string) => {
      const { data } = await db().from("syncview_runtime_flags").select("value").eq("key", which === "marks" ? "calendar_marks" : "calendar_placeholders_staff").maybeSingle();
      const v = data && data.value && typeof data.value === "object" ? data.value as JsonMap : null;
      return !!v && v.enabled !== false;
    },
    placeholder: async (slug: string, id: string) => {
      const { data, error } = await db().from("calendar_placeholders").select("id,scheduled_date,kind,title").eq("client", slug).eq("id", id).is("archived_at", null).maybeSingle();
      if (error) throw new Error(`Could not read the placeholder: ${error.message}`);
      return data;
    },
    dayLabel: async (slug: string, day: string) => {
      const { data, error } = await db().from("calendar_marks").select("label").eq("client", slug).eq("kind", "day").eq("key", day).maybeSingle();
      if (error) throw new Error(`Could not read the day label: ${error.message}`);
      return data ? String(data.label || "") : "";
    },
    write: async (body: JsonMap) => {
      const actor = await base.saveAs();
      if (!actor) return { status: 503, json: { ok: false, error: "no name to save under" }, actor: "" };
      const who = await calendarWriter(member, teamLink, roleKey);
      const r = await fetch(supabaseUrl + "/functions/v1/calendar-placeholder-write", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", apikey: serviceKey, Authorization: "Bearer " + serviceKey, "x-syncview-key": who.key, "x-syncview-actor": who.rosterName || actor, "x-syncview-role": who.role, "x-syncview-source": "calendar" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(25000),
      });
      return { status: r.status, json: await r.json().catch(() => ({})), actor };
    },
  };
}

// studio_action "calendar_trial_only" (calendartrial.mjs): saved ONLY through the trial-reels function (action feed_set,
// the same call SyncView's Trial menu makes) with the SMM role key, under the asking member's own name. Same gate and off
// switch as the card edits above. trial-reels itself still decides who may change trial settings (its staff list).
function calendarTrialDeps(member: string, teamLink: boolean, typed: unknown, teamOk: () => Promise<boolean>) {
  const base = calendarEditDeps(member, teamLink, typed, teamOk);
  const supabaseUrl = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const roleKey = String(Deno.env.get("ROLE_KEY_SMM") || "").trim();
  const serviceKey = String(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "");
  return {
    allowed: base.allowed,
    findClient: base.findClient,
    card: base.card,
    log: base.log,
    trial: async (slug: string, id: string) => {
      const { data, error } = await db().from("trial_reel_cards").select("enabled,trial_only").eq("client", slug).eq("post_id", id).maybeSingle();
      if (error) throw new Error(`Could not read the card's trial state: ${error.message}`);
      return data;
    },
    write: async (body: JsonMap) => {
      const actor = await base.saveAs();
      if (!actor) return { status: 503, json: { ok: false, error: "no name to save under" }, actor: "" };
      const who = await calendarWriter(member, teamLink, roleKey);
      const r = await fetch(supabaseUrl + "/functions/v1/trial-reels", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", apikey: serviceKey, Authorization: "Bearer " + serviceKey, "x-syncview-key": who.key, "x-syncview-actor": who.rosterName || actor, "x-syncview-role": who.role, "x-syncview-source": "calendar" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(25000),
      });
      return { status: r.status, json: await r.json().catch(() => ({})), actor };
    },
  };
}

// studio_action "watch_order" (watchorder.mjs): read only. The batches, work items and every calendar card (all pages, lessons rule 12).
function watchOrderDeps() {
  const fail = (what: string, e: { message?: string } | null) => new Error(`Could not read ${what}: ${e?.message || "no answer"}`);
  return {
    findClient: (q: string) => findClient(db(), q),
    batches: async (slug: string) => {
      const { data, error } = await db().from("batches").select("id,name,created_at").eq("client_slug", slug);
      if (error) throw fail("the batches", error);
      return data || [];
    },
    deliverables: async (slug: string) => {
      const { data, error } = await readAllPages((from: number, to: number) => db().from("deliverables").select("id,batch_id,kind,title,status,file_url,card_id").eq("client_slug", slug).eq("kind", "video").order("id").range(from, to));
      if (error) throw fail("the work items", error);
      return data || [];
    },
    cards: async (slug: string) => {
      const { data, error } = await readAllPages((from: number, to: number) => db().from("calendar_posts").select("id,name,status,video_status,asset_url,video_deliverable_id,scheduled_date,order_index").eq("client", slug).order("id").range(from, to));
      if (error) throw fail("the calendar cards", error);
      return data || [];
    },
  };
}

// studio_action "frame_comment" (framecomment.mjs): posts on Frame.io only, for the filming plan user list.
// Reuses the Watch here lookup (token from the frameio-token key keeper, never returned or logged).
function frameWriteDeps(member: string, teamLink: boolean, frameOk: () => Promise<boolean> = async () => false) {
  const supabaseUrl = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const brokerKey = String(Deno.env.get("FRAMEIO_BROKER_KEY") || "").trim();
  const clientId = String(Deno.env.get("FRAMEIO_CLIENT_ID") || "").trim();
  const ready = () => {
    if (!supabaseUrl || brokerKey.length < 32 || !clientId) throw new Error("Frame.io is not connected to this connector yet.");
    if (!frameTokens) frameTokens = frameTokenSource({ fetchFn: fetch, brokerUrl: supabaseUrl + "/functions/v1/frameio-token", brokerKey });
  };
  return {
    allowed: async () => (await pipelineGate(fpSetting, { member, teamLink })) === null || (await frameOk()),
    lookup: async (link: string) => {
      ready();
      return await frameLookup(link, { fetchFn: fetch, getToken: () => frameTokens!.get(), dropToken: () => frameTokens!.drop(), clientId, now: Date.now, cache: frameResolved }, { part: "video", strict: true });
    },
    // Any Frame.io V4 call, for the write test (frameuploadtest.mjs). Paths must start with /accounts.
    call: async (method: string, path: string, body?: unknown) => {
      ready();
      if (!path.startsWith("/accounts")) throw new Error("not a Frame.io account path");
      let token = await frameTokens!.get();
      for (let attempt = 0; attempt < 2; attempt++) {
        const headers: Record<string, string> = { Authorization: "Bearer " + token, "x-api-key": clientId, Accept: "application/json" };
        if (body !== undefined) headers["Content-Type"] = "application/json";
        const r = await fetch("https://api.frame.io/v4" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
        if (r.status === 401 && attempt === 0) { frameTokens!.drop(); token = await frameTokens!.get(); continue; }
        const text = await r.text().catch(() => "");
        let json: unknown = {};
        try { json = text ? JSON.parse(text) : {}; } catch { /* not JSON */ }
        return { status: r.status, json, text: text.slice(0, 500) };
      }
      return { status: 401, json: {}, text: "" };
    },
    // The bytes go to the signed address Frame.io gave, with no Frame.io login on it.
    put: async (url: string, bytes: Uint8Array, headers: Record<string, string>) => {
      if (!/^https:\/\//i.test(url)) throw new Error("upload address is not https");
      const r = await fetch(url, { method: "PUT", headers, body: bytes as unknown as BodyInit, signal: AbortSignal.timeout(30000) });
      return { status: r.status, text: (await r.text().catch(() => "")).slice(0, 500) };
    },
    post: async (path: string, body: unknown) => {
      ready();
      let token = await frameTokens!.get();
      for (let attempt = 0; attempt < 2; attempt++) {
        const r = await fetch("https://api.frame.io/v4" + path, { method: "POST", headers: { Authorization: "Bearer " + token, "x-api-key": clientId, "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
        if (r.status === 401 && attempt === 0) { frameTokens!.drop(); token = await frameTokens!.get(); continue; }
        return { status: r.status, json: await r.json().catch(() => ({})) };
      }
      return { status: 401, json: {} };
    },
  };
}

// studio_action "sound_bank" (soundbank.mjs): read only, the team's Sound Bank sheet as CSV through Google's by-link view.
function soundDeps() {
  const sheet = String(Deno.env.get("SOUND_BANK_SHEET_ID") || "").trim() || SOUND_BANK_SHEET;
  return {
    csv: async (tab: string) => {
      const r = await fetch(csvUrl(tab, sheet), { signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`Google answered ${r.status}`);
      const t = await r.text();
      if (/^\s*<(!doctype|html)/i.test(t)) throw new Error("the sheet is not shared by link any more");
      return t;
    },
  };
}

// studio_action "review_queue" (reviewqueue.mjs): read only, every client's work items in
// kasper_approval. Read only, so open to the whole team by the same rule as Frame (owner, 18 Dec 2026).
// The review bot's switch: fp_settings key review_bot_members, a list of SyncMate member names. Empty or missing = off.
// Decisions at Kasper Approval need a second, separate switch: fp_settings key review_bot_kasper_members, same shape.
// Sidney's rule (2026-11-23): only personal links, never the team link, so the team link is refused before the list is read.
async function reviewBotKasperOn(member: string): Promise<boolean> {
  try {
    if (isTeamLink(member) || !(await reviewBotOn(member))) return false;
    const v = await fpSetting("review_bot_kasper_members");
    const list = Array.isArray(v) ? v : (v && typeof v === "object" && Array.isArray((v as JsonMap).members) ? (v as JsonMap).members as unknown[] : []);
    return list.map((x) => String(x)).includes(member);
  } catch (_e) { return false; }
}
async function reviewBotOn(member: string): Promise<boolean> {
  try {
    const v = await fpSetting("review_bot_members");
    const list = Array.isArray(v) ? v : (v && typeof v === "object" && Array.isArray((v as JsonMap).members) ? (v as JsonMap).members as unknown[] : []);
    return !isTeamLink(member) && list.map((x) => String(x)).includes(member);
  } catch (_e) { return false; }
}

// studio_action "review_decide" (reviewdecide.mjs): saves through production-write with the SMM role key, from here.
// The review bot's calls to SyncView's trial-reels function (trialreview.mjs): actions "waiting" and "answer", with the
// SMM role key and the review bot's own roster name, like its other writes.
async function trialReviewCall(body: JsonMap) {
  const supabaseUrl = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const roleKey = String(Deno.env.get("ROLE_KEY_SMM") || "").trim();
  const serviceKey = String(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "");
  const actor = String(await fpSetting("review_bot_actor") || "").trim();
  if (!actor || !roleKey) return { status: 503, json: { ok: false, error: "the review bot's SyncView name or key is not set" } };
  const r = await fetch(supabaseUrl + "/functions/v1/trial-reels", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", apikey: serviceKey, Authorization: "Bearer " + serviceKey, "x-syncview-key": roleKey, "x-syncview-actor": actor, "x-syncview-role": "smm", "x-syncview-source": "calendar" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(25000),
  });
  return { status: r.status, json: await r.json().catch(() => ({})) };
}
function reviewDecideDeps(member: string) {
  // production-write only accepts a person on the roster: the bot writes as one roster row whose name is in
  // fp_settings review_bot_actor (an SMM row, so the SMM role key fits). History then shows that name.
  const supabaseUrl = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const roleKey = String(Deno.env.get("ROLE_KEY_SMM") || "").trim();
  const serviceKey = String(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "");
  return {
    allowed: async () => !!roleKey && (await reviewBotOn(member)),
    allowedKasper: async () => !!roleKey && (await reviewBotKasperOn(member)),
    trials: trialReviewCall,
    id: () => crypto.randomUUID().replace(/-/g, "").slice(0, 8),
    now: () => Date.now(),
    item: async (id: string) => {
      const { data, error } = await db().from("deliverables").select("id,kind,status,client_slug,card_id").eq("id", id).maybeSingle();
      if (error) throw new Error(`Could not read the work item: ${error.message}`);
      return data;
    },
    card: async (id: string) => {
      const { data, error } = await db().from("calendar_posts").select("*").eq("id", id).maybeSingle();
      if (error) throw new Error(`Could not read the card: ${error.message}`);
      return data;
    },
    writeCard: async (body: JsonMap) => {
      const actor = String(await fpSetting("review_bot_actor") || "").trim();
      if (!actor) return { status: 503, json: { ok: false, error: "review_bot_actor is not set" } };
      const r = await fetch(supabaseUrl + "/functions/v1/calendar-card-write", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", apikey: serviceKey, Authorization: "Bearer " + serviceKey, "x-syncview-key": roleKey, "x-syncview-actor": actor, "x-syncview-role": "smm", "x-syncview-source": "calendar" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(25000),
      });
      return { status: r.status, json: await r.json().catch(() => ({})) };
    },
    post: async (body: JsonMap) => {
      const actor = String(await fpSetting("review_bot_actor") || "").trim();
      if (!actor) return { status: 503, json: { ok: false, error: "review_bot_actor is not set" } };
      const r = await fetch(supabaseUrl + "/functions/v1/production-write", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", apikey: serviceKey, Authorization: "Bearer " + serviceKey, "x-syncview-key": roleKey, "x-syncview-actor": actor, "x-syncview-source": "calendar", "x-syncview-traffic": "automation" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(25000),
      });
      return { status: r.status, json: await r.json().catch(() => ({})) };
    },
  };
}

// studio_action "work_items" and "card_edit" (cardedit.mjs): Production work item changes through production-write with the
// SMM role key, written as the review bot's roster row (production-write only takes a person on the roster, and an editor's
// own row would not fit the SMM key). Open to the whole team, by the same rule as Frame (frameAccessFor); the asking person
// stays in hf_activity. fp_settings key card_edit_enabled switches it off when its value is false (or "off"); no row means on.
async function cardEditOn(): Promise<boolean> {
  try {
    const v = await fpSetting("card_edit_enabled");
    const x = v && typeof v === "object" && !Array.isArray(v) && "enabled" in (v as JsonMap) ? (v as JsonMap).enabled : v;
    return !(x === false || (typeof x === "string" && /^(off|false|no|0)$/i.test(x.trim())));
  } catch (_e) { return false; }
}

function cardEditDeps(member: string, who: unknown, allowedFor: () => Promise<boolean>) {
  const supabaseUrl = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const roleKey = String(Deno.env.get("ROLE_KEY_SMM") || "").trim();
  const serviceKey = String(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "");
  const ITEM = "id,client_slug,team,kind,title,brief,status,assignee_id,due_date,file_url,batch_id,card_id,updated_at";
  const call = async (body: JsonMap) => {
    const actor = String(await fpSetting("review_bot_actor") || "").trim();
    if (!actor) return { status: 503, json: { ok: false, error: "review_bot_actor is not set" } };
    const r = await fetch(supabaseUrl + "/functions/v1/production-write", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", apikey: serviceKey, Authorization: "Bearer " + serviceKey, "x-syncview-key": roleKey, "x-syncview-actor": actor, "x-syncview-source": "calendar", "x-syncview-traffic": "automation" },
      body: JSON.stringify(body), signal: AbortSignal.timeout(25000),
    });
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
  return {
    allowed: async () => !!roleKey && (await cardEditOn()) && (await allowedFor()),
    findClient: (q: string) => findClient(db(), q),
    // Every page (lessons rule 12). slug "" reads every client, for one person or one status only; the test client is left out.
    items: async (slug: string, only: { assignee_id?: string; unassigned?: boolean; status?: string; search?: string } = {}) => {
      const { data, error } = await readAllPages((from: number, to: number) => {
        let q = db().from("deliverables").select("id,client_slug,team,kind,title,status,assignee_id,due_date,file_url,batch_id,card_id,created_at");
        q = slug ? q.eq("client_slug", slug) : q.neq("client_slug", "sidneylaruel");
        if (only.assignee_id) q = q.eq("assignee_id", only.assignee_id);
        if (only.unassigned) q = q.is("assignee_id", null);
        if (only.status) q = q.eq("status", only.status);
        if (only.search) q = q.ilike("title", `%${only.search.replace(/[\\%_]/g, "\\$&")}%`);
        return q.order("created_at", { ascending: false }).order("id").range(from, to);
      });
      if (error) throw new Error(`Could not read the work items: ${error.message || "no answer"}`);
      return data || [];
    },
    batches: async (slug: string) => {
      const { data, error } = await readAllPages((from: number, to: number) => {
        const q = db().from("batches").select("id,name,created_at");
        return (slug ? q.eq("client_slug", slug) : q).order("id").range(from, to);
      });
      if (error) throw new Error(`Could not read the batches: ${error.message || "no answer"}`);
      return data || [];
    },
    clientNames: () => clientNameMap(db()),
    item: async (id: string) => {
      const { data, error } = await db().from("deliverables").select(ITEM).eq("id", id).maybeSingle();
      if (error) throw new Error(`Could not read the work item: ${error.message}`);
      return data;
    },
    batch: async (id: string) => {
      const { data, error } = await db().from("batches").select("id,updated_at,footage_folder_url,delivery_folder_url").eq("id", id).maybeSingle();
      if (error) throw new Error(`Could not read the post folders: ${error.message}`);
      return data;
    },
    members: async () => {
      const { data, error } = await db().from("team_members").select("id,name,role,team,active").limit(500);
      if (error) throw new Error(`Could not read the team: ${error.message}`);
      return data || [];
    },
    labels: (slug: string, id: string) => call({ action: "labels_read", surface: "production", id, client_slug: slug }),
    post: (body: JsonMap) => call(body),
    id: () => crypto.randomUUID().replace(/-/g, "").slice(0, 8),
    log: changeLogDeps(member, who, true),
  };
}

// studio_action "save_gaps" (savegaps.mjs): who had work but no save. Same gate as the approval list.
function saveGapsDeps(member: string, teamLink: boolean) {
  return {
    allowed: async () => (await pipelineGate(fpSetting, { member, teamLink })) === null,
    rows: async (since: string) => {
      const { data, error } = await readAllPages((from: number, to: number) => db().from("hf_activity").select("member_name,who,tool,summary,ok,client").gte("created_at", since).not("client", "is", null).order("created_at").order("id").range(from, to));
      if (error) throw new Error(`Could not read the activity: ${error.message}`);
      return data || [];
    },
    // plan_log_report (planlog.mjs): only the plan_log rows, so a long period does not read the whole log.
    planLogRows: async (since: string) => {
      const { data, error } = await readAllPages((from: number, to: number) => db().from("hf_activity").select("member_name,who,tool,summary,ok,client").eq("tool", "studio_action").like("summary", "[plan_log]%").gte("created_at", since).order("created_at").order("id").range(from, to));
      if (error) throw new Error(`Could not read the activity: ${error.message}`);
      return data || [];
    },
  };
}

function reviewQueueDeps(member: string, teamLink: boolean, teamOk: () => Promise<boolean> = async () => false) {
  const fail = (what: string, e: { message?: string } | null) => new Error(`Could not read ${what}: ${e?.message || "no answer"}`);
  const base = videoCardDeps();
  const chunks = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
  return {
    allowed: async () => (await pipelineGate(fpSetting, { member, teamLink })) === null || (await reviewBotOn(member)) || (await teamOk()),
    items: async (stage?: string) => {
      const { data, error } = await readAllPages((from: number, to: number) => db().from("deliverables").select("id,batch_id,client_slug,title,status_at,updated_at,file_url,card_id").eq("kind", "video").eq("status", stage === "alfred" ? "alfred_review" : "kasper_approval").order("id").range(from, to));
      if (error) throw fail("the work items", error);
      return data || [];
    },
    clientNames: () => clientNameMap(db()),
    parts: async (stage?: string) => {
      const at = stage === "alfred" ? "Alfred Review" : "Kasper Approval";
      const { data, error } = await readAllPages((from: number, to: number) => db().from("calendar_posts")
        .select("*")
        // "*": youtube_title (17 Dec 2026) is read when the column exists, without failing before the migration.
        // (was the listed columns id,client,name,the four statuses and their times,asset_url,thumbnail_url,captions,video_deliverable_id)
        .or(`video_status.eq.${at},graphic_status.eq.${at},title_status.eq.${at},caption_status.eq.${at}`).or("status.is.null,status.not.ilike.archived").order("id").range(from, to));
      if (error) throw fail("the calendar cards", error);
      return data || [];
    },
    batches: async (ids: string[]) => {
      const out: JsonMap[] = [];
      for (const c of chunks(ids, 100)) {
        const { data, error } = await db().from("batches").select("id,name").in("id", c);
        if (error) throw fail("the batches", error);
        out.push(...(data || []));
      }
      return out;
    },
    cards: async (ids: string[]) => {
      const out: JsonMap[] = [];
      for (const c of chunks(ids, 100)) {
        const { data, error } = await db().from("calendar_posts").select("id,client,name,asset_url,video_deliverable_id").in("video_deliverable_id", c);
        if (error) throw fail("the calendar cards", error);
        out.push(...(data || []));
      }
      return out;
    },
    frameio: base.frameio,
    trials: trialReviewCall,
  };
}

// One fp_settings value (service role only), or null when the key is not set.
async function fpSetting(key: string): Promise<unknown> {
  const { data, error } = await db().from("fp_settings").select("value").eq("key", key).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? data.value : null;
}

// The change log behind card_edit and every calendar change (changelog.mjs, table syncmate_changes): who asked, matched
// to SyncView's active team list, what changed, and the undo. Written before the save; no row, no save.
function changeLogDeps(member: string, typed: unknown, bots = false) {
  let asked: Promise<{ name?: string; id?: string | null; error?: string }> | null = null;
  return {
    person: (): Promise<{ name?: string; id?: string | null; error?: string }> => asked ||= (async (): Promise<{ name?: string; id?: string | null; error?: string }> => {
      const { data, error } = await db().from("team_members").select("id,name,active").eq("active", true).limit(500);
      if (error) return { error: "SyncView's team list could not be read, so I can't log who made this change." };
      return matchPerson({ member, teamLink: isTeamLink(member), typed, members: data || [], bots });
    })(),
    recent: async (since: string) => {
      const { data, error } = await db().from("syncmate_changes").select("person").gte("created_at", since).limit(1000);
      if (error) throw new Error(error.message);
      return data || [];
    },
    begin: async (row: JsonMap) => {
      const { data, error } = await db().from("syncmate_changes").insert({ ...row, link_name: member }).select("id").single();
      if (error) throw new Error(error.message);
      return String(data.id);
    },
    finish: async (id: string, patch: JsonMap) => {
      const { error } = await db().from("syncmate_changes").update({ ...patch, finished_at: new Date().toISOString() }).eq("id", id);
      if (error) throw new Error(error.message);
    },
  };
}

// studio_action "change_history": read only, open to the whole team.
function changeHistoryDeps(teamOk: () => Promise<boolean>) {
  const cols = "id,created_at,link_name,person,action,client,state,lines,results,undo";
  return {
    allowed: teamOk,
    findClient: (q: string) => findClient(db(), q),
    one: async (id: string) => {
      const { data, error } = await db().from("syncmate_changes").select(cols).eq("id", id).maybeSingle();
      if (error) throw new Error(`Could not read the change log: ${error.message}`);
      return data;
    },
    list: async ({ client, since }: { client: string; since: string }) => {
      let q = db().from("syncmate_changes").select(cols).gte("created_at", since);
      if (client) q = q.eq("client", client);
      const { data, error } = await q.order("created_at", { ascending: false }).limit(500);
      if (error) throw new Error(`Could not read the change log: ${error.message}`);
      return data || [];
    },
  };
}

// Who client_brain may ask an open question, and the offer log behind the
// one-a-week limit: hf_activity rows with tool "question_offered", the
// question id in summary (questions.mjs).
function askerFor(member: string, who: unknown, summary: unknown): Asker {
  const teamLink = isTeamLink(member);
  const name = teamLink ? cleanWho(who) : "";
  return {
    member,
    who: name,
    teamLink,
    automated: automatedReader({ member, teamLink, summary }),
    recordMiss: (row: JsonMap) => background(logActivity(writeActivity, row)),
    offeredSince: async (since: string) => {
      let q = db().from("hf_activity").select("summary").eq("tool", QUESTION_TOOL).eq("member_name", member).gte("created_at", since);
      q = teamLink ? q.eq("who", offerKey(name)) : q.is("who", null);
      const { data, error } = await q.limit(1000);
      if (error) throw new Error(error.message);
      return (data || []).map((r) => String(r.summary || ""));
    },
    recordOffer: async (row: JsonMap) => writeActivity(row),
  };
}

// The client's short card in front of studio_action answers that work on one client.
async function withActionCard(client: ReturnType<typeof db>, args: JsonMap, answer: string): Promise<string> {
  const inner = actionArgs(args.args);
  const action = actionName(args.action);
  if (!CARD_ACTIONS.includes(action)) return answer;
  const name = String(inner.client || "");
  return await withClientCard(client, name, answer, async () => {
    if (action !== "review_notes") return "";
    const look = await savedProfileText(client, name);
    return lookLine(name, look, look !== NO_LOOK_NOTE);
  });
}

// studio_action hook_brief: the brain, the saved hook look and the company hook rules in one answer.
async function hookBriefDeps(a: JsonMap): Promise<string> {
  const client = String(a.client || "");
  const look = await savedProfileText(db(), client);
  return await hookBrief(db(), client, String(a.video || ""), look);
}

// Tweak work with no profile save after it (anyone's, last 72 hours): said at the top of the next
// review_notes or studio_profile answer for that client (who.mjs).
async function saveOwedNote(clientArg: string, text: string): Promise<string> {
  try {
    const client = clientArg.replace(/\s+older notes\s*$/i, "").trim();
    if (!client || /^(Could not|Refused|Which client)/i.test(text.trim())) return text;
    const since = new Date(Date.now() - SAVE_OWED_HOURS * 3600 * 1000).toISOString();
    // Every page, so other clients' traffic never pushes this client's review out of the result.
    const { data, error } = await readAllPages((from: number, to: number) => db().from("hf_activity").select("member_name,who,tool,summary,ok,client,created_at").in("tool", ["studio_action", "studio_profile_save"]).not("client", "is", null).gte("created_at", since).order("created_at").order("id").range(from, to));
    return error ? text : withSaveOwed(text, pendingSaveNote(data || [], client));
  } catch (_e) {
    return text;
  }
}

async function withPendingSaveNote(_member: string, args: JsonMap, text: string): Promise<string> {
  if (String(args.action || "").trim() !== "review_notes") return text;
  const inner = (args.args && typeof args.args === "object" ? args.args : {}) as JsonMap;
  return await saveOwedNote(String(inner.client || ""), text);
}

// The file behind as_link (aslink.mjs): private graphic-kits bucket, answers/, files older than the link are removed.
async function storeAnswer(json: string, ext = "json"): Promise<string> {
  const box = db().storage.from("graphic-kits");
  const { data: old } = await box.list("answers", { limit: 100, sortBy: { column: "created_at", order: "asc" } });
  const stale = (old || []).filter((f) => Date.now() - Date.parse(String(f.created_at || "")) > LINK_SECONDS * 1000).map((f) => `answers/${f.name}`);
  if (stale.length) await box.remove(stale);
  const path = `answers/${crypto.randomUUID()}.${ext}`;
  const { error } = await box.upload(path, new TextEncoder().encode(json), { contentType: ext === "js" ? "text/javascript" : "application/json", upsert: false });
  if (error) throw new Error(error.message);
  const { data, error: signError } = await box.createSignedUrl(path, LINK_SECONDS, { download: true });
  if (signError) throw new Error(signError.message);
  return String(data?.signedUrl || "");
}

async function writeActivity(row: JsonMap): Promise<void> {
  const { error } = await db().from("hf_activity").insert(row);
  if (error) throw new Error(error.message);
}

async function memberForPass(pass: string): Promise<string | null> {
  if (!/^[0-9a-f]{16,64}$/i.test(pass)) return null;
  const { data } = await db().from("hf_team_members").select("name,active").eq("token", pass).maybeSingle();
  return data && data.active ? String(data.name) : null;
}

// Apps that only do MCP's OAuth sign-in (oauth.mjs): the person types their
// personal pass on our page once, and the app gets a sealed token holding it.
const OAUTH = makeOAuth({
  secret: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
  baseUrl: String(Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "") + "/functions/v1/higgsfield-mcp",
  signinPage: "https://synchrosocial.com/syncmate-signin/",
  checkPass: async (pass: string) => !!(await memberForPass(pass)),
});

async function passFor(req: Request): Promise<string | null> {
  const url = new URL(req.url);
  const bearer = (req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "").trim();
  if (!url.searchParams.get("key") && isOAuthToken(bearer)) return (await OAUTH.passFromToken(bearer)) || null;
  return (url.searchParams.get("key") || bearer).trim();
}

async function memberFor(req: Request): Promise<string | null> {
  const pass = await passFor(req);
  return pass ? memberForPass(pass) : null;
}

// May this very link read the Advisor? Looked up by the link's own key, only
// when asked: an active row with advisor_access = true that is not the Team
// link. Any failure (including a missing column) answers no.
async function advisorFor(req: Request): Promise<boolean> {
  try {
    const pass = await passFor(req);
    if (!pass || !/^[0-9a-f]{16,64}$/i.test(pass)) return false;
    const { data, error } = await db().from("hf_team_members").select("name,active,advisor_access").eq("token", pass).maybeSingle();
    if (error || !data || !data.active) return false;
    return advisorAllowed(String(data.name), data.advisor_access);
  } catch (_e) {
    return false;
  }
}

// May this caller use the Frame.io studio actions? Everyone on the team: a personal link whose row is active, or the
// Team link with a real first name in "who" (no row needed). The Team link without a name, an inactive row and any
// failed read answer no (frameaccess.mjs). The frame_access column is no longer read.
async function frameAccessFor(member: string, who: unknown, passOf: () => Promise<string | null>): Promise<boolean> {
  try {
    const lookup = frameAccessLookup(member, who, isTeamLink(member) ? null : await passOf());
    if (!lookup) return false;
    if (lookup.column === "name") return frameAccessAllowed(null, lookup);
    const { data, error } = await db().from("hf_team_members").select("name,active").eq("token", lookup.value).limit(2);
    if (error || !Array.isArray(data) || data.length !== 1) return false;
    return frameAccessAllowed(data[0], lookup);
  } catch (_e) {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const reqUrl = new URL(req.url);
  const sub = reqUrl.pathname.replace(/^.*?\/higgsfield-mcp/, "").replace(/\/+$/, "");
  if (sub === "/storage-note" && req.method === "POST") {
    const asked = await req.json().catch(() => ({}));
    const out = await storageNote(storageDeps(), req.headers.get("x-vault-watch-key") || "", asked);
    return new Response(JSON.stringify(out.body), { status: out.status, headers: { "content-type": "application/json" } });
  }
  if (sub) {
    const handled = await OAUTH.handle(req, sub, reqUrl);
    if (handled) {
      for (const [k, v] of Object.entries(CORS)) if (!handled.headers.has(k)) handled.headers.set(k, v);
      return handled;
    }
  }
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: CORS });
  // No pass at all: an OAuth app's first knock. Tell it where to sign in.
  // (A wrong ?key= still gets the old message below.)
  const authHeader = req.headers.get("authorization") || "";
  if (!reqUrl.searchParams.get("key") && (!authHeader || isOAuthToken(authHeader.replace(/^Bearer\s+/i, "").trim()))) {
    if (!authHeader || !(await memberFor(req))) return OAUTH.challenge(CORS);
  }

  let msg: JsonMap;
  try { msg = await req.json(); } catch { return rpcError(null, -32700, "Parse error"); }
  if (Array.isArray(msg)) return rpcError(null, -32600, "Batches are not supported");

  const id = msg.id;
  const method = String(msg.method || "");
  if (id === undefined || id === null) return new Response(null, { status: 202, headers: CORS }); // notification

  const member = await memberFor(req);
  if (!member) return rpcError(id, -32001, "This connector link is not recognised. Ask the account owner for your personal link.");

  if (method === "initialize") {
    const asked = String((msg.params as JsonMap | undefined)?.protocolVersion || "");
    return reply({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: {}, resources: {} },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      },
    });
  }
  if (method === "ping") return reply({ jsonrpc: "2.0", id, result: {} });
  if (method === "tools/list") return reply({ jsonrpc: "2.0", id, result: { tools: teamTools(TOOLS, member) } });
  if (method === "resources/list") {
    return reply({ jsonrpc: "2.0", id, result: { resources: [{ uri: VIEWER_URI, name: "Result viewer", description: "Shows finished images and videos in the chat.", mimeType: VIEWER_MIME }] } });
  }
  if (method === "resources/read") {
    const uri = String(((msg.params || {}) as JsonMap).uri || "");
    if (uri !== VIEWER_URI) return rpcError(id, -32002, "Resource not found: " + uri);
    return reply({ jsonrpc: "2.0", id, result: { contents: [{ uri, mimeType: VIEWER_MIME, text: VIEWER_HTML, _meta: { ui: { csp: VIEWER_CSP, prefersBorder: false } } }] } });
  }
  if (method === "tools/call") {
    const params = (msg.params || {}) as JsonMap;
    const toolName = String(params.name || "");
    const callArgs = (params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as JsonMap;
    // One activity row per call, written after the reply is on its way; a row
    // that cannot be written never fails or slows the tool.
    let logged = false;
    const log = (ok: boolean, error?: string) => {
      if (logged) return;
      logged = true;
      background(logActivity(writeActivity, activityRow({ member, tool: toolName, args: callArgs, ok, error })));
    };
    try {
      const text = await callTool(toolName, callArgs, member, () => advisorFor(req), () => passFor(req));
      // A refusal returned as text is logged as a failure, not a success.
      const outcome = outcomeOf(toolName, text);
      log(outcome.ok, outcome.error);
      const args = callArgs;
      if (!VIEWER_TOOLS.has(toolName)) return reply({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } });
      // Job checks: the result files (plus small previews the model can look
      // at). Plans, creates, recipes and imports: the input and imported media,
      // so the person sees what goes in before paying.
      const isCheck = /^(check_(job|jobs|video)|wait_for_job)$/.test(toolName);
      const previews = isCheck ? await imagePreviews(text) : [];
      const found = isCheck ? linksIn(text) : [...linksIn(JSON.stringify(args)), ...linksIn(text)];
      const media = [...new Set(found)].filter((l) => isVideoLink(l) || isImageLink(l)).slice(0, 25);
      // Some chat apps hand the model only structuredContent when it is present,
      // so the full reply (plan card, price, links) must travel inside it too.
      const structuredContent = { result: text, images: media.filter((l) => !isVideoLink(l)), videos: media.filter(isVideoLink), status: isCheck ? text.split("\n")[0] : "" };
      return reply({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }, ...previews.map(({ url: _url, ...block }) => block)], structuredContent } });
    } catch (e) {
      log(false, (e as Error).message);
      return reply({ jsonrpc: "2.0", id, result: { isError: true, content: [{ type: "text", text: "Something went wrong: " + (e as Error).message }] } });
    }
  }
  return rpcError(id, -32601, "Method not found: " + method);
});

// studio_action "graphic_kit" / "graphic_kit_save" / "graphic_kit_history" / "graphic_kit_undo" (graphickit.mjs).
function graphicKitDeps() {
  const gone = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(String(e.message)));
  const fail = (what: string, e: { message?: string } | null) => new Error(`Could not ${what}: ${e?.message || "no answer"}`);
  const chk = (what: string, e: { code?: string; message?: string } | null) => { if (gone(e)) throw { missing: true }; if (e) throw fail(what, e); };
  return {
    stored: async () => {
      const { data, error } = await db().from("graphic_kits").select("client_slug").limit(2000);
      if (error) throw new Error("Could not read the saved clients.");
      return ((data || []) as JsonMap[]).map((r) => String(r.client_slug));
    },
    roster: async () => {
      const { data, error } = await db().from("clients").select("slug,display_name").eq("active", true);
      if (error) throw new Error("Could not read the client list.");
      return (data || []) as Array<{ slug: string; display_name: string }>;
    },
    current: async (slug: string) => {
      const { data, error } = await db().from("graphic_kits").select("kit,updated_at,updated_by").eq("client_slug", slug).maybeSingle();
      chk("read the kit", error); return data;
    },
    latest: async (slug: string) => {
      const { data, error } = await db().from("graphic_kit_versions").select("version").eq("client_slug", slug).order("version", { ascending: false }).limit(1);
      chk("read the kit versions", error); return (data && data[0]) || null;
    },
    versions: async (slug: string, limit: number) => {
      const { data, error } = await db().from("graphic_kit_versions").select("version,note,made_by,created_at,kit").eq("client_slug", slug).order("version", { ascending: false }).limit(limit);
      chk("read the kit versions", error);
      return (data || []).map((r: JsonMap) => ({ version: r.version, note: r.note, made_by: r.made_by, created_at: r.created_at, size: JSON.stringify(r.kit).length }));
    },
    version: async (slug: string, n: number) => {
      const { data, error } = await db().from("graphic_kit_versions").select("version,kit,note,made_by,created_at").eq("client_slug", slug).eq("version", n).maybeSingle();
      chk("read the kit version", error); return data;
    },
    insertVersion: async (row: JsonMap) => {
      const { error } = await db().from("graphic_kit_versions").insert(row);
      if (error && (error as { code?: string }).code === "23505") return { conflict: true };
      chk("save the kit version", error); return { ok: true };
    },
    setCurrent: async (slug: string, kit: JsonMap, by: string) => {
      const { error } = await db().from("graphic_kits").upsert({ client_slug: slug, kit, updated_at: new Date().toISOString(), updated_by: by }, { onConflict: "client_slug" });
      chk("make the kit live", error);
    },
  };
}

// studio_action "graphic_bot_queue" / "graphic_bot_claim" / "graphic_bot_finish" (graphicbot.mjs): Rocio's board, the Claude
// graphics bot. Writes only work items assigned to the Graphics Bot member. The bot saves the PNG in its own Drive folder
// (root "Graphics Bot") itself; Drive reads go through pipeline-google (the one service account, read only here).
function graphicBotDeps() {
  const fail = (what: string, e: { message?: string } | null) => new Error(`Could not ${what}: ${e?.message || "no answer"}`);
  const COLS = "id,kind,assignee_id,card_id,client_slug,title,brief,status,status_at";
  const drive = async (action: string, body: JsonMap) => {
    const key = Deno.env.get("PIPELINE_GOOGLE_KEY") || "";
    if (!key) throw new Error("Drive is not set up here (PIPELINE_GOOGLE_KEY is missing).");
    const r = await fetch(Deno.env.get("SUPABASE_URL") + "/functions/v1/pipeline-google", {
      method: "POST", headers: { "Content-Type": "application/json", "x-pipeline-key": key },
      body: JSON.stringify({ action, ...body }), signal: AbortSignal.timeout(15000),
    });
    const j = await r.json().catch(() => ({})) as JsonMap;
    if (!r.ok || j.ok === false) throw new Error(String(j.error || `Drive answered ${r.status}`).slice(0, 200));
    return (j.result ?? j) as JsonMap;
  };
  return {
    item: async (id: string) => {
      const { data, error } = await db().from("deliverables").select(COLS).eq("id", id).maybeSingle();
      if (error) throw fail("read the work item", error);
      return data;
    },
    openItems: async () => {
      const { data, error } = await db().from("deliverables").select(COLS).eq("kind", "thumbnail").eq("assignee_id", GRAPHIC_BOT_ID).in("status", OPEN_STATUSES).order("created_at", { ascending: true }).limit(200);
      if (error) throw fail("read the bot's cards", error);
      return data || [];
    },
    card: async (id: string) => {
      const { data } = await db().from("calendar_posts").select("id,name,graphic_tweaks").eq("id", id).maybeSingle();
      return data;
    },
    clientName: async (slug: string) => {
      const { data } = await db().from("clients").select("display_name").eq("slug", slug).maybeSingle();
      return String((data as JsonMap | null)?.display_name || slug);
    },
    // The designer's tweak notes live in production_comments (is_tweak, component graphic); the card's own field may be empty.
    tweakNotes: async (deliverableId: string) => {
      const { data, error } = await db().from("production_comments").select("body,created_at").eq("deliverable_id", deliverableId)
        .eq("component", "graphic").eq("is_tweak", true).is("deleted_at", null).is("resolved_at", null)
        .order("created_at", { ascending: false }).limit(5);
      if (error) throw fail("read the tweak notes", error);
      return ((data || []) as JsonMap[]).reverse();
    },
    // Guarded: only changes the row while it is still the bot's thumbnail in one of the expected statuses.
    setItem: async (id: string, from: string[], patch: JsonMap, seenStatusAt?: string) => {
      let q = db().from("deliverables").update(patch).eq("id", id).eq("kind", "thumbnail").eq("assignee_id", GRAPHIC_BOT_ID).in("status", from);
      if (seenStatusAt) q = q.eq("status_at", seenStatusAt);   // retaking a stale claim: only if nobody retook it since
      const { data, error } = await q.select(COLS);
      if (error) throw fail("update the work item", error);
      return (data && data[0]) || null;
    },
    setCard: async (id: string, patch: JsonMap) => {
      const { error } = await db().from("calendar_posts").update(patch).eq("id", id);
      if (error) throw fail("update the calendar card", error);
    },
    driveFile: async (id: string) => await drive("drive.get", { fileId: id, fields: "id,name,mimeType,parents" }),
    // Optional backup copy of the picture in the private graphic-kits bucket.
    backup: async (slug: string, cardId: string, url: string) => {
      const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!r.ok) return null;
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (!bytes.length || bytes.length > 8 * 1024 * 1024) return null;
      const safe = (v: string) => v.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 120);
      const path = `${safe(slug)}/thumbnails/${safe(cardId)}/${Date.now()}.png`;
      const { error } = await db().storage.from("graphic-kits").upload(path, bytes, { contentType: "image/png", upsert: false });
      return error ? null : path;
    },
  };
}
// The edit bot's card note is written as its own roster row with the creative role key, not as the review bot.
// production-write lets any creative comment on a video at Video Review, which is where a hand-in leaves it.
async function editBotComment(body: JsonMap) {
  const supabaseUrl = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const roleKey = String(Deno.env.get("ROLE_KEY_CREATIVE") || "").trim();
  const serviceKey = String(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "");
  const { data } = await db().from("team_members").select("name").eq("id", EDITOR_BOT_ID).maybeSingle();
  const actor = String((data as JsonMap | null)?.name || "").trim();
  if (!actor || !roleKey) return { status: 503, json: { ok: false, error: "the edit bot's SyncView name or key is not set" } };
  const r = await fetch(supabaseUrl + "/functions/v1/production-write", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", apikey: serviceKey, Authorization: "Bearer " + serviceKey, "x-syncview-key": roleKey, "x-syncview-actor": actor, "x-syncview-source": "calendar", "x-syncview-traffic": "automation" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(25000),
  });
  return { status: r.status, json: await r.json().catch(() => ({})) };
}
// studio_action "edit_bot_queue" / "edit_bot_claim" / "edit_bot_finish" / "edit_bot_ask" (editbot.mjs): the Claude edit bot. Writes only work
// items assigned to the edit bot, their calendar card, and its own lock rows in robot_state.
function editBotDeps() {
  const fail = (what: string, e: { message?: string } | null) => new Error(`Could not ${what}: ${e?.message || "no answer"}`);
  const COLS = "id,kind,assignee_id,card_id,client_slug,title,brief,status,status_at,due_date,file_url";
  const ROBOT = "edit-bot", ASK = "edit-bot-ask";
  return {
    frameRead: (link: string) => videoCardDeps().frameio(link),
    // A team-only note on the card, through production-write, signed by the edit bot. Never a tweak, so it wakes nobody.
    cardNote: async (id: string, text: string, runId: string) => {
      const r = await editBotComment({
        operation: "comment", surface: "calendar", entity: "deliverable", id, source_edited_at: new Date().toISOString(),
        request_id: `mcp-edit-bot-${runId}-note`, expected_status: HANDED_IN,
        comment: { body: text, native_comment_id: `mcp-edit-bot-${runId}`, parent_id: "", audience: "internal", component: "video", is_tweak: false, round: null },
      });
      return r.status >= 200 && r.status < 300 && (r.json as JsonMap)?.ok === true && (r.json as JsonMap)?.native_committed === true;
    },
    asked: async (id: string) => {
      const { data, error } = await db().from("robot_state").select("value").eq("robot", ASK).eq("key", id).maybeSingle();
      if (error) throw fail("read what the bot asked", error);
      return ((data as JsonMap | null)?.value as JsonMap) || null;
    },
    // Atomic like takeLock: only lands while the row is still the one read.
    takeAsk: async (id: string, value: JsonMap, seen: JsonMap | null) => {
      const updated_at = new Date().toISOString();
      if (!seen) {
        const { error } = await db().from("robot_state").insert({ robot: ASK, key: id, value, updated_at });
        if (error && error.code === "23505") return false;
        if (error) throw fail("note the question", error);
        return true;
      }
      const q = db().from("robot_state").update({ value, updated_at }).eq("robot", ASK).eq("key", id);
      const { data, error } = await (seen.asked_at ? q.eq("value->>asked_at", String(seen.asked_at)) : q.is("value->>asked_at", null)).select("key");
      if (error) throw fail("note the question", error);
      return !!(data && data.length);
    },
    now: () => Date.now(),
    newRunId: () => crypto.randomUUID(),
    item: async (id: string) => {
      const { data, error } = await db().from("deliverables").select(COLS).eq("id", id).maybeSingle();
      if (error) throw fail("read the work item", error);
      return data;
    },
    openItems: async () => {
      const { data, error } = await db().from("deliverables").select(COLS).eq("kind", "video").eq("assignee_id", EDITOR_BOT_ID).in("status", EDIT_OPEN).limit(200);
      if (error) throw fail("read the bot's cards", error);
      return data || [];
    },
    card: async (id: string) => {
      const { data } = await db().from("calendar_posts").select("id,name,asset_url").eq("id", id).maybeSingle();
      return data;
    },
    clientName: async (slug: string) => {
      const { data } = await db().from("clients").select("display_name").eq("slug", slug).maybeSingle();
      return String((data as JsonMap | null)?.display_name || slug);
    },
    tweakNotes: async (deliverableId: string, since: string) => {
      const { data, error } = await db().from("production_comments").select("body,author_name,created_at").eq("deliverable_id", deliverableId)
        .eq("component", "video").eq("is_tweak", true).is("deleted_at", null).is("resolved_at", null).gt("created_at", since)
        .order("created_at", { ascending: true }).limit(20);
      if (error) throw fail("read the tweak notes", error);
      return (data || []) as JsonMap[];
    },
    // Guarded: only changes the row while it is still the bot's video in one of the expected statuses.
    setItem: async (id: string, from: string[], patch: JsonMap) => {
      const { data, error } = await db().from("deliverables").update(patch).eq("id", id).eq("kind", "video").eq("assignee_id", EDITOR_BOT_ID).in("status", from).select(COLS);
      if (error) throw fail("update the work item", error);
      return (data && data[0]) || null;
    },
    setCard: async (id: string, patch: JsonMap) => {
      const { error } = await db().from("calendar_posts").update(patch).eq("id", id);
      if (error) throw fail("update the calendar card", error);
    },
    locks: async (ids: string[]) => {
      const { data, error } = await db().from("robot_state").select("key,value").eq("robot", ROBOT).in("key", ids);
      if (error) throw fail("read the bot's locks", error);
      return Object.fromEntries(((data || []) as JsonMap[]).map((r) => [String(r.key), r.value]));
    },
    // Atomic: the first lock is an insert (the primary key lets one run win), a later one an update that only lands
    // while the lock is still exactly the one read (same run, same heartbeat, so a renewal in between keeps its owner).
    takeLock: async (id: string, value: JsonMap, seen: JsonMap | null) => {
      const updated_at = new Date().toISOString();
      if (!seen) {
        const { error } = await db().from("robot_state").insert({ robot: ROBOT, key: id, value, updated_at });
        if (error && error.code === "23505") return false;
        if (error) throw fail("lock the card", error);
        return true;
      }
      const { data, error } = await db().from("robot_state").update({ value, updated_at }).eq("robot", ROBOT).eq("key", id).eq("value->>run_id", String(seen.run_id)).eq("value->>beat_at", String(seen.beat_at)).select("key");
      if (error) throw fail("lock the card", error);
      return !!(data && data.length);
    },
  };
}
// studio_action "pizarra_*" (pizarra.mjs): the graphics page's design boards. Personal links work only for the names in
// fp_settings key pizarra_members (a list of SyncMate member names; empty or missing = off); the team link works with a
// first name (who.mjs makes the actions need "who" there). Files sit in the private graphic-kits bucket under pizarra/.
async function pizarraAllowed(member: string): Promise<boolean> {
  if (isTeamLink(member)) return true;
  try {
    const v = await fpSetting("pizarra_members");
    const list = Array.isArray(v) ? v : (v && typeof v === "object" && Array.isArray((v as JsonMap).members) ? (v as JsonMap).members as unknown[] : []);
    return list.map((x) => String(x)).includes(member);
  } catch (_e) { return false; }
}
function pizarraDeps(member: string, author: string) {
  const gone = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(String(e.message)));
  const fail = (what: string, e: { message?: string } | null) => new Error(`Could not ${what}: ${e?.message || "no answer"}`);
  const chk = (what: string, e: { code?: string; message?: string } | null) => { if (gone(e)) throw { missing: true }; if (e) throw fail(what, e); };
  return {
    allowed: () => pizarraAllowed(member),
    author,
    stored: async () => {
      const { data, error } = await db().from("pizarra_boards").select("client_slug").limit(2000);
      if (error) throw new Error("Could not read the saved clients.");
      return ((data || []) as JsonMap[]).map((r) => String(r.client_slug));
    },
    roster: async () => {
      const { data, error } = await db().from("clients").select("slug,display_name").eq("active", true);
      if (error) throw new Error("Could not read the client list.");
      return (data || []) as Array<{ slug: string; display_name: string }>;
    },
    id: () => crypto.randomUUID().replace(/-/g, "").slice(0, 8),
    list: async () => {
      const { data, error } = await db().from("pizarra_boards").select("client_slug").limit(2000);
      chk("read the boards", error);
      const out: JsonMap[] = [];
      for (const r of (data || []) as JsonMap[]) {
        const { data: v, error: e2 } = await db().from("pizarra_board_versions").select("version,made_by,created_at").eq("client_slug", r.client_slug).order("version", { ascending: false }).limit(1);
        chk("read the board versions", e2);
        if (v && v[0]) out.push({ client_slug: r.client_slug, version: v[0].version, made_by: v[0].made_by, updated_at: v[0].created_at });
      }
      return out.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    },
    clientNames: () => clientNameMap(db()).catch(() => new Map()),
    latest: async (slug: string) => {
      const { data, error } = await db().from("pizarra_board_versions").select("version,board,made_by,created_at").eq("client_slug", slug).order("version", { ascending: false }).limit(1);
      chk("read the board", error); return (data && data[0]) || null;
    },
    insertVersion: async (row: JsonMap) => {
      const { error } = await db().from("pizarra_board_versions").insert(row);
      if (error && (error as { code?: string }).code === "23505") return { conflict: true };
      chk("save the board", error); return { ok: true };
    },
    registerBoard: async (slug: string, by: string) => {
      const { error } = await db().from("pizarra_boards").upsert({ client_slug: slug, created_by: by }, { onConflict: "client_slug", ignoreDuplicates: true });
      chk("list the board", error); return { ok: true };
    },
    uploadLink: async (path: string) => {
      const { data, error } = await db().storage.from("graphic-kits").createSignedUploadUrl(path);
      if (error || !data?.signedUrl) throw new Error(`Could not make the upload link: ${error?.message || "no link returned"}`);
      return { url: data.signedUrl };
    },
    imageLink: async (path: string, seconds: number) => {
      const { data, error } = await db().storage.from("graphic-kits").createSignedUrl(path, seconds);
      if (error || !data?.signedUrl) return { url: "" };
      return { url: data.signedUrl };
    },
    put: async (path: string, bytes: Uint8Array, contentType: string) => {
      const { error } = await db().storage.from("graphic-kits").upload(path, bytes, { contentType, upsert: false });
      if (error && /already exists|duplicate/i.test(String(error.message))) return { exists: true };
      if (error) throw new Error(`Could not store the file: ${error.message}`);
      return { ok: true };
    },
    read: async (path: string) => {
      const { data, error } = await db().storage.from("graphic-kits").download(path);
      if (error || !data) return null;
      return { bytes: new Uint8Array(await data.arrayBuffer()), contentType: data.type || "" };
    },
  };
}

const GRAPHIC_BOT_ID = "57641ba5-d73a-4221-bdf2-aba28bc21101";
const OPEN_STATUSES = ["triage", "backlog", "todo", "in_progress", "tweak"];

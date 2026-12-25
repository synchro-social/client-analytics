// Supabase Edge Function: caption-generate
//
// The "Generate caption" button's AI job, moved off the n8n workflow "SyncView Calendar — Generate Caption"
// (docs/plans/2026-09-28-n8n-exit.md). Same steps: Frame.io file (direct lookup, Apify only as fallback) ->
// ElevenLabs Scribe -> Claude -> calendar-upsert, with progress and cancel in caption_jobs exactly as n8n writes
// them, so the Calendar page's poller, cancel button and refresh survival work unchanged. New here:
//   - the client's caption prompt is read from caption_prompts by this function (the page's copy is the fallback);
//   - the client's Brain voice (voice.md, its "Caption style" section when written) and one fixed set of writing
//     rules (writing-rules.mjs) go to the model with every caption;
//   - the team's choices before Generate (call to action, platform, a note) and "Redo with a note". The answer is the
//     caption and nothing else: no title ideas, no separate hashtags (hashtags only when the client's prompt asks);
//   - a transcript a person pastes in: the only source when the card has no Frame.io link, an extra otherwise.
//
//   POST { client, postId, assetUrl?, transcript?, captionPrompt?, jobId, cta?, platform?, note?, redo?, version? }
//     cta       one keyword from the client's list (caption_cta_options); empty = the model chooses
//     platform  instagram (default) | tiktok | youtube
//     note      a short note from the team, sent to the model apart from the transcript
//     redo      { caption }: re-run from the current caption plus the note.
//               A redo needs no video, never saves to the card (the page applies it if the box is unchanged) and
//               ends with the new caption on its row.
//     version   one letter, A to G: the caption is for that version of a trial card (assetUrl is that version's
//               video). Like a redo it never reads or saves the card's caption and ends with the caption on its row;
//               the page saves it to the version through trial-reels. The answer echoes the letter, so a page can
//               tell this function from an older one that would have saved to the card.
//     -> { ok: true, accepted: true, jobId }   the work continues in the background; the page polls caption-jobs
//     -> { ok: false, error }                  refused before anything ran (nothing written)
//
//   POST { target: "youtube_title", client, postId, jobId, assetUrl?, transcript?, caption?, note? }
//               The YouTube title tab's Generate (17 Dec 2026): up to three titles, one per line, on the job's row
//               Never saves to the card. The words come from the transcript a caption run kept for
//               this video, else the video is transcribed, else the pasted text or the caption. The row's post id ends
//               in ":yt", so a title run and a caption run never block or answer for each other.
//   GET  ?action=yt_prompt_get&client=<slug>           -> { ok, client, prompt, default_prompt, is_custom }
//   POST { action: "yt_prompt_save", client, prompt }  -> { ok, client, prompt }   ('' = the default)
//     The client's YouTube title prompt (youtube_title_prompts, closed to every browser role).
//   GET  ?action=cta_get&client=<slug>              -> { ok, client, options }   the client's call-to-action keywords
//   POST { action: "cta_save", client, options }   -> { ok, client, options }   saves them (the caption prompt editor)
//   GET  ?action=caption_history&client=<slug>&post=<id>        -> the card's caption versions (history pop-up)
//   GET  ?action=caption_history_index&client=<slug>&ids=<ids> -> which of those cards' captions have changed
//     The list lives in caption_cta_options, closed to every browser role: only this function reads and writes it.
//
// The page only calls this when the runtime switch caption_generate_ef_clients lists the client (default: n8n).
//
// Auth: a staff role key (X-Syncview-Key), the same as caption-jobs. Client review links are refused. The caller's
// staff headers are forwarded to calendar-upsert for the save, the way the page itself saves a card.
//
// Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, the staff role key secrets, ANTHROPIC_API_KEY, and for a
// card with a video ELEVENLABS_KEY (or ELEVENLABS_API_KEY), the key SyncMate transcribes with. Optional: APIFY_TOKEN (the fallback when the direct Frame.io lookup
// fails), BRAIN_GITLAB_TOKEN or BRAIN_GITHUB_TOKEN / BRAIN_BRANCH (the voice; without them captions are written without it),
// CAPTION_MODEL (default claude-sonnet-4-6, the model n8n uses).
//
// Just before the save the card's caption is read again: one typed and saved while the job ran is kept, and the
// job ends in error with no caption on its row (so the page saves nothing either).
//
// Never logs a transcript, a caption or a file name: only step names and status codes.

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import { authorizeStaffKey, staffAuthFailureStatus } from "../_shared/staff-role-auth.ts";
import { normalizeBrowserWriteClient } from "../_shared/browser-write-auth.ts";
import { buildPatch, selectJobs } from "../caption-jobs/jobs.mjs";
import { findClientFolder, parseBrainFacts } from "../brain/parse.mjs";
import { brainConfigured, brainFetch } from "../_shared/brain-repo.mjs";
import {
  acceptReply, assetKey, buildMessages, duplicateRun, failureUpdate, findTells, FRAME_QUERY, MAX_TOKENS, MODEL,
  normalizeCtaOptions, parseRequest, pickFrameMedia, rawTextFromResponse, revisionRequest, shareIds, scribeForm, THROTTLE_TRIES, THROTTLE_WAIT_MS, TRANSCRIPT_KEEP_MAX,
  transcriptFromScribe, voiceGuide,
  buildTitleMessages, parseTitleRequest, titlesFromReply, YT_DEFAULT_PROMPT, YT_JOB_SUFFIX, YT_PROMPT_MAX,
} from "./logic.mjs";
import { WRITING_RULES } from "./writing-rules.mjs";
import { apifyActorInput, mediaUrlFromApify } from "./apify.mjs";
import {
  CARD_HISTORY_MAX, cardHistoryMissing, historyAnswer, historyIndex, MAX_ROWS as HISTORY_MAX_ROWS, parseIds as parseHistoryIds, tableMissing as historyTableMissing,
} from "./history.mjs";
import { withStaffPass } from "../_shared/staff-pass.ts";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Max-Age": "7200",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-syncview-key, x-syncview-actor, x-syncview-role, x-syncview-source, x-syncview-client-token",
  "Cache-Control": "no-store",
};
// Supabase stops a background task at 400 s (paid plan). Every step checks this budget so a run ends with an
// honest error on its row instead of being cut off mid-step and left "running".
const BUDGET_MS = 370 * 1000;
const POLL_MS = 3000;
const NOT_READABLE = "Could not read the video from the Frame.io page — check the link opens a playable video and is not expired or private.";
const SAVE_FAILED = "The caption was generated but could not be saved to the sheet — it is kept on the card, save it manually or retry";
// The two ends where the generated caption is NOT saved and NOT handed back on the row (a page with an empty box
// saves a caption it finds on an error row, which would put it over the caption the card already has).
const KEPT_THEIRS = "A caption was written on this card while this one was being generated, so that one was kept.";
const CARD_UNREADABLE = "The caption was generated but the card could not be checked before saving, so nothing was saved. Try again.";

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}
const clean = (v: unknown): string => String(v == null ? "" : v).trim();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const env = (k: string) => Deno.env.get(k) || "";
const elevenKey = () => (env("ELEVENLABS_KEY") || env("ELEVENLABS_API_KEY")).trim();   // the names SyncMate uses
const ELEVENLABS_STT_URL = "https://api.elevenlabs.io/v1/speech-to-text";

type Job = {
  db: SupabaseClient;
  jobId: string;
  client: string;
  postId: string;
  assetUrl: string;
  transcript: string;
  captionPrompt: string;
  mode: "video" | "transcript" | "redo";
  cta: string;
  platform: string;
  note: string;
  redo: { caption: string } | null;
  version: string;
  target: "caption" | "youtube_title";
  rowPostId: string;
  titles: string[];
  context: string;
  forward: Record<string, string>;
  startedAt: number;
  caption: string;
};

const active = new Map<string, Job>();

async function patchJob(job: Job, fields: Record<string, unknown>) {
  const built = buildPatch({ jobId: job.jobId, ...fields }, new Date().toISOString());
  if (!built.ok) return;
  const patch = (built.patch || {}) as Record<string, unknown>;
  const { error } = await job.db.from("caption_jobs").upsert(patch, { onConflict: "job_id" });
  if (error) console.warn("[caption-generate] job row write failed", error.code || "");
}

function checkBudget(job: Job) {
  if (Date.now() - job.startedAt > BUDGET_MS) throw new Error("Timed out — the caption run took too long. Try again.");
}

async function checkCancel(job: Job) {
  const { data, error } = await job.db.from("caption_jobs").select("cancel_requested").eq("job_id", job.jobId).maybeSingle();
  // Same rule as n8n: a failed read never aborts, only an explicit cancel does.
  if (!error && data && data.cancel_requested === true) throw new Error("CANCELLED");
}

async function fetchT(url: string, init: RequestInit, ms: number): Promise<Response> {
  return await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
}

// n8n "Resolve Frame.io Direct": f.io short link -> 302 to next.frame.io/share/<id>[/view/<id>] -> one call to
// Frame.io's share-viewer GraphQL (the share id is the credential). Any failure returns "" and Apify is tried.
async function resolveFrameDirect(assetUrl: string): Promise<string> {
  try {
    let ids = shareIds(assetUrl);
    if (!ids) {
      const r = await fetchT(assetUrl, { method: "GET", redirect: "manual" }, 15000);
      ids = shareIds(r.headers.get("location") || "");
      await r.body?.cancel();
    }
    if (!ids) return "";
    const res = await fetchT("https://api.frame.io/graphql", {
      method: "POST",
      headers: { "content-type": "application/json", "apollographql-client-name": "syncview", "x-frameio-share-authentication": btoa(ids.shareId) },
      body: JSON.stringify({ query: FRAME_QUERY, variables: { s: ids.shareId } }),
    }, 20000);
    if (!res.ok) return "";
    return pickFrameMedia(await res.json(), ids.viewId);
  } catch (_e) {
    return "";
  }
}

// n8n "Run Apify Scraper" + "Extract Video URL", bounded to the time left.
async function resolveFrameApify(job: Job): Promise<string> {
  const token = env("APIFY_TOKEN");
  const left = Math.floor((BUDGET_MS - (Date.now() - job.startedAt)) / 1000) - 150;   // keep time for the transcription and Claude
  if (!token || left < 40) return "";
  const secs = Math.min(240, left);
  try {
    const r = await fetchT(`https://api.apify.com/v2/acts/apify~web-scraper/run-sync-get-dataset-items?timeout=${secs}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(apifyActorInput(job.assetUrl)),
    }, (secs + 20) * 1000);
    if (!r.ok) return "";
    return mediaUrlFromApify(await r.json());
  } catch (_e) {
    return "";
  }
}

// The words said in the video: one request to ElevenLabs, which downloads the video itself from the link and answers
// with the text when it is done (seconds for a reel). A cancel pressed meanwhile stops waiting for it.
async function transcribe(job: Job, mediaUrl: string): Promise<string> {
  const start = async () => {
    const form = new FormData();
    for (const [k, v] of scribeForm(mediaUrl)) form.append(k, v);
    const stop = new AbortController();
    let settled = false;
    const answer = fetch(ELEVENLABS_STT_URL, {
      method: "POST", headers: { "xi-api-key": elevenKey(), Accept: "application/json" }, body: form, signal: stop.signal,
    }).then(async (r) => ({ status: r.status, text: await r.text() })).finally(() => { settled = true; });
    answer.catch(() => {});   // read below; this only keeps a stopped request from being reported as unhandled
    try {
      for (let waits = 1; !settled; waits++) {
        await Promise.race([answer.then(() => {}, () => {}), sleep(POLL_MS)]);
        if (settled) break;
        if (waits % 4 === 0) await checkCancel(job);
        checkBudget(job);
      }
    } catch (e) {
      stop.abort();
      throw e;
    }
    return await answer.catch(() => { throw new Error("Transcription failed (no answer from ElevenLabs). Try again."); });
  };
  let r = await start();
  // 429 starts nothing, so asking again never pays twice. Any other refusal is not repeated: it may have been billed.
  for (let tries = 1; r.status === 429 && tries < THROTTLE_TRIES; tries++) {
    await sleep(THROTTLE_WAIT_MS);
    await checkCancel(job);
    checkBudget(job);
    r = await start();
  }
  return transcriptFromScribe(r.status, r.text);
}

async function readCaptionPrompt(job: Job): Promise<string> {
  const { data, error } = await job.db.from("caption_prompts").select("prompt").eq("client_slug", job.client).maybeSingle();
  if (error) {
    console.warn("[caption-generate] caption_prompts read failed; using the page's copy", error.code || "");
    return job.captionPrompt;
  }
  return data ? String(data.prompt || "") : "";
}

// The brain function's approach (supabase/functions/brain): the private brain repository through the GitHub API,
// the client's folder matched by slug, voice.md parsed into sections.
let folderCache: { at: number; names: string[] } | null = null;
async function readVoice(job: Job): Promise<{ source: string; text: string }> {
  if (!brainConfigured()) return { source: "none", text: "" };
  const ref = encodeURIComponent(env("BRAIN_BRANCH") || "main");
  // GitLab (BRAIN_GITLAB_TOKEN) or GitHub, GitHub-shaped either way (../_shared/brain-repo.mjs).
  const gh = (path: string, accept: string) => brainFetch(path, { signal: AbortSignal.timeout(15000) }, accept, "syncview-caption-generate");
  try {
    if (!folderCache || Date.now() - folderCache.at > 3 * 60 * 1000) {
      const r = await gh(`contents/clients?ref=${ref}`, "application/vnd.github+json");
      if (!r.ok) { await r.body?.cancel(); return { source: "none", text: "" }; }
      const items = await r.json() as Array<{ name: string; type: string }>;
      folderCache = { at: Date.now(), names: items.filter((i) => i.type === "dir").map((i) => i.name) };
    }
    const folder = findClientFolder(folderCache.names, job.client);
    if (!folder) return { source: "none", text: "" };
    const r = await gh(`contents/clients/${folder}/voice.md?ref=${ref}`, "application/vnd.github.raw+json");
    if (!r.ok) { await r.body?.cancel(); return { source: "none", text: "" }; }
    const guide = voiceGuide(parseBrainFacts(await r.text(), "voice"));
    // dreams.md (POLICY/dreamer.md in the brain): its Audience and Voice lines, always labelled as dreamt, not facts.
    let dreams = "";
    try {
      const d = await gh(`contents/clients/${folder}/dreams.md?ref=${ref}`, "application/vnd.github.raw+json");
      dreams = d.ok ? dreamsForCaption(await d.text()) : (await d.body?.cancel(), "");
    } catch (_e) {
      console.warn("[caption-generate] brain dreams read failed; writing with the voice guide only");
    }
    return dreams ? { source: guide.source, text: `${guide.text}${guide.text ? "\n\n" : ""}${dreams}` } : guide;
  } catch (_e) {
    console.warn("[caption-generate] brain voice read failed; writing without it");
    return { source: "none", text: "" };
  }
}

// The Audience and Voice sections of a client's dreams.md, citations dropped, under a label that says they are the
// brain's own read, not facts. "" when there is none.
export function dreamsForCaption(md: string): string {
  const keep = String(md || "").split(/^## /m).slice(1).filter((s) => /^(audience|voice)/i.test(s));
  const lines = keep.flatMap((s) => s.split("\n").filter((l) => l.startsWith("- ")))
    .map((l) => l.replace(/\s*\[[^\]]*\]/g, "").trim()).filter(Boolean);
  if (!lines.length) return "";
  return `Dreamt by the brain (our read of this client, not facts; background for tone and audience, never quote it or state it as fact):\n${lines.join("\n").slice(0, 2000)}`;
}

// The client's own call-to-action keywords (caption_cta_options), staff-edited with the caption prompt. A client with
// no row, or a failed read, simply has none: the note box still works.
async function readCtaOptions(job: Job): Promise<string[]> {
  const { data, error } = await job.db.from("caption_cta_options").select("options").eq("client_slug", job.client).maybeSingle();
  if (error) {
    console.warn("[caption-generate] cta options read failed; writing without a list", error.code || "");
    return [];
  }
  return normalizeCtaOptions(data ? (data as { options?: unknown }).options : []);
}

async function claude(system: string, messages: Array<{ role: string; content: string }>): Promise<string> {
  const r = await fetchT("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": env("ANTHROPIC_API_KEY"), "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: env("CAPTION_MODEL") || MODEL, max_tokens: MAX_TOKENS, system, messages }),
  }, 120000);
  if (!r.ok) { await r.body?.cancel(); throw new Error(`The caption writer did not answer (${r.status}). Try again.`); }
  return rawTextFromResponse(await r.json());
}

async function writeCaption(job: Job, videoTranscript: string): Promise<string> {
  const [captionPrompt, voice, ctaOptions] = await Promise.all([readCaptionPrompt(job), readVoice(job), readCtaOptions(job)]);
  const m = buildMessages({
    captionPrompt, voice, videoTranscript, pastedTranscript: job.transcript, rules: WRITING_RULES,
    note: job.note, cta: job.cta, ctaOptions, platform: job.platform, redo: job.redo,
  });
  const first = await claude(m.system, [{ role: "user", content: m.user }]);
  // A reply that reads like talk to a person (a question, a note about a missing transcript, a preamble, a "---" line)
  // is never a caption. Nothing is saved; the job ends in an error the box shows and the caption stays as it was.
  const accepted = acceptReply(first, !!job.redo);
  if (!accepted.ok) throw new Error(accepted.error);
  let out: string = accepted.caption || "";
  const tells = findTells(out);
  if (tells.length) {
    // One revision for the mechanical tells; if it fails or comes back empty, the first draft stands.
    try {
      checkBudget(job);
      const revised = await claude(m.system, [
        { role: "user", content: m.user }, { role: "assistant", content: first }, { role: "user", content: revisionRequest(tells) },
      ]);
      const again = acceptReply(revised, !!job.redo);
      if (again.ok && again.caption) out = again.caption;
    } catch (_e) { /* the first draft stands */ }
  }
  return out;
}

// The card's caption as saved right now, read just before the save: someone may have typed and saved one while
// this job was queued or running, and calendar-upsert writes the caption without a base, so it would be replaced.
// null when the card cannot be read; the caller then saves nothing.
async function savedCaption(job: Job): Promise<string | null> {
  try {
    const { data, error } = await job.db.from("calendar_posts").select("caption")
      .eq("client", job.client).eq("id", job.postId).maybeSingle();
    if (error) { console.warn("[caption-generate] card read before save failed", error.code || ""); return null; }
    return clean(data && (data as { caption?: unknown }).caption);
  } catch (_e) {
    console.warn("[caption-generate] card read before save failed");
    return null;
  }
}

// n8n "Save caption (calendar-upsert)" + "Save Caption to Sheet": the same body, and only ok:true counts as saved.
async function saveCaption(job: Job): Promise<boolean> {
  try {
    const r = await fetchT(`${env("SUPABASE_URL")}/functions/v1/calendar-upsert`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...job.forward, "X-Syncview-Source": "caption-generate" },
      body: JSON.stringify({ client: job.client, post: { id: job.postId, caption: job.caption } }),
    }, 30000);
    const j = await r.json().catch(() => null);
    if (!j || j.ok !== true) console.warn("[caption-generate] calendar-upsert refused", r.status, clean(j && j.error).slice(0, 60));
    return !!j && j.ok === true;
  } catch (_e) {
    return false;
  }
}

// The words of the post's video, kept on the job row so a later redo can use them. A failed write (the column is not
// there yet) only means a later redo transcribes again; it never fails the caption.
async function keepTranscript(job: Job, text: string) {
  const kept = clean(text).slice(0, TRANSCRIPT_KEEP_MAX);
  if (!kept) return;
  const { error } = await job.db.from("caption_jobs").update({ transcript: kept, transcript_asset: assetKey(job.assetUrl) }).eq("job_id", job.jobId);
  if (error) console.warn("[caption-generate] transcript not kept", error.code || "");
}

// The newest transcript an earlier run kept for this post AND this video ("" when there is none, it belongs to a
// different video link (the card's video was replaced), or it cannot be read).
async function latestTranscript(job: Job): Promise<string> {
  const { data, error } = await job.db.from("caption_jobs").select("transcript")
    .eq("client", job.client).in("post_id", [job.postId, job.postId + YT_JOB_SUFFIX]).eq("transcript_asset", assetKey(job.assetUrl)).neq("job_id", job.jobId)
    .not("transcript", "is", null).neq("transcript", "").order("updated_at", { ascending: false }).limit(1);
  if (error) {
    console.warn("[caption-generate] kept transcript read failed", error.code || "");
    return "";
  }
  const row = Array.isArray(data) ? data[0] : null;
  return clean(row && (row as { transcript?: unknown }).transcript);
}

async function transcribeVideo(job: Job): Promise<string> {
  const media = (await resolveFrameDirect(job.assetUrl)) || (await resolveFrameApify(job));
  if (!media) throw new Error(NOT_READABLE);
  checkBudget(job);
  await patchJob(job, { stage: "transcribing" });
  const text = await transcribe(job, media);
  await checkCancel(job);                         // n8n "Cancel check 1": before the caption writer is ever called
  return text;
}

// The client's YouTube title prompt. A failed read (or the table not there yet) uses the default.
async function readYtPrompt(db: SupabaseClient, client: string): Promise<{ prompt: string; ok: boolean }> {
  const { data, error } = await db.from("youtube_title_prompts").select("prompt").eq("client_slug", client).maybeSingle();
  if (error) {
    console.warn("[caption-generate] youtube_title_prompts read failed; using the default", error.code || "");
    return { prompt: "", ok: false };
  }
  return { prompt: data ? String((data as { prompt?: unknown }).prompt || "") : "", ok: true };
}

const NO_WORDS = "There is nothing to write titles from yet. Generate the caption first, or add a Frame.io video link.";

async function runTitles(job: Job) {
  // The words a caption run kept for this video first (no second transcription), then the video itself.
  let words = await latestTranscript(job);
  if (!words && job.assetUrl) {
    if (!elevenKey()) throw new Error("Video transcription is not set up yet. Generate the caption from a pasted transcript first.");
    words = await transcribeVideo(job);
    await keepTranscript(job, words);   // kept on this row too, so a later caption or title run reuses it
  }
  if (!words && !job.transcript && !clean(job.context)) throw new Error(NO_WORDS);
  checkBudget(job);
  await checkCancel(job);
  await patchJob(job, { stage: "writing" });
  const [p, voice] = await Promise.all([readYtPrompt(job.db, job.client), readVoice(job)]);
  const m = buildTitleMessages({
    prompt: p.prompt, voice, videoTranscript: words, pastedTranscript: job.transcript,
    caption: job.context, note: job.note, rules: WRITING_RULES,
  });
  const got = titlesFromReply(await claude(m.system, [{ role: "user", content: m.user }]));
  if (!got.ok) throw new Error(got.error);
  job.titles = got.titles || [];
  await checkCancel(job);
  await patchJob(job, { status: "done", stage: "done", caption: job.titles.join("\n") });
}

async function run(job: Job) {
  active.set(job.jobId, job);
  try {
    if (job.target === "youtube_title") { await runTitles(job); return; }
    let videoTranscript = "";
    if (job.mode === "video") {
      videoTranscript = await transcribeVideo(job);
      await keepTranscript(job, [videoTranscript, job.transcript].filter(Boolean).join("\n\n"));
    } else if (job.mode === "transcript") {
      await keepTranscript(job, job.transcript);
    } else if (job.mode === "redo") {
      // A redo works from the video's words: the ones the last Generate kept, else the card's video is transcribed now.
      // Only a post with no video and no kept transcript goes without (the model is told so).
      videoTranscript = await latestTranscript(job);
      if (!videoTranscript && job.assetUrl) {
        videoTranscript = await transcribeVideo(job);
        await keepTranscript(job, videoTranscript);
      }
    }
    checkBudget(job);
    await checkCancel(job);                       // n8n "Cancel check 1": before the caption writer is ever called
    if (job.mode !== "transcript") await patchJob(job, { stage: "writing" });   // a transcript-only row starts at writing
    job.caption = await writeCaption(job, videoTranscript);
    await checkCancel(job);                       // n8n "Cancel check 2": a cancelled caption is never saved
    if (job.redo || job.version) {
      // A redo never touches the card. The page applies the new caption only if the box still holds the caption the
      // redo started from, so a caption typed or edited meanwhile is never overwritten.
      // A trial version's caption never touches the card either: the page saves it to that version (trial-reels
      // version_fields_set), and only while the version's caption box is still empty.
      await patchJob(job, { status: "done", stage: "done", caption: job.caption });
      return;
    }
    // A caption already on the card wins (typed while this job waited or ran). Neither end hands the generated
    // caption back on the row, so no page saves it over theirs either.
    const onCard = await savedCaption(job);
    if (onCard === null) { job.caption = ""; throw new Error(CARD_UNREADABLE); }
    if (onCard && onCard !== clean(job.caption)) { job.caption = ""; throw new Error(KEPT_THEIRS); }
    if (!onCard && !(await saveCaption(job))) throw new Error(SAVE_FAILED);
    await patchJob(job, { status: "done", stage: "done", caption: job.caption });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // A redo's failure never hands a caption back: the page would take an error row with a caption as a caption to save.
    const { cancelled, update } = failureUpdate(job.jobId, msg, job.redo || job.version ? "" : job.caption);
    console.warn("[caption-generate] job ended", cancelled ? "cancelled" : "error");
    await patchJob(job, update);
  } finally {
    active.delete(job.jobId);
  }
}

// If the platform stops this worker anyway, leave no row saying "running".
addEventListener("beforeunload", () => {
  for (const job of active.values()) {
    patchJob(job, { status: "error", stage: "error", error: "The caption run was stopped by the server. Try again.", ...(job.caption && !job.version ? { caption: job.caption } : {}) });
  }
});

// The client's call-to-action keywords for the caption prompt editor and the Generate caption box.
async function ctaAction(supabaseUrl: string, serviceKey: string, req: Request, body: Record<string, unknown>, action: string): Promise<Response> {
  const client = normalizeBrowserWriteClient(body.client);
  if (!client) return json({ ok: false, error: "client required" }, 400);
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  try {
    if (action === "cta_get") {
      const { data, error } = await db.from("caption_cta_options").select("options").eq("client_slug", client).maybeSingle();
      if (error) throw error;
      return json({ ok: true, client, options: normalizeCtaOptions(data ? (data as { options?: unknown }).options : []) });
    }
    const options = normalizeCtaOptions(body.options);
    const actor = clean(req.headers.get("x-syncview-actor")).slice(0, 120) || "syncview";
    const { error } = await db.from("caption_cta_options").upsert(
      { client_slug: client, options, updated_at: new Date().toISOString(), updated_by: actor }, { onConflict: "client_slug" });
    if (error) throw error;
    // The same trail the caption prompt save leaves; a failure here never undoes the save.
    const { error: eventError } = await db.from("settings_events").insert({
      surface: "caption_prompts", client_slug: client, actor, role: clean(req.headers.get("x-syncview-role")).slice(0, 40) || null,
      action: "cta_save", source: "caption-generate", payload: { cta_count: options.length },
    });
    if (eventError) console.warn("[caption-generate] settings event write failed", eventError.code || "");
    return json({ ok: true, client, options });
  } catch (e) {
    console.warn("[caption-generate] cta list failed", (e as { code?: string } | null)?.code || "");
    return json({ ok: false, error: "Could not read or save the call to action choices. Try again." }, 500);
  }
}

// The client's YouTube title prompt for the prompt editor's YouTube title tab. Before the table exists the read answers
// the default (is_custom false) and a save answers an error.
async function ytPromptAction(supabaseUrl: string, serviceKey: string, req: Request, body: Record<string, unknown>, action: string): Promise<Response> {
  const client = normalizeBrowserWriteClient(body.client);
  if (!client) return json({ ok: false, error: "client required" }, 400);
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  if (action === "yt_prompt_get") {
    const p = await readYtPrompt(db, client);
    return json({ ok: true, client, prompt: p.prompt, default_prompt: YT_DEFAULT_PROMPT, is_custom: !!p.prompt.trim(), available: p.ok });
  }
  const raw = String(body.prompt == null ? "" : body.prompt);
  if (raw.length > YT_PROMPT_MAX || raw.includes("\0")) return json({ ok: false, error: "prompt too long" }, 400);
  // Saving the default verbatim is saving nothing, so a later change to the default reaches this client.
  const prompt = raw.trim() === YT_DEFAULT_PROMPT.trim() ? "" : raw;
  const actor = clean(req.headers.get("x-syncview-actor")).slice(0, 120) || "syncview";
  const { error } = await db.from("youtube_title_prompts").upsert(
    { client_slug: client, prompt, updated_at: new Date().toISOString(), updated_by: actor }, { onConflict: "client_slug" });
  if (error) {
    console.warn("[caption-generate] youtube title prompt save failed", error.code || "");
    return json({ ok: false, error: "Could not save the YouTube title prompt. Try again." }, 500);
  }
  const { error: eventError } = await db.from("settings_events").insert({
    surface: "youtube_title_prompts", client_slug: client, actor, role: clean(req.headers.get("x-syncview-role")).slice(0, 40) || null,
    action: "save", source: "caption-generate", payload: { prompt_length: prompt.length, uses_default: !prompt },
  });
  if (eventError) console.warn("[caption-generate] settings event write failed", eventError.code || "");
  return json({ ok: true, client, prompt });
}

// Caption history (migrations/2026-10-23-caption-versions.sql), read by the Calendar's history pop-up. Before the
// migration is applied both answer { ok: true, available: false } and the page shows no history icon.
//   ?action=caption_history&client=<slug>&post=<id>[&field=caption_alt]  -> { ok, available, versions }
//   ?action=caption_history_index&client=<slug>&ids=<id,id,...>          -> { ok, available, changed: [id] }
/* The card's whole history (docs/ops/SITE_LOGGING.md): who did what, when, from every ledger. Staff only, like the
   caption history. Before its migration is applied it answers available: false. */
async function cardHistoryAction(supabaseUrl: string, serviceKey: string, q: URLSearchParams): Promise<Response> {
  const client = normalizeBrowserWriteClient(q.get("client"));
  if (!client) return json({ ok: false, error: "client required" }, 400);
  const card = clean(q.get("post"));
  if (!/^[A-Za-z0-9_.:-]{1,200}$/.test(card)) return json({ ok: false, error: "post required" }, 400);
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const { data, error } = await db.rpc("card_history_v1", {
    p_surface: q.get("surface") === "sxr" ? "sxr" : "calendar", p_client: client, p_card: card, p_limit: CARD_HISTORY_MAX,
  });
  if (error) {
    if (cardHistoryMissing(error)) return json({ ok: true, available: false, rows: [] });
    console.warn("[caption-generate] card history read failed", (error as { code?: string }).code || "");
    return json({ ok: false, error: "Could not read this card's history. Try again." }, 500);
  }
  return json({ ok: true, available: true, rows: data || [], more: (data || []).length >= CARD_HISTORY_MAX });
}

async function historyAction(supabaseUrl: string, serviceKey: string, q: URLSearchParams, action: string): Promise<Response> {
  const client = normalizeBrowserWriteClient(q.get("client"));
  if (!client) return json({ ok: false, error: "client required" }, 400);
  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  try {
    if (action === "caption_history_index") {
      const ids = parseHistoryIds(q.get("ids"));
      if (!ids.length) return json({ ok: true, available: true, changed: [] });
      const { data, error } = await db.from("caption_versions").select("post_id,kind,actor,created_at,id")
        .eq("client", client).eq("field", "caption").in("post_id", ids)
        .order("created_at", { ascending: true }).order("id", { ascending: true }).limit(HISTORY_MAX_ROWS * 5);
      if (error) {
        if (historyTableMissing(error)) return json({ ok: true, available: false, changed: [] });
        throw error;
      }
      return json(historyIndex(data || []));
    }
    const post = clean(q.get("post"));
    if (!/^[A-Za-z0-9_.:-]{1,200}$/.test(post)) return json({ ok: false, error: "post required" }, 400);
    const field = q.get("field") === "caption_alt" ? "caption_alt" : "caption";
    const { data, error } = await db.from("caption_versions")
      .select("id,kind,text,note,restored_from,actor,actor_role,created_at")
      .eq("client", client).eq("post_id", post).eq("field", field)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(HISTORY_MAX_ROWS);
    if (error) {
      if (historyTableMissing(error)) return json({ ok: true, available: false, versions: [] });
      throw error;
    }
    // The client's own caption notes, to tell a client edit from another unmarked save. A failed read only
    // means those saves keep the plain "Saved" label.
    let noteTimes: string[] = [];
    const { data: ev } = await db.from("calendar_post_events").select("ts")
      .eq("client", client).eq("post_id", post).eq("component", "caption").eq("role", "client")
      .order("ts", { ascending: false }).limit(200);
    if (Array.isArray(ev)) noteTimes = ev.map((e) => String((e as { ts?: string }).ts || ""));
    return json(historyAnswer(data || [], noteTimes));
  } catch (e) {
    console.warn("[caption-generate] caption history read failed", (e as { code?: string } | null)?.code || "");
    return json({ ok: false, error: "Could not read the caption history. Try again." }, 500);
  }
}

Deno.serve(withStaffPass(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST" && req.method !== "GET") return json({ ok: false, error: "method not allowed" }, 405);
  if (req.headers.get("x-syncview-client-token")) return json({ ok: false, error: "staff_only" }, 403);
  const supabaseUrl = env("SUPABASE_URL"), serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return json({ ok: false, error: "server not configured" }, 500);

  const key = clean(req.headers.get("x-syncview-key"));
  const auth = authorizeStaffKey(key, ["admin", "smm", "creative"]);
  if (!auth.ok) return json({ ok: false, error: "unauthorized" }, staffAuthFailureStatus(auth));

  if (req.method === "GET") {
    // Reads only, sent as a GET so that opening a box writes nothing: the client's call to action choices
    // (?action=cta_get&client=...) and the caption history (?action=caption_history / caption_history_index).
    const q = new URL(req.url).searchParams;
    const action = q.get("action");
    if (action === "card_history") return await cardHistoryAction(supabaseUrl, serviceKey, q);
    if (action === "caption_history" || action === "caption_history_index") return await historyAction(supabaseUrl, serviceKey, q, action);
    if (action === "yt_prompt_get") return await ytPromptAction(supabaseUrl, serviceKey, req, { client: q.get("client") }, action);
    if (q.get("action") !== "cta_get") return json({ ok: false, error: "method not allowed" }, 405);
    return await ctaAction(supabaseUrl, serviceKey, req, { client: q.get("client") }, "cta_get");
  }
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const action = clean(body && body.action);
  if (action === "cta_get" || action === "cta_save") return await ctaAction(supabaseUrl, serviceKey, req, body, action);
  if (action === "yt_prompt_get" || action === "yt_prompt_save") return await ytPromptAction(supabaseUrl, serviceKey, req, body, action);
  const isTitle = clean(body && body.target) === "youtube_title";

  const parsed = isTitle ? parseTitleRequest(body) : parseRequest(body);
  if (!parsed.ok) return json({ ok: false, error: parsed.error }, 400);
  const client = normalizeBrowserWriteClient(parsed.client);
  if (!client) return json({ ok: false, error: "client required" }, 400);
  if (!env("ANTHROPIC_API_KEY")) return json({ ok: false, error: "The caption writer is not set up yet (missing AI key)." }, 503);
  if (!isTitle && (parsed as Record<string, unknown>).mode === "video" && !elevenKey()) {
    return json({ ok: false, error: "Video transcription is not set up yet. Paste the transcript instead." }, 503);
  }

  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  // n8n "Guard read jobs" + "Check duplicate run": a second run for a card with a fresh running job is refused.
  // A failed read never blocks.
  const rowPostId = String(parsed.postId) + (isTitle ? YT_JOB_SUFFIX : "");
  const { data: rows } = await db.from("caption_jobs")
    .select("job_id,client,post_id,status,stage,caption,error,cancel_requested,started_at,updated_at")
    .eq("client", client).eq("post_id", rowPostId).order("updated_at", { ascending: false }).limit(50);
  if (duplicateRun(selectJobs(rows || [], { postId: rowPostId }, Date.now()), String(parsed.jobId), Date.now())) {
    return json({ ok: false, error: isTitle ? "YouTube titles are already generating for this card" : "A caption is already generating for this card" }, 409);
  }

  const forward: Record<string, string> = { "X-Syncview-Key": key };
  for (const h of ["x-syncview-actor", "x-syncview-role"]) {
    const v = clean(req.headers.get(h));
    if (v) forward[h === "x-syncview-actor" ? "X-Syncview-Actor" : "X-Syncview-Role"] = v.slice(0, 120);
  }
  const p = parsed as Record<string, unknown>;
  const job: Job = {
    db, jobId: String(p.jobId), client, postId: String(p.postId), assetUrl: String(p.assetUrl || ""),
    transcript: String(p.transcript || ""), captionPrompt: String(p.captionPrompt || ""),
    mode: p.mode === "video" ? "video" : p.mode === "redo" ? "redo" : "transcript", forward, startedAt: Date.now(), caption: "",
    cta: String(p.cta || ""), platform: String(p.platform || "instagram"), note: String(p.note || ""),
    redo: isTitle ? null : ((p.redo as { caption: string } | null) || null),
    context: isTitle ? String(p.caption || "") : "",   // a title run: the card's caption, as context only
    version: String(p.version || ""),
    target: isTitle ? "youtube_title" : "caption", rowPostId, titles: [],
  };
  // n8n "Progress scraping": the row the page's poller confirms the job by. A card with no video starts at writing.
  // An INSERT, not an upsert: a job id that already exists is refused, so a re-post can never clear a cancel or
  // start a second run of the same job (the primary key makes two racing posts end with one refused too).
  const first = buildPatch({
    jobId: job.jobId, client, postId: rowPostId, status: "running", stage: !isTitle && job.mode === "video" ? "scraping" : "writing",
    caption: "", error: "", cancel_requested: false, started_at: new Date().toISOString(),
  }, new Date().toISOString());
  if (!first.ok) return json({ ok: false, error: first.error }, 400);
  const { error: insertError } = await db.from("caption_jobs").insert(first.patch);
  if (insertError) {
    if (insertError.code === "23505") return json({ ok: false, error: "This caption job was already started" }, 409);
    console.warn("[caption-generate] job row insert failed", insertError.code || "");
    return json({ ok: false, error: "Could not start the caption job. Try again." }, 500);
  }
  const work = run(job);
  const rt = (globalThis as unknown as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
  if (rt && typeof rt.waitUntil === "function") rt.waitUntil(work);
  return json({ ok: true, accepted: true, jobId: job.jobId, ...(job.version ? { version: job.version } : {}) });
}));

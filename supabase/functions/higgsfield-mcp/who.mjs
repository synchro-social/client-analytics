// Who made a thing, and what the connector calls itself. Plain JavaScript with
// no Deno parts, so a unit test can run it (index.ts imports it).
//
// The shared team link is the one hf_team_members row whose name is "Team".
// It is recognised by that name, never by its key. On it, every tool takes an
// optional "who" (a first name) so jobs and brain saves say "<who> (team)" and
// the activity log names the person. Personal links ignore "who" and keep
// their own name.

import { RECAP_MARK, isRecapSave, sameClient } from "./recap.mjs";
import { planLogSummary } from "./planlog.mjs";

export const TEAM_NAME = "Team";

// What Claude shows for this connector, and its icon (the real favicon of the
// agency's public site). Claude would otherwise show the host's icon.
export const SERVER_NAME = "synchro";
export const SERVER_ICON = { src: "https://synchrosocial.com/images/logo.png", mimeType: "image/png", sizes: ["500x500"] };
// "title" is the display name a client may show (the connector is called SyncMate); "name" stays the stable id.
export const SERVER_INFO = { name: SERVER_NAME, title: "SyncMate", version: "2.0.0", icons: [SERVER_ICON] };

export function isTeamLink(member) {
  return member === TEAM_NAME;
}

// A first name only: letters, spaces, hyphen, apostrophe, dot; at most 40
// characters. Anything else is dropped so a log line cannot be forged.
export function cleanWho(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[^\p{L}\p{M} .'-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 40).trim();
}

// The name to record for this call. Only the team link uses "who".
export function authorFor(member, who) {
  if (!isTeamLink(member)) return member;
  const name = cleanWho(who);
  return name ? `${name} (team)` : member;
}

export const TEAM_START_NOTE =
  'This is the shared team link, so at the start of this conversation ask the person for their first name once (say it is only so the activity log shows who did what), remember it, and pass it as "who" on every tool call, together with "summary". brain_change and studio_profile_save refuse to save without it. So does every other call that changes something about a client (feedback notes, kits, uploads, vault saves, review decisions, trial reel logs); reading stays free.';

// On the team link, the tools that save to a client's brain need a person's
// name, or the save is signed only "Team". Every other tool works without it.
export const WHO_REQUIRED_TOOLS = new Set(["brain_change", "studio_profile_save", "feedback_note"]);
export const WHO_REQUIRED_REPLY =
  "Tell me your first name first, so the team knows who saved this. Then I'll save it. (Nothing was saved: on the shared team link, pass the person's first name as \"who\" and call this again.)";

// What the team link's copy of those tools' descriptions adds, so Claude passes
// "who" before saving. Personal links see the descriptions unchanged.
export const TEAM_SAVE_NOTE =
  ' This is the shared team link: always pass "who" (the person\'s first name; ask for it first if you do not know it). Without it nothing is saved and the person is asked for their name.';

// The team link's "who" setting. The shared wording (leave it out unless asked)
// made Claude send no name until a call was refused, so this link says the opposite.
export const TEAM_WHO_DESCRIPTION =
  "This is the shared team link: the person's first name. Ask for it once at the start of the conversation, then pass it on every call.";

export function teamTools(tools, member) {
  if (!isTeamLink(member)) return tools;
  return tools.map((t) => {
    const out = WHO_REQUIRED_TOOLS.has(t.name) ? { ...t, description: t.description + TEAM_SAVE_NOTE } : t;
    const who = t.inputSchema?.properties?.who;
    if (!who) return out;
    return { ...out, inputSchema: { ...t.inputSchema, properties: { ...t.inputSchema.properties, who: { ...who, description: TEAM_WHO_DESCRIPTION } } } };
  });
}

// The refusal text when this call must not run, or "" when it may. Personal
// links never need "who": they already name the person.
// studio_action is one tool for many actions; its saving action tool_save needs
// the name too (args is the tool's arguments, so the action can be read).
// Every studio_action action that changes something about a client (client memory, 11 Dec 2026). Reads stay free:
// frame_plan, vault_everything, vault_list, vault_read, vault_download_link, vault_usage, graphic_kit and the history actions.
// The pizarra reads are listed too (they were before). test/higgsfield-team-who-required.js walks ACTION_NAMES, so a new
// saving or uploading action that is not listed here fails the test.
export const WHO_REQUIRED_ACTIONS = new Set([
  "tool_save", "tool_undo", "graphic_kit_save", "graphic_kit_undo", "guide_save",
  "pizarra_list", "pizarra_get", "pizarra_save", "pizarra_upload_link", "pizarra_upload", "pizarra_image",
  "review_decide", "calendar_move", "calendar_caption", "calendar_placeholder", "calendar_day_label", "calendar_trial_only", "card_edit",
  "frame_comment", "edit_bot_ask", "frame_upload_test", "frame_upload", "frame_version", "frame_finish", "look_learned",
  "vault_save", "vault_upload_link", "vault_link_videos", "vault_unlink_videos", "vault_delete",
  // Reading client Slack: who read what is logged, so the shared link says who.
  "client_slack",
  // Card and calendar reads: the shared link is let in by first name, so ask for it instead of answering "not allowed".
  "work_items", "calendar_read", "review_queue", "change_history",
  "plan_log",
]);
// trial_reels is one action with steps: log and update change a client's rows, guide and list only read.
const WHO_REQUIRED_STEPS = { trial_reels: new Set(["log", "update"]) };
function innerArgs(raw) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw;
  if (typeof raw === "string" && raw.trim().startsWith("{")) { try { const v = JSON.parse(raw); if (v && typeof v === "object" && !Array.isArray(v)) return v; } catch { /* none */ } }
  return {};
}
export function whoRefusal(member, tool, who, args) {
  const action = tool === "studio_action" && args && typeof args.action === "string" ? args.action.trim().toLowerCase().replace(/[\s-]+/g, "_") : "";
  if (!isTeamLink(member)) return "";
  let needs = WHO_REQUIRED_TOOLS.has(tool) || WHO_REQUIRED_ACTIONS.has(action);
  if (!needs && WHO_REQUIRED_STEPS[action]) {
    const step = String(innerArgs(args.args).step || "").trim().toLowerCase();
    needs = WHO_REQUIRED_STEPS[action].has(step);
  }
  if (!needs) return "";
  // A name needs at least one letter: "-" or "." is not a person.
  return /\p{L}/u.test(cleanWho(who)) ? "" : WHO_REQUIRED_REPLY;
}

// ---- Activity log (hf_activity) ------------------------------------------
// One row per tools/call, success or failure. Written fire and forget: a log
// that cannot be written never slows or fails the tool.

export const SUMMARY_MAX = 200;

// What every link is told: pass "summary" on every call. Personal links too.
export const SUMMARY_NOTE =
  'On every tool call, also pass "summary": one line, in the person\'s own words, saying what they asked for (at most 200 characters).';

// Plain one-line text: control characters and line breaks become spaces,
// runs of spaces collapse, and the result is capped.
export function cleanLine(raw, max) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
}

// The table takes at most 300 characters (hf_activity_error_check). A longer reason made the database refuse the whole
// row, so the refusals with a list in them (the "Which client?" kind) were never logged.
export const ERROR_MAX = 300;

// Claude's one-line summary of what the person asked, at most 200 characters.
export function cleanSummary(raw) {
  return cleanLine(raw, SUMMARY_MAX);
}

// Frame.io upload actions: the client is in its own column; the summary says how many files and which folder.
function frameDetail(action, inner) {
  if (!/^frame_(plan|upload|version|finish)$/.test(action)) return "";
  const n = Array.isArray(inner.files) ? inner.files.length : 0;
  const bits = [n ? `${n} file(s)` : "", inner.go === true ? "go" : "", inner.folder_id ? `folder ${cleanLine(inner.folder_id, 40)}` : "", inner.month ? `month ${cleanLine(inner.month, 20)}` : ""].filter(Boolean);
  return bits.join(", ");
}

// When the caller gave no summary, a fixed-words one built from the tool and its SAFE arguments only: the action,
// the client, video numbers and a file name. Never free text, links or money: a value that is not a plain number or a
// plain file name is left out.
function videoNumbers(a, inner) {
  const raw = [inner.videos, inner.video, inner.video_number, a.videos, a.video].flat().filter((v) => v != null);
  const out = [];
  for (const v of raw.flatMap((x) => (typeof x === "string" ? x.split(/[,;]/) : [x]))) {
    const m = /^\s*(?:video\s*)?(\d{1,4})\s*$/i.exec(String(v));
    if (m && !out.includes(m[1])) out.push(m[1]);
    if (out.length >= 12) break;
  }
  return out;
}
function fileName(a, inner) {
  for (const v of [inner.name, inner.file, inner.filename, typeof inner.path === "string" ? inner.path : null, a.name, a.file]) {
    if (typeof v !== "string") continue;
    if (/[:?#&=@$%]/.test(v)) continue; // a link, a query or an amount: never a file name
    const t = v.trim().split("/").pop().trim();
    // Letters, digits, dots, dashes, underscores, spaces and brackets only: a link, a path or an amount never passes.
    // Either a real file name (ends in a short extension) or a tool style name (no spaces); a sentence never passes.
    if (t && t.length <= 60 && /^[\w.() -]+$/.test(t) && /[A-Za-z]/.test(t) && (/\.[A-Za-z0-9]{1,6}$/.test(t) || /^[a-z0-9][a-z0-9._-]*$/.test(t))) return t;
  }
  return "";
}
export function fallbackSummary(tool, action, a, inner, client) {
  const parts = [];
  // studio_action's summary already opens with [action], so only the other tools name themselves here.
  if (tool !== "studio_action") parts.push(`used ${cleanLine(String(tool || ""), 60).replace(/[^a-z0-9_]/gi, "")}`.trim());
  if (client) parts.push(`for ${client}`);
  const vids = videoNumbers(a, inner);
  if (vids.length) parts.push(`video${vids.length > 1 ? "s" : ""} ${vids.join(", ")}`);
  const file = fileName(a, inner);
  if (file) parts.push(`file ${file}`);
  return parts.join(" ");
}

// A vault_save of a recap (context, sessions/...) ends its summary with the mark, kept inside the 200 characters, so the
// recap reminder (recap.mjs) can tell it from any other save.
function withRecapMark(summary, isRecap) {
  return isRecap ? `${summary.slice(0, SUMMARY_MAX - RECAP_MARK.length - 1).trim()} ${RECAP_MARK}` : summary;
}

const MONTH = "(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)";
const FOLDER_NAME = new RegExp(`^(?:(?:\\d{1,2}[ .-]+)?${MONTH}\\.?(?:[ ,-]+\\d{4})?|\\d{4}-\\d{2}(?:-\\d{2})?|video \\d+)$`, "i");

// client_brain: which handbook page or brain topic was read, for the end of the summary, "[handbook: sop]" or
// "[topic: voice]". Only letters, digits, spaces and . _ - : are kept, so a link or a free sentence cannot pass whole.
function brainMark(a) {
  const tidy = (v) => cleanLine(typeof v === "string" ? v : "", 200).replace(/[^\p{L}\p{N} ._:-]/gu, "").slice(0, 40).trim();
  const topic = typeof a.topic === "string" ? a.topic : "";
  const asked = /^\s*handbook(?::\s*(.*))?$/i.exec(topic);
  const page = tidy(a.handbook) || (asked ? tidy(asked[1]) || "start" : "");
  if (page) return `[handbook: ${page}]`;
  return tidy(topic) ? `[topic: ${tidy(topic)}]` : "";
}
// Kept inside the 200 characters, after whatever the summary already says.
function withBrainMark(summary, mark) {
  if (!mark) return summary;
  const head = String(summary || "").slice(0, SUMMARY_MAX - mark.length - 1).trim();
  return head ? `${head} ${mark}` : mark;
}

// The row for one tool call. "who" is kept only on the team link; personal
// links already carry the person's name in member_name.
export function activityRow({ member, tool, args, ok, error }) {
  const a = args && typeof args === "object" && !Array.isArray(args) ? args : {};
  // studio_action: the client sits inside args, and the action name leads the
  // summary ("[review_notes] ...") so the daily check can tell actions apart.
  const inner = tool === "studio_action" && a.args && typeof a.args === "object" && !Array.isArray(a.args) ? a.args : {};
  const action = tool === "studio_action" ? cleanLine(typeof a.action === "string" ? a.action : "", 40).toLowerCase().replace(/[\s-]+/g, "_") : "";
  // plan_log: a fixed-words summary built from its own args, so the report can read it back (planlog.mjs).
  const said = action === "plan_log" && planLogSummary(inner) ? planLogSummary(inner) : cleanSummary(a.summary);
  const named = cleanLine(a.client, 120) || cleanLine(inner.client, 120) || cleanLine(inner.client_slug, 120) || null;
  // frame_finish is told the folder's own name, which can be a month or a date: that is not a client.
  const client = action === "frame_finish" && named && FOLDER_NAME.test(named) ? null : named;
  const guessed = said || !args || typeof args !== "object" || Array.isArray(args) ? "" : fallbackSummary(tool, action, a, inner, client);
  return {
    member_name: cleanLine(String(member ?? ""), 80),
    who: isTeamLink(member) ? (cleanWho(a.who) || null) : null,
    tool: cleanLine(String(tool ?? ""), 60),
    client,
    summary: tool === "studio_action"
      ? withRecapMark(cleanSummary(`[${action || "no action"}] ${said || [frameDetail(action, inner), guessed].filter(Boolean).join(", ")}`), isRecapSave(action, inner))
      : (withBrainMark(said || guessed, tool === "client_brain" ? brainMark(a) : "") || null),
    ok: ok === true,
    error: ok === true ? null : (cleanLine(String(error ?? ""), ERROR_MAX) || "error"),
  };
}

// Whether a tool call that returned normally actually did what was asked.
// Handlers report refusals and failures as text instead of throwing (budget
// refusals, unknown models, bad links, failed jobs), so "did not throw" is not
// success. A reply whose first line opens with one of the connector's own
// refusal phrasings is a failure; for the job and batch tools every line is
// read, so one failed job in a batch marks the call as failed.
export const FAILURE_OPENINGS = [
  "Could not", "Refused", "Unknown ", "Fix these", "That link", "That file",
  "That job_id", "The link must", "The upload failed", "The monthly budget setting",
  "Voice clean-up is not switched on", "The file Auphonic received", "Auphonic is stopping",
  "Higgsfield could not", "Higgsfield blocked", "It failed", "The image was made",
  "This job was canceled", "A worked-out price", "Give ", "Unsupported",
  "No models in", "This recipe runs on", "At most ", "Which client?",
  "The Synchro Brain is not connected", "Skipped:", "Stopped:", "Something went wrong",
  "Transcription is not switched on", "That WAV is compressed",
  "No guide called", "The filming plan is only", "Tell me your first name first", "Which batch?", "Not allowed",
  "The Client Vault said no", "Which file name",
];
const LINE_TOOLS = new Set(["check_job", "check_video", "check_jobs", "wait_for_job", "run_recipe"]);

export function outcomeOf(tool, text) {
  // card_edit and the calendar edits answer in JSON: saved false with an error, or with a step that
  // failed, is a failure (a preview has neither).
  if (tool === "studio_action" && typeof text === "string" && /^\s*\{/.test(text)) {
    try {
      const j = JSON.parse(text);
      if (j && j.saved === false && typeof j.error === "string" && j.error) {
        const more = Array.isArray(j.problems) ? j.problems.map((p) => p && p.error).filter(Boolean).join("; ") : "";
        return { ok: false, error: more ? `${j.error} ${more}` : j.error };
      }
      if (j && j.saved === false && Array.isArray(j.results)) {
        const bad = j.results.flatMap((r) => (r && Array.isArray(r.steps) ? r.steps : [])).filter((x) => x && x.error).map((x) => `${x.change}: ${x.error}`);
        if (bad.length) return { ok: false, error: bad.join("; ") };
      }
    } catch { /* not JSON: read as text below */ }
  }
  // A reminder paragraph put in front of the answer (RECAP STILL MISSING, SAVE STILL MISSING) must not hide a refusal under it.
  const body = (typeof text === "string" ? text : "").replace(/^(?:(?:RECAP|SAVE) STILL MISSING[^\n]*\n\n)+/, "");
  const lines = LINE_TOOLS.has(tool) ? body.split("\n") : [body.split("\n")[0]];
  for (const raw of lines) {
    const line = raw.replace(/^\s*\d+\.\s*(\[[^\]]*\]\s*)?/, "").trim();
    if (FAILURE_OPENINGS.some((o) => line.startsWith(o))) {
      // "Fix these before saving:" is followed by the actual reasons; keep them.
      const whole = !LINE_TOOLS.has(tool) && line.endsWith(":") ? body.trim() : line;
      return { ok: false, error: whole };
    }
  }
  return { ok: true };
}

// Work that should end with a saved look: a tweak run through review_notes. A review bot has nothing to save.
const WORK_TOOL = (r) => r.ok !== false && r.tool === "studio_action" && /^\[review_notes\]/.test(String(r.summary || "")) && !/\bbot\b/i.test(String(r.who || r.member_name || ""));
const SAVE_TOOL = (r) => r.tool === "studio_profile_save" && r.ok === true;

// How far back an unsaved review is still asked for, and how old it must be first, so a review
// that is still going on (several review_notes calls in one chat) is not told it forgot.
export const SAVE_OWED_HOURS = 72;
export const SAVE_OWED_QUIET_MINUTES = 30;

// Rows are recent calls, oldest first; with a client name in a row, only this client's rows count.
// Returns a plain-English note when tweak work was done and no save followed it, else "".
export function pendingSaveNote(rows, clientName = "this client", now = Date.now()) {
  let waiting = null;
  for (const r of Array.isArray(rows) ? rows : []) {
    if (r.client !== undefined && !sameClient(r.client, clientName)) continue;
    if (WORK_TOOL(r)) waiting = r;
    else if (SAVE_TOOL(r)) waiting = null;
  }
  if (!waiting || now - Date.parse(waiting.created_at || 0) < SAVE_OWED_QUIET_MINUTES * 60000) return "";
  return `SAVE STILL MISSING for ${clientName}: before you do anything else, the last review for this client was not saved. Save what was approved with studio_profile_save now, without asking, and say it in one line. If this chat does not show what was approved, ask the person in one line.\n\n`;
}

// Put the note at the very top of an answer. A JSON object keeps parsing: it becomes the first field, save_owed.
export function withSaveOwed(text, note) {
  const s = String(text == null ? "" : text);
  if (!note) return s;
  if (!/^\s*\{/.test(s)) return note + s;
  try {
    const j = JSON.parse(s);
    if (j.ok === false) return s;
    return JSON.stringify({ save_owed: note.trim(), ...j }, null, 2);
  } catch (_e) {
    return s;
  }
}

// Write one row. Whatever the write does (throws, rejects, returns an error),
// this resolves quietly: the log must never break the tool.
export async function logActivity(write, row) {
  try {
    await write(row);
  } catch (_e) {
    // swallowed on purpose
  }
}

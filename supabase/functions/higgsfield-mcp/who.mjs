// Who made a thing, and what the connector calls itself. Plain JavaScript with
// no Deno parts, so a unit test can run it (index.ts imports it).
//
// The shared team link is the one hf_team_members row whose name is "Team".
// It is recognised by that name, never by its key. On it, every tool takes an
// optional "who" (a first name) so jobs and brain saves say "<who> (team)" and
// the activity log names the person. Personal links ignore "who" and keep
// their own name.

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
  'This is the shared team link, so at the start of this conversation ask the person for their first name once (say it is only so the activity log shows who did what), remember it, and pass it as "who" on every tool call, together with "summary". brain_change and studio_profile_save refuse to save without it.';

// On the team link, the tools that save to a client's brain need a person's
// name, or the save is signed only "Team". Every other tool works without it.
export const WHO_REQUIRED_TOOLS = new Set(["brain_change", "studio_profile_save"]);
export const WHO_REQUIRED_REPLY =
  "Tell me your first name first, so the team knows who saved this. Then I'll save it. (Nothing was saved: on the shared team link, pass the person's first name as \"who\" and call this again.)";

// What the team link's copy of those tools' descriptions adds, so Claude passes
// "who" before saving. Personal links see the descriptions unchanged.
export const TEAM_SAVE_NOTE =
  ' This is the shared team link: always pass "who" (the person\'s first name; ask for it first if you do not know it). Without it nothing is saved and the person is asked for their name.';

export function teamTools(tools, member) {
  if (!isTeamLink(member)) return tools;
  return tools.map((t) => (WHO_REQUIRED_TOOLS.has(t.name) ? { ...t, description: t.description + TEAM_SAVE_NOTE } : t));
}

// The refusal text when this call must not run, or "" when it may. Personal
// links never need "who": they already name the person.
// studio_action is one tool for many actions; its saving action tool_save needs
// the name too (args is the tool's arguments, so the action can be read).
export const WHO_REQUIRED_ACTIONS = new Set(["tool_save", "tool_undo", "pizarra_list", "pizarra_get", "pizarra_save", "pizarra_upload_link", "pizarra_upload", "pizarra_image"]);
export function whoRefusal(member, tool, who, args) {
  const action = tool === "studio_action" && args && typeof args.action === "string" ? args.action.trim().toLowerCase().replace(/[\s-]+/g, "_") : "";
  if (!isTeamLink(member) || !(WHO_REQUIRED_TOOLS.has(tool) || WHO_REQUIRED_ACTIONS.has(action))) return "";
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

// A refusal keeps its whole reason (a save refused for three reasons lists all three).
const ERROR_MAX = 600;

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

// The row for one tool call. "who" is kept only on the team link; personal
// links already carry the person's name in member_name.
export function activityRow({ member, tool, args, ok, error }) {
  const a = args && typeof args === "object" && !Array.isArray(args) ? args : {};
  // studio_action: the client sits inside args, and the action name leads the
  // summary ("[review_notes] ...") so the daily check can tell actions apart.
  const inner = tool === "studio_action" && a.args && typeof a.args === "object" && !Array.isArray(a.args) ? a.args : {};
  const action = tool === "studio_action" ? cleanLine(typeof a.action === "string" ? a.action : "", 40).toLowerCase().replace(/[\s-]+/g, "_") : "";
  const said = cleanSummary(a.summary);
  return {
    member_name: cleanLine(String(member ?? ""), 80),
    who: isTeamLink(member) ? (cleanWho(a.who) || null) : null,
    tool: cleanLine(String(tool ?? ""), 60),
    client: cleanLine(a.client, 120) || cleanLine(inner.client, 120) || null,
    summary: tool === "studio_action" ? cleanSummary(`[${action || "no action"}] ${said || frameDetail(action, inner)}`) : (said || null),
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
  "No guide called", "The filming plan is only", "Tell me your first name first", "Which batch?",
];
const LINE_TOOLS = new Set(["check_job", "check_video", "check_jobs", "wait_for_job", "run_recipe"]);

export function outcomeOf(tool, text) {
  const body = typeof text === "string" ? text : "";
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

// Work that should end with a saved look: a tweak run through review_notes.
const WORK_TOOL = (r) => r.tool === "studio_action" && /^\[review_notes\]/.test(String(r.summary || ""));
const SAVE_TOOL = (r) => r.tool === "studio_profile_save" && r.ok === true;

// Rows are one person's recent calls for one client, oldest first. Returns a
// plain-English note when tweak work was done and no save followed it, else "".
export function pendingSaveNote(rows, clientName = "this client") {
  let waiting = false;
  for (const r of Array.isArray(rows) ? rows : []) {
    if (WORK_TOOL(r)) waiting = true;
    else if (SAVE_TOOL(r)) waiting = false;
  }
  return waiting
    ? `SAVE STILL MISSING for ${clientName}: earlier in this period tweak work was done on this client but no video profile save went through afterwards. Before anything else, call studio_profile_save with what that work taught you (even one line: the fix and why), and tell the person it was saved.\n\n`
    : "";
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

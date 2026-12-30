// Automatic saving, pieces 1 and 2 (16 Dec 2026). SyncMate cannot save for the person, so it puts the instruction to save
// in front of Claude at the moment it matters:
//   1. every answer that is about one client ends with a short SAVE CHECK telling Claude to look back over the chat for
//      anything new and lasting about that client and save it, to the right place;
//   2. a save, or the end of a job, ends with an END OF JOB CHECK that names the places not yet saved today for that client.
// Plain JavaScript with no Deno parts, so a unit test can run it. Fixed words only: the client's name comes from the call.
import { activityTarget } from "./vaultlog.mjs";
import { sameClient } from "./recap.mjs";
import { ASK_ONLY_ODD } from "./profile.mjs";

// What each place is called, and the tool that saves into it.
export const PLACES = [
  { id: "brain", label: "the brain (facts, voice, audience, focus)", short: "brain", tool: "brain_change" },
  { id: "profile", label: "the video profile (look and edit rules)", short: "video profile", tool: "studio_profile_save" },
  { id: "kit", label: "the video kit", short: "video kit", tool: "tool_save" },
  { id: "graphic", label: "the graphic kit (fonts, colours, thumbnails)", short: "graphic kit", tool: "graphic_kit_save" },
  { id: "recap", label: "a session recap in the Vault", short: "recap", tool: "vault_save" },
];

const actionOf = (r) => {
  const m = /^\[([a-z0-9_]+)\]/.exec(String((r && r.summary) || ""));
  return m ? m[1] : "";
};

// Which place a finished save went into, from a call (tool, action) or null for anything that is not a save.
export function placeOfCall(tool, action) {
  if (tool === "brain_change") return "brain";
  if (tool === "studio_profile_save") return "profile";
  if (tool === "studio_action") {
    if (action === "tool_save") return "kit";
    if (action === "graphic_kit_save") return "graphic";
  }
  return null;
}

// Which place an activity row (hf_activity) is a save into, or null.
export function placeOfRow(r) {
  if (!r || r.ok !== true) return null;
  if (r.tool === "studio_action") {
    const a = actionOf(r);
    if (a === "vault_save" && String(r.summary || "").trimEnd().endsWith("(recap)")) return "recap";
    return placeOfCall("studio_action", a);
  }
  return placeOfCall(r.tool, "");
}

// The places already saved today for this client, from the person's own rows for today.
export function savedPlaces(rows, clientName) {
  const out = new Set();
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!sameClient(r && r.client, clientName)) continue;
    const p = placeOfRow(r);
    if (p) out.add(p);
  }
  return out;
}

const WHERE = PLACES.map((p) => `${p.short} with ${p.tool}`).join(", ");

// Piece 1: the reminder at the end of an answer that is about one client.
export function readNudge(client) {
  return `SAVE CHECK for ${client}: before you hand back, look through this chat for anything new and lasting about ${client} that is not saved yet (a rule, a preference, a fix, a decision, a fact). If there is, save it now without asking, into the right place (${WHERE}), and say so in one line. ${ASK_ONLY_ODD} Nothing new: say nothing about this.`;
}

// Piece 2: after a save, or when a job is finished. `justSaved` is the place just written (or null at a job's end),
// `saved` the set of places already saved today for this client (the person's own rows).
export function endNudge(client, justSaved, saved) {
  const done = new Set(saved instanceof Set ? saved : []);
  if (justSaved) done.add(justSaved);
  const open = PLACES.filter((p) => !done.has(p.id));
  const head = justSaved ? `Saved to ${PLACES.find((p) => p.id === justSaved).short} for ${client}. ` : "";
  if (!open.length) return `${head}END OF JOB CHECK for ${client}: everything has been saved today. Nothing more to save unless the person says something new.`;
  const list = open.map((p) => `${p.short} (${p.tool})`).join(", ");
  return `${head}END OF JOB CHECK for ${client}: before you call this job done, is there anything else from it to save? Not saved yet today: ${list}. Save what this job taught you into each one that applies, without asking, and say so in one line. Skip the ones with nothing new.`;
}

// Actions that end a job: the person is about to hand the work back.
const FINISH_ACTIONS = new Set(["frame_finish"]);

// What to add to an answer, or null. Reads and other client work get the SAVE CHECK; a finished save and the end of a job
// get the END OF JOB CHECK. A refused or failed save gets nothing (the person must fix it first). `saved` is a Set of
// place ids already saved today, from savedPlaces.
export function nudgeFor(tool, args, saved, ok) {
  const t = activityTarget(tool, args);
  if (!t) return null;
  const place = placeOfCall(tool, t.action);
  if (place) return ok ? endNudge(t.client, place, saved) : null;
  if (t.action && FINISH_ACTIONS.has(t.action)) return endNudge(t.client, null, saved);
  return readNudge(t.client);
}

// Does the answer already carry its own save reminder (the video profile answers do)? Then the SAVE CHECK stays out.
export function alreadyReminded(text) {
  return /SAVE AS YOU GO|SAVE STILL MISSING|RECAP STILL MISSING|SAVE CHECK for|END OF JOB CHECK for/.test(String(text || ""));
}

// Put the note on an answer. Plain text gets it at the end. A JSON object (the kit, board and tool actions) keeps parsing:
// the note goes in as a field, save_reminder. A JSON list, or JSON that cannot be read, is left alone.
export function withNudge(text, note) {
  const s = String(text == null ? "" : text);
  if (!note) return s;
  if (/^\s*[\[{]/.test(s)) {
    if (!/^\s*\{/.test(s)) return s;
    try {
      const j = JSON.parse(s);
      if (!j || typeof j !== "object" || Array.isArray(j) || "save_reminder" in j) return s;
      return JSON.stringify({ ...j, save_reminder: note }, null, 2);
    } catch { return s; }
  }
  return `${s}\n\n${note}`;
}

// Did the call work? The reply of a refused or failed call opens with a refusal; JSON replies carry ok.
export function replyOk(text) {
  const s = String(text == null ? "" : text).trim();
  if (!s) return false;
  if (/^\{/.test(s)) {
    try { return JSON.parse(s).ok !== false; } catch { return true; }
  }
  return !/^(Could not|The Client Vault said no|Refused|Fix these|Which client|Give |The Synchro Brain is not|No match)/i.test(s);
}

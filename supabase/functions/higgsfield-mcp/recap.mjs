// Recap reminder (client memory, 11 Dec 2026). After a person did client work today and has not saved a recap under
// context/sessions/ for that client since, the next reply about that client opens with a RECAP STILL MISSING line, the
// same way pendingSaveNote nags for a missing profile save. Plain JavaScript with no Deno parts, so a unit test can run it.
// The rows are the person's own hf_activity rows for today, oldest first: { tool, summary, ok, client }.

// who.mjs adds this to the summary of a vault_save into context/sessions/, so the recap can be told from other saves.
import { safeName, typedName } from "./vault.mjs";
import { ASK_ONLY_ODD } from "./profile.mjs";

export const RECAP_MARK = "(recap)";

// A saved recap: vault_save, area context, a file under sessions/. who.mjs uses it to put the mark on the row.
export function isRecapSave(action, inner) {
  const i = inner && typeof inner === "object" ? inner : {};
  return action === "vault_save"
    && String(i.area || "").trim().toLowerCase() === "context"
    && /^sessions\//i.test(safeName(typedName(i)));
}

// What counts as client work: tweak notes, brain and profile saves, kit, board and tool saves, any Frame.io action,
// and vault saves that are not recaps. Only calls that went through (ok) count.
const WORK_ACTIONS = new Set(["review_notes", "graphic_kit_save", "pizarra_save", "tool_save", "vault_save"]);
const WORK_TOOLS = new Set(["brain_change", "studio_profile_save"]);

const actionOf = (r) => {
  const m = /^\[([a-z0-9_]+)\]/.exec(String((r && r.summary) || ""));
  return m ? m[1] : "";
};
export function isRecapRow(r) {
  return !!r && r.ok === true && r.tool === "studio_action" && actionOf(r) === "vault_save" && String(r.summary || "").trimEnd().endsWith(RECAP_MARK);
}
export function isWorkRow(r) {
  if (!r || r.ok !== true || isRecapRow(r)) return false;
  if (WORK_TOOLS.has(r.tool)) return true;
  if (r.tool !== "studio_action") return false;
  const a = actionOf(r);
  return WORK_ACTIONS.has(a) || /^frame_/.test(a);
}

// "Chelsey Scaffidi" and "chelsey-scaffidi" are the same client.
export const sameClient = (a, b) => {
  const n = (s) => String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]/g, "");
  return n(a) !== "" && n(a) === n(b);
};

export function pendingRecapNote(rows, clientName) {
  let waiting = false;
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!sameClient(r && r.client, clientName)) continue;
    if (isWorkRow(r)) waiting = true;
    else if (isRecapRow(r)) waiting = false;
  }
  return waiting
    ? `RECAP STILL MISSING for ${clientName}: before anything else, save a short recap with vault_save (area context, sessions/YYYY-MM-DD-<who>-<topic>.md: what was asked, done, decided, open, and ## Lasting facts, each line ending with who said it: (client), (Kasper), (account manager) or (other)), then tell the person in one line.\n\n`
    : "";
}

// A recap can list lasting facts that no chat then saved. A daily check later copies them to the client's knowledge page,
// but not to the video profile, so the answer to the save repeats the lines and asks for them to be saved at once. Each
// line should end with who said it: only what the client, Kasper or the account manager said can become a look rule.
const SAID_BY = /\((?:client|kasper|account manager|other)\b[^)]*\)\s*[.!]?$/i;
export const MAX_FACT_LINES = 10;
// Only a whole "nothing to report" line: a rule such as "Nothing may cover the logo" stays.
const NOTHING = /^(?:-+|n\/a|(?:none|nothing|no new(?: lasting)? facts?)(?: new| lasting)?(?: facts?)?(?: about [\w'’ -]{1,40}| today| this time| to add)?)\s*(?:\([^)]*\))?[.!]?$/i;

export function lastingFacts(text) {
  const out = [];
  let on = false;
  for (const line of String(text == null ? "" : text).split(/\r?\n/)) {
    const head = /^\s*#{1,6}\s+(.*)$/.exec(line);
    if (head) { on = /^lasting facts\b/i.test(head[1].trim()); continue; }
    const fact = on ? line.replace(/^\s*(?:[-*+]|\d+[.)])\s*/, "").trim() : "";
    if (fact && !NOTHING.test(fact)) out.push(fact);
  }
  return out.slice(0, MAX_FACT_LINES);
}

// "" unless a recap was just saved for one client and its Lasting facts section says something.
export function lastingFactsNote(tool, args, replied) {
  const a = args && typeof args === "object" ? args : {};
  const action = String(a.action || "").trim().toLowerCase();
  const inner = a.args && typeof a.args === "object" ? a.args : {};
  if (tool !== "studio_action" || !replied || !isRecapSave(action, inner) || !String(inner.client || "").trim()) return "";
  const facts = lastingFacts(inner.text);
  if (!facts.length) return "";
  return `SAVE THESE NOW: this recap lists lasting facts, and saving a recap does not put them in the video profile:\n${facts.map((f) => `> ${f.slice(0, 300)}`).join("\n")}\n`
    + "Check each against studio_profile and client_brain and save what is missing: a look or editing rule with studio_profile_save, a fact about the client with brain_change. "
    + "Skip what is already saved and anything clearly meant for one video only. " + ASK_ONLY_ODD + " If a line goes against what is saved, do not overwrite it before they answer. Then say in one line what you saved."
    + (facts.every((f) => SAID_BY.test(f)) ? "" : " Also end each line under Lasting facts with who said it, (client), (Kasper), (account manager) or (other), and save the recap again: only lines marked (client), (Kasper) or (account manager) can become a saved look rule on their own.");
}

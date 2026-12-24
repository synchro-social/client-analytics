// The Synchro video studio's client profile (studio_profile,
// studio_profile_save): clients/<folder>/video-profile.json in the Synchro
// Brain. Read here; a save is filed through recordChange exactly like
// brainChange in clientinfo.ts, and the brain's own workflow writes the file
// (POLICY/syncview-changes.md, "Video profile updates"). Never touches the
// Look facts or the brief. The pure parts are in profile.mjs.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import { parseBrainFacts, parseBrief } from "../brain/parse.mjs";
import { recordChange } from "../brain/change.mjs";
import { brainFolder, changeFileNames, changeText, findClient, gh } from "./clientinfo.ts";
import { brainConfigured } from "../_shared/brain-repo.mjs";
import { NO_LOOK_NOTE, OLDER_CHANGE_MAX_CHARS, OLDER_FILE, PROFILE_FILE, draftReply, hydrateMovedRules, keepRules, mergeProfile, movedRulesBlock, lookAlert, oneVideoNotes, PROFILE_HARD_CHARS, similarFieldHint, olderReply, parseOlderRequest, pendingChangeNames, pickPendingProfile, profileChangeText, profileChecklist, profileFactId, profileJson, profileProblems, profileReply, splitProfileForCap, stampProfile, trimOversize } from "./profile.mjs";
import { asLines } from "./lookauto.mjs";

async function readProfile(folder: string, file: string = PROFILE_FILE): Promise<{ text?: string; missing?: boolean; error?: string }> {
  const ref = encodeURIComponent(Deno.env.get("BRAIN_BRANCH") || "main");
  const r = await gh(`contents/clients/${folder}/${file}?ref=${ref}`, true);
  if (r.status === 404) return { missing: true };
  if (!r.ok) return { error: String(r.status) };
  return { text: await r.text() };
}

// Saves filed after the profile file was last written, which the brain has not
// processed yet. Best effort: any failure here returns null and the save starts
// from the file, as before.
async function readPendingProfile(folder: string, file: string = PROFILE_FILE): Promise<unknown | null> {
  try {
    const ref = encodeURIComponent(Deno.env.get("BRAIN_BRANCH") || "main");
    const c = await gh(`commits?path=${encodeURIComponent(`clients/${folder}/${file}`)}&sha=${ref}&per_page=1`, false);
    // Without the file's write date every old input would look pending, so any
    // doubt here means "start from the file".
    if (!c.ok) return null;
    const list = await c.json();
    let since = "";
    if (Array.isArray(list) && list.length) {
      since = list[0]?.commit?.committer?.date || "";
      if (!(Date.parse(since) > 0)) return null;
    }
    const listed = await changeFileNames(folder, ref);
    if (!listed) return null;
    // One that cannot be read is tried once more: a missed newest save would bring an older look back.
    const files = await Promise.all(pendingChangeNames(listed, since).map(async (n: string) => {
      const text = await changeText(n, ref).catch(() => changeText(n, ref)).catch(() => "");
      return { text };
    }));
    return pickPendingProfile(files, since, folder, file);
  } catch (_e) {
    return null;
  }
}

// The profile as readers should see it: the file, or a save filed after the file was last written that the
// brain has not processed yet (so a session never starts from the old look). Any doubt returns the file as is.
function parsed(text?: string): unknown {
  try { return JSON.parse(text || ""); } catch (_e) { return null; }
}

async function readLiveProfile(folder: string): Promise<{ text?: string; missing?: boolean; error?: string }> {
  const prof = await readProfile(folder);
  if (prof.error) return prof;
  const pending = await readPendingProfile(folder);
  // A save still waiting was built before the brain's latest review rules: show them from the file.
  if (pending) return { text: profileJson(keepRules(pending, parsed(prof.text))) };
  return prof;
}

// The saved video look only, or "" when there is none or it cannot be read.
// client_brain adds it to every client answer so a new session starts with it.
export async function savedProfileText(db: SupabaseClient, client: string): Promise<string> {
  try {
    if (!brainConfigured()) return "";
    const found = await findClient(db, client);
    if (!found.plan) return "";
    const where = await brainFolder(found.plan.client_slug, found.plan.client_name);
    if (where.error || !where.folder) return "";
    const prof = await readLiveProfile(where.folder);
    if (prof.text !== undefined) return profileReply(found.plan.client_name, prof.text);
    return prof.missing ? NO_LOOK_NOTE : "";
  } catch (_e) {
    return "";
  }
}

// The saved look's single settings, for lookauto.mjs. settings is null when the client has no saved look.
export async function liveLook(db: SupabaseClient, client: string): Promise<{ slug: string; name: string; settings: Record<string, unknown> | null } | { error: string }> {
  if (!brainConfigured()) return { error: "The Synchro Brain is not connected." };
  const found = await findClient(db, client);
  if (!found.plan) return { error: `Which client? ${found.choices?.length ? "Options: " + found.choices.join(", ") : "No match."}` };
  const p = found.plan;
  const where = await brainFolder(p.client_slug, p.client_name);
  if (where.error || !where.folder) return { error: where.error || `${p.client_name} has no folder in the Synchro Brain yet.` };
  const prof = await readLiveProfile(where.folder);
  if (prof.error) return { error: `Could not read the saved look (${prof.error}).` };
  let settings: Record<string, unknown> | null = null;
  if (prof.text !== undefined) { try { settings = asLines(JSON.parse(prof.text).settings); } catch (_e) { return { error: "The saved look is not valid JSON." }; } }
  return { slug: p.client_slug, name: p.client_name, settings };
}

// An automatic look change (lookauto.mjs): the same save as studio_profile_save. True when read back.
export async function saveLook(db: SupabaseClient, client: string, settings: Record<string, unknown>, who: string): Promise<boolean> {
  return (await studioProfileSave(db, client, { settings }, false, who)).includes("Saved and read back");
}

export async function studioProfile(db: SupabaseClient, clientArg: string): Promise<string> {
  if (!brainConfigured()) return "The Synchro Brain is not connected on the server (no brain token set).";
  // "<client> older notes" reads the older-notes file instead (no new argument).
  const asked = parseOlderRequest(clientArg);
  const client = asked.client;
  const found = await findClient(db, client);
  if (!found.plan) return `Which client? ${found.choices?.length ? "Options: " + found.choices.join(", ") : "No match."}`;
  const p = found.plan;
  const where = await brainFolder(p.client_slug, p.client_name);
  if (where.error) return where.error;
  if (!where.folder) return `${p.client_name} has no folder in the Synchro Brain yet.`;
  if (asked.older) {
    const old = await readProfile(where.folder, OLDER_FILE);
    if (old.error) return `Could not read ${p.client_name}'s older notes (${old.error}). Try again in a minute.`;
    if (old.text === undefined) return `${p.client_name} has no older notes: nothing has been moved out of the video profile.`;
    return olderReply(p.client_name, old.text);
  }
  const prof = await readLiveProfile(where.folder);
  if (prof.error) return `Could not read ${p.client_name}'s video profile (${prof.error}). Try again in a minute.`;
  if (prof.text !== undefined) {
    const reply = profileReply(p.client_name, prof.text);
    // Only the pointer to rules filed apart counts: a look may have its own field called "rules".
    let filedApart = false;
    try { filedApart = !!JSON.parse(prof.text)?.older_notes?.rules; } catch (_e) { /* the reply says the file is not valid */ }
    if (!filedApart) return reply;
    let rules = "";
    try {
      const pending = await readPendingProfile(where.folder, OLDER_FILE);
      const old = pending ? undefined : await readProfile(where.folder, OLDER_FILE);
      rules = movedRulesBlock(pending || JSON.parse(old?.text || "null")).replace("<client name>", p.client_name);
    } catch (_e) { /* the reply still says how to read them */ }
    return rules ? `${reply}\n\n${rules}` : `${reply}\n\nThe rules filed apart could not be read just now: read them with "${p.client_name} older notes" before editing.`;
  }
  // No profile yet: the brief's Look section and the exact spec lines, read only.
  const ref = encodeURIComponent(Deno.env.get("BRAIN_BRANCH") || "main");
  const read = async (file: string) => {
    const r = await gh(`contents/clients/${where.folder}/${file}.md?ref=${ref}`, true);
    if (r.status === 404) return "";
    if (!r.ok) throw new Error(String(r.status));
    return await r.text();
  };
  let brief: string, editing: string;
  try {
    [brief, editing] = await Promise.all([read("brief"), read("editing")]);
  } catch (e) {
    return `Could not read the Synchro Brain (${(e as Error).message}). Try again in a minute.`;
  }
  const look = parseBrief(brief).filter((s: { heading: string }) => /^look$/i.test(s.heading))
    .flatMap((s: { bullets: Array<{ text: string }> }) => s.bullets.map((b) => b.text));
  const specs = parseBrainFacts(editing, "editing")
    .filter((f: { status: string; spec: string }) => f.status === "written" && f.spec)
    .map((f: { heading: string; spec: string }) => ({ heading: f.heading, spec: f.spec }));
  return draftReply(p.client_name, look, specs);
}

export async function studioProfileSave(db: SupabaseClient, client: string, profile: unknown, replace: boolean, member: string): Promise<string> {
  if (!brainConfigured()) return "The Synchro Brain is not connected on the server (no brain token set).";
  // Over a size limit, only that field is left out (never with replace, where leaving it out would delete it).
  const trimmed = replace ? null : trimOversize(profile);
  if (trimmed) profile = trimmed.profile;
  const problems = profileProblems(profile);
  if (problems.length) return `Fix these before saving:\n${problems.map((x) => `- ${x}`).join("\n")}`;
  const left = trimmed ? `NOT SAVED, too long (shorten and save these again): ${trimmed.skipped.join("; ")}. The other fields were saved.\n\n` : "";
  const found = await findClient(db, client);
  if (!found.plan) return `Which client? ${found.choices?.length ? "Options: " + found.choices.join(", ") : "No match."}`;
  const p = found.plan;
  const where = await brainFolder(p.client_slug, p.client_name);
  if (where.error) return where.error;
  // A profile file needs a real folder; an unmatched change would be refused by the brain.
  if (!where.folder) return `Could not save: ${p.client_name} has no folder in the Synchro Brain yet. Ask the account owner to set the client up first.`;
  // Someone else may save the same look while this one is being put together: look again just before filing,
  // and if a newer save is there, merge once more on top of it.
  let seen = "";
  let current: unknown = {};
  let olderDoc: unknown = null;
  let hint = "";
  let oneVideo: string[] = [];
  let split!: { ok: boolean; message?: string; main: Record<string, unknown>; older: Record<string, unknown> | null; line: string };
  for (let attempt = 0; attempt < 2; attempt++) {
  current = {};
  olderDoc = null;
  if (!replace) {
    const prof = await readProfile(where.folder);
    if (prof.error) return `Could not read ${p.client_name}'s current video profile (${prof.error}), so nothing was saved. Try again in a minute.`;
    if (prof.text !== undefined) {
      try { current = JSON.parse(prof.text); } catch (_e) { return `Could not save: ${p.client_name}'s current video profile is not valid JSON. Save the whole profile again with replace set to true.`; }
    }
    // A save filed moments ago is not in the file yet: start from it.
    const pending = await readPendingProfile(where.folder);
    if (pending) current = pending;
    seen = pending ? profileJson(pending) : "";
  }
  // Over the size limit: the oldest notes move to a second file instead of the save being refused.
  // The older file is read every save so its pointer in the profile is never lost.
  const oldFile = await readProfile(where.folder, OLDER_FILE);
  if (oldFile.error) return `Could not read ${p.client_name}'s older notes (${oldFile.error}), so nothing was saved. Try again in a minute.`;
  if (oldFile.text !== undefined) {
    try { olderDoc = JSON.parse(oldFile.text); } catch (_e) { return `Could not save: ${p.client_name}'s older-notes file is not valid JSON. Ask Sidney to fix ${OLDER_FILE} in the brain; nothing was changed.`; }
  }
  const pendingOlder = await readPendingProfile(where.folder, OLDER_FILE);
  if (pendingOlder) olderDoc = pendingOlder;
  // Rule fields an earlier save moved to the older file are put back first, so a change to one merges like any other field.
  const expected = Number((current as { older_notes?: { count?: number } } | null)?.older_notes?.count) || 0;
  const hydrated = replace ? current : hydrateMovedRules(current, olderDoc);
  const sorted = replace ? { change: profile, names: [] as string[] } : oneVideoNotes(hydrated, profile, new Date().toISOString().slice(0, 10));
  oneVideo = sorted.names;
  hint = replace ? "" : similarFieldHint(hydrated, sorted.change);
  const merged = stampProfile(mergeProfile(hydrated, sorted.change), member, new Date().toISOString());
  // The profile says how many older notes exist; if the file shows fewer, an earlier save is still being filed.
  const have = Array.isArray((olderDoc as { entries?: unknown[] } | null)?.entries) ? (olderDoc as { entries: unknown[] }).entries.length : 0;
  if (!replace && expected > have) return `Could not save yet: ${p.client_name}'s older notes from the last save are still being filed in the Synchro Brain. Wait a minute and save again; nothing was changed.`;
  // Read the file again, also with replace: the review rules in it are kept as they are.
  const rulesFile = await readProfile(where.folder);
  if (rulesFile.error) return `Could not read ${p.client_name}'s current video profile (${rulesFile.error}), so nothing was saved. Try again in a minute.`;
  const stamped = keepRules(merged, parsed(rulesFile.text)) as Record<string, unknown>;
  split = splitProfileForCap(stamped, olderDoc) as typeof split;
  if (!split.ok) return String(split.message);
  if (replace) break;
  const latest = await readPendingProfile(where.folder);
  if (!latest || profileJson(latest) === seen) break;
  }
  const main = split.main;
  const json = profileJson(main);
  const filing = { slug: p.client_slug, from: `${member} via Claude connector`, role: "Claude connector", folders: where.folders, gh: (path: string, init: RequestInit) => gh(path, false, init), branch: Deno.env.get("BRAIN_BRANCH") || "main" };
  const olderJson = split.older ? profileJson(split.older) : "";
  // The older file is filed first: if the profile then fails, the notes sit in both files, never in neither.
  if (split.older) {
    const o = await recordChange({ ...filing, text: profileChangeText(where.folder, split.older, OLDER_FILE), factId: profileFactId(where.folder) + ".older", heading: "Video profile, older notes", maxChars: OLDER_CHANGE_MAX_CHARS });
    if (!o.ok) return "Could not save: the older notes could not be filed, so nothing was changed.";
  }
  const result = await recordChange({ ...filing, text: profileChangeText(where.folder, main), factId: profileFactId(where.folder), heading: "Video profile", maxChars: PROFILE_HARD_CHARS + 1000 });
  if (!result.ok) return result.error === "text_too_long" ? "Could not save: the profile is too long; shorten the notes." : "Could not save: the profile was empty.";
  // Read it back: the filed change must show up with exactly what was sent.
  // GitHub can take a few seconds to list a new file, so look again before saying it is not there.
  let back = await readPendingProfile(where.folder);
  for (let i = 0; i < 2 && (!back || profileJson(back) !== json); i++) {
    await new Promise((done) => setTimeout(done, 2000));
    back = await readPendingProfile(where.folder);
  }
  if (!back || profileJson(back) !== json) {
    // Already filed into the profile itself?
    const filed = await readProfile(where.folder);
    if (filed.text !== undefined) { try { back = JSON.parse(filed.text); } catch (_e) { /* keep back */ } }
  }
  if (!back || profileJson(back) !== json) {
    return `Could not confirm the save: ${p.client_name}'s video profile was sent to the Synchro Brain, but reading it back did not show it yet, so it may not have landed. Tell the person this plainly, wait a minute, then call studio_profile_save once more with the same fields.\n\nThis is what was sent:\n\n${json}`;
  }
  if (split.older) {
    let olderBack = await readPendingProfile(where.folder, OLDER_FILE);
    if (!olderBack || profileJson(olderBack) !== olderJson) {
      const filedOlder = await readProfile(where.folder, OLDER_FILE);
      if (filedOlder.text !== undefined) { try { olderBack = JSON.parse(filedOlder.text); } catch (_e) { /* keep */ } }
    }
    if (!olderBack || profileJson(olderBack) !== olderJson) {
      return `Could not confirm the save: ${p.client_name}'s video profile and its older notes were sent to the Synchro Brain, but reading the older notes back did not show them yet, so they may not have landed. Tell the person this plainly, wait a minute, then call studio_profile_save once more with the same fields.\n\nThis is what was sent:\n\n${json}`;
    }
  }
  // Recorded as not ok so the daily check, which reads every ok=false row, sees it (save_gaps lists it too); a failure here never touches the save.
  const alert = lookAlert(main, split.older || olderDoc);
  if (alert) {
    const { error } = await db.from("hf_activity").insert({ member_name: member, tool: "look_alert", summary: alert, ok: false, error: alert, client: p.client_name });
    if (error) console.error("look_alert not recorded", error.message);
  }
  const asNotes = oneVideo.length ? `About one video, so kept as a note and not as a permanent rule: ${oneVideo.join(", ")}. If it should always apply, save it again saying "always".\n\n` : "";
  const moved = (split.line ? `${split.line}\n\n` : "") + asNotes + (hint ? `${hint}\n\n` : "");
  const todo = profileChecklist(main);
  const check = todo.length ? `\n\nSaved, but not ready to use as a complete profile. Check these:\n${todo.map((x) => `- ${x}`).join("\n")}` : "\n\nChecklist: every basic piece is set.";
  return `${left}${moved}Saved and read back: it matches. ${p.client_name}'s video profile waits for the next Brain filing run (studio_profile shows the old one until then).${check}\n\nThis is what was sent:\n\n${json}`;
}

// studio_action "calendar_trial_only": turn "trial only" on or off for Calendar cards. Trial only is a marker for the
// team and the client (the card's trial is tested as trial reels and never posted to the feed); it moves no status.
// SyncView saves it through the trial-reels function (action feed_set), so this saves ONLY through that function with
// the SMM role key and the asking person's name, never straight into the table. Open to the whole team (owner, 21 Dec
// 2026): index.ts decides who and passes it in as allowed(); changelog.mjs checks the person and logs it with its undo.
//
// Safety, in order: the same switch as the other calendar edits (fp_settings key calendar_edit_enabled), at most
// MAX_CARDS cards a call, a preview of old and new values that saves nothing, and a save only when the same call is
// repeated with confirm true and the preview's check code. Archived, N/A, already posted cards and cards whose trial
// is not on are refused. The writer's own switches (trial reels on for the card, the list of staff who may change
// trial settings) stay in force: its refusal is reported in plain words, never worked around. Every save is read back.
//
// Plain JavaScript with no Deno parts, so a unit test can run it. deps:
//   allowed()          -> true or false
//   findClient(query)  -> { plan?: { client_slug, client_name }, choices?: string[] }
//   card(slug, id)     -> the calendar card row { id, client, name, status, video_status, ... } or null
//   trial(slug, id)    -> the card's trial row { enabled, trial_only } or null
//   write(body)        -> { status, json, actor } for a POST to trial-reels; actor says whose name it was saved under
//   log                -> who is asking and the change log (changelog.mjs)
import { bucketOf } from "./calendarsummary.mjs";
import { checkCode, MAX_CARDS, PSEUDO_ID } from "./calendaredit.mjs";
import { openChange, closeChange, personProblem, undoAnswer, maybeLanded } from "./changelog.mjs";

const clean = (v) => String(v == null ? "" : v).trim();
const ON = new Set(["on", "true", "yes", "trial only", "trial_only"]);
const OFF = new Set(["off", "false", "no", "feed", "to the feed"]);

// The writer's refusal codes, in plain words.
export function plainRefusal(code) {
  const c = clean(code);
  if (c === "trial_reels_off") return "trial is not turned on for this card, so it cannot be marked trial only. Turn the trial on in SyncView first.";
  if (c === "switch_not_allowed") return "SyncView does not let this person change trial settings (they are not on its list of staff who may).";
  if (c === "roster_actor_required" || c === "roster_actor_not_unique") return "SyncView lets only social media managers change this, and its team list does not show this person as one. Ask the client's social media manager to do it.";
  if (c === "role_not_allowed") return "SyncView's key for this change is not allowed to do it.";
  if (c === "write_failed") return "the trial_only marker could not be saved (the column may be missing).";
  return c || "no answer";
}

export function refusalFor(card, trial) {
  if (!card) return "no such card";
  if (clean(card.id) === PSEUDO_ID || clean(card.name) === "__cal_settings__") return "that is the calendar's settings entry, not a post";
  if (bucketOf(card) === "left_out") return "it is archived or N/A";
  if (bucketOf(card) === "live") return "it is already posted";
  if (!trial || trial.enabled !== true) return "trial is not turned on for this card (turn it on in SyncView first)";
  return "";
}

async function prepare(deps, a) {
  if (!(await deps.allowed())) return { out: { saved: false, error: "Not allowed: this link is not active, the shared team link was used without a first name (who), or calendar changes are switched off. Nothing was saved." } };
  const notYou = await personProblem(deps);
  if (notYou) return { out: { saved: false, error: notYou } };
  const query = clean(a.client);
  if (!query) return { out: { saved: false, error: "Give the client's name. Nothing was saved." } };
  const asks = Array.isArray(a.cards) ? a.cards : [];
  if (!asks.length) return { out: { saved: false, error: "Give cards: a list of { id, trial_only } (trial_only true or false). Nothing was saved." } };
  if (asks.length > MAX_CARDS) return { out: { saved: false, error: `At most ${MAX_CARDS} cards per call (you gave ${asks.length}). Nothing was saved.` } };
  const found = await deps.findClient(query);
  if (!found.plan) return { out: { saved: false, error: `Which client? ${found.choices && found.choices.length ? "Options: " + found.choices.join(", ") : "No match."} Nothing was saved.` } };
  const slug = found.plan.client_slug;
  const items = [];
  const seen = new Set();
  for (const ask of asks) {
    const id = clean(ask && ask.id);
    if (!id) return { out: { saved: false, error: "Every entry needs the card's id (from calendar_read). Nothing was saved." } };
    if (seen.has(id)) return { out: { saved: false, error: `Card ${id} is listed twice. Nothing was saved.` } };
    seen.add(id);
    const raw = ask.trial_only;
    const want = raw === true || (typeof raw === "string" && ON.has(raw.trim().toLowerCase())) ? true
      : raw === false || (typeof raw === "string" && OFF.has(raw.trim().toLowerCase())) ? false : null;
    if (want === null) return { out: { saved: false, error: `Card ${id}: trial_only must be true (trial only) or false (back to the feed). Nothing was saved.` } };
    const card = await deps.card(slug, id);
    const trial = card ? await deps.trial(slug, id) : null;
    const why = refusalFor(card, trial);
    if (why) return { out: { saved: false, error: `Card ${id}: ${why}. Nothing was saved.` } };
    const old = trial.trial_only === true;
    items.push({ id, card, old, want, changed: old !== want });
  }
  const check = checkCode(items.map((x) => [x.id, x.old, x.want]));
  return { slug, name: found.plan.client_name, items, check };
}

const word = (b) => (b ? "trial only" : "to the feed");

export async function calendarTrialOnly(deps, args) {
  const a = args && typeof args === "object" ? args : {};
  const p = await prepare(deps, a);
  if (p.out) return p.out;
  const { slug, name, items, check } = p;
  const todo = items.filter((x) => x.changed);
  const lines = items.map((x, i) => {
    const label = clean(x.card.name) || x.id;
    return x.changed ? `${i + 1}. ${label} (${x.id}): ${word(x.old)} -> ${word(x.want)}` : `${i + 1}. ${label} (${x.id}): no change, it is already ${word(x.want)}`;
  });
  if (a.confirm !== true) {
    return { saved: false, preview: true, client: name, cards: lines, check, next: todo.length ? "Nothing was saved. To save exactly this, call again with the same arguments plus confirm true and check \"" + check + "\"." : "Nothing to save." };
  }
  if (clean(a.check) !== check) return { saved: false, error: "The cards changed since the preview, or the check code is missing or wrong. Run the preview again. Nothing was saved.", cards: lines, check };
  if (!todo.length) return { saved: true, client: name, cards: lines, note: "Nothing needed saving." };
  const action = "calendar_trial_only";
  const undoOf = (xs) => (xs.length ? { client: name, cards: xs.map((x) => ({ id: x.id, trial_only: x.old })) } : null);
  const change = await openChange(deps, { action, client: slug, lines, undo: undoOf(todo) });
  if (change.error) return { saved: false, error: change.error };
  const results = [];
  const landed = new Set(); // saved, or maybe saved: what the undo must cover
  let failed = null;
  let actor = "";
  for (const x of todo) {
    if (failed) { results.push({ id: x.id, saved: false, note: "not tried, an earlier card failed" }); continue; }
    let r;
    try { r = await deps.write({ action: "feed_set", client: slug, post_id: x.id, trial_only: x.want }); }
    catch (e) { r = { status: 0, json: { ok: false, error: clean(e && e.message) || "no answer" } }; }
    if (r && r.actor) actor = r.actor;
    if (maybeLanded(r)) landed.add(x);
    const ok = r && r.status >= 200 && r.status < 300 && r.json && r.json.ok === true;
    if (!ok) {
      failed = { id: x.id, error: plainRefusal(r && r.json && (r.json.error || r.json.message)) };
      results.push({ id: x.id, saved: false, error: failed.error });
      continue;
    }
    const back = await deps.trial(slug, x.id).catch(() => null);
    const same = back && (back.trial_only === true) === x.want;
    results.push(same ? { id: x.id, saved: true } : { id: x.id, saved: false, error: "The write answered OK but the card does not read the new value. Check it in SyncView." });
    if (!same) failed = { id: x.id };
  }
  const saved = results.filter((r) => r.saved).length;
  const undo = undoOf(todo.filter((x) => landed.has(x)));
  await closeChange(deps, change.id, { saved, of: todo.length, results, undo });
  return { saved: saved === todo.length, saved_count: saved, of: todo.length, saved_as: actor || null, client: name, cards: lines, results, ...undoAnswer(action, undo, change.id, saved !== todo.length), ...(failed ? { stopped_at: failed.id } : {}) };
}

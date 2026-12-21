// studio_action "calendar_move" and "calendar_caption": change a Calendar card's date (or take it off the
// calendar) and edit its caption or alternate caption. Saved through calendar-card-write, the page's own card
// writer, never straight into the table. Open to the whole team (owner, 21 Dec 2026): index.ts decides who and passes
// it in as allowed(); changelog.mjs checks the person, the hourly limit, and logs every save with its undo.
//
// Safety, in order: a switch (fp_settings key calendar_edit_enabled, off when false), at most MAX_CARDS cards a
// call, a preview of old and new values that saves nothing, and a save only when the same call is repeated with
// confirm true and the preview's check code (so the cards must still read as they did in the preview). A card
// that is archived, N/A, already live (Posted) or the calendar's settings pseudo card is refused. The writer's
// own guards and its conflict answer (comments_base_at) stay in force: a conflict is reported, never forced.
//
// Plain JavaScript with no Deno parts, so a unit test can run it. deps:
//   allowed()          -> true or false
//   findClient(query)  -> { plan?: { client_slug, client_name }, choices?: string[] }
//   card(slug, id)     -> the card row { id, client, name, status, video_status, caption_status, scheduled_date, caption,
//                         caption_alt, updated_at } or null
//   write(body)        -> { status, json, actor } for a POST to calendar-card-write; actor says whose name it was saved under
//   log                -> who is asking and the change log (changelog.mjs)
import { bucketOf, dayOf } from "./calendarsummary.mjs";
import { openChange, closeChange, personProblem, undoAnswer, maybeLanded } from "./changelog.mjs";

const clean = (v) => String(v == null ? "" : v).trim();
export const MAX_CARDS = 10;
export const MAX_CAPTION = 8000;
export const PSEUDO_ID = "p_cal_settings";
const UNSCHEDULED = new Set(["unscheduled", "none", "no date", "clear", "off the calendar"]);

// A short code of the old values, so a save is refused when a card changed after its preview.
export function checkCode(parts) {
  let h = 5381;
  const s = JSON.stringify(parts);
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

const cut = (t, n) => { const x = clean(t).replace(/\s+/g, " "); return x.length > n ? x.slice(0, n) + "..." : x; };

// Why a card may not be edited, or "" when it may.
export function refusalFor(card) {
  if (!card) return "no such card";
  if (clean(card.id) === PSEUDO_ID || clean(card.name) === "__cal_settings__") return "that is the calendar's settings entry, not a post";
  if (bucketOf(card) === "left_out") return "it is archived or N/A";
  if (bucketOf(card) === "live") return "it is already posted";
  return "";
}

function askList(a, key) {
  const v = a[key];
  return Array.isArray(v) ? v : [];
}

async function prepare(deps, a, kind) {
  if (!(await deps.allowed())) return { out: { saved: false, error: "Not allowed: this link is not active, the shared team link was used without a first name (who), or calendar changes are switched off. Nothing was saved." } };
  const notYou = await personProblem(deps);
  if (notYou) return { out: { saved: false, error: notYou } };
  const query = clean(a.client);
  if (!query) return { out: { saved: false, error: "Give the client's name. Nothing was saved." } };
  const asks = askList(a, kind === "move" ? "moves" : "edits");
  if (!asks.length) return { out: { saved: false, error: kind === "move" ? "Give moves: a list of { id, date } (date like 2026-12-20, or \"unscheduled\"). Nothing was saved." : "Give edits: a list of { id, caption and/or caption_alt }. Nothing was saved." } };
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
    let change;
    if (kind === "move") {
      const raw = clean(ask.date);
      if (UNSCHEDULED.has(raw.toLowerCase())) change = { scheduled_date: "" };
      else {
        const day = dayOf(raw);
        if (!day) return { out: { saved: false, error: `Card ${id}: "${raw}" is not a date. Use a day like 2026-12-20, or "unscheduled". Nothing was saved.` } };
        change = { scheduled_date: day };
      }
    } else {
      change = {};
      for (const f of ["caption", "caption_alt"]) {
        if (ask[f] === undefined) continue;
        const t = String(ask[f] == null ? "" : ask[f]);
        if (t.length > MAX_CAPTION) return { out: { saved: false, error: `Card ${id}: ${f} is longer than ${MAX_CAPTION} characters. Nothing was saved.` } };
        change[f] = t;
      }
      if (!Object.keys(change).length) return { out: { saved: false, error: `Card ${id}: give caption and/or caption_alt. Nothing was saved.` } };
    }
    const card = await deps.card(slug, id);
    const why = refusalFor(card);
    if (why) return { out: { saved: false, error: `Card ${id}: ${why}. Nothing was saved.` } };
    const old = {};
    const changed = {};
    for (const f of Object.keys(change)) {
      old[f] = f === "scheduled_date" ? (dayOf(card[f]) || "") : clean(card[f]) === "" ? "" : String(card[f]);
      if (f === "scheduled_date" ? old[f] !== change[f] : String(card[f] == null ? "" : card[f]) !== change[f]) changed[f] = change[f];
    }
    items.push({ id, card, old, change, changed });
  }
  const check = checkCode(items.map((x) => [x.id, x.old, x.change]));
  return { slug, name: found.plan.client_name, items, check };
}

// The preview shortens long captions; the change log keeps them whole, line breaks included.
function previewLines(kind, items, whole = false) {
  const show = (t) => (whole ? String(t == null ? "" : t) : cut(t, 200)) || "(empty)";
  return items.map((x, i) => {
    const label = clean(x.card.name) || x.id;
    const stage = bucketOf(x.card) === "scheduled" ? " [already Scheduled]" : "";
    if (!Object.keys(x.changed).length) return `${i + 1}. ${label} (${x.id}): no change, it already reads that way`;
    if (kind === "move") return `${i + 1}. ${label} (${x.id})${stage}: ${x.old.scheduled_date || "no date"} -> ${x.change.scheduled_date || "unscheduled"}`;
    const parts = Object.keys(x.changed).map((f) => `${f}: "${show(x.old[f])}" -> "${show(x.change[f])}"`);
    return `${i + 1}. ${label} (${x.id}), caption ${clean(x.card.caption_status) || "no status"}: ${parts.join("; ")}`;
  });
}

async function run(deps, a, kind) {
  const p = await prepare(deps, a, kind);
  if (p.out) return p.out;
  const { slug, name, items, check } = p;
  const todo = items.filter((x) => Object.keys(x.changed).length);
  const lines = previewLines(kind, items);
  const confirmed = a.confirm === true;
  if (!confirmed) {
    return { saved: false, preview: true, client: name, cards: lines, check, next: todo.length ? "Nothing was saved. To save exactly this, call again with the same arguments plus confirm true and check \"" + check + "\"." : "Nothing to save." };
  }
  if (clean(a.check) !== check) return { saved: false, error: "The cards changed since the preview, or the check code is missing or wrong. Run the preview again. Nothing was saved.", cards: lines, check };
  if (!todo.length) return { saved: true, client: name, cards: lines, note: "Nothing needed saving." };
  const action = `calendar_${kind}`;
  const undoOf = (xs) => (xs.length ? { client: name, [kind === "move" ? "moves" : "edits"]: xs.map((x) => (kind === "move" ? { id: x.id, date: x.old.scheduled_date || "unscheduled" } : { id: x.id, ...Object.fromEntries(Object.keys(x.changed).map((f) => [f, x.old[f]])) })) } : null);
  const change = await openChange(deps, { action, client: slug, lines: previewLines(kind, items, true), undo: undoOf(todo) });
  if (change.error) return { saved: false, error: change.error };
  const results = [];
  const landed = new Set(); // saved, or maybe saved: what the undo must cover
  let failed = null;
  let actor = "";
  for (const x of todo) {
    if (failed) { results.push({ id: x.id, saved: false, note: "not tried, an earlier card failed" }); continue; }
    let r;
    try { r = await deps.write({ client: slug, post: { id: x.id, ...x.changed }, comments_base_at: clean(x.card.updated_at) }); }
    catch (e) { r = { status: 0, json: { ok: false, error: clean(e && e.message) || "no answer" } }; }
    if (r && r.actor) actor = r.actor;
    if (maybeLanded(r)) landed.add(x);
    const ok = r && r.status >= 200 && r.status < 300 && r.json && r.json.ok === true && !r.json.conflict;
    if (!ok) {
      const err = clean(r && r.json && (r.json.error || r.json.message)) || "no answer";
      failed = { id: x.id, error: r && r.json && r.json.conflict ? "Someone changed this card first. Read it again with calendar_read and redo the change. (" + err + ")" : err };
      results.push({ id: x.id, saved: false, error: failed.error });
      continue;
    }
    const back = await deps.card(slug, x.id).catch(() => null);
    const same = back && Object.keys(x.changed).every((f) => (f === "scheduled_date" ? (dayOf(back[f]) || "") : String(back[f] == null ? "" : back[f])) === x.changed[f]);
    results.push(same ? { id: x.id, saved: true } : { id: x.id, saved: false, error: "The write answered OK but the card does not read the new value. Check it in SyncView." });
    if (!same && !failed) failed = { id: x.id };
  }
  const saved = results.filter((r) => r.saved).length;
  const undo = undoOf(todo.filter((x) => landed.has(x)));
  await closeChange(deps, change.id, { saved, of: todo.length, results, undo });
  return { saved: saved === todo.length, saved_count: saved, of: todo.length, saved_as: actor || null, client: name, cards: lines, results, ...undoAnswer(action, undo, change.id, saved !== todo.length), ...(failed ? { stopped_at: failed.id } : {}) };
}

export const calendarMove = (deps, args) => run(deps, args && typeof args === "object" ? args : {}, "move");
export const calendarCaption = (deps, args) => run(deps, args && typeof args === "object" ? args : {}, "caption");

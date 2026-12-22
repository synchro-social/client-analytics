// studio_action "calendar_placeholder" and "calendar_day_label": make, change or remove a Calendar placeholder
// ("something of this kind is planned for this day") and set or clear a day's label. Saved ONLY through
// calendar-placeholder-write, the page's own writer for these, never straight into a table. Open to the whole
// team (owner, 21 Dec 2026): index.ts decides who and passes it in as allowed(); changelog.mjs checks the person, the
// hourly limit, and logs every save with its undo.
//
// Same safety as calendaredit.mjs, in order: the shared off switch (fp_settings calendar_edit_enabled, inside
// allowed()), the writer's own switch checked up front (placeholders: calendar_placeholders_staff, labels:
// calendar_marks; when it is off the call refuses clearly and saves nothing), at most MAX_CARDS entries a call, a
// preview of old and new values that saves nothing, and a save only when the same call is repeated with confirm true
// and the preview's check code. Each save is read back; one failure stops the run.
//
// Plain JavaScript with no Deno parts, so a unit test can run it. deps:
//   allowed()             -> true or false
//   findClient(query)     -> { plan?: { client_slug, client_name }, choices?: string[] }
//   switchOn(which)       -> true or false; which is "placeholders" or "marks" (the writer's own switches)
//   placeholder(slug, id) -> { id, scheduled_date, kind, title } or null (not archived)
//   dayLabel(slug, day)   -> the day's label text, "" when none
//   write(body)           -> { status, json, actor } for a POST to calendar-placeholder-write
//   log                   -> who is asking and the change log (changelog.mjs)
import { dayOf } from "./calendarsummary.mjs";
import { MAX_CARDS, checkCode } from "./calendaredit.mjs";
import { openChange, closeChange, personProblem, undoAnswer, maybeLanded } from "./changelog.mjs";

const clean = (v) => String(v == null ? "" : v).trim();
export const KINDS = ["Reel", "Carousel", "Talking head", "Podcast", "Photo", "Story", "Other"];
export const MAX_TITLE = 80;
export const MAX_LABEL = 40;
const cut = (t, n) => { const x = clean(t).replace(/\s+/g, " "); return x.length > n ? x.slice(0, n) + "..." : x; };
const fail = (error) => ({ out: { saved: false, error: error + " Nothing was saved." } });
const CLEAR = new Set(["clear", "none", "remove", "off"]);

function kindOf(raw) {
  const k = clean(raw).toLowerCase();
  return KINDS.find((x) => x.toLowerCase() === k) || "";
}

async function gate(deps, a, listKey, needMsg, which) {
  if (!(await deps.allowed())) return fail("Not allowed: this link is not active, the shared team link was used without a first name (who), or calendar changes are switched off.");
  const notYou = await personProblem(deps);
  if (notYou) return { out: { saved: false, error: notYou } };
  const query = clean(a.client);
  if (!query) return fail("Give the client's name.");
  const asks = Array.isArray(a[listKey]) ? a[listKey] : [];
  if (!asks.length) return fail(needMsg);
  if (asks.length > MAX_CARDS) return fail(`At most ${MAX_CARDS} entries per call (you gave ${asks.length}).`);
  if (!(await deps.switchOn(which))) return fail(which === "placeholders" ? "SyncView's placeholder switch is off (calendar_placeholders_staff), so placeholders cannot be changed right now." : "SyncView's marks switch is off (calendar_marks), so day labels cannot be changed right now.");
  const found = await deps.findClient(query);
  if (!found.plan) return fail(`Which client? ${found.choices && found.choices.length ? "Options: " + found.choices.join(", ") : "No match."}`);
  return { asks, slug: found.plan.client_slug, name: found.plan.client_name };
}

async function preparePlaceholders(deps, a) {
  const g = await gate(deps, a, "changes", "Give changes: a list of { op: \"create\" | \"update\" | \"delete\", id, title, kind, date }.", "placeholders");
  if (g.out) return g;
  const items = [];
  const seen = new Set();
  for (const [i, ask] of g.asks.entries()) {
    const op = clean(ask && ask.op).toLowerCase();
    const n = `Entry ${i + 1}`;
    if (!["create", "update", "delete"].includes(op)) return fail(`${n}: op must be create, update or delete.`);
    const title = ask.title === undefined ? undefined : clean(ask.title);
    if (title !== undefined && title.length > MAX_TITLE) return fail(`${n}: the title is longer than ${MAX_TITLE} characters.`);
    let kind;
    if (ask.kind !== undefined) { kind = kindOf(ask.kind); if (!kind) return fail(`${n}: kind must be one of ${KINDS.join(", ")}.`); }
    let date;
    if (ask.date !== undefined) { date = dayOf(clean(ask.date)); if (!date) return fail(`${n}: "${clean(ask.date)}" is not a date. Use a day like 2026-12-20.`); }
    if (op === "create") {
      if (!date) return fail(`${n}: a new placeholder needs a date.`);
      if (!title) return fail(`${n}: a new placeholder needs a title.`);
      const nw = { scheduled_date: date, kind: kind || "Other", title };
      items.push({ op, id: "", old: null, nw, changed: nw, body: { action: "create", client: g.slug, scheduled_date: nw.scheduled_date, kind: nw.kind, title: nw.title } });
      continue;
    }
    const id = clean(ask.id);
    if (!/^ph_[A-Za-z0-9_-]{6,40}$/.test(id)) return fail(`${n}: give the placeholder's id (starts with ph_, from calendar_read).`);
    if (seen.has(id)) return fail(`Placeholder ${id} is listed twice.`);
    seen.add(id);
    const cur = await deps.placeholder(g.slug, id);
    if (!cur) return fail(`Placeholder ${id} was not found (or was already removed).`);
    const old = { scheduled_date: dayOf(cur.scheduled_date) || "", kind: clean(cur.kind), title: clean(cur.title) };
    if (op === "delete") { items.push({ op, id, old, nw: null, changed: old, body: { action: "delete", client: g.slug, id } }); continue; }
    const nw = { scheduled_date: date !== undefined ? date : old.scheduled_date, kind: kind !== undefined ? kind : old.kind, title: title !== undefined ? title : old.title };
    if (title === undefined && kind === undefined && date === undefined) return fail(`${n}: give a title, kind and/or date to change.`);
    const changed = {};
    for (const f of Object.keys(nw)) if (nw[f] !== old[f]) changed[f] = nw[f];
    items.push({ op, id, old, nw, changed, body: { action: "update", client: g.slug, id, ...changed } });
  }
  return { slug: g.slug, name: g.name, items, check: checkCode(items.map((x) => [x.op, x.id, x.old, x.nw])) };
}

async function prepareLabels(deps, a) {
  const g = await gate(deps, a, "labels", "Give labels: a list of { date, label } (label \"clear\" or empty removes that day's label).", "marks");
  if (g.out) return g;
  const items = [];
  const seen = new Set();
  for (const [i, ask] of g.asks.entries()) {
    const day = dayOf(clean(ask && ask.date));
    if (!day) return fail(`Entry ${i + 1}: "${clean(ask && ask.date)}" is not a date. Use a day like 2026-12-20.`);
    if (seen.has(day)) return fail(`Day ${day} is listed twice.`);
    seen.add(day);
    let label = clean(ask.label).replace(/\s+/g, " ");
    if (CLEAR.has(label.toLowerCase())) label = "";
    if (label.length > MAX_LABEL) return fail(`Entry ${i + 1}: the label is longer than ${MAX_LABEL} characters.`);
    const old = clean(await deps.dayLabel(g.slug, day));
    items.push({ day, old, nw: label, changed: old !== label, body: { action: "day_label_set", client: g.slug, date: day, label } });
  }
  return { slug: g.slug, name: g.name, items, check: checkCode(items.map((x) => [x.day, x.old, x.nw])) };
}

const phText = (o) => `${o.scheduled_date}, ${o.kind}, "${cut(o.title, 80)}"`;
function placeholderLines(items) {
  return items.map((x, i) => {
    if (x.op === "create") return `${i + 1}. create: ${phText(x.nw)}`;
    if (x.op === "delete") return `${i + 1}. delete ${x.id}: ${phText(x.old)}`;
    if (!Object.keys(x.changed).length) return `${i + 1}. ${x.id}: no change, it already reads that way`;
    return `${i + 1}. update ${x.id}: ${Object.keys(x.changed).map((f) => `${f} "${cut(x.old[f], 80)}" -> "${cut(x.nw[f], 80)}"`).join("; ")}`;
  });
}
const labelLines = (items) => items.map((x, i) => (x.changed ? `${i + 1}. ${x.day}: "${x.old || "(none)"}" -> ${x.nw ? `"${x.nw}"` : "(cleared)"}` : `${i + 1}. ${x.day}: no change, it already reads that way`));

const WRITE_ERRORS = {
  placeholders_not_enabled: "SyncView's placeholder switch is off (calendar_placeholders_staff).",
  marks_not_enabled: "SyncView's marks switch is off (calendar_marks).",
  staff_only: "SyncView's writer says this is staff only.",
  not_found: "The placeholder no longer exists.",
};
const needsSave = (x, kind) => (kind === "placeholder" ? x.op !== "update" || Object.keys(x.changed).length : x.changed);

// The call that puts these entries back. A deleted placeholder comes back as a new one with the same date, kind and title.
function undoOf(client, xs, kind) {
  if (kind === "label") return xs.length ? { client, labels: xs.map((x) => ({ date: x.day, label: x.old || "clear" })) } : null;
  const changes = xs.map((x) => {
    if (x.op === "create") return x.newId ? { op: "delete", id: x.newId } : null;
    const old = { title: x.old.title || "Untitled", kind: x.old.kind, date: x.old.scheduled_date };
    return x.op === "delete" ? { op: "create", ...old } : { op: "update", id: x.id, ...old };
  }).filter(Boolean);
  return changes.length ? { client, changes } : null;
}

async function run(deps, a, kind) {
  const p = await (kind === "placeholder" ? preparePlaceholders(deps, a) : prepareLabels(deps, a));
  if (p.out) return p.out;
  const { slug, name, items, check } = p;
  const todo = items.filter((x) => needsSave(x, kind));
  const lines = kind === "placeholder" ? placeholderLines(items) : labelLines(items);
  if (a.confirm !== true) return { saved: false, preview: true, client: name, entries: lines, check, next: todo.length ? `Nothing was saved. To save exactly this, call again with the same arguments plus confirm true and check "${check}".` : "Nothing to save." };
  if (clean(a.check) !== check) return { saved: false, error: "The calendar changed since the preview, or the check code is missing or wrong. Run the preview again. Nothing was saved.", entries: lines, check };
  if (!todo.length) return { saved: true, client: name, entries: lines, note: "Nothing needed saving." };
  const action = kind === "placeholder" ? "calendar_placeholder" : "calendar_day_label";
  const change = await openChange(deps, { action, client: slug, lines, undo: undoOf(name, todo, kind) });
  if (change.error) return { saved: false, error: change.error };
  const results = [];
  const landed = new Set(); // saved, or maybe saved: what the undo must cover
  let failed = null;
  let actor = "";
  for (const x of todo) {
    if (failed) { results.push({ saved: false, note: "not tried, an earlier entry failed" }); continue; }
    let r;
    try { r = await deps.write(x.body); } catch (e) { r = { status: 0, json: { ok: false, error: clean(e && e.message) || "no answer" } }; }
    if (r && r.actor) actor = r.actor;
    if (maybeLanded(r)) landed.add(x);
    const ok = r && r.status >= 200 && r.status < 300 && r.json && r.json.ok === true;
    if (!ok) {
      const code = clean(r && r.json && (r.json.error || r.json.message)) || "no answer";
      failed = { error: WRITE_ERRORS[code] || code };
      results.push({ saved: false, error: failed.error });
      continue;
    }
    let good = false;
    try {
      if (kind === "label") good = clean(await deps.dayLabel(slug, x.day)) === x.nw;
      else if (x.op === "delete") good = !(await deps.placeholder(slug, x.id));
      else {
        const id = x.op === "create" ? clean(r.json.placeholder && r.json.placeholder.id) : x.id;
        const back = id ? await deps.placeholder(slug, id) : null;
        good = !!back && dayOf(back.scheduled_date) === x.nw.scheduled_date && clean(back.kind) === x.nw.kind && clean(back.title) === x.nw.title;
        if (x.op === "create") x.newId = id;
      }
    } catch (_e) { good = false; }
    const row = { ...(x.op === "create" && x.newId ? { id: x.newId } : x.id ? { id: x.id } : { day: x.day }), saved: good };
    if (!good) { row.error = "The writer answered OK but the calendar does not read the new value. Check it in SyncView."; failed = { error: row.error }; }
    results.push(row);
  }
  const saved = results.filter((r) => r.saved).length;
  const undo = undoOf(name, todo.filter((x) => landed.has(x)), kind);
  await closeChange(deps, change.id, { saved, of: todo.length, results, undo });
  return { saved: saved === todo.length, saved_count: saved, of: todo.length, saved_as: actor || null, client: name, entries: lines, results, ...undoAnswer(action, undo, change.id, saved !== todo.length), ...(failed ? { stopped_because: failed.error } : {}) };
}

export const calendarPlaceholder = (deps, args) => run(deps, args && typeof args === "object" ? args : {}, "placeholder");
export const calendarDayLabel = (deps, args) => run(deps, args && typeof args === "object" ? args : {}, "label");

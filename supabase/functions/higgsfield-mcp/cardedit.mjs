// studio_action "work_items" (read) and "card_edit" (change): the Production work items behind a client's cards (the
// video, the thumbnail and so on), by the same writes the SyncView Production page makes, through production-write.
//   assignee      assign, or unassign ("unassigned")
//   status        move to another status
//   due           set or clear the due date
//   title         rename
//   description   the brief
//   labels        add, remove or set
//   links         the finished file, the raw footage folder, the delivery folder
// Not here, on purpose: comments on a card (kept out by the owner), creating a card (Production refuses it; posts are made
// from the Calendar's Create Post) and archiving or restoring (a Calendar card write, a separate piece).
//
// Safety, in order: a switch (fp_settings key card_edit_enabled, off when false), at most MAX_ITEMS items a call, a
// preview of old and new values that saves nothing, and a save only when the same call is repeated with confirm true and
// the preview's check code (so every item must still read as it did in the preview). The gateway's own rules and its
// conflict answer stay in force: a conflict is reported, never forced. Every saved item comes back with an undo list that
// puts the old values back in one call.
//
// Plain JavaScript with no Deno parts, so a unit test can run it. deps:
//   allowed()           -> true or false
//   findClient(query)   -> { plan?: { client_slug, client_name }, choices?: string[] }
//   items(slug, only)   -> work item rows { id, client_slug, team, kind, title, status, assignee_id, due_date, file_url, batch_id, card_id };
//                          slug "" reads every client, narrowed by only { assignee_id, unassigned, status }
//   batches(slug)       -> [{ id, name, created_at }] (slug "" = every client)
//   clientNames()       -> Map(slug -> client name)
//   item(id)            -> one full row (adds brief, file_url, client_slug) or null
//   batch(id)           -> { id, updated_at, footage_folder_url, delivery_folder_url } or null
//   members()           -> team_members rows { id, name, role, team, active }
//   labels(slug, id)    -> { status, json } from production-write labels_read
//   post(body)          -> { status, json } for a POST to production-write
//   id()                -> a short random id
//   log                 -> who is asking and the change log (changelog.mjs)
import { checkCode } from "./calendaredit.mjs";
import { SYNCVIEW } from "./videocards.mjs";
import { openChange, closeChange, personProblem, undoAnswer, maybeLanded } from "./changelog.mjs";
import { nameOfTitle, renameTitle } from "../_shared/title-name-rule.mjs";

const clean = (v) => String(v == null ? "" : v).trim();
export const MAX_ITEMS = 25;
export const MAX_BRIEF = 8000;
export const MAX_TITLE = 200;

// Kept equal to DELIVERABLE_STATUSES in production-write/policy.mjs (a test pins them together).
export const STATUSES = ["triage", "backlog", "todo", "in_progress", "smm_approval", "alfred_review", "rocio_approval", "video_review", "kasper_approval", "client_approval", "tweak", "approved", "scheduled", "posted", "canceled", "duplicate"];
const STATUS_LABEL = { triage: "Triage", backlog: "Backlog", todo: "To do", in_progress: "In progress", smm_approval: "SMM approval", alfred_review: "Alfred review", rocio_approval: "Rocio approval", video_review: "Video review", kasper_approval: "Kasper approval", client_approval: "Client approval", tweak: "Tweaks needed", approved: "Approved", scheduled: "Scheduled", posted: "Posted", canceled: "Canceled", duplicate: "Duplicate" };
const STATUS_ALIAS = { tweaks: "tweak", tweaks_needed: "tweak", tweak_needed: "tweak", to_do: "todo", inprogress: "in_progress", cancelled: "canceled", alfred: "alfred_review" };
export const statusLabel = (s) => STATUS_LABEL[s] || clean(s) || "none";
export function statusKey(raw) {
  const k = clean(raw).toLowerCase().replace(/[\s-]+/g, "_").replace(/_stage$/, "");
  const key = STATUS_ALIAS[k] || k;
  return STATUSES.includes(key) ? key : "";
}
const NONE = new Set(["unassigned", "none", "nobody", "no one", "no-one", "clear", "off", ""]);
const LINK_SLOTS = { final_file: { op: "attachment", label: "Finished file" }, raw_footage: { op: "batch_asset", slot: "raw_footage", col: "footage_folder_url", label: "Raw footage folder" }, delivery_folder: { op: "batch_asset", slot: "delivery_folder", col: "delivery_folder_url", label: "Delivery folder" } };
const cut = (t, n) => { const x = clean(t).replace(/\s+/g, " "); return x.length > n ? x.slice(0, n) + "..." : x; };
// A link keeps its end, where two Frame.io or Drive links differ.
const cutLink = (t) => { const x = clean(t); return x.length > 90 ? x.slice(0, 40) + "..." + x.slice(-45) : x; };
const day = (v) => { const m = /^(\d{4}-\d{2}-\d{2})/.exec(clean(v)); return m ? m[1] : ""; };

// Plain words for the writer's refusal codes.
const CODE_TEXT = {
  write_conflict: "someone changed this card first; read it again and retry",
  operation_forbidden: "SyncView does not allow this change on that card",
  assignee_role_incompatible: "that person's role does not fit this kind of work",
  assignee_out_of_scope: "that person is not an eligible assignee for this card's team",
  assignee_scope_forbidden: "SyncView does not allow changing who this is assigned to",
  invalid_artifact_url: "that link is not one SyncView accepts for this slot",
  cas_required: "the card's version was missing; read it again and retry",
  team_is_linear_authoritative: "this team is read-only in SyncView right now",
  artifact_not_resolvable: "SyncView could not open the finished file link, or there is none yet. Use a Frame.io share link (f.io/...) or a Drive or Dropbox link shared with anyone who has it; a next.frame.io address from the browser bar often fails",
  native_label_catalog_held: "labels cannot be changed in SyncView right now",
  native_label_catalog_changed: "the label list just changed; preview again",
};
const why = (r) => {
  const c = clean(r && r.error);
  const extra = clean(r && r.guidance);
  return (CODE_TEXT[c] ? `${CODE_TEXT[c]} (${c})` : c || "no answer") + (extra ? ` SyncView says: ${extra}` : "");
};
const NOT_ALLOWED = "Not allowed: card editing is switched off, this link is not active, or the shared team link was used without a first name (who).";
// Finished states, left out of a list across clients unless a status is named.
const DONE = new Set(["approved", "scheduled", "posted", "canceled", "duplicate"]);

const personName = (members, id) => { const m = (members || []).find((x) => clean(x.id) === clean(id)); return m ? clean(m.name) : id ? "(someone not on the roster)" : "Unassigned"; };

// "Video 7", "Thumbnail 7" and "Graphic #7" are all number 7.
const itemNumber = (t) => { const m = clean(t).match(/\b(?:video|thumbnail|graphic|carousel|image)\s*#?\s*(\d{1,3})\b/i); return m ? Number(m[1]) : 0; };

// The work items of one client, or of every client for one person or one status, so the right id can be picked for
// card_edit and "what is on my plate" has an answer. Read only.
export async function workItems(deps, args) {
  const a = args && typeof args === "object" ? args : {};
  if (!(await deps.allowed())) return NOT_ALLOWED;
  const query = clean(a.client);
  const who = clean(a.assignee).toLowerCase();
  const wantStatus = clean(a.status) ? statusKey(a.status) : "";
  if (clean(a.status) && !wantStatus) return `Unknown status "${clean(a.status).slice(0, 40)}". Use one of: ${STATUSES.map((s) => STATUS_LABEL[s]).join(", ")}.`;
  const find = clean(a.search);
  if (!query && !who && !wantStatus && find.length < 3) return "Give the client's name, or leave it out and give assignee (a person's name), status or search (at least 3 letters of the title) to look across every client.";
  let slug = "";
  let clientName = "";
  if (query) {
    const found = await deps.findClient(query);
    if (!found.plan) return `Which client? ${found.choices && found.choices.length ? "Options: " + found.choices.join(", ") : "No match."}`;
    slug = found.plan.client_slug;
    clientName = found.plan.client_name || slug;
  }
  const members = await deps.members();
  let person = null; // the one person meant, or null (nobody named, or unassigned)
  const nobody = !!clean(a.assignee) && NONE.has(who);
  if (who && !nobody) {
    const exact = (members || []).filter((m) => clean(m.name).toLowerCase() === who);
    const part = exact.length ? exact : (members || []).filter((m) => clean(m.name).toLowerCase().includes(who));
    const hits = part.length > 1 && part.some((m) => m.active === true) ? part.filter((m) => m.active === true) : part;
    if (!hits.length) return `Unknown person "${clean(a.assignee).slice(0, 40)}": nobody on the SyncView team has that name.`;
    if (hits.length > 1) return `Give the full name: "${clean(a.assignee).slice(0, 40)}" matches ${hits.map((m) => clean(m.name)).join(", ")}.`;
    person = hits[0];
  }
  // Across clients with only a search, the database does the title match, so not every card is read.
  const only = { ...(person ? { assignee_id: clean(person.id) } : nobody ? { unassigned: true } : {}), ...(wantStatus ? { status: wantStatus } : {}), ...(!query && find ? { search: find } : {}) };
  const [rows, batches, names] = await Promise.all([deps.items(slug, only), deps.batches(slug), slug ? null : deps.clientNames()]);
  const batchName = new Map((batches || []).map((b) => [clean(b.id), clean(b.name)]));
  const kind = clean(a.kind).toLowerCase();
  const team = clean(a.team).toLowerCase();
  const batch = clean(a.batch).toLowerCase();
  const search = clean(a.search).toLowerCase();
  const nums = new Set([a.videos].flat().flatMap((v) => (typeof v === "string" ? v.split(/[,;\s]+/) : [v])).map(Number).filter((n) => Number.isInteger(n) && n > 0));
  // One client lists everything; across clients (or with open true) finished work is left out unless a status is named.
  const openOnly = !wantStatus && (a.open === true || (!slug && a.open !== false));
  let list = (rows || []).filter((r) => (!wantStatus || clean(r.status) === wantStatus)
    && (!openOnly || !DONE.has(clean(r.status)))
    && (!person || clean(r.assignee_id) === clean(person.id)) && (!nobody || !clean(r.assignee_id))
    && (!kind || clean(r.kind).toLowerCase() === kind) && (!team || clean(r.team).toLowerCase() === team)
    && (!nums.size || nums.has(itemNumber(r.title)))
    && (!search || clean(r.title).toLowerCase().includes(search)));
  let batchUsed = "";
  if (batch === "latest") {
    if (!slug) return "Give the client's name too: \"latest\" is one client's newest batch.";
    // The client's newest batch by the batch's own date, as review_notes does: no match in it is an empty answer,
    // never an older batch.
    const newest = [...(batches || [])].sort((x, y) => clean(y.created_at).localeCompare(clean(x.created_at)))[0];
    list = newest ? list.filter((r) => clean(r.batch_id) === clean(newest.id)) : [];
    batchUsed = newest ? clean(newest.name) : "";
  } else if (batch) list = list.filter((r) => (batchName.get(clean(r.batch_id)) || "").toLowerCase().includes(batch));
  // Across clients the most urgent comes first: by due date, undated last.
  if (!slug) list.sort((x, y) => (day(x.due_date) || "9999").localeCompare(day(y.due_date) || "9999") || clean(x.client_slug).localeCompare(clean(y.client_slug)));
  const total = list.length;
  const byStatus = {};
  for (const r of list) byStatus[statusLabel(clean(r.status))] = (byStatus[statusLabel(clean(r.status))] || 0) + 1;
  const limit = Math.max(1, Math.min(100, Number(a.limit) || 40));
  const offset = Math.max(0, Number(a.offset) || 0);
  list = list.slice(offset, offset + limit);
  const teams = new Set((rows || []).map((r) => clean(r.team)).filter(Boolean));
  const items = list.map((r) => ({
    id: r.id,
    ...(slug ? {} : { client: names.get(clean(r.client_slug)) || clean(r.client_slug) }),
    batch: batchName.get(clean(r.batch_id)) || null,
    title: clean(r.title), kind: clean(r.kind), status: statusLabel(clean(r.status)), assignee: personName(members, r.assignee_id), due: day(r.due_date) || null,
    file: clean(r.file_url) || null,
    link: `${SYNCVIEW}/?prod=1&d=${encodeURIComponent(r.id)}#production`,
  }));
  const head = {
    client: slug ? clientName : "every client",
    ...(person ? { person: clean(person.name) } : {}), ...(batchUsed ? { batch: batchUsed } : {}),
    total, by_status: byStatus, shown: items.length,
    next_offset: offset + items.length < total ? offset + items.length : null,
    ...(openOnly ? { note: "Finished work (approved, scheduled, posted, canceled) is left out; pass open false to include it." } : {}),
    ...(slug && !person ? { people: (members || []).filter((m) => m.active === true && teams.has(clean(m.team))).map((m) => `${clean(m.name)} (${clean(m.team)})`) } : {}),
  };
  // One line per item keeps a long list short to read.
  return `${JSON.stringify(head, null, 1).slice(0, -2)},\n "items": [\n${items.map((i) => "  " + JSON.stringify(i)).join(",\n")}\n ]\n}`;
}

function pickPerson(members, raw, team) {
  const q = clean(raw).toLowerCase();
  if (NONE.has(q)) return { id: "" };
  const pool = (members || []).filter((m) => m.active === true && clean(m.team).toLowerCase() === clean(team).toLowerCase());
  const exact = pool.filter((m) => clean(m.name).toLowerCase() === q);
  const hits = exact.length ? exact : pool.filter((m) => clean(m.name).toLowerCase().split(/\s+/)[0] === q);
  if (hits.length === 1) return { id: clean(hits[0].id), name: clean(hits[0].name) };
  if (!hits.length) return { error: `nobody called "${clean(raw)}" on the ${team} team. Active: ${pool.map((m) => clean(m.name)).join(", ") || "none"}` };
  return { error: `"${clean(raw)}" matches more than one person (${hits.map((m) => clean(m.name)).join(", ")}); use the full name` };
}

// One item's plan: the steps to run (each a gateway change) plus text for the preview, or an error.
async function planItem(deps, ask, members) {
  const id = clean(ask && ask.id);
  if (!id) return { error: "every entry needs the work item's id (from work_items)" };
  const row = await deps.item(id);
  if (!row) return { id, error: "no such work item" };
  const steps = [];
  const lines = [];
  const full = []; // the whole new value where the line above shortens it, for the change log (the undo has the whole old one)
  const warn = [];
  const undo = { id };
  const noUndo = [];
  const fields = ["assignee", "status", "due", "title", "description", "labels", "links"].filter((k) => ask[k] !== undefined);
  if (!fields.length) return { id, error: "nothing to change (give assignee, status, due, title, description, labels or links)" };

  if (ask.assignee !== undefined) {
    const p = pickPerson(members, ask.assignee, row.team);
    if (p.error) return { id, error: p.error };
    if (p.id !== clean(row.assignee_id)) {
      steps.push({ op: "assignee", set: { assignee_id: p.id } });
      lines.push(`Assigned to: ${personName(members, row.assignee_id)} -> ${p.id ? p.name : "Unassigned"}`);
      undo.assignee = clean(row.assignee_id) ? personName(members, row.assignee_id) : "unassigned";
    }
  }
  if (ask.status !== undefined) {
    const s = statusKey(ask.status);
    if (!s) return { id, error: `"${clean(ask.status)}" is not a status. Use one of: ${STATUSES.map((x) => STATUS_LABEL[x]).join(", ")}` };
    if (s !== clean(row.status)) {
      steps.push({ op: "status", set: { status: s }, expected_status: clean(row.status) });
      lines.push(`Status: ${statusLabel(clean(row.status))} -> ${statusLabel(s)}`);
      undo.status = clean(row.status);
      if (ask.due === undefined && day(row.due_date) && day(row.due_date) < new Date().toISOString().slice(0, 10)) warn.push("this item is overdue, so SyncView will also move its due date to the next working day (the undo puts it back)");
      if (s === "tweak") warn.push("Tweaks needed can send the video on to the Edit Bot");
      if (s === "client_approval") warn.push("the client can see and act on it at Client approval");
      if (["approved", "scheduled", "posted"].includes(s)) warn.push(`${statusLabel(s)} is a finished state`);
    }
  }
  if (ask.due !== undefined) {
    const raw = clean(ask.due);
    const d = NONE.has(raw.toLowerCase()) ? "" : day(raw);
    if (raw && !NONE.has(raw.toLowerCase()) && !d) return { id, error: `"${raw}" is not a date (use 2026-12-24, or "clear")` };
    // A status change can move an overdue date by itself, so a date asked for next to a status change is always written after it.
    if (d !== day(row.due_date) || (d && steps.some((s) => s.op === "status"))) {
      steps.push({ op: "due", set: { due_date: d } });
      if (d !== day(row.due_date)) lines.push(`Due: ${day(row.due_date) || "none"} -> ${d || "none"}`);
      undo.due = day(row.due_date) || "clear";
    }
  }
  if (ask.title !== undefined) {
    // production-write takes the NAME part and builds the title (Video 3 + "final" = "Video 3 \u2014 final"), by the shared
    // rule: we preview the title it will make, and the undo sends the old name back (empty for a bare "Video 3").
    const r = renameTitle(row.title, ask.title);
    if (!r.ok) return { id, error: `that name cannot be used (${r.reason})` };
    if (r.changed) {
      steps.push({ op: "title", set: { name: String(ask.title) } });
      lines.push(`Title: "${cut(row.title, 80)}" -> "${cut(r.title, 80)}"`);
      if (clean(r.title).length > 80) full.push(`whole new title: "${r.title}"`);
      undo.title = nameOfTitle(row.title);
    }
  }
  if (ask.description !== undefined) {
    const t = String(ask.description == null ? "" : ask.description);
    if (t.length > MAX_BRIEF) return { id, error: `the brief is longer than ${MAX_BRIEF} characters` };
    if (t.trim() !== clean(row.brief)) {
      steps.push({ op: "description", set: { description: t } });
      lines.push(`Brief: "${cut(row.brief, 100)}" -> "${cut(t, 100)}"`);
      if (clean(t).length > 100) full.push(`whole new brief: "${t}"`);
      undo.description = String(row.brief == null ? "" : row.brief);
    }
  }
  if (ask.labels !== undefined) {
    const L = ask.labels && typeof ask.labels === "object" && !Array.isArray(ask.labels) ? ask.labels : null;
    if (!L || !(Array.isArray(L.add) || Array.isArray(L.remove) || Array.isArray(L.set))) return { id, error: "labels must be { add: [names], remove: [names] } or { set: [names] }" };
    const r = await deps.labels(clean(row.client_slug), id);
    const j = (r && r.json) || {};
    if (!r || r.status < 200 || r.status >= 300 || j.ok !== true || !Array.isArray(j.catalog)) return { id, error: `could not read the label list (${why(j)})` };
    const nameOf = (e) => clean(e.name || e.label || e.title);
    const byName = new Map(j.catalog.map((e) => [nameOf(e).toLowerCase(), e]));
    const cur = new Set((j.selected_label_ids || []).map(clean));
    const find = (n) => byName.get(clean(n).toLowerCase());
    for (const n of [...(L.add || []), ...(L.remove || []), ...(L.set || [])]) if (!find(n)) return { id, error: `no label called "${clean(n)}". Labels: ${j.catalog.map(nameOf).filter(Boolean).join(", ")}` };
    let next = L.set ? new Set(L.set.map((n) => clean(find(n).id))) : new Set(cur);
    for (const n of L.add || []) next.add(clean(find(n).id));
    for (const n of L.remove || []) next.delete(clean(find(n).id));
    const same = next.size === cur.size && [...next].every((x) => cur.has(x));
    if (!same) {
      const nm = (set) => [...set].map((x) => nameOf(j.catalog.find((e) => clean(e.id) === x) || {}) || x).sort().join(", ") || "none";
      steps.push({ op: "labels", set: { label_ids: [...next], ...(j.catalog_version ? { catalog_version: j.catalog_version } : {}) } });
      lines.push(`Labels: ${nm(cur)} -> ${nm(next)}`);
      undo.labels = { set: [...cur].map((x) => nameOf(j.catalog.find((e) => clean(e.id) === x) || {}) || x) };
    }
  }
  if (ask.links !== undefined) {
    const L = ask.links && typeof ask.links === "object" && !Array.isArray(ask.links) ? ask.links : null;
    if (!L) return { id, error: "links must be { final_file, raw_footage, delivery_folder } with a web address (or \"clear\") for each you change" };
    let batch = null;
    undo.links = {};
    for (const key of Object.keys(L)) {
      const slot = LINK_SLOTS[key];
      if (!slot) return { id, error: `links has no "${key}". Use final_file, raw_footage or delivery_folder` };
      const raw = clean(L[key]);
      const url = NONE.has(raw.toLowerCase()) ? "" : raw;
      if (url && !/^https:\/\/\S+$/i.test(url)) return { id, error: `${slot.label}: give a full https:// address, or "clear"` };
      if (slot.op === "attachment") {
        if (!url && clean(row.file_url)) return { id, error: "SyncView cannot empty the finished file link, only swap it for another one. Leave final_file out, or give the right link" };
        if (url !== clean(row.file_url)) {
          steps.push({ op: "attachment", set: { file_url: url } });
          lines.push(`${slot.label}: ${cutLink(row.file_url) || "none"} -> ${cutLink(url)}`);
          if (cutLink(url) !== url) full.push(`whole new ${slot.label}: ${url}`);
          if (clean(row.file_url)) undo.links[key] = clean(row.file_url);
          else { noUndo.push("the finished file link"); warn.push("there is no finished file yet, and SyncView can swap that link later but not empty it, so this part cannot be undone"); }
        }
      } else {
        batch = batch || (clean(row.batch_id) ? await deps.batch(clean(row.batch_id)) : null);
        if (!batch) return { id, error: `${slot.label}: this work item has no post folder row to hold it` };
        const old = clean(batch[slot.col]);
        if (url !== old) {
          steps.push({ op: "batch_asset", entity: "batch", target: clean(batch.id), batchUpdated: clean(batch.updated_at), set: { slot: slot.slot, url } });
          lines.push(`${slot.label}: ${cutLink(old) || "none"} -> ${cutLink(url) || "none"} (shared by every part of the post)`);
          if (cutLink(url) !== url) full.push(`whole new ${slot.label}: ${url}`);
          undo.links[key] = old || "clear";
        }
      }
    }
    if (!Object.keys(undo.links).length) delete undo.links;
  }
  if (!steps.length) return { id, row, steps, lines: ["No change: it already reads that way"], warn, undo: null, unchanged: true };
  // The finished file goes first: a link SyncView cannot open then stops the item before anything else is saved, and a
  // thumbnail can be handed in and moved to an approval status in one call (that move needs the file to be there).
  steps.sort((x, y) => (y.op === "attachment") - (x.op === "attachment"));
  return { id, row, steps, lines, full, warn, undo, noUndo };
}

function checkParts(plans) {
  return plans.map((p) => [p.id, p.row && p.row.updated_at, p.row && p.row.status, p.row && p.row.assignee_id, p.row && p.row.due_date, p.row && p.row.title, p.row && String(p.row.brief || "").length, p.row && p.row.file_url, p.steps.map((s) => [s.op, s.set, s.batchUpdated])]);
}

export async function cardEdit(deps, args) {
  const a = args && typeof args === "object" ? args : {};
  if (!(await deps.allowed())) return { saved: false, error: NOT_ALLOWED + " Nothing was saved." };
  const notYou = await personProblem(deps);
  if (notYou) return { saved: false, error: notYou };
  const query = clean(a.client);
  if (!query) return { saved: false, error: "Give the client's name. Nothing was saved." };
  const asks = Array.isArray(a.changes) ? a.changes : [];
  if (!asks.length) return { saved: false, error: "Give changes: a list of { id, assignee, status, due, title, description, labels, links } (id from work_items; give only what you change). Nothing was saved." };
  if (asks.length > MAX_ITEMS) return { saved: false, error: `At most ${MAX_ITEMS} items per call (you gave ${asks.length}). Nothing was saved.` };
  const found = await deps.findClient(query);
  if (!found.plan) return { saved: false, error: `Which client? ${found.choices && found.choices.length ? "Options: " + found.choices.join(", ") : "No match."} Nothing was saved.` };
  const slug = found.plan.client_slug;
  const members = await deps.members();
  const plans = [];
  const seen = new Set();
  const problems = [];
  for (const ask of asks) {
    const id = clean(ask && ask.id);
    if (id && seen.has(id)) return { saved: false, error: `Item ${id} is listed twice. Nothing was saved.` };
    seen.add(id);
    const p = await planItem(deps, ask || {}, members);
    if (p.row && clean(p.row.client_slug) !== slug) { problems.push({ id, error: "that work item belongs to a different client" }); continue; }
    if (p.error) problems.push({ id: p.id || id, error: p.error }); else plans.push(p);
  }
  if (problems.length) return { saved: false, error: "Nothing was saved: " + problems.length + " of " + asks.length + " could not be planned. Fix these and ask again.", problems };
  const real = plans.filter((p) => !p.unchanged);
  const check = checkCode(checkParts(real));
  const preview = plans.map((p) => ({ id: p.id, title: cut(p.row.title, 80), changes: p.lines, ...(p.warn.length ? { warning: p.warn.join("; ") } : {}) }));
  if (a.confirm !== true) {
    if (!real.length) return { saved: false, preview, note: "Nothing would change." };
    return { saved: false, preview, check, next: `Nothing is saved yet. To save these ${real.length} item(s), repeat the same call with confirm true and check "${check}".` };
  }
  if (!real.length) return { saved: false, note: "Nothing to change: every item already reads that way." };
  if (clean(a.check) !== check) return { saved: false, error: "The check code does not match: an item changed since the preview, or the call is different. Nothing was saved. Preview again.", preview, check };

  const lines = real.map((p) => `${cut(p.row.title, 80)}: ${[...p.lines, ...p.full].join("; ")}`);
  const change = await openChange(deps, { action: "card_edit", client: slug, lines, undo: { client: found.plan.client_name || slug, changes: real.map((p) => p.undo).filter(Boolean) } });
  if (change.error) return { saved: false, error: change.error };
  const results = [];
  let okItems = 0;
  const undoList = [];
  const batchClock = new Map(); // the latest version of each post folder row, so two folder writes do not conflict with each other
  for (const p of real) {
    const out = { id: p.id, title: cut(p.row.title, 80), steps: [], saved: true };
    let updated = clean(p.row.updated_at);
    const done = new Set(); // saved, or maybe saved: what the undo must cover
    for (const s of p.steps) {
      const body = s.op === "batch_asset"
        ? { operation: "batch_asset", surface: "production", entity: "batch", id: s.target, client_slug: slug, request_id: `mcp-edit-${deps.id()}-${s.op}`, source_edited_at: new Date().toISOString(), expected_updated_at: batchClock.get(s.target) || s.batchUpdated, ...s.set }
        : { operation: s.op, surface: "production", entity: "deliverable", id: p.id, client_slug: slug, request_id: `mcp-edit-${deps.id()}-${s.op}`, source_edited_at: new Date().toISOString(), expected_updated_at: updated, ...(s.expected_status ? { expected_status: s.expected_status } : {}), ...s.set };
      let r;
      try { r = await deps.post(body); } catch (e) { r = { status: 0, json: { error: clean(e && e.message) || "no answer" } }; }
      const j = (r && r.json) || {};
      const ok = r && r.status >= 200 && r.status < 300 && j.ok === true && j.native_committed === true;
      if (ok || maybeLanded(r)) done.add(s.op === "batch_asset" ? s.set.slot : s.op === "attachment" ? "final_file" : s.op);
      out.steps.push({ change: s.op === "batch_asset" ? s.set.slot : s.op, ok, ...(ok ? {} : { error: why(j) }) });
      if (!ok) { out.saved = false; out.stopped = "The later changes for this item were not tried."; break; }
      if (s.op === "batch_asset") {
        let t = clean(j.batch && j.batch.updated_at);
        if (!t) { const b = await deps.batch(s.target); t = clean(b && b.updated_at); }
        if (t) batchClock.set(s.target, t);
        continue;
      }
      if (j.row && clean(j.row.updated_at)) updated = clean(j.row.updated_at);
      else { const again = await deps.item(p.id); if (again) updated = clean(again.updated_at); }
    }
    if (out.saved) okItems++;
    else if (out.steps.some((x) => x.ok)) out.partly = "Some changes for this item did save; see steps.";
    // Undo only what was saved or may have been.
    const undo = { id: p.id };
    for (const k of ["assignee", "status", "due", "title", "description", "labels"]) if (p.undo[k] !== undefined && done.has(k)) undo[k] = p.undo[k];
    const links = Object.fromEntries(Object.entries(p.undo.links || {}).filter(([k]) => done.has(k)));
    if (Object.keys(links).length) undo.links = links;
    // SyncView moves an overdue date when the status changes: say so, and put the old date back on undo.
    if (done.has("status") && !done.has("due")) {
      const now = await deps.item(p.id).catch(() => null);
      const was = day(p.row.due_date);
      if (now && day(now.due_date) !== was) { out.also = `SyncView also moved the due date from ${was || "none"} to ${day(now.due_date) || "none"}, because the old one had passed.`; undo.due = was || "clear"; }
    }
    if (done.has("final_file") && p.noUndo.length) out.cannot_undo = `${p.noUndo.join(", ")}: SyncView can swap it but not empty it.`;
    if (Object.keys(undo).length > 1) undoList.push(undo);
    results.push(out);
  }
  const undo = undoList.length ? { client: found.plan.client_name || slug, changes: undoList } : null;
  const anySaved = results.some((r) => r.steps.some((x) => x.ok));
  await closeChange(deps, change.id, { saved: okItems || (anySaved ? 0.5 : 0), of: real.length, results, undo });
  return {
    saved: okItems === real.length,
    items_saved: okItems,
    items_failed: real.length - okItems,
    results,
    saved_as: `SyncView shows these changes under the review bot's name; the change log records that ${change.person} asked.`,
    ...undoAnswer("card_edit", undo, change.id, okItems !== real.length),
  };
}

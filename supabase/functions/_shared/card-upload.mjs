// A post sent from a Calendar card remembers its card (owner, 2026-12-23: "the card knows it was posted").
// Used by instagram-upload; the page and test/card-upload.js drive the same rules. No network and no database here.
//
// The queue row keeps { card_id, card_client } in its options, for both queues (instagram_uploads.options and
// tiktok_uploads.options_json): no table changed for this. A post sent from a file, or by hand on the phone, has
// neither, and nothing here ever guesses about it.
//
// THE CARD MOVES TO SCHEDULED. After a post is made from a card, its Approved parts become Scheduled, through the two
// server calls a person's own click makes: production-write for a part with a work item (compare-and-set), then
// calendar-upsert for the rest (with the card's fresh change time as the conflict base). A part at any other status
// stays, and so does a card somebody changes meanwhile. Posted is not set here: calendar-auto-posted does that once the
// scheduled day has ended, exactly as for a card scheduled by hand, and not while a post from the card failed or has not gone out yet.

import { isUnconfirmed, stillSending } from "./pfm-once.mjs";
import { COMPONENTS, normStatus, overallStatus } from "../calendar-auto-posted/logic.mjs";

const CARD_ID_RE = /^[A-Za-z0-9_-]{1,120}$/;
const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,79}$/;
const clean = (v) => String(v == null ? "" : v).trim();

/** { card_id, card_client } when both are usable, else {}: a bad pair is dropped, never a refused post. */
export function cardRef(body) {
  const id = clean(body && body.cardId), client = clean(body && body.cardClient);
  return CARD_ID_RE.test(id) && SLUG_RE.test(client) ? { card_id: id, card_client: client } : {};
}
export const cardSlug = (v) => (SLUG_RE.test(clean(v)) ? clean(v) : "");

const GONE = new Set(["failed", "cancelled"]);
const optionsOf = (row) => (row && (row.options || row.options_json)) || {};
const iso = (v) => { const t = Date.parse(clean(v)); return Number.isFinite(t) ? new Date(t).toISOString() : ""; };

/** One queue row as one line per network it was sent to. No account id, no caption. `out`: Instagram accounts that are signed out. */
export function rowNets(row, side, out) {
  const o = optionsOf(row), made = iso(row.created_at);
  const net = (name, p) => ({ name, side, id: clean(row.id), status: clean(p.status), due: iso(row.scheduled_for), tz: clean(row.timezone), posted: iso(p.posted_at), error: clean(p.error).slice(0, 200), made });
  const nets = [net(side === "tiktok" ? "tiktok" : clean(o.network) || "instagram", row)];
  if (iso(o.let_go)) nets[0].let_go = iso(o.let_go);
  if (side !== "tiktok") {
    if (nets[0].name === "instagram" && nets[0].status === "scheduled" && out && out.has(clean(row.account_id))) nets[0].signed_out = true;
    if (o.facebook) nets.push(net("facebook", o.facebook));
    for (const [name, part] of Object.entries(o.networks || {})) if (part) nets.push(net(name, part));
    if (nets[0].let_go) for (const n of nets) n.let_go = nets[0].let_go;
  }
  return nets;
}
/** What the Calendar shows: { card_id: [how the newest try on each network went] }. A cancelled try never counts. */
export function cardPosts(instagramRows, tiktokRows, signedOut) {
  const out = {};
  for (const [side, rows] of [["instagram", instagramRows], ["tiktok", tiktokRows]]) {
    for (const row of rows || []) {
      const id = clean(optionsOf(row).card_id);
      if (!CARD_ID_RE.test(id)) continue;
      const list = Object.hasOwn(out, id) ? out[id] : (out[id] = []);
      for (const net of rowNets(row, side, signedOut)) {
        if (net.status === "cancelled" || net.status === "canceled") continue;
        const at = list.findIndex((n) => n.name === net.name);
        if (at < 0) list.push(net); else if (list[at].made < net.made) list[at] = net;
      }
    }
  }
  for (const id of Object.keys(out)) if (!out[id].length) delete out[id];
  return out;
}
/** How far back a post that did not go out is still somebody's to send, counted from when it was due. */
export const FAILED_DAYS = 14;
/** For Today: the cards whose newest try on some network failed, { client, id, name, date, nets }. `rows`: every try made
 *  from these cards. Only a card that still stands ready (Approved or Scheduled): one marked Posted went out some other
 *  way, and one sent back for changes is with somebody else. */
export function failedCards(instagramRows, tiktokRows, cards, nowMs) {
  const of = (rows, c) => (rows || []).filter((r) => optionsOf(r).card_client === c.client && optionsOf(r).card_id === c.id);
  const out = [];
  for (const c of cards || []) {
    if (!["approved", "scheduled"].includes(clean(c.status).toLowerCase())) continue;
    const nets = (cardPosts(of(instagramRows, c), of(tiktokRows, c))[c.id] || [])
      .filter((n) => n.status === "failed" && dueAt(n) + FAILED_DAYS * 86400000 > nowMs);
    if (nets.length) out.push({ client: c.client, id: c.id, name: clean(c.name), date: clean(c.scheduled_date).slice(0, 10), nets });
  }
  return out;
}
/* The newest change asked on a card: when, by whom, its words. A request counts also once it is fixed, and the part is
   approved again: the post was made before it, and carries the old version all the same. */
const PARTS = ["video", "graphic", "caption", "title"];
export const CHANGED_FIELDS = ["client", "id", "name", "status", "scheduled_date", "tweaks", ...PARTS.map((c) => c + "_tweaks"),
  ...PARTS.map((c) => c + "_status"), "video_status_at", "graphic_status_at", "caption_status_at"];
function askedOf(card) {
  const notes = PARTS.flatMap((c) => {
    let list = card[c + "_tweaks"] || (c === "video" ? card.tweaks : null);
    if (typeof list === "string") { try { list = JSON.parse(list); } catch { list = null; } }
    return (Array.isArray(list) ? list : []).filter((n) => n && n.is_tweak !== false && !n.deleted && !n.hidden && !clean(n.parent_id));
  }).map((n) => ({ n, at: Date.parse(n.created_at) || 0 })).sort((a, b) => b.at - a.at);
  const marked = PARTS.filter((c) => clean(card[c + "_status"]) === "Tweaks Needed").map((c) => Date.parse(card[c + "_status_at"]) || 0);
  const last = notes[0] || { at: 0, n: {} };
  return { at: Math.max(last.at, ...marked), noted: last.at, todo: !!notes.length && !last.n.done && !marked.length, by: last.n.role === "client" ? "client" : "", text: clean(last.n.body).split(/\r?\n/)[0].trim().slice(0, 200) };
}
/** For Today: the cards on which a change was asked after a post was made from them, while that post is still set to go
 *  out, in its old version: { client, id, name, date, nets, by, text, todo }
 *  (todo: no part is at Tweaks Needed yet, since a client's request leaves a Scheduled card as it is). Not the ones somebody let go ("Let it go out"),
 *  until a newer change is asked. The page's own copy of this rule: _cpChanged in src/index/198-card-posts.js.part. */
export function changedCards(instagramRows, tiktokRows, cards, nowMs) {
  const of = (rows, c) => (rows || []).filter((r) => optionsOf(r).card_client === c.client && optionsOf(r).card_id === c.id);
  const out = [];
  for (const c of cards || []) {
    if (["archived", "posted"].includes(clean(c.status).toLowerCase())) continue;
    const asked = askedOf(c), seen = (n) => Math.max(Date.parse(n.made) || 0, Date.parse(n.let_go) || 0);
    const nets = (cardPosts(of(instagramRows, c), of(tiktokRows, c))[c.id] || [])
      .filter((n) => n.status === "scheduled" && Date.parse(n.due) > nowMs && asked.at > seen(n));
    if (!nets.length) continue;
    const said = nets.some((n) => asked.noted > seen(n));   // the words of an older request are not this one's
    out.push({ client: c.client, id: c.id, name: clean(c.name), date: clean(c.scheduled_date).slice(0, 10), nets, by: said ? asked.by : "", text: said ? asked.text : "", todo: asked.todo });
  }
  return out;
}
/** The networks one Instagram-queue row goes to. */
export const networksOf = (row) => rowNets(row, "instagram").map((n) => n.name);
/** The networks in `names` this card already went out on, is on its way to, or may have reached: { name, status, ... }.
 *  Every try counts here, not only the newest: one that went out is out, whatever failed after it. */
export function alreadyOut(instagramRows, tiktokRows, names) {
  const out = [];
  for (const [side, rows] of [["instagram", instagramRows], ["tiktok", tiktokRows]]) {
    for (const row of rows || []) {
      for (const net of rowNets(row, side)) {
        if (GONE.has(net.status) && !isUnconfirmed(row)) continue;
        if (names.includes(net.name) && !out.some((n) => n.name === net.name)) out.push({ ...net, status: GONE.has(net.status) ? "unconfirmed" : net.status });
      }
    }
  }
  return out;
}
export const alreadyOutBody = (nets) => ({ ok: false, code: "card_already_out", error: "This card already has a post on " + nets.map((n) => n.name).join(" and ") + ".", nets });
/** The same question asked again once our own row is written, so that of two presses on one card in the same instant at
 *  most one sends: whichever looks second sees the other. `rowId` is ours. After "post it again" (`again`) an older post is
 *  expected, so only another press that is being sent right now counts. */
export function sentAlongside(tries, names, rowId, again, nowMs) {
  const others = (rows) => (rows || []).filter((r) => r.id !== rowId && (!again || stillSending(r, nowMs)));
  return alreadyOut(others(tries.instagram), others(tries.tiktok), names).length > 0;
}
export const SAME_MOMENT = { ok: false, code: "still_sending", error: "Somebody else pressed Post on this card at the same moment, so nothing was sent from this press. Check the queue, then press again." };
export const SAME_MOMENT_NOTE = "Nothing was sent: this card was pressed twice at the same moment.";
/** Every queue row made from one card, newest first. db: supabase-js, or anything with its query calls. */
export async function cardTries(db, ref) {
  const read = async (table, options) => {
    const { data, error } = await db.from(table).select("*").eq(`${options}->>card_client`, ref.card_client).eq(`${options}->>card_id`, ref.card_id)
      .order("created_at", { ascending: false }).limit(20);
    if (error) throw error;
    return data || [];
  };
  const [instagram, tiktok] = await Promise.all([read("instagram_uploads", "options"), read("tiktok_uploads", "options_json")]);
  return { instagram, tiktok };
}
/* A sample (calendar_posts.sample = '1') is only ever reviewed. Asked here too, right before a post is made: the card can
   become one while the Post page is open. select("*") because the column may not be there yet. */
export const SAMPLE_BODY = { ok: false, code: "card_is_sample", error: "This card is a sample, so it is not posted. Make it a normal post on the calendar first." };
export async function cardIsSample(db, ref) {
  if (!ref || !ref.card_id || !ref.card_client) return false;
  const { data, error } = await db.from("calendar_posts").select("*").eq("client", ref.card_client).eq("id", ref.card_id).limit(1);
  if (error) throw error;
  return !!(data && data[0]) && clean(data[0].sample) === "1";
}
/** Remembers on a queue row which parts of its card it moved. */
export const noteMoved = (db, row, lanes) => noteOn(db, row, { card_moved: lanes });
/** "Done" on Today: somebody has seen that this post did not go out, and it is not told again. */
export const noteSeen = (db, row, nowMs) => noteOn(db, row, { seen: new Date(nowMs).toISOString() });
/** "Let it go out": the card was sent back for changes, and somebody decided that its scheduled posts go out as they are. */
export async function letGo(db, ref, nowMs) {
  const { instagram, tiktok } = await cardTries(db, ref);
  const rows = instagram.concat(tiktok).filter((r) => clean(r.status) === "scheduled" && Date.parse(r.scheduled_for) > nowMs);
  let kept = 0;
  for (const row of rows) if (await noteOn(db, row, { let_go: new Date(nowMs).toISOString() }, "scheduled")) kept++;
  return kept;
}
// `status`: only while the row still has it, so a result saved the moment a post goes out is never written over.
export async function noteOn(db, row, note, status) {
  const [table, key] = row.options_json ? ["tiktok_uploads", "options_json"] : ["instagram_uploads", "options"];
  // Read again right before: a network's result may have been saved on it while the card was moving.
  const now = await db.from(table).select(key).eq("id", row.id).maybeSingle();
  if (now.error) throw now.error;
  if (!now.data) return false;
  const write = db.from(table).update({ [key]: { ...now.data[key], ...note } }).eq("id", row.id);
  const { data, error } = status ? await write.eq("status", status).select("id") : await write;
  if (error) throw error;
  return !status || !!(data && data.length);
}
/** How long an unfinished or failed post holds its card, counted from the moment it was due. After that the old rule
 *  applies, so a forgotten card is not held for good. */
export const HOLD_DAYS = 14;
const dueAt = (n) => Math.max(Date.parse(n.due) || 0, Date.parse(n.made) || 0);
/** Why calendar-auto-posted must not call this card Posted yet: "cancelled", "failed" or "waiting" (the newest try on some network
 *  has not gone out, or nobody knows yet), else "". A card with no post of its own is never held. */
export function cardHold(instagramRows, tiktokRows, nowMs) {
  const open = Object.values(cardPosts(instagramRows, tiktokRows)).flat()
    .filter((n) => n.status !== "posted" && dueAt(n) + HOLD_DAYS * 86400000 > nowMs);
  if (open.length) return open.some((n) => n.status === "failed") ? "failed" : "waiting";
  // Cancelled, and the card could not be put back to Approved: nothing went out, so its day ending says nothing.
  const all = [...(instagramRows || []), ...(tiktokRows || [])], left = (r) => (optionsOf(r).card_moved || []).length > 0;
  const lately = (r) => dueAt({ due: iso(r.scheduled_for), made: iso(r.created_at) }) + HOLD_DAYS * 86400000 > nowMs;
  return all.some((r) => clean(r.status) === "cancelled" && left(r) && lately(r)) && all.every((r) => GONE.has(clean(r.status))) ? "cancelled" : "";
}
/** An Instagram row whose time has come: how it went is worth asking before the card is judged. */
export const isPastDue = (row, nowMs) => dueAt({ due: iso(row && row.scheduled_for), made: iso(row && row.created_at) }) <= nowMs;

const LINKS = { video: ["video_deliverable_id", "linear_issue_id"], graphic: ["graphic_deliverable_id", "graphic_linear_issue_id"] };
export const CARD_FIELDS = ["client", "id", "status", "updated_at", "scheduled_date", "video_status", "graphic_status", "caption_status",
  "video_deliverable_id", "linear_issue_id", "graphic_deliverable_id", "graphic_linear_issue_id"];

/** What a sent post does to its card: { skip } or { pushes, lanes }. `items`: the card's work items by id. */
export function planScheduled(row, card, items) {
  if (!row || GONE.has(clean(row.status))) return { skip: "not_sent" };
  return planMove(card, items, "Approved", COMPONENTS);
}
/* Which of `comps` stand at `from` on the card and on their work item. */
function planMove(card, items, from, comps) {
  if (!card || clean(card.status).toLowerCase() === "archived") return { skip: "no_card" };
  const pushes = [], lanes = [], fromItem = from.toLowerCase();
  for (const comp of comps) {
    if (normStatus(card[comp + "_status"]) !== from) continue;
    const link = LINKS[comp];
    if (link) {
      const id = clean(card[link[0]]), item = items && items[id];
      if (!id) { if (clean(card[link[1]])) continue; }   // linked only the old way: nothing here can move its work item
      else {
        if (!item || clean(item.status).toLowerCase() !== fromItem) continue;
        pushes.push({ component: comp, deliverable_id: id, expected_status: fromItem, expected_updated_at: clean(item.updated_at) });
      }
    }
    lanes.push(comp);
  }
  return lanes.length ? { pushes, lanes } : { skip: "nothing_" + fromItem };
}

/** The Calendar save after the pushes, from a fresh read. A card with no day gets the day it goes out. */
export function scheduledPatch(plan, fresh, day, from = "Approved", to = "Scheduled") {
  const patch = {}, after = { ...fresh };
  for (const comp of plan.lanes) {
    if (normStatus(fresh[comp + "_status"]) !== from) continue;   // moved by the status bridge, or by a person
    patch[comp + "_status"] = after[comp + "_status"] = to;
  }
  const status = overallStatus(after);
  if (clean(fresh.status) !== status) patch.status = status;
  if (!clean(fresh.scheduled_date) && /^\d{4}-\d{2}-\d{2}$/.test(day || "")) patch.scheduled_date = day;
  return patch;
}

/** The calendar day a post goes out, in the time zone it was scheduled in. '' for a post sent right away. */
export function dayOf(row) {
  const t = Date.parse(clean(row && row.scheduled_for));
  if (!Number.isFinite(t)) return "";
  const day = (tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
  try { return day(clean(row.timezone) || "America/New_York"); } catch { return day("America/New_York"); }
}

/** deps: card(client, id), items(ids), held(client, id), push(push), save(client, id, patch, baseAt), note(row, lanes),
 *  tries(client, id). */
export async function moveToScheduled(deps, row) {
  const ref = optionsOf(row), client = clean(ref.card_client), id = clean(ref.card_id);
  if (!client || !id) return { moved: false, why: "no_card" };
  const card = await deps.card(client, id);
  if (!card) return { moved: false, why: "no_card" };
  // An open trial keeps a status per version; the trial has its own way to Scheduled and Posted.
  if (ref.trial_reel_type || await deps.held(client, id)) return { moved: false, why: "trial" };
  const ids = ["video_deliverable_id", "graphic_deliverable_id"].map((k) => clean(card[k])).filter(Boolean);
  const plan = planScheduled(row, card, ids.length ? await deps.items(ids) : {});
  if (plan.skip) return { moved: false, why: plan.skip };
  const out = await carryOut(deps, client, id, plan, (fresh) => scheduledPatch(plan, fresh, dayOf(row)));
  // Kept on the row, so a cancelled post can put back what it moved, and only that.
  if (out.moved && deps.note) await deps.note(row, plan.lanes);
  return out;
}

/** THE POST WAS CANCELLED: nothing is going out, so the parts it had moved to Scheduled go back to Approved. They used to
 *  stay, and calendar-auto-posted then called the card Posted when its day ended. A part a person set to Scheduled by hand
 *  is not touched, and nothing moves while another post from the card is on its way or has gone out. */
export async function moveBack(deps, row) {
  const ref = optionsOf(row), client = clean(ref.card_client), id = clean(ref.card_id);
  if (!client || !id) return { moved: false, why: "no_card" };
  if (clean(row.status) !== "cancelled") return { moved: false, why: "not_cancelled" };
  const tries = await deps.tries(client, id), all = tries.instagram.concat(tries.tiktok);
  if (alreadyOut(tries.instagram, tries.tiktok, ["instagram", "facebook", "youtube", "linkedin", "tiktok"]).length) return { moved: false, why: "another_post" };
  const lanes = COMPONENTS.filter((c) => all.some((r) => (optionsOf(r).card_moved || []).includes(c)));
  if (!lanes.length) return { moved: false, why: "set_by_hand" };
  const card = await deps.card(client, id);
  if (!card) return { moved: false, why: "no_card" };
  if (await deps.held(client, id)) return { moved: false, why: "trial" };
  const ids = ["video_deliverable_id", "graphic_deliverable_id"].map((k) => clean(card[k])).filter(Boolean);
  const plan = planMove(card, ids.length ? await deps.items(ids) : {}, "Scheduled", lanes);
  const out = plan.skip ? { moved: false, why: plan.skip } : await carryOut(deps, client, id, plan, (fresh) => scheduledPatch(plan, fresh, "", "Scheduled", "Approved"));
  // Given back, or moved on by a person: from here on, Scheduled on that part is somebody's own. Only a part that still
  // stands at Scheduled (its work item disagrees, or refused) stays noted, and holds the card (cardHold).
  const after = deps.note ? (plan.skip ? card : await deps.card(client, id)) : null;
  if (after) for (const r of all) {
    const had = optionsOf(r).card_moved || [], still = had.filter((c) => normStatus(after[c + "_status"]) === "Scheduled");
    if (still.length !== had.length) await deps.note(r, still);
  }
  return out;
}

/* The work items first, then one save of the card, made again once if somebody saved it in between. */
async function carryOut(deps, client, id, plan, patchFor) {
  const refused = [];
  for (const push of plan.pushes) {
    const r = await deps.push(push);
    if (!r || r.ok !== true) refused.push(push.component);
  }
  // A refused work item keeps its part of the card where it is, so the two never disagree.
  plan.lanes = plan.lanes.filter((c) => !refused.includes(c));
  for (let round = 0; round < 2; round++) {
    const fresh = await deps.card(client, id);
    if (!fresh || clean(fresh.status).toLowerCase() === "archived") return { moved: false, why: "no_card" };   // archived meanwhile stays archived
    const patch = patchFor(fresh);
    if (!Object.keys(patch).length) return { moved: plan.lanes.length > 0, refused };
    const saved = await deps.save(client, id, patch, clean(fresh.updated_at));
    if (saved && saved.ok) return { moved: plan.lanes.length > 0, refused };
    if (!saved || !saved.conflict) return { moved: false, why: "not_saved", refused };
  }
  return { moved: false, why: "changed_meanwhile", refused };
}

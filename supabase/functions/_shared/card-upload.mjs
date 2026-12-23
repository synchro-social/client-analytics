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

const optionsOf = (row) => (row && (row.options || row.options_json)) || {};
const iso = (v) => { const t = Date.parse(clean(v)); return Number.isFinite(t) ? new Date(t).toISOString() : ""; };

/** One queue row as one line per network it was sent to. No account id, no caption. `out`: Instagram accounts that are signed out. */
function rowNets(row, side, out) {
  const o = optionsOf(row), made = iso(row.created_at);
  const net = (name, p) => ({ name, side, status: clean(p.status), due: iso(row.scheduled_for), tz: clean(row.timezone), posted: iso(p.posted_at), error: clean(p.error).slice(0, 200), made });
  const nets = [net(side === "tiktok" ? "tiktok" : clean(o.network) || "instagram", row)];
  if (side !== "tiktok") {
    if (nets[0].name === "instagram" && nets[0].status === "scheduled" && out && out.has(clean(row.account_id))) nets[0].signed_out = true;
    if (o.facebook) nets.push(net("facebook", o.facebook));
    for (const [name, part] of Object.entries(o.networks || {})) if (part) nets.push(net(name, part));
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
/** How long an unfinished or failed post holds its card, counted from the moment it was due. After that the old rule
 *  applies, so a forgotten card is not held for good. */
export const HOLD_DAYS = 14;
const dueAt = (n) => Math.max(Date.parse(n.due) || 0, Date.parse(n.made) || 0);
/** Why calendar-auto-posted must not call this card Posted yet: "failed" or "waiting" (the newest try on some network
 *  has not gone out, or nobody knows yet), else "". A card with no post of its own is never held. */
export function cardHold(instagramRows, tiktokRows, nowMs) {
  const open = Object.values(cardPosts(instagramRows, tiktokRows)).flat()
    .filter((n) => n.status !== "posted" && dueAt(n) + HOLD_DAYS * 86400000 > nowMs);
  return open.some((n) => n.status === "failed") ? "failed" : open.length ? "waiting" : "";
}
/** An Instagram row whose time has come: how it went is worth asking before the card is judged. */
export const isPastDue = (row, nowMs) => dueAt({ due: iso(row && row.scheduled_for), made: iso(row && row.created_at) }) <= nowMs;

const GONE = new Set(["failed", "cancelled"]);
const LINKS = { video: ["video_deliverable_id", "linear_issue_id"], graphic: ["graphic_deliverable_id", "graphic_linear_issue_id"] };
export const CARD_FIELDS = ["client", "id", "status", "updated_at", "scheduled_date", "video_status", "graphic_status", "caption_status",
  "video_deliverable_id", "linear_issue_id", "graphic_deliverable_id", "graphic_linear_issue_id"];

/** What a sent post does to its card: { skip } or { pushes, lanes }. `items`: the card's work items by id. */
export function planScheduled(row, card, items) {
  if (!row || GONE.has(clean(row.status))) return { skip: "not_sent" };
  if (!card || clean(card.status).toLowerCase() === "archived") return { skip: "no_card" };
  const pushes = [], lanes = [];
  for (const comp of COMPONENTS) {
    if (normStatus(card[comp + "_status"]) !== "Approved") continue;
    const link = LINKS[comp];
    if (link) {
      const id = clean(card[link[0]]), item = items && items[id];
      if (!id) { if (clean(card[link[1]])) continue; }   // linked only the old way: nothing here can move its work item
      else {
        if (!item || clean(item.status).toLowerCase() !== "approved") continue;
        pushes.push({ component: comp, deliverable_id: id, expected_status: "approved", expected_updated_at: clean(item.updated_at) });
      }
    }
    lanes.push(comp);
  }
  return lanes.length ? { pushes, lanes } : { skip: "nothing_approved" };
}

/** The Calendar save after the pushes, from a fresh read. A card with no day gets the day it goes out. */
export function scheduledPatch(plan, fresh, day) {
  const patch = {}, after = { ...fresh };
  for (const comp of plan.lanes) {
    if (normStatus(fresh[comp + "_status"]) !== "Approved") continue;   // moved by the status bridge, or by a person
    patch[comp + "_status"] = after[comp + "_status"] = "Scheduled";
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

/** deps: card(client, id), items(ids), held(client, id), push(push), save(client, id, patch, baseAt). */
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
    const patch = scheduledPatch(plan, fresh, dayOf(row));
    if (!Object.keys(patch).length) return { moved: plan.lanes.length > 0, refused };
    const saved = await deps.save(client, id, patch, clean(fresh.updated_at));
    if (saved && saved.ok) return { moved: plan.lanes.length > 0, refused };
    if (!saved || !saved.conflict) return { moved: false, why: "not_saved", refused };
  }
  return { moved: false, why: "changed_meanwhile", refused };
}

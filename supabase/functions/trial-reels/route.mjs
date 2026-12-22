// trial-reels, the placement reconcile (plan docs/plans/2026-11-trial-version-card/plan.md, 2.2 "The placement value and
// the person's move", items 1 to 7; step 4). Pure functions with no Deno parts, so test/trial-route-logic.js runs them
// in Node; index.ts reads and writes and calls these to decide.
//
// The work item's column on a v2 trial card is only a placement, computed by routeStatusFor (v2.mjs) from the version
// rows. It is level-triggered and converges: a transient wrong column is acceptable (every decision that matters reads
// the version rows); a lost person's move is not, and the compare-and-set of production-write prevents that.
//
// route_written (trial_reel_cards, one JSON per card): {rv, video: {judged_id, yield, blocked}, graphic: {...}}.
//   judged_id  the newest deliverable_events receipt id this card has judged (per item, ids follow the moves)
//   yield      the computed value (before any mapping) when a person's move was judged; while the computed value still
//              equals it, nothing is pushed over the person's move
//   blocked    {code, candidate_url_hash} after a push refused artifact_not_resolvable; skipped while the hash is unchanged
// Every write to it is conditional on rv (index.ts), the first on route_written being null.

import { STATUS, live, clean } from "./logic.mjs";
import { COMPONENT_PART, counted, lifecycleOf, ownPartWord, routeStatusFor, TWEAKS } from "./v2.mjs";

/** Production's native status slugs and the Calendar's words (production_native_calendar_status_map). */
export const CAL_TO_SLUG = Object.freeze({ "In Progress": "in_progress", "Tweaks Needed": "tweak", "For SMM Approval": "smm_approval",
  "Alfred Review": "alfred_review", "Kasper Approval": "kasper_approval", "Client Approval": "client_approval", "Approved": "approved", "Scheduled": "scheduled", "Posted": "posted" });
export function slugToCal(slug) {
  const s = clean(slug, 40).toLowerCase();
  if (s === "backlog" || s === "todo") return "In Progress";
  return Object.keys(CAL_TO_SLUG).find((k) => CAL_TO_SLUG[k] === s) || null;
}

/** The components a card can have a work item for, and which deliverable id names it. */
export const COMPONENTS = Object.freeze([["video", "video_deliverable_id"], ["graphic", "graphic_deliverable_id"]]);

/*
 * Ordinary (21.1): a closed trial, or one that can never start (fewer than two counted versions and none on trial), is an
 * ordinary card: nothing reconciles it. Scope (round 17 M2): rules v2 and ((enabled, no winner, not closed, not
 * ordinary) or a pending swap). A card after its winner is reconciled only by the pick's own step (step 5).
 */
export function ordinary(sw, versions) {
  if (sw && sw.trial_closed_at) return true;
  const vs = versions || [];
  if (vs.some((v) => v.status === STATUS.trial)) return false;
  return vs.filter((v) => counted(v) && !lifecycleOf(v)).length < 2;
}
/*
 * A v2 trial card with exactly ONE live version (Dec 2026, Sidney: staff and client must read the same statuses). Its
 * columns are not a placement (inScope is false: "ordinary"), yet the staff page shows the version's own approvals, so
 * an approval or Set all on the only version never reached the card and the client read the old column. The reconcile
 * now carries that one version's words to the card as well.
 */
export function mirrorsOne(sw, versions) {
  if (!sw || sw.rules !== "v2" || sw.enabled !== true || clean(sw.winner_letter, 1) || sw.trial_closed_at) return false;
  const rec = sw.swap_record;
  if (rec && typeof rec === "object" && rec.state === "pending") return false;
  const vs = versions || [];
  if (vs.some((v) => v.status === STATUS.trial)) return false;
  return vs.filter((v) => counted(v) && !lifecycleOf(v)).length === 1;
}
export function inScope(sw, versions) {
  if (!sw || sw.rules !== "v2") return false;
  const rec = sw.swap_record;
  if (rec && typeof rec === "object" && rec.state === "pending") return true;
  return sw.enabled === true && !clean(sw.winner_letter, 1) && !sw.trial_closed_at && !ordinary(sw, versions);
}

/** A receipt is ours when its request id starts with trial-route: (2.2 item 2 (b)), whatever its age or order. */
export const REQUEST_PREFIX = "trial-route:";
export function receiptRequestId(event) {
  const p = event && event.payload && typeof event.payload === "object" ? event.payload : {};
  const out = p.outbound && typeof p.outbound === "object" ? p.outbound : {};
  const key = clean(out.dedup_key || p.dedup_key || p.request_id, 400);
  return key.replace(/^write-ui:status:deliverable:[^:]+:/, "");
}
export const isOurs = (event) => receiptRequestId(event).startsWith(REQUEST_PREFIX);

/* A request id production-write accepts (validRequestId: ^[a-zA-Z0-9][a-zA-Z0-9:_-]{7,199}$), fresh per push: reusing
   one is a replay or idempotency_conflict. */
export function requestIdFor(postId, component, nonce) {
  const pid = clean(postId, 120).replace(/[^A-Za-z0-9_-]/g, "-");
  const n = clean(nonce, 16).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16).padEnd(8, "0");
  return (REQUEST_PREFIX + pid + ":" + component + ":" + n).slice(0, 200);
}

/** The newest receipt id among the given ones (0 when none), the seed of judged_id (2.2 item 6). */
export const newestId = (events) => (events || []).reduce((m, e) => Math.max(m, Number(e && e.id) || 0), 0);

/** One component's stored state, normalised. */
export function compState(rw, component) {
  const c = rw && typeof rw === "object" && rw[component] && typeof rw[component] === "object" ? rw[component] : {};
  return { judged_id: Number(c.judged_id) || 0, yield: c.yield || null, blocked: c.blocked && typeof c.blocked === "object" ? c.blocked : null };
}

/*
 * The seed (2.2 item 6): the first reconcile of a card, a switch-on, and anything that brings it into scope set judged_id
 * to the work item's newest receipt id (so nothing from before is judged) and, when the column differs from the computed
 * value, yield to the computed value: the column stands until a version changes, as a judged move does.
 */
export function seedComp({ events, W, computed }) {
  return { judged_id: newestId(events), yield: computed && W && W !== computed ? computed : null, blocked: null };
}

/*
 * Judge (2.2 item 2 (c)): the receipts newer than judged_id, in id order. Ours are only advanced over. A person's move
 * sets yield to the computed value (before any mapping), or null when the move landed on the computed value (the person
 * agrees with the trial); the exactly-one test uses the batch's first from_status and the yield its newest to_status
 * (round 18 L5). Answers { judged_id, yield, person: {from, to, id} | null, changed }.
 */
export function judge(state, events, computed) {
  const fresh = (events || []).filter((e) => (Number(e.id) || 0) > state.judged_id).sort((a, b) => Number(a.id) - Number(b.id));
  const judged_id = fresh.length ? newestId(fresh) : state.judged_id;
  const people = fresh.filter((e) => !isOurs(e));
  if (!people.length) return { judged_id, yield: state.yield, person: null, changed: judged_id !== state.judged_id };
  const first = people[0], last = people[people.length - 1];
  const to = slugToCal(last.to_status);
  const y = to && computed && to === computed ? null : computed;
  return { judged_id, yield: y, person: { from: slugToCal(first.from_status), to, id: Number(last.id) || 0, first_id: Number(first.id) || 0 },
    changed: judged_id !== state.judged_id || y !== state.yield };
}

/*
 * The exactly-one mapping (2.2, "What a person's move of the whole sub-issue does"): a move of the sub-issue out of
 * Tweaks Needed to In Progress or For SMM Approval (not to Approved or Scheduled, round 9 L5) fixes a version only when
 * exactly one counted version has that part waiting for a fix. Never after Schedule (yield keeps the move instead).
 * Answers that version's letter and part, or null.
 */
export function exactlyOne(person, versions, component, { scheduled } = {}) {
  if (!person || scheduled) return null;
  if (person.from !== TWEAKS || !["In Progress", "For SMM Approval"].includes(person.to)) return null;
  const part = COMPONENT_PART[component];
  if (!part || part === "caption") return null;
  const waiting = (versions || []).filter((v) => counted(v) && live(v) && ![STATUS.winner, STATUS.lost].includes(v.status) && ownPartWord(v, part) === TWEAKS);
  return waiting.length === 1 ? { letter: waiting[0].letter, part } : null;
}

/** The placement value of one component, from the version rows and the switch row (v2.mjs routeStatusFor). */
export function computedFor(versions, sw, component, current) {
  return routeStatusFor(versions, { component, winner_letter: sw && sw.winner_letter, scheduled_at: sw && sw.scheduled_at,
    card_letter: (sw && sw.card_letter) || "A", current });
}

/*
 * The caption follows the video (Sidney, 23 Nov 2026, from the SMM's first day on trial cards). The card's caption is a
 * text field on the card, not a work item, so the placement push above never moved it: a card went Scheduled then Posted
 * on its video and thumbnail while the caption stayed Approved. `video` is the video's placement value (computedFor),
 * `current` the caption's status now. Answers the status to write, or null for no change. It only moves up to
 * Scheduled or Posted, never down from Posted, and takes back a Scheduled it set itself when the card goes unscheduled
 * (Unschedule, Clear winner): a caption a person already marked Posted is left alone.
 */
const CAPTION_RANK = { "Scheduled": 1, "Posted": 2 };
// A part a person marked N/A is not part of this post: nothing here ever moves it.
export const NOT_USED = "N/A";
export function captionFollows(video, current) {
  const v = clean(video, 40), c = clean(current, 40);
  if (c === NOT_USED) return null;
  if (CAPTION_RANK[v]) return (CAPTION_RANK[c] || 0) < CAPTION_RANK[v] ? v : null;
  if (!v) return null;
  return c === "Scheduled" ? v : null;
}

/*
 * The caption's placement on a trial card that is not scheduled, on trial or won (Dec 2026): the card's caption has no work
 * item, so only Scheduled and Posted ever reached it, and a card whose versions were all approved still read In Progress
 * on the client's page. It takes the least-advanced caption word over the counted versions, as the video and thumbnail
 * placements do. `computed` is computedFor(..., "caption"); answers the status to write, or null for no change. Only a
 * word of the approval ladder is written (never Scheduled or Posted: captionFollows owns those) and a caption already
 * Scheduled or Posted is left alone.
 */
export function captionPlacement(computed, current, { takeBack } = {}) {
  const w = clean(computed, 40), c = clean(current, 40);
  if (!w || w === "Scheduled" || w === "Posted" || c === NOT_USED) return null;
  if ((c === "Scheduled" || c === "Posted") && !takeBack) return null;
  return w === c ? null : w;
}

/* A short, stable hash of the gate's candidate URL (the deliverable's file_url, else the card's thumbnail), FNV-1a. */
export function urlHash(url) {
  const s = clean(url, 4096);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

/*
 * Push or not (2.2 item 2 (e)): the column differs from the computed value, the component is not blocked on an unchanged
 * candidate URL, and either nothing is yielded or the computed value moved away from what was yielded. A forced push
 * (Put back, Start trial over a person's move; step 5) clears yield first and ignores it.
 */
export function shouldPush({ W, computed, state, candidateHash, force }) {
  if (!computed || !W || W === computed) return false;
  if (state.blocked && state.blocked.candidate_url_hash === candidateHash) return false;
  if (force) return true;
  return !state.yield || computed !== state.yield;
}

/** The next route_written object, with this component's state replaced and rv bumped. */
export function nextRouteWritten(rw, component, comp) {
  const base = rw && typeof rw === "object" ? rw : {};
  return Object.assign({}, base, { rv: (Number(base.rv) || 0) + 1, [component]: comp });
}

// trial-reels, the placement reconcile (plan docs/plans/2026-11-trial-version-card/plan.md, 2.2 "The placement value and
// the person's move", items 1 to 7; step 4). Pure functions with no Deno parts, so test/trial-route-logic.js runs them
// in Node; index.ts reads and writes and calls these to decide.
//
// The work item's column on a v2 trial card is only a placement, computed by routeStatusFor (v2.mjs) from the version
// rows. It is level-triggered and converges: a transient wrong column is acceptable (every decision that matters reads
// the version rows); a lost person's move is not, and the compare-and-set of production-write prevents that.
//
// route_written (trial_reel_cards, one JSON per card): {rv, video: {judged_id, yield, blocked}, graphic: {...}, caption: {last, yield}}.
//   judged_id  the newest deliverable_events receipt id this card has judged (per item, ids follow the moves)
//   yield      what the versions said when a person's move was judged (after what the move did to them, `carried`); while
//              they still say it, nothing is pushed over the person's move
//   blocked    {code, candidate_url_hash} after a push refused artifact_not_resolvable; skipped while the hash is unchanged
//   last       a part with no work item (the caption, or a card made without one): the word the card's own column had at
//              the last look. Another word there since is somebody's move (judgeWord)
// Every write to it is conditional on rv (index.ts), the first on route_written being null.
//
// WHOSE WORD COUNTS (21 Dec 2026, the map of a trial's life, rules 14 to 17). The versions say where a part stands. A person
// who moves the card's part by hand is never overruled by it: their word stands until a version changes, and where it
// is about a version (`carried`), it reaches that version. Nothing here takes a card out of Posted, or out of a
// Scheduled somebody set by hand (`mayLeave`).

import { STATUS, clean } from "./logic.mjs";
import { ALFRED, botFixes, COMPONENT_PART, counted, inherits, lifecycleOf, ownPartWord, partRecord, routeStatusFor, TWEAKS } from "./v2.mjs";

/** Production's native status slugs and the Calendar's words (production_native_calendar_status_map). */
export const CAL_TO_SLUG = Object.freeze({ "In Progress": "in_progress", "Tweaks Needed": "tweak", "For SMM Approval": "smm_approval",
  "Alfred Review": "alfred_review", "Kasper Approval": "kasper_approval", "Client Approval": "client_approval", "Approved": "approved", "Scheduled": "scheduled", "Posted": "posted" });
export function slugToCal(slug) {
  const s = clean(slug, 40).toLowerCase();
  if (s === "backlog" || s === "todo") return "In Progress";
  return Object.keys(CAL_TO_SLUG).find((k) => CAL_TO_SLUG[k] === s) || null;
}

/** The card's parts, and the column that names its work item. The caption never has one, and some cards have none at all. */
export const COMPONENTS = Object.freeze([["video", "video_deliverable_id"], ["graphic", "graphic_deliverable_id"], ["caption", ""]]);
// A part a person marked N/A is not part of this post: nothing here ever moves it.
export const NOT_USED = "N/A";
/** A word of the card as the versions know it, or null (Rocio Approval and Video Review: a version has no word for that first look). */
const known = (word) => (CAL_TO_SLUG[clean(word, 40)] ? clean(word, 40) : null);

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

/** What is kept for a part with no work item: { last, yield }, or null before the first look at it (judgeWord). */
export function wordState(rw, component) {
  return knows(rw, component) && typeof rw[component].last === "string" ? { last: rw[component].last, yield: rw[component].yield || null } : null;
}

/** The newest receipt id among the given ones (0 when none), the seed of judged_id (2.2 item 6). */
export const newestId = (events) => (events || []).reduce((m, e) => Math.max(m, Number(e && e.id) || 0), 0);

/** Has this card been looked at before for this component? One whose work item came later has not. */
export const knows = (rw, component) => !!(rw && typeof rw === "object" && rw[component] && typeof rw[component] === "object");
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

/** The client's own press on their link: production-write writes their role on the receipt. */
const byClient = (event) => clean(event && event.payload && event.payload.role, 20).toLowerCase() === "client";

/*
 * Archiving a card parks its tasks in Backlog, and restoring it brings them back: about the card, never about its versions
 * (24 Dec 2026). The database does both (migration 20261224040000), on lines that are no status_change. A page from before
 * that did it as status moves from the Calendar, whose own menu has no Backlog. Answers the moves without those.
 */
const slugOf = (word) => clean(word, 40).toLowerCase();
export function withoutParking(events) {
  let parkedFrom = null;
  return (events || []).filter((e) => {
    const calendar = clean(e && e.payload && e.payload.surface, 20).toLowerCase() === "calendar" && !isOurs(e), from = slugOf(e && e.from_status), to = slugOf(e && e.to_status);
    if (calendar && to === "backlog") { if (from !== "backlog") parkedFrom = from; return false; }
    const back = calendar && from === "backlog" && parkedFrom && to === parkedFrom;
    parkedFrom = null;
    return !back;
  });
}

/*
 * Judge (2.2 item 2 (c)): the receipts newer than judged_id, in id order. Ours are only advanced over. A person's move
 * sets yield to the computed value, or null when the move landed on the computed value (the person agrees with the
 * trial). `person` spans the batch: its first from_status, its newest to_status, who moved it last, and the client's own
 * answer in it, which may have moves of the team after it. Answers { judged_id, yield, person | null, changed }.
 */
export function judge(state, events, computed) {
  const fresh = (events || []).filter((e) => (Number(e.id) || 0) > state.judged_id).sort((a, b) => Number(a.id) - Number(b.id));
  const judged_id = fresh.length ? newestId(fresh) : state.judged_id;
  const people = withoutParking(fresh).filter((e) => !isOurs(e));
  if (!people.length) return { judged_id, yield: state.yield, person: null, changed: judged_id !== state.judged_id };
  const last = people[people.length - 1], answer = people.filter(byClient).pop();
  const to = slugToCal(last.to_status);
  const y = to && computed && to === computed ? null : computed;
  return { judged_id, yield: y, person: { from: slugToCal(people[0].from_status), to, id: Number(last.id) || 0, actor: clean(last.actor, 80) || null,
    client: answer ? slugToCal(answer.to_status) : null }, changed: judged_id !== state.judged_id || y !== state.yield };
}

/*
 * The same for a part with no work item, from the word in the card's own column (W). `mem` is what route_written keeps for it
 * ({ last, yield }), `line` the newest history line about that part. The same word as at the last look: nothing happened.
 * This function's own write says so in its line. Anything else is a person's move. The very first look at a part has
 * nothing to compare with, so what changed last counts: the column (columnAt), or a version (versionsAt).
 * Answers { person | null, mem }, mem being what to keep.
 */
export const FOLLOWS = "trial_caption_follows";
export function judgeWord(mem, W, computed, { line, columnAt, versionsAt } = {}) {
  const before = mem && typeof mem === "object" ? mem : null, last = clean(W, 40);
  if (before && clean(before.last, 40) === last) return { person: null, mem: { last, yield: before.yield || null } };
  const said = line && clean(line.to_status, 40) === last ? line : null;
  if ((said && said.action === FOLLOWS) || (!before && !(columnAt > versionsAt))) return { person: null, mem: { last, yield: null } };
  const to = known(last), from = known(before ? before.last : said && said.from_status);
  return { person: { from, to, actor: (said && clean(said.actor, 80)) || null, client: said && said.role === "client" ? to : null },
    mem: { last, yield: computed && computed !== to ? computed : null } };
}
/* A card's save answers before its history line is written. Until that line is there nobody can say who moved the part, so
   the look waits for it, never longer than this. */
const LINE_LATE_MS = 15000, CLOCKS_MS = 5000;
export function lineComing(line, W, columnAt, nowMs) {
  const there = !!line && clean(line.to_status, 40) === clean(W, 40) && Date.parse(line.ts || "") >= columnAt - CLOCKS_MS;
  return !there && nowMs - columnAt < LINE_LATE_MS;
}

/*
 * WHAT A PERSON'S MOVE DOES TO THE VERSIONS (map rules 14 to 16). Answers the versions it reaches, [{ letter, part, how, word, by }], `how`
 * being "cut" (its new cut or its first one is ready), "client_ok" or "word" (it takes that word); [] when the move only
 * stands. A version is reached through its own part, never through one it borrows.
 *   - The client answered the ordinary way (a page from before, or a step that saves the card's column): the card's own
 *     version takes that answer while that part waits on them. On a card with one version, a later word of the team wins.
 *   - One version left: the card is that version, so the word goes to it.
 *   - Several versions: only "For SMM Approval" says something about them. It hands over every version still being made
 *     that has its file, and the one being fixed; with two being fixed nobody can tell which one is meant, so none is
 *     touched. A version the trial bot is fixing is the bot's to hand over.
 * Scheduled, on trial or won (`placed`): the team's moves of the card say nothing about the versions any more.
 */
const VERSION_WORDS = ["In Progress", "For SMM Approval", ALFRED, "Kasper Approval", "Client Approval", TWEAKS, "Approved"];
const WITH_MAKERS = [null, "In Progress", TWEAKS]; // null: Rocio's look or the Video Review board's, before the SMM's
export function carried(move, versions, component, { one, placed, cardLetter, alfred, current } = {}) {
  const part = COMPONENT_PART[component];
  if (!move || !part) return [];
  const open = (versions || []).filter((v) => counted(v) && !lifecycleOf(v) && !inherits(v, part, cardLetter));
  const word = (v) => ownPartWord(v, part, current && current[v.letter] ? current[v.letter][part] : undefined);
  const reach = (v, how, to, by = "smm") => [{ letter: v.letter, part, how, word: to, by }];
  const mine = open.find((v) => v.letter === cardLetter);
  const overruled = one && move.to !== move.client && VERSION_WORDS.includes(move.to);
  if (move.client && !overruled && mine && word(mine) === "Client Approval") {
    if (move.client === "Approved") return reach(mine, "client_ok", "Approved", "client");
    if (move.client === TWEAKS && !placed) return reach(mine, "word", TWEAKS, "client");
  }
  if (placed) return [];
  if (one) {
    const v = open[0];
    if (!v || !VERSION_WORDS.includes(move.to) || (move.to === ALFRED && !alfred) || word(v) === move.to) return [];
    const ready = move.to === "For SMM Approval" && part !== "caption" && (word(v) === TWEAKS || partRecord(v, part).held);
    return reach(v, ready ? "cut" : "word", move.to);
  }
  if (part === "caption" || move.to !== "For SMM Approval") return [];
  const hasFile = (v) => (part === "video" ? !!clean(v.frame_url, 2048) : v.letter === cardLetter || !!clean(v.thumbnail_url, 2048));
  const first = open.filter((v) => partRecord(v, part).held && word(v) === "In Progress" && hasFile(v));
  const fixes = WITH_MAKERS.includes(move.from) ? open.filter((v) => word(v) === TWEAKS && !botFixes(v, part)) : [];
  return [...first, ...(fixes.length === 1 ? fixes : [])].flatMap((v) => reach(v, "cut", "For SMM Approval"));
}

/*
 * May the card's part leave the word it has? Posted is out in the world: only Clear winner takes a card back from it, on all its
 * parts. A Scheduled somebody set by hand stands; one this function set itself (`ours`) goes when the trial is
 * unscheduled, and Clear and Unschedule take any back. `own` names the step that asks (reconcileCard).
 */
const TAKES_BACK = ["clear", "unschedule"];
export function mayLeave(W, to, { own, ours } = {}) {
  if (W === "Posted") return own === "clear";
  return W !== "Scheduled" || to === "Posted" || TAKES_BACK.includes(own) || !!ours;
}
/** A step that places the card itself asks no yield; Unschedule only takes back what reads Scheduled. */
export const forced = (own, W) => !!own && (own !== "unschedule" || W === "Scheduled");

/*
 * The card's one status, as the page reads it off its three parts (computeOverallStatus): the least advanced; a part marked
 * N/A does not count, a blank one is In Progress. Null when a part has a word this does not know: then it is left alone.
 */
const OVERALL = [TWEAKS, "In Progress", "Rocio Approval", "Video Review", "For SMM Approval", ALFRED, "Kasper Approval", "Client Approval", "Approved", "Scheduled", "Posted"];
export function overallStatus(card) {
  const words = COMPONENTS.map(([c]) => clean(card && card[c + "_status"], 40) || "In Progress").filter((w) => w !== NOT_USED);
  if (!words.length) return NOT_USED;
  return words.every((w) => OVERALL.includes(w)) ? OVERALL[Math.min(...words.map((w) => OVERALL.indexOf(w)))] : null;
}

/** The placement value of one component, from the version rows and the switch row (v2.mjs routeStatusFor). */
export function computedFor(versions, sw, component, current) {
  return routeStatusFor(versions, { component, winner_letter: sw && sw.winner_letter, scheduled_at: sw && sw.scheduled_at,
    card_letter: (sw && sw.card_letter) || "A", current });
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
 * (a step that places the card itself, `forced`) ignores what was yielded.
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

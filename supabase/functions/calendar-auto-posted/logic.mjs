// calendar-auto-posted: the decision and the run, with no network and no
// database of its own, so test/calendar-auto-posted.js can drive it under Node.
//
// THE RULE (owner, 2026-10-10, OPEN_REPAIRS 402). A Calendar post whose overall
// status is exactly "Scheduled" turns "Posted" by itself once its scheduled day
// has ended in US Eastern time. Nothing else is ever touched: any other status,
// a card whose parts disagree with its overall, a card or work item a person
// changed in the last hour, a work item whose status does not match its card.
//
// THE PATH. The same two server calls a person's click makes when they pick
// Posted in the Calendar:
//   1. For the video and thumbnail parts that have a Production work item, the
//      gateway (`production-write`, operation "status", surface "calendar"),
//      with a compare-and-set on the work item's status and change time. The
//      database's status bridge then moves the card's part and its overall in
//      the same step and writes its own history row, exactly as for a click.
//   2. For everything else on the card (the caption always, a part with no
//      work item), the Calendar save (`calendar-upsert`), with the card's
//      fresh change time as the conflict base, so a person's edit in between
//      wins and this run leaves the card alone.
// Nothing here writes a status into a table directly.
//
// The calendar history rows this run causes carry source "auto-posted". The
// Production side's own history keeps the gateway's usual source and names the
// configured roster member, because the gateway accepts only a roster member.

export const SOURCE = "auto-posted";
export const ACTOR_LABEL = "SyncView auto-post";
export const EASTERN = "America/New_York";
export const QUIET_MS = 60 * 60 * 1000;
export const DEFAULT_LIMIT = 20;
// Rows read per run, more than a run moves: a card whose post failed or has not gone out keeps its place at the front of
// the oldest-first list for up to 14 days, and must not push the others off the page.
export const PAGE = 50;
export const TIME_BUDGET_MS = 100 * 1000;

// The overall status, exactly as the page computes it (`_calNormStatus` and
// `computeOverallStatus` in src/index/120-calendar-flags-write-repair.js.part).
// The test executes the page's own functions against these two.
const CAL_STATUSES = ["N/A", "In Progress", "Rocio Approval", "Video Review", "For SMM Approval", "Alfred Review", "Kasper Approval", "Client Approval", "Tweaks Needed", "Approved", "Scheduled", "Posted"];
const CAL_PRIORITY = { "Tweaks Needed": 0, "In Progress": 1, "Rocio Approval": 2, "Video Review": 2, "For SMM Approval": 3, "Alfred Review": 4, "Kasper Approval": 5, "Client Approval": 6, "Approved": 7, "Scheduled": 8, "Posted": 9 };
const RANKED = new Set(Object.keys(CAL_PRIORITY));
export const COMPONENTS = ["video", "graphic", "caption"];

export function normStatus(s) {
  const v = String(s || "").trim();
  if (!v || /^draft$/i.test(v)) return "In Progress";
  if (/^(for )?kasper approval$/i.test(v)) return "Kasper Approval";
  if (/^smm approval$/i.test(v)) return "For SMM Approval";
  const m = CAL_STATUSES.find(x => x.toLowerCase() === v.toLowerCase());
  return m || v;
}

export function overallStatus(p) {
  if (!p) return "In Progress";
  const subs = COMPONENTS.map(c => normStatus(p[c + "_status"] || "In Progress"));
  if (subs.every(s => !RANKED.has(s))) return subs[0] || "In Progress";
  return subs.reduce((acc, s) => (RANKED.has(s) && RANKED.has(acc) && CAL_PRIORITY[s] < CAL_PRIORITY[acc]) ? s : acc, "Posted");
}

function clean(v) {
  return v == null ? "" : String(v).trim();
}

// The calendar date (YYYY-MM-DD) it is right now in US Eastern time.
export function easternToday(now) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: EASTERN, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(now);
  const get = (t) => (parts.find(x => x.type === t) || {}).value || "";
  return get("year") + "-" + get("month") + "-" + get("day");
}

// The scheduled day has ENDED in Eastern time: today (Eastern) is a later date.
export function dayHasEnded(scheduledDate, now) {
  const d = clean(scheduledDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  return d < easternToday(now);
}

// Unparseable means "cannot prove it is quiet", so it is not quiet.
export function quietSince(stamp, now) {
  const ms = Date.parse(clean(stamp));
  if (!Number.isFinite(ms)) return false;
  return now.getTime() - ms >= QUIET_MS;
}

// The gateway accepts request ids of letters, digits and : _ - only
// (production-write policy validRequestId); a timestamp carries . and +.
export function requestIdFor(postId, component, itemUpdatedAt) {
  const raw = SOURCE + ":" + clean(postId) + ":" + clean(component) + ":" + clean(itemUpdatedAt);
  return raw.replace(/[^a-zA-Z0-9:_-]/g, "-").slice(0, 200);
}

// The card fields a person could change that this run relies on: its version,
// its overall and parts, its day and what it is linked to.
const BINDING = ["scheduled_date", "video_deliverable_id", "graphic_deliverable_id", "linear_issue_id", "graphic_linear_issue_id"];
export const CARD_FIELDS = ["client", "id", "status", "updated_at", "video_status", "graphic_status", "caption_status", ...BINDING];

function sameBinding(a, b) {
  return BINDING.every(k => clean(a[k]) === clean(b[k]));
}

// Before any work item moves: the card must still be exactly what the due list saw.
export function unchangedSinceDue(row, fresh) {
  if (!fresh) return false;
  if (!sameBinding(row, fresh)) return false;
  return ["status", "updated_at", "video_status", "graphic_status", "caption_status"].every(k => clean(row[k]) === clean(fresh[k]));
}

// The gateway's own roster-name match (production-write policy normalizeActor);
// test/calendar-auto-posted.js checks the two agree.
export function normalizeActor(value) {
  let text = clean(value).toLowerCase();
  try { text = text.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); } catch (_e) { /* ASCII still matches */ }
  return text.replace(/[^a-z0-9@.]+/g, "");
}

// Ping: the configured actor must be exactly one ACTIVE admin, or the gateway
// refuses every work-item move ("roster_actor_not_unique").
export function actorMatches(actor, members) {
  const want = normalizeActor(actor);
  if (!want) return 0;
  return (members || []).filter(m => m && m.active === true && clean(m.role).toLowerCase() === "admin"
    && normalizeActor(m.name) === want).length;
}

const WORK_ITEM = { video: { id: "video_deliverable_id", link: "linear_issue_id", status: "video_deliverable_status", at: "video_deliverable_updated_at" },
  graphic: { id: "graphic_deliverable_id", link: "graphic_linear_issue_id", status: "graphic_deliverable_status", at: "graphic_deliverable_updated_at" } };

// What one card needs. `row` is one row of calendar_auto_posted_due(): the card
// plus, for video and thumbnail, its work item's id, status and change time.
//   { skip: reason }                     leave the card alone
//   { pushes: [...], lanes: [...] }      pushes go through the gateway; lanes are
//                                        the card parts that end at Posted
export function planCard(row, now) {
  if (!row || !clean(row.id) || !clean(row.client)) return { skip: "bad_row" };
  if (clean(row.status) !== "Scheduled") return { skip: "not_scheduled" };
  if (!dayHasEnded(row.scheduled_date, now)) return { skip: "not_due" };
  if (!quietSince(row.updated_at, now)) return { skip: "changed_recently" };
  if (overallStatus(row) !== "Scheduled") return { skip: "parts_disagree" };
  const pushes = [];
  const lanes = [];
  for (const comp of COMPONENTS) {
    const lane = normStatus(row[comp + "_status"]);
    if (lane !== "Scheduled") continue;   // Posted and N/A stay as they are
    lanes.push(comp);
    const w = WORK_ITEM[comp];
    if (!w) continue;                     // the caption has no work item
    const deliverableId = clean(row[w.id]);
    if (!deliverableId) {
      // A part linked only the old way, with no work item to move, is left for a person.
      if (clean(row[w.link])) return { skip: "linked_without_work_item" };
      continue;
    }
    const itemStatus = clean(row[w.status]).toLowerCase();
    if (!itemStatus) return { skip: "work_item_missing" };
    if (itemStatus !== "scheduled") return { skip: "work_item_disagrees" };
    if (!quietSince(row[w.at], now)) return { skip: "changed_recently" };
    pushes.push({ component: comp, deliverable_id: deliverableId, expected_status: "scheduled", expected_updated_at: clean(row[w.at]) });
  }
  if (!lanes.length) return { skip: "parts_disagree" };
  const binding = {};
  for (const k of BINDING) binding[k] = clean(row[k]);
  return { pushes, lanes, binding };
}

// The Calendar save for a card re-read AFTER the gateway pushes. Returns null
// when the card moved in a way this run did not cause (a person, most likely);
// {} when the bridge already finished everything.
export function calendarPatch(plan, fresh) {
  if (!fresh || clean(fresh.status) === "" || clean(fresh.status).toLowerCase() === "archived") return null;
  if (plan.binding && !sameBinding(plan.binding, fresh)) return null;
  const pushed = new Set(plan.pushes.map(p => p.component));
  const patch = {};
  const after = { ...fresh };
  for (const comp of COMPONENTS) {
    const lane = normStatus(fresh[comp + "_status"]);
    if (!plan.lanes.includes(comp)) continue;
    // A pushed part may already read Posted (the bridge moved it); any other
    // value on a planned part means somebody changed the card meanwhile.
    if (lane === "Posted" && pushed.has(comp)) continue;
    if (lane !== "Scheduled") return null;
    patch[comp + "_status"] = "Posted";
    after[comp + "_status"] = "Posted";
  }
  const status = overallStatus(after);
  if (status !== "Posted") return null;
  if (clean(fresh.status) !== status) patch.status = status;
  return patch;
}

function bump(map, key) {
  map[key] = Number(map[key] || 0) + 1;
}

// One timer tick. deps:
//   due(limit)                      rows of calendar_auto_posted_due
//   readCard(client, id)            the card row now (CARD_FIELDS), read before the
//                                   pushes and again after them
//   pushWorkItem(push, ctx)         gateway call; { ok, error }
//   saveCard(client, id, patch, baseAt)   calendar-upsert; { ok, conflict, error }
//   sourceOf(client, id, sinceIso)  "auto-posted" | "other" | "none": the source on the
//                                   card's calendar history rows written since sinceIso
//   movedBefore(client, id)         true when the card already has an "auto-posted" status
//                                   history row: a person's undo wins, never move it again
//   uploadHold(client, id)          "" | "cancelled" | "failed" | "waiting": how the posts made from this card went
//   claim(client, id, version)      the job's own record, before anything changes: true =
//                                   go ahead, false = moved before (calendar_auto_posted_claim)
//   release(client, id)             hand a claim back after a fresh read showed the attempt
//                                   left the card not Posted (calendar_auto_posted_release)
//   halt(reason)                    stop for good: empties the switch's client list and records
//                                   why (calendar_auto_posted_halt); { ok }
//   now(), sleep(ms)
//   dryRun                          plan only, write nothing
export async function runTick(deps, opts = {}) {
  const started = deps.now();
  const limit = Math.max(1, Math.min(50, Number(opts.limit) || DEFAULT_LIMIT));
  const out = { ok: true, dry_run: !!opts.dryRun, considered: 0, flipped: 0, would_flip: 0, skipped: {}, failed: {}, flipped_ids: [], would_flip_ids: [] };
  let rows;
  try {
    rows = await deps.due(PAGE);
  } catch (_e) {
    return { ok: false, error: "due_read_failed" };
  }
  let sourceChecked = false;
  for (const row of rows || []) {
    if (deps.now().getTime() - started.getTime() > TIME_BUDGET_MS) { out.stopped = "time_budget"; break; }
    if (out.flipped + out.would_flip >= limit) { out.stopped = "limit"; break; }
    out.considered++;
    const plan = planCard(row, deps.now());
    if (plan.skip) { bump(out.skipped, plan.skip); continue; }
    const client = clean(row.client);
    const id = clean(row.id);
    if (opts.dryRun) { out.would_flip++; out.would_flip_ids.push(id); continue; }

    // Re-read the card before anything irreversible: a person may have moved
    // its day, relinked it or changed a part since the due list was read.
    let before;
    try { before = await deps.readCard(client, id); } catch (_e) { before = null; }
    if (!before) { bump(out.failed, "card_read_failed"); continue; }
    if (!unchangedSinceDue(row, before)) { bump(out.skipped, "changed_while_running"); continue; }
    // A post made from this card on the Post page failed, or has not gone out yet: the card is not called Posted until it
    // did, or a person says so (owner, 2026-12-23). An unreadable queue waits for the next run.
    let hold;
    try { hold = await deps.uploadHold(client, id); } catch (_e) { hold = "unread"; }
    if (hold) { bump(hold === "unread" ? out.failed : out.skipped, hold === "unread" ? "upload_read_failed" : "upload_" + hold); continue; }
    let moved;
    try { moved = await deps.movedBefore(client, id); } catch (_e) { moved = null; }
    if (moved !== false) { bump(moved === true ? out.skipped : out.failed, moved === true ? "already_auto_posted" : "history_read_failed"); continue; }

    // The job's own record, written BEFORE anything changes: a card claimed
    // here is never offered again, so a person who sets it back wins, even
    // when the status bridge finishes the card and no Calendar save (and so no
    // "auto-posted" history row) ever happens.
    let claimed;
    try { claimed = await deps.claim(client, id, clean(row.updated_at)); } catch (_e) { claimed = null; }
    if (claimed !== true) { bump(claimed === false ? out.skipped : out.failed, claimed === false ? "already_auto_posted" : "claim_failed"); continue; }
    // Hand the card back only when a fresh read proves this attempt did not
    // leave it Posted; anything uncertain keeps it out for good.
    const releaseIfNotPosted = async () => {
      let after;
      try { after = await deps.readCard(client, id); } catch (_e) { after = null; }
      if (after && clean(after.status) !== "Posted") {
        try { await deps.release(client, id); } catch (_e) { /* stays claimed: safe */ }
      }
    };

    const sinceIso = new Date(deps.now().getTime() - 1000).toISOString();
    let pushFailed = "";
    for (const push of plan.pushes) {
      const r = await deps.pushWorkItem(push, { client, id });
      if (!r || r.ok !== true) { pushFailed = clean(r && r.error) || "push_failed"; break; }
    }
    if (pushFailed) { bump(out.failed, "work_item:" + pushFailed); await releaseIfNotPosted(); continue; }

    let fresh;
    try { fresh = await deps.readCard(client, id); } catch (_e) { fresh = null; }
    if (!fresh) { bump(out.failed, "card_reread_failed"); continue; }
    const patch = calendarPatch(plan, fresh);
    if (patch === null) { bump(out.skipped, "changed_while_running"); continue; }
    if (Object.keys(patch).length) {
      const saved = await deps.saveCard(client, id, patch, clean(fresh.updated_at));
      if (!saved || saved.ok !== true) {
        bump(out.failed, saved && saved.conflict ? "card_conflict" : "card:" + (clean(saved && saved.error) || "save_failed"));
        await releaseIfNotPosted();
        continue;
      }
    }
    out.flipped++;
    out.flipped_ids.push(id);

    // Once per tick: prove the Calendar save recorded this run's source. If the
    // deployed calendar-upsert does not know "auto-posted" yet it records "ui",
    // which would make these flips look like a person's; stop instead.
    if (!sourceChecked && Object.keys(patch).length) {
      sourceChecked = true;
      let seen = "none";
      for (let i = 0; i < 6 && seen === "none"; i++) {
        await deps.sleep(1000);
        try { seen = await deps.sourceOf(client, id, sinceIso); } catch (_e) { seen = "none"; }
      }
      // No receipt is no evidence either. Either way stop FOR GOOD, not just
      // for this run: otherwise every 15-minute run would mislabel one more
      // flip. The database also stops on its own once it sees a mislabelled row
      // (calendar_auto_posted_stopped), so a failed halt write still stops it.
      if (seen === "other" || seen === "none") {
        out.ok = false;
        out.error = seen === "other" ? "calendar_upsert_source_not_deployed" : "calendar_history_unconfirmed";
        let halted;
        try { halted = await deps.halt(out.error); } catch (_e) { halted = null; }
        out.halted = !!(halted && halted.ok === true);
        if (!out.halted) out.halt_failed = true;
        break;
      }
    }
  }
  return out;
}

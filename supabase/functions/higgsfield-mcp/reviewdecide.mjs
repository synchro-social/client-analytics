// studio_action "review_decide": the review bot saves a decision on a video waiting at Alfred Review, by the same
// server writes the SyncView page makes (production-write: a status change, a team-only note), so the bot no longer
// drives the browser. Plain JavaScript with no Deno parts, so a unit test can run it (test/higgsfield-review-decide.js).
//   approve     Alfred Review -> Kasper Approval            (page: _kasperApproveComp, Alfred board)
//   ask_change  a tweak note (text required), then the part to Tweaks Needed   (page: _kasperRequestTweakComp)
//   comment     a team-only note; the card stays where it is (page: _kasperAddCommentComp)
// It answers saved:true only after every write answered OK and the work item is read back at the expected status.
// A failed step says which step failed and what state the card is in.
// stage "kasper" (opt in, off unless deps.allowedKasper() says yes) does the same three things on a part waiting at Kasper
// Approval, which is what Kasper's own buttons do on the page:
//   approve     Kasper Approval -> Client Approval, and the card's Kasper sign-off date is stamped (page: _kasperApproveComp)
//   ask_change  a tweak note, then the part to Tweaks Needed
//   comment     a team-only note
// Both stages write as the review bot (role key SMM, the bot's own roster name): production-write and calendar-card-write
// hold no rule that keeps a stage for one person, and the notes stay tagged [Review bot], never signed as Kasper.
// Targets: deliverable_id (a video or thumbnail work item: production-write), OR card_id + part (video, thumbnail, caption,
// title): a part with a work item goes the same work-item way, a part with none (captions, titles, card-only videos and
// thumbnails) is saved on the Calendar card through calendar-card-write, the page's own card writer, which refuses a card
// someone else changed since it was read. Scrap is Kasper's alone (the page disables it on Alfred's board): not offered.
// deps: allowed() -> true/false (the switch + the member), item(id) -> { id, kind, status, client_slug, card_id } or null,
//       post(body) -> { status, json } for a POST to production-write, id() -> a fresh random id,
//       card(id) -> the calendar card row or null, writeCard(body) -> { status, json } for a POST to calendar-card-write,
//       trials(body) -> { status, json } for a POST to trial-reels (optional; trialreview.mjs: a card on trial is decided per version),
//       allowedKasper() -> true/false (optional): may this key work on parts waiting at Kasper Approval
import { trialDecision } from "./trialreview.mjs";

export const FROM = "alfred_review";
export const MAX_TEXT = 2000;
export const BOT_TAG = "[Review bot] ";
const clean = (v) => String(v == null ? "" : v).trim();
const DECISIONS = ["approve", "ask_change", "comment"];
// The two stages a decision can be made at. alfred is today's behaviour and the default.
export const STAGES = {
  alfred: { from: FROM, label: "Alfred Review", approveTo: "kasper_approval", cardFrom: "Alfred Review", cardApproveTo: "Kasper Approval" },
  kasper: { from: "kasper_approval", label: "Kasper Approval", approveTo: "client_approval", cardFrom: "Kasper Approval", cardApproveTo: "Client Approval" },
};
// The stage the caller asked for, or an error text. Kasper Approval needs the extra switch on top of the review bot switch.
async function stageOf(deps, a) {
  const name = clean(a.stage).toLowerCase() || "alfred";
  const st = STAGES[name];
  if (!st) return { error: `stage must be alfred or kasper. Nothing was saved.` };
  if (name === "kasper" && !(typeof deps.allowedKasper === "function" && (await deps.allowedKasper()))) return { error: "Not allowed: this key is not switched on for decisions at Kasper Approval. Nothing was saved." };
  return { name, st };
}
// A request id carries the moment the decision was first made: t<ms in base 36>-<random>. A retry sends the same id,
// so every part of the payload (request_id, source_edited_at) is byte-identical and production-write replays it
// instead of refusing it as a conflict. An id that does not look like ours is replaced by a fresh one.
export const REQUEST_ID = /^t([0-9a-z]{6,12})-([0-9a-z]{4,12})$/;
export function mintRequestId(now, rand) { return `t${now.toString(36)}-${rand}`; }
// null unless the id is ours and its time is sane: not in the future (production-write refuses a time over 5 minutes
// ahead) and not older than 3 days (a retry that late is a new decision, not a retry).
export const RETRY_WINDOW_MS = 3 * 24 * 3600 * 1000;
export function sourceTimeOf(requestId, nowMs) {
  const m = REQUEST_ID.exec(requestId);
  const ms = m ? parseInt(m[1], 36) : NaN;
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (!Number.isFinite(ms) || ms > now + 60000 || ms < now - RETRY_WINDOW_MS) return null;
  return new Date(ms).toISOString();
}

const fail = (step, state, extra) => ({ saved: false, failed_step: step, card_state: state, ...extra });

async function send(deps, body) {
  try {
    const r = await deps.post(body);
    // Same test as the page's own gateway write: answered OK AND committed.
    const ok = r && r.status >= 200 && r.status < 300 && r.json && r.json.ok === true && r.json.native_committed === true;
    return { ok, status: r && r.status, error: ok ? null : clean(r && r.json && (r.json.error || r.json.message)) || "no answer" };
  } catch (e) { return { ok: false, status: 0, error: clean(e && e.message) || "no answer" }; }
}

export async function reviewDecide(deps, args) {
  const a = args && typeof args === "object" ? args : {};
  if (!(await deps.allowed())) return { saved: false, error: "Not allowed: this key is not switched on for review decisions. Nothing was saved." };
  const sg = await stageOf(deps, a);
  if (sg.error) return { saved: false, error: sg.error };
  const stage = sg.st;
  const nowForTrial = deps.now ? deps.now() : Date.now();
  const trial = await trialDecision(deps, a, { stageName: sg.name, tag: BOT_TAG, maxText: MAX_TEXT, mint: () => mintRequestId(nowForTrial, deps.id()),
    timeOf: (id) => sourceTimeOf(id, nowForTrial), post: (body) => send(deps, body), writeCard: (body) => sendCard(deps, body), parseList });
  if (trial) return trial;
  if (clean(a.card_id)) return await decideOnCard(deps, a, stage);
  const id = clean(a.deliverable_id);
  if (!id) return { saved: false, error: "Give deliverable_id, or card_id with part (both from review_queue). Nothing was saved." };
  const decision = clean(a.decision).toLowerCase();
  if (!DECISIONS.includes(decision)) return { saved: false, error: `decision must be one of: ${DECISIONS.join(", ")}. Nothing was saved.` };
  const text = clean(a.text);
  if (decision !== "approve" && !text) return { saved: false, error: `${decision} needs text. Nothing was saved.` };
  if (text.length > MAX_TEXT) return { saved: false, error: `text is longer than ${MAX_TEXT} characters. Nothing was saved.` };
  const d = await deps.item(id);
  if (!d) return { saved: false, error: "No work item with that id. Nothing was saved." };
  if (!["video", "thumbnail"].includes(clean(d.kind))) return { saved: false, error: "Only video and thumbnail work items. Nothing was saved." };
  const component = clean(d.kind) === "thumbnail" ? "graphic" : "video";
  const to = decision === "approve" ? stage.approveTo : decision === "ask_change" ? "tweak" : stage.from;
  const given = clean(a.request_id);
  const nowMs = deps.now ? deps.now() : Date.now();
  // Only an id this tool gave out can be sent back. Anything else is refused, never swapped for a new one, because a
  // swapped id would make a retry look like a new decision and post the note twice.
  if (given && !sourceTimeOf(given, nowMs)) return { saved: false, error: "request_id must be the one this tool returned on your first try (or left out on a first try). Nothing was saved." };
  const retry = !!given;
  // A retry may find the video already moved by its own earlier try; a first try may not.
  // A retry is let through whatever the card says now: the server replays what already landed, or refuses cleanly
  // (409) if the first write never landed and the card has moved. A first try must find the video at Alfred Review.
  if (clean(d.status) !== stage.from && !retry) return { saved: false, error: `That ${component === "graphic" ? "thumbnail" : "video"} is not at ${stage.label} any more (it is at ${clean(d.status) || "unknown"}). Nothing was saved.` };
  const base = retry ? given : mintRequestId(nowMs, deps.id());
  const at = sourceTimeOf(base, nowMs);
  const now = () => at;
  const note = (is_tweak) => ({
    operation: "comment", surface: "calendar", entity: "deliverable", id, source_edited_at: now(),
    request_id: `mcp-review-${base}-note`, expected_status: stage.from,
    comment: { body: BOT_TAG + text, native_comment_id: `mcp-review-${base}`, parent_id: "", audience: "internal", component, is_tweak, round: null },
  });
  const status = (target) => ({
    operation: "status", surface: "calendar", entity: "deliverable", id, source_edited_at: now(),
    request_id: `mcp-review-${base}-status`, status: target, expected_status: stage.from,
  });

  if (decision === "comment") {
    const r = await send(deps, note(false));
    return r.ok ? { saved: true, decision, card_state: stage.from, request_id: base } : fail("note", stage.from, { error: r.error, request_id: base, retry: "Send the same request_id again to retry safely." });
  }
  let steps = [];
  if (decision === "ask_change") {
    const n = await send(deps, note(true));
    if (!n.ok) return fail("note", stage.from, { error: n.error, request_id: base, retry: "Nothing is known to have changed. Send the same request_id again to retry safely." });
    steps.push("note");
  }
  const s = await send(deps, status(to));
  if (!s.ok) return fail("status", steps.length ? `${stage.from}, the note was saved but the status did not move` : stage.from, { error: s.error, request_id: base, retry: "Send the same request_id again to retry safely." });
  steps.push("status");
  const back = await deps.item(id);
  // Our own write was committed; the card may have moved on since (Kasper is fast), which is fine. Still sitting at
  // the stage we started from, or unreadable, is not.
  if (!back || clean(back.status) === stage.from) return fail("read_back", `unknown: the write answered OK but the work item reads ${clean(back && back.status) || "nothing"}`, { error: "Check the card in SyncView before trying again.", request_id: base, steps });
  const out = { saved: true, decision, card_state: clean(back.status), request_id: base, steps };
  // Kasper's own Approve also stamps the card's Kasper sign-off date (the page does, in the same save). Best effort: the
  // status has already moved and been read back, so a stamp that cannot be written is reported, never undone.
  if (stage.from === "kasper_approval" && decision === "approve") out.kasper_signoff = await stampSignoff(deps, clean(d.card_id), base);
  return out;
}

async function stampSignoff(deps, cardId, base) {
  try {
    if (!cardId) return "not stamped: the work item has no calendar card";
    const card = await deps.card(cardId);
    if (!card) return "not stamped: the calendar card was not found";
    if (clean(card.kasper_approved_at)) return "already stamped";
    const r = await sendCard(deps, { client: clean(card.client), post: { id: cardId, kasper_approved_at: sourceTimeOf(base) || new Date().toISOString() }, comments_base_at: clean(card.updated_at) });
    return r.ok ? "stamped" : `not stamped: ${r.error}`;
  } catch (e) { return `not stamped: ${clean(e && e.message) || "no answer"}`; }
}

// ---- the card path: captions, titles, and any part with no work item -------------------------------------------------
// The same rules the page applies when it saves these on the card (src/index/120 computeOverallStatus and
// _calClearStaleApprovals, 190 comment shape), ported: only the fields that change are sent.
export const PARTS = { video: "video", thumbnail: "graphic", graphic: "graphic", caption: "caption", title: "title" };
const PRIORITY = { "Tweaks Needed": 0, "In Progress": 1, "Rocio Approval": 2, "Video Review": 2, "For SMM Approval": 3, "Alfred Review": 4, "Kasper Approval": 5, "Client Approval": 6, "Approved": 7, "Scheduled": 8, "Posted": 9 };
const ABOVE = new Set(["Client Approval", "Approved", "Scheduled", "Posted"]);
export function normStatus(v) {
  const t = clean(v);
  if (!t || /^draft$/i.test(t)) return "In Progress";
  if (/^(for )?kasper approval$/i.test(t)) return "Kasper Approval";
  if (/^(for )?alfred review$/i.test(t)) return "Alfred Review";
  if (/^(for )?rocio approval$/i.test(t)) return "Rocio Approval";
  if (/^(for )?video[ _]review$/i.test(t)) return "Video Review";
  if (/^smm approval$/i.test(t)) return "For SMM Approval";
  return Object.keys(PRIORITY).find((k) => k.toLowerCase() === t.toLowerCase()) || t;
}
// Lower priority wins; a card whose three parts are all outside the ranking (N/A) has nothing to roll up.
export function overallStatus(card) {
  const subs = ["video", "graphic", "caption"].map((c) => normStatus(card[c + "_status"]));
  if (subs.every((x) => PRIORITY[x] == null)) return subs[0] || "In Progress";
  return subs.reduce((acc, x) => (PRIORITY[x] != null && PRIORITY[acc] != null && PRIORITY[x] < PRIORITY[acc]) ? x : acc, "Posted");
}
export function hasContent(card, comp) {
  if (comp === "video") return !!clean(card.asset_url);
  if (comp === "graphic") return !!clean(card.thumbnail_url);
  if (comp === "caption") return !!(clean(card.caption) || clean(card.caption_alt));
  // The YouTube title: its own column since 17 Dec 2026; a row read before that has no key and the name is the title.
  return !!clean(Object.prototype.hasOwnProperty.call(card, "youtube_title") ? card.youtube_title : card.name);
}
function parseList(s) { try { const a = JSON.parse(clean(s) || "[]"); return Array.isArray(a) ? a.filter((c) => c && c.id) : []; } catch { return []; }; }

async function decideOnCard(deps, a, stage) {
  const cardId = clean(a.card_id);
  const part = clean(a.part).toLowerCase();
  const comp = PARTS[part];
  if (!comp) return { saved: false, error: `part must be one of: video, thumbnail, caption, title. Nothing was saved.` };
  const card = await deps.card(cardId);
  if (!card) return { saved: false, error: "No calendar card with that card_id. Nothing was saved." };
  if (/^archived/i.test(clean(card.status))) return { saved: false, error: "That card is archived. Nothing was saved." };
  // A part with a work item is saved the work-item way, so the work item and the card cannot drift apart.
  const linked = comp === "video" ? clean(card.video_deliverable_id) : comp === "graphic" ? clean(card.graphic_deliverable_id) : "";
  if (linked) return await reviewDecide(deps, { ...a, card_id: "", part: "", deliverable_id: linked });

  const decision = clean(a.decision).toLowerCase();
  if (!DECISIONS.includes(decision)) return { saved: false, error: `decision must be one of: ${DECISIONS.join(", ")}. Nothing was saved.` };
  const text = clean(a.text);
  if (decision !== "approve" && !text) return { saved: false, error: `${decision} needs text. Nothing was saved.` };
  if (text.length > MAX_TEXT) return { saved: false, error: `text is longer than ${MAX_TEXT} characters. Nothing was saved.` };
  const given = clean(a.request_id);
  const nowMs = deps.now ? deps.now() : Date.now();
  if (given && !sourceTimeOf(given, nowMs)) return { saved: false, error: "request_id must be the one this tool returned on your first try (or left out on a first try). Nothing was saved." };
  const retry = !!given;
  const statusKey = comp + "_status";
  const at = normStatus(card[statusKey]);
  const target = decision === "approve" ? stage.cardApproveTo : decision === "ask_change" ? "Tweaks Needed" : stage.cardFrom;
  // A retry may find its own earlier write already landed (at the target); anywhere else the card has moved on and a
  // second write would overwrite that move, so it is refused, retry or not.
  if (at !== stage.cardFrom && !(retry && (at === target || decision === "comment"))) return { saved: false, error: `That ${part === "thumbnail" ? "thumbnail" : part} is not at ${stage.label} any more (it is at ${at}).${retry ? " Your earlier try may have saved; check the card." : ""} Nothing was saved.` };
  const landed = at === target && decision !== "comment";   // a retry whose status write already landed: send the note only
  if (decision === "approve" && at === stage.cardFrom && !hasContent(card, comp)) return { saved: false, error: `That ${part} has nothing to review yet. Nothing was saved.` };
  const base = retry ? given : mintRequestId(nowMs, deps.id());
  const when = sourceTimeOf(base, nowMs);
  const patch = { id: cardId };
  const next = { ...card };
  if (decision !== "comment" && !landed) {
    const to = decision === "approve" ? stage.cardApproveTo : "Tweaks Needed";
    patch[statusKey] = to; next[statusKey] = to;
    if (comp !== "title") patch.status = overallStatus(next);
    // A new change request cancels an earlier "approved after tweaks" pre-clearance (the page does the same).
    if (decision === "ask_change" && clean(card.kasper_approved_after_tweaks)) patch.kasper_approved_after_tweaks = "";
    // Kasper's own Approve stamps his sign-off date once (the page: kasper_approved_at || now).
    if (decision === "approve" && stage.from === "kasper_approval" && !clean(card.kasper_approved_at)) patch.kasper_approved_at = when;
    // The page's stale-approval rule: a part below Client Approval holds no client sign-off, and the card holds no Kasper sign-off once no part is above it.
    const stamp = "client_" + comp + "_approved_at";
    if (!ABOVE.has(to) && clean(card[stamp])) { patch[stamp] = ""; next[stamp] = ""; }
    if (clean(card.kasper_approved_at) && !["video", "graphic", "caption"].some((c) => ABOVE.has(normStatus(next[c + "_status"])))) patch.kasper_approved_at = "";
  }
  if (decision !== "approve") {
    const col = comp + "_tweaks";
    const list = parseList(card[col]);
    const id = `mcp-review-${base}-${comp}-${decision}`;
    if (!list.some((c) => c.id === id)) {
      const tweak = decision === "ask_change";
      list.push({
        id, parent_id: null, author: "Alfred", role: "kasper", is_tweak: tweak,
        round: tweak ? list.filter((c) => c && c.is_tweak !== false && !c.deleted).length + 1 : null,
        audience: "internal", body: BOT_TAG + text, created_at: when, updated_at: when, done: false, done_at: "", done_by: "",
      });
    }
    patch[col] = JSON.stringify(list);
  }
  if (decision === "approve" && landed) return { saved: true, decision, part, card_state: at, request_id: base, note: "Already saved by your earlier try." };
  const r = await sendCard(deps, { client: clean(card.client), post: patch, comments_base_at: clean(card.updated_at) });
  if (!r.ok) return fail("card", at, { error: r.error, request_id: base, retry: "Send the same request_id again to retry safely. A conflict means someone changed the card first: read it again." });
  const back = await deps.card(cardId);
  const now = normStatus(back && back[statusKey]);
  if (decision !== "comment" && !landed && (!back || now === stage.cardFrom)) return fail("read_back", `unknown: the write answered OK but the card still reads ${stage.label}`, { error: "Check the card in SyncView before trying again.", request_id: base });
  if (decision !== "approve" && (!back || !parseList(back[comp + "_tweaks"]).some((c) => c.id === `mcp-review-${base}-${comp}-${decision}`))) return fail("read_back", "unknown: the write answered OK but the note is not on the card", { error: "Check the card in SyncView before trying again.", request_id: base });
  return { saved: true, decision, part, card_state: back ? now : "unknown", request_id: base };
}

async function sendCard(deps, body) {
  try {
    const r = await deps.writeCard(body);
    const ok = r && r.status >= 200 && r.status < 300 && r.json && r.json.ok === true && !r.json.conflict;
    return { ok, error: ok ? null : clean(r && r.json && (r.json.error || r.json.message)) || "no answer" };
  } catch (e) { return { ok: false, error: clean(e && e.message) || "no answer" }; }
}

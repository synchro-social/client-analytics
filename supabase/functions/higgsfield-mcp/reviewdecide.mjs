// studio_action "review_decide": the review bot saves a decision on a video waiting at Alfred Review, by the same
// server writes the SyncView page makes (production-write: a status change, a team-only note), so the bot no longer
// drives the browser. Plain JavaScript with no Deno parts, so a unit test can run it (test/higgsfield-review-decide.js).
//   approve     Alfred Review -> Kasper Approval            (page: _kasperApproveComp, Alfred board)
//   ask_change  a tweak note (text required), then the part to Tweaks Needed   (page: _kasperRequestTweakComp)
//   comment     a team-only note; the card stays where it is (page: _kasperAddCommentComp)
// It answers saved:true only after every write answered OK and the work item is read back at the expected status.
// A failed step says which step failed and what state the card is in. Video work items only in this first version.
// deps: allowed() -> true/false (the switch + the member), item(id) -> { id, kind, status, client_slug, card_id } or null,
//       post(body) -> { status, json } for a POST to production-write, id() -> a fresh random id
export const FROM = "alfred_review";
export const MAX_TEXT = 2000;
export const BOT_TAG = "[Review bot] ";
const clean = (v) => String(v == null ? "" : v).trim();
const DECISIONS = ["approve", "ask_change", "comment"];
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
  const id = clean(a.deliverable_id);
  if (!id) return { saved: false, error: "Give deliverable_id (from review_queue). Nothing was saved." };
  const decision = clean(a.decision).toLowerCase();
  if (!DECISIONS.includes(decision)) return { saved: false, error: `decision must be one of: ${DECISIONS.join(", ")}. Nothing was saved.` };
  const text = clean(a.text);
  if (decision !== "approve" && !text) return { saved: false, error: `${decision} needs text. Nothing was saved.` };
  if (text.length > MAX_TEXT) return { saved: false, error: `text is longer than ${MAX_TEXT} characters. Nothing was saved.` };
  const d = await deps.item(id);
  if (!d) return { saved: false, error: "No work item with that id. Nothing was saved." };
  if (clean(d.kind) !== "video") return { saved: false, error: "Only video work items for now. Nothing was saved." };
  const to = decision === "approve" ? "kasper_approval" : decision === "ask_change" ? "tweak" : FROM;
  const given = clean(a.request_id);
  const nowMs = deps.now ? deps.now() : Date.now();
  // Only an id this tool gave out can be sent back. Anything else is refused, never swapped for a new one, because a
  // swapped id would make a retry look like a new decision and post the note twice.
  if (given && !sourceTimeOf(given, nowMs)) return { saved: false, error: "request_id must be the one this tool returned on your first try (or left out on a first try). Nothing was saved." };
  const retry = !!given;
  // A retry may find the video already moved by its own earlier try; a first try may not.
  // A retry is let through whatever the card says now: the server replays what already landed, or refuses cleanly
  // (409) if the first write never landed and the card has moved. A first try must find the video at Alfred Review.
  if (clean(d.status) !== FROM && !retry) return { saved: false, error: `That video is not at Alfred Review any more (it is at ${clean(d.status) || "unknown"}). Nothing was saved.` };
  const base = retry ? given : mintRequestId(nowMs, deps.id());
  const at = sourceTimeOf(base, nowMs);
  const now = () => at;
  const note = (is_tweak) => ({
    operation: "comment", surface: "calendar", entity: "deliverable", id, source_edited_at: now(),
    request_id: `mcp-review-${base}-note`, expected_status: FROM,
    comment: { body: BOT_TAG + text, native_comment_id: `mcp-review-${base}`, parent_id: "", audience: "internal", component: "video", is_tweak, round: null },
  });
  const status = (target) => ({
    operation: "status", surface: "calendar", entity: "deliverable", id, source_edited_at: now(),
    request_id: `mcp-review-${base}-status`, status: target, expected_status: FROM,
  });

  if (decision === "comment") {
    const r = await send(deps, note(false));
    return r.ok ? { saved: true, decision, card_state: FROM, request_id: base } : fail("note", FROM, { error: r.error, request_id: base, retry: "Send the same request_id again to retry safely." });
  }
  let steps = [];
  if (decision === "ask_change") {
    const n = await send(deps, note(true));
    if (!n.ok) return fail("note", FROM, { error: n.error, request_id: base, retry: "Nothing is known to have changed. Send the same request_id again to retry safely." });
    steps.push("note");
  }
  const s = await send(deps, status(to));
  if (!s.ok) return fail("status", steps.length ? `${FROM}, the note was saved but the status did not move` : FROM, { error: s.error, request_id: base, retry: "Send the same request_id again to retry safely." });
  steps.push("status");
  const back = await deps.item(id);
  // Our own write was committed; the card may have moved on since (Kasper is fast), which is fine. Still sitting at
  // Alfred Review, or unreadable, is not.
  if (!back || clean(back.status) === FROM) return fail("read_back", `unknown: the write answered OK but the work item reads ${clean(back && back.status) || "nothing"}`, { error: "Check the card in SyncView before trying again.", request_id: base, steps });
  return { saved: true, decision, card_state: clean(back.status), request_id: base, steps };
}

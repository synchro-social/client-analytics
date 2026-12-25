// Asks Post For Me how a not-yet-finished Instagram queue row went, and saves the answer. Nothing does this on a timer:
// a row stays "scheduled" until instagram-upload lists it for a page, or calendar-auto-posted needs to know before it
// calls the row's card Posted. Both use this one function.
//
// io.pfm(method, path) -> { ok, status, data }
// io.save(id, patch) -> { error? }
// Answers { row, asked }: asked is false when Post For Me did not answer, so a caller with many rows can stop asking.
import { applyCreateResponse, applyResults, facebookPart, needsRefresh, networkParts } from "../instagram-upload/logic.mjs";
import { findPost, NEVER_CAME_MSG, neverCame, wantsFind } from "./pfm-once.mjs";

export async function settleInstagramRow(row, io, nowIso) {
  const nowMs = Date.parse(nowIso), parts = (r) => (facebookPart(r) || networkParts(r).length ? { options: r.options } : {});
  if (wantsFind(row, nowMs)) {
    const found = await findPost(io.pfm, row.id);
    if (!found.ok) return { row, asked: false };
    let next = row;
    if (found.hit) next = applyCreateResponse(row, found.hit, nowIso);
    else if (neverCame(row, nowMs)) next = applyCreateResponse(row, { message: NEVER_CAME_MSG }, nowIso);
    const { error } = await io.save(row.id, { status: next.status, post_id: next.post_id, error: next.error, updated_at: next.updated_at, last_checked_at: nowIso, ...parts(next) });
    if (error || !found.hit) return { row: error ? row : next, asked: true };
    row = next;
  }
  if (!needsRefresh(row)) return { row, asked: true };
  const r = await io.pfm("GET", "/social-post-results?post_id=" + encodeURIComponent(row.post_id));
  if (!r || !r.ok) return { row, asked: false };
  const next = applyResults(row, r.data, nowIso);
  const patch = {
    status: next.status, instagram_url: next.instagram_url, error: next.error, posted_at: next.posted_at,
    updated_at: next === row ? row.updated_at : next.updated_at, last_checked_at: nowIso, ...parts(next),
  };
  const { error } = await io.save(row.id, patch);
  return { row: error || next === row ? row : next, asked: true };
}

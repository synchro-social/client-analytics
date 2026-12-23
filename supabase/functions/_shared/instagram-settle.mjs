// Asks Post For Me how a not-yet-finished Instagram queue row went, and saves the answer. Nothing does this on a timer:
// a row stays "scheduled" until instagram-upload lists it for a page, or calendar-auto-posted needs to know before it
// calls the row's card Posted. Both use this one function.
//
// io.results(postId) -> { ok, data }        GET /social-post-results
// io.save(id, patch) -> { error? }
// Answers { row, asked }: asked is false when Post For Me did not answer, so a caller with many rows can stop asking.
import { applyResults, facebookPart, needsRefresh, networkParts } from "../instagram-upload/logic.mjs";

export async function settleInstagramRow(row, io, nowIso) {
  if (!needsRefresh(row)) return { row, asked: true };
  const r = await io.results(row.post_id);
  if (!r || !r.ok) return { row, asked: false };
  const next = applyResults(row, r.data, nowIso);
  const patch = {
    status: next.status, instagram_url: next.instagram_url, error: next.error, posted_at: next.posted_at,
    updated_at: next === row ? row.updated_at : next.updated_at, last_checked_at: nowIso,
  };
  if (facebookPart(row) || networkParts(row).length) patch.options = next.options;
  const { error } = await io.save(row.id, patch);
  return { row: error || next === row ? row : next, asked: true };
}

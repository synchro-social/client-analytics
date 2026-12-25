// Asks Post For Me how a TikTok queue row went, and says what the row becomes. TikTok's results come by webhook; this is
// for the one that never came. tiktok-upload asks for every row it lists, and calendar-auto-posted and the Calendar ask
// before they judge a card: until 2026-12-24 those two waited for the webhook, so a missed one held the card for 14 days.
//
// pfm(method, path) -> { ok, status, data }
// Answers { row, asked, found, state }: `found` when a lost post id was found, `state` what Post For Me said of the post.
import { applyCreateResponse, applyResults, needsRefresh, OPEN, resultState } from "./tiktok-queue.mjs";
import { findPost, isUnconfirmed, NEVER_CAME_MSG, neverCame, triedIds } from "./pfm-once.mjs";

export async function settleTiktokRow(row, pfm, nowIso) {
  let found = false;
  if (!row.upload_post_id && (OPEN.includes(row.status) || isUnconfirmed(row))) {
    const look = await findPost(pfm, row.id, triedIds(row));
    if (!look.ok) return { row, asked: false, found, state: null };
    if (!look.hit) {
      // Rows copied from the old Sheet never carried an external_id, so "not there" says nothing about them.
      const gone = row.source === "syncview" && neverCame(row, Date.parse(nowIso));
      return { row: { ...(gone ? applyCreateResponse(row, { message: NEVER_CAME_MSG }, nowIso) : row), last_checked_at: nowIso }, asked: true, found, state: null };
    }
    row = applyCreateResponse(row, look.hit, nowIso);
    found = true;
  }
  if (!row.upload_post_id) return { row, asked: true, found, state: null };
  const r = await pfm("GET", "/social-post-results?post_id=" + encodeURIComponent(row.upload_post_id));
  if (!r || !r.ok) return { row, asked: false, found, state: { state: "unknown" } };
  const state = resultState(r.data, row.upload_post_id);
  return { row: needsRefresh(row) ? { ...applyResults(row, r.data, nowIso), last_checked_at: nowIso } : row, asked: true, found, state };
}

/** The same, saved on the table, for the two functions that do not own this queue. A save that fails keeps the old row. */
export async function settleTiktokInTable(db, row, pfm, nowIso = new Date().toISOString()) {
  const out = await settleTiktokRow(row, pfm, nowIso), next = out.row;
  if (next === row || !(out.asked || out.found)) return { row, asked: out.asked };
  const { error } = await db.from("tiktok_uploads").update({
    status: next.status, upload_post_id: next.upload_post_id, tiktok_url: next.tiktok_url, error: next.error, posted_at: next.posted_at ?? null,
    updated_at: next.updated_at, last_checked_at: nowIso,
  }).eq("id", row.id);
  return { row: error ? row : next, asked: out.asked };
}

// studio_action "review_queue": everything waiting on Kasper's approval, across
// every client, from SyncView. Read only; nothing is written (index.ts writes the
// usual one activity row per call). Only people on the filming plan user list
// (Sidney and Kasper) may use it, never the shared team link.
//
// Plain JavaScript with no Deno parts, so a unit test can run it. deps:
//   allowed()          -> true or false
//   items()            -> work items { id, batch_id, client_slug, title, status_at, updated_at, file_url, card_id }
//   clientNames()      -> Map(slug -> client name)
//   batches(ids)       -> [{ id, name }]
//   cards(ids)         -> calendar cards { id, client, name, asset_url, video_deliverable_id }
//   frameio(link)      -> the frameio-view lookup body, or throws (optional)

import { SYNCVIEW, firstLink, isFrame, titleOf, videoNumber } from "./videocards.mjs";

export const DOWNLOADS_PER_CALL = 10;
// Old work items from before the cards (no linked card) that never left approval: hidden by default.
export const OLD_DAYS = 60;
const clean = (v) => String(v == null ? "" : v).trim();
const norm = (s) => clean(s).toLowerCase().replace(/[^a-z0-9]/g, "");

export async function reviewQueue(deps, args) {
  const a = args && typeof args === "object" ? args : {};
  if (!(await deps.allowed())) return "Not allowed: the approval list is only for Sidney and Kasper's own links. Nothing was read.";
  const [items, names] = await Promise.all([deps.items(), deps.clientNames()]);
  const want = norm(a.client);
  const nameOf = (slug) => names.get(slug) || slug;
  let rows = items.filter((d) => !want || norm(d.client_slug).includes(want) || norm(nameOf(d.client_slug)).includes(want));
  if (!rows.length) return want ? `Nothing is waiting on Kasper's approval for "${clean(a.client).slice(0, 60)}".` : "Nothing is waiting on Kasper's approval right now.";

  const [batches, cards] = await Promise.all([deps.batches([...new Set(rows.map((d) => d.batch_id).filter(Boolean))]), deps.cards(rows.map((d) => d.id))]);
  const batchById = new Map(batches.map((b) => [b.id, b]));
  const cardByItem = new Map();
  for (const c of cards) if (clean(c.video_deliverable_id) && !cardByItem.has(c.video_deliverable_id)) cardByItem.set(c.video_deliverable_id, c);

  const now = Date.now();
  const list = rows.map((d) => {
    const c = cardByItem.get(d.id) || null;
    const since = clean(d.status_at) || clean(d.updated_at);
    const t = new Date(since).getTime();
    const link = firstLink(c && c.asset_url) || firstLink(d.file_url);
    return {
      client: nameOf(d.client_slug),
      batch: clean(batchById.get(d.batch_id) && batchById.get(d.batch_id).name) || null,
      video: videoNumber(d.title, c && c.name),
      title: titleOf(d.title, c && c.name) || clean(d.title),
      waiting_since: Number.isFinite(t) ? new Date(t).toISOString().slice(0, 16).replace("T", " ") + " UTC" : null,
      days_waiting: Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / 86400000)) : null,
      latest_edit: link || null,
      syncview_card: c && clean(c.id) ? `${SYNCVIEW}/#calendar/${encodeURIComponent(clean(d.client_slug))}/${encodeURIComponent(c.id)}` : null,
      synclinear: `${SYNCVIEW}/?prod=1&d=${encodeURIComponent(d.id)}#production`,
      _frame: isFrame(link) ? link : "",
    };
  }).sort((x, y) => (y.days_waiting ?? -1) - (x.days_waiting ?? -1) || x.client.localeCompare(y.client) || (x.video ?? 999) - (y.video ?? 999));

  // No linked card and waiting longer than OLD_DAYS: left out unless include_old is true.
  const stale = (v) => !v.syncview_card && v.days_waiting !== null && v.days_waiting > OLD_DAYS;
  const hidden = a.include_old === true ? [] : list.filter(stale);
  if (hidden.length) list.splice(0, list.length, ...list.filter((v) => !stale(v)));
  if (!list.length) return `Nothing current is waiting on Kasper's approval${want ? ` for ${clean(a.client).slice(0, 60)}` : ""}. ${hidden.length} old item${hidden.length > 1 ? "s" : ""} with no card (waiting over ${OLD_DAYS} days) ${hidden.length > 1 ? "are" : "is"} hidden: pass include_old true to see ${hidden.length > 1 ? "them" : "it"}.`;

  // Download links (Frame.io), a page of DOWNLOADS_PER_CALL at a time in list order.
  const skip = Math.max(0, Math.floor(Number(a.downloads_from)) || 0);
  const page = list.slice(skip, skip + DOWNLOADS_PER_CALL);
  const problems = [];
  if (a.downloads !== false && typeof deps.frameio === "function") {
    await Promise.all(page.map(async (v) => {
      if (!v._frame) return;
      try {
        const f = await deps.frameio(v._frame);
        const r = (f && f.video && f.video.renditions) || {};
        const url = r.original || r.high_quality || (f && f.video && f.video.url) || null;
        if (url) v.download = { edit_video: url, link_expires: clean(f.video.expires_at) || null };
      } catch (e) { problems.push(`Video ${v.video ?? "?"} (${v.client}): ${clean(e && e.message) || "Frame.io did not answer."}`); }
    }));
  }
  const out = list.map(({ _frame, ...v }) => v);
  const notes = [];
  if (a.downloads === false) notes.push("downloads false: no Frame.io download links this time.");
  else notes.push(`Download links are given for items ${skip + 1} to ${Math.min(list.length, skip + DOWNLOADS_PER_CALL)} of ${list.length} (oldest waiting first). ${skip + DOWNLOADS_PER_CALL < list.length ? `Ask again with downloads_from ${skip + DOWNLOADS_PER_CALL} for the next ${DOWNLOADS_PER_CALL}.` : "That is the whole list."} Links expire, so ask again for fresh ones.`);
  if (hidden.length) notes.push(`${hidden.length} old item${hidden.length > 1 ? "s" : ""} with no card, waiting over ${OLD_DAYS} days, ${hidden.length > 1 ? "are" : "is"} hidden (from before the cards, never moved on). Pass include_old true to see ${hidden.length > 1 ? "them" : "it"}.`);
  notes.push(...problems);
  const head = `${out.length} video${out.length > 1 ? "s" : ""} waiting on Kasper's approval${want ? ` for ${clean(a.client).slice(0, 60)}` : ""} (read only, oldest first).`;
  return `${head}\n${JSON.stringify({ waiting: out, notes }, null, 1)}`;
}

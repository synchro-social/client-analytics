// studio_action "watch_order": the videos of one batch in the order SyncView's Calendar shows
// them (due date first, undated cards last, then the card's position), so a Watch Room list
// never has to guess the order. Read only: nothing is written (index.ts writes the usual one
// activity row per call).
//
// Plain JavaScript with no Deno parts, so a unit test can run it. deps:
//   findClient(query) -> { plan?: { client_slug, client_name }, choices?: string[] }
//   batches(slug)     -> [{ id, name, created_at }]
//   deliverables(slug)-> [{ id, batch_id, kind, title, status, file_url, card_id }]
//   cards(slug)       -> EVERY calendar card { id, name, status, video_status, asset_url,
//                        video_deliverable_id, scheduled_date, order_index } (all pages, lessons rule 12)
//
// Same order rule as the Calendar's date sort: a dated card comes before every undated one,
// earlier dates first, and cards sharing a date (or with none) keep their position
// (order_index, a number).

import { batchLabel, firstLink, pickBatches, titleOf, videoNumber } from "./videocards.mjs";
import { dayOf } from "./calendarsummary.mjs";

const clean = (v) => String(v == null ? "" : v).trim();
export const MAX_ROWS = 100;

const pos = (c) => { const n = Number(clean(c.order_index) || 0); return Number.isFinite(n) ? n : 0; };

// Calendar order: dated before undated, date ascending, then position, then video number, then id.
export function calendarCompare(x, y) {
  const dx = x.due, dy = y.due;
  if (!!dx !== !!dy) return dx ? -1 : 1;
  if (dx !== dy) return dx < dy ? -1 : 1;
  if (x.position !== y.position) return x.position - y.position;
  const nx = x.video ?? 1e9, ny = y.video ?? 1e9;
  if (nx !== ny) return nx - ny;
  return clean(x.id).localeCompare(clean(y.id));
}

export async function watchOrder(deps, args) {
  const a = args && typeof args === "object" ? args : {};
  const found = await deps.findClient(clean(a.client));
  if (!found.plan) return `Which client? ${found.choices && found.choices.length ? "Options: " + found.choices.join(", ") : "No match."}`;
  const name = found.plan.client_name, slug = found.plan.client_slug;

  const [batches, items, cards] = await Promise.all([deps.batches(slug), deps.deliverables(slug), deps.cards(slug)]);
  const byNew = (x, y) => clean(y.created_at).localeCompare(clean(x.created_at));
  const allBatches = [...batches].sort(byNew);
  const batchById = new Map(allBatches.map((b) => [b.id, b]));
  const itemById = new Map(items.filter((d) => d.kind === "video" && d.status !== "canceled" && d.status !== "duplicate").map((d) => [d.id, d]));

  // A card belongs to a batch through its work item; a card with no work item has no batch and is left out.
  const rows = [];
  for (const c of cards) {
    if (/archived/i.test(clean(c.status))) continue;
    const d = itemById.get(clean(c.video_deliverable_id));
    if (!d || !batchById.has(d.batch_id)) continue;
    if (clean(d.card_id) && clean(d.card_id) !== clean(c.id)) continue; // the work item points at another card
    rows.push({ c, d, batch: batchById.get(d.batch_id) });
  }

  const picked = pickBatches(allBatches.filter((b) => rows.some((r) => r.batch === b)), a.batch);
  if (picked.ask) {
    const list = picked.ask.slice(0, 15).map((b) => `- ${batchLabel(b)}`).join("\n");
    return `Which batch? ${clean(a.batch) ? `"${clean(a.batch)}" matches ${picked.ask.length === 0 ? "none" : "more than one"}. ` : ""}${name}'s batches, newest first:\n${list || "- none"}`;
  }
  const batch = clean(a.batch) ? picked.list[0] : allBatches.find((b) => rows.some((r) => r.batch === b));
  if (!batch) return `${name} has no video cards in a batch yet.`;

  const list = rows.filter((r) => r.batch === batch).map(({ c, d }) => ({
    id: clean(c.id),
    video: videoNumber(d.title, c.name),
    title: titleOf(d.title, c.name) || clean(d.title || c.name),
    due: dayOf(c.scheduled_date),
    position: pos(c),
    status: clean(c.video_status) || clean(c.status) || clean(d.status).replace(/_/g, " "),
    latest_edit: firstLink(c.asset_url) || firstLink(d.file_url) || null,
  })).sort(calendarCompare);

  const notes = [];
  let shown = list;
  if (list.length > MAX_ROWS) { shown = list.slice(0, MAX_ROWS); notes.push(`This batch has ${list.length} videos; the first ${MAX_ROWS} are shown.`); }
  const undated = shown.filter((v) => !v.due).length;
  if (undated) notes.push(`${undated} video${undated > 1 ? "s have" : " has"} no due date and come${undated > 1 ? "" : "s"} last, in position order, as on the Calendar.`);

  const out = shown.map((v, i) => ({ order: i + 1, video: v.video, title: v.title, due_date: v.due || null, position: v.position, status: v.status, latest_edit: v.latest_edit }));
  const head = `${name}, ${batchLabel(batch)}: ${out.length} video card${out.length === 1 ? "" : "s"} in SyncView Calendar order (due date, then position). Read only: nothing changed.`;
  return `${head}\n${JSON.stringify({ client: name, batch: batchLabel(batch), videos: out, ...(notes.length ? { notes } : {}) }, null, 1)}`;
}

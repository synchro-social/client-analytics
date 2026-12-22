// studio_action "review_queue": everything waiting on Kasper's approval (or Alfred's review), across
// every client, from SyncView. Read only; nothing is written (index.ts writes the
// usual one activity row per call). Open to every active link, and to
// the shared team link with a first name.
//
// Plain JavaScript with no Deno parts, so a unit test can run it. deps:
//   allowed()          -> true or false
//   items()            -> work items { id, batch_id, client_slug, title, status_at, updated_at, file_url, card_id }
//   clientNames()      -> Map(slug -> client name)
//   batches(ids)       -> [{ id, name }]
//   cards(ids)         -> calendar cards { id, client, name, asset_url, video_deliverable_id }
//   frameio(link)      -> the frameio-view lookup body, or throws (optional)
//   trials(body)       -> { status, json } from trial-reels (optional; trialreview.mjs): cards on trial are listed per version

import { readTrials, versionList } from "./trialreview.mjs";
import { SYNCVIEW, firstLink, isFrame, titleOf, videoNumber } from "./videocards.mjs";

export const DOWNLOADS_PER_CALL = 10;
// Old work items from before the cards (no linked card) that never left approval: hidden by default.
export const OLD_DAYS = 60;
const clean = (v) => String(v == null ? "" : v).trim();
const norm = (s) => clean(s).toLowerCase().replace(/[^a-z0-9]/g, "");

// The video work items waiting on Kasper: { message } when none, else { head, body }.
// stage: "kasper" (default, what the tool always did) or "alfred" (cards the SMM sent to Alfred Review).
export const stageOf = (a) => (/^alfred/i.test(clean(a && a.stage)) ? "alfred" : "kasper");
const WHO = { kasper: "Kasper's approval", alfred: "Alfred's review" };
async function videoQueue(deps, a, stage) {
  const who = WHO[stage];
  const [items, names] = await Promise.all([deps.items(stage), deps.clientNames()]);
  const want = norm(a.client);
  const nameOf = (slug) => names.get(slug) || slug;
  let rows = items.filter((d) => !want || norm(d.client_slug).includes(want) || norm(nameOf(d.client_slug)).includes(want));
  if (!rows.length) return { message: want ? `Nothing is waiting on ${who} for "${clean(a.client).slice(0, 60)}".` : `Nothing is waiting on ${who} right now.` };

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
      deliverable_id: d.id,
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
  const old = `${hidden.length} old item${hidden.length > 1 ? "s" : ""} with no card (waiting over ${OLD_DAYS} days) ${hidden.length > 1 ? "are" : "is"} hidden: pass include_old true to see ${hidden.length > 1 ? "them" : "it"}.`;
  if (!list.length) return { message: `Nothing current is waiting on ${who}${want ? ` for ${clean(a.client).slice(0, 60)}` : ""}. ${old}`, old };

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
  const head = `${out.length} video${out.length > 1 ? "s" : ""} waiting on ${who}${want ? ` for ${clean(a.client).slice(0, 60)}` : ""} (read only, oldest first).`;
  return { head, body: { waiting: out, notes } };
}

const PARTS = [["graphic", "thumbnail", "graphic_status", "graphic_status_at"], ["title", "title", "title_status", "title_status_at"], ["caption", "caption", "caption_status", "caption_status_at"], ["video", "video", "video_status", "video_status_at"]];
const AT_OF = { kasper: "Kasper Approval", alfred: "Alfred Review" };

// The Calendar card parts waiting on Kasper that the video list does not cover: thumbnails, titles,
// captions, and a video on a card that has no video work item. A part counts only when there is
// something for him to look at (the same rule the /kasper page uses). Archived cards are skipped.
// The YouTube title: its own column since 17 Dec 2026; a row read before that has no key and the name is the title.
function ytTitle(c) { return clean(Object.prototype.hasOwnProperty.call(c, "youtube_title") ? c.youtube_title : c.name); }
function cardParts(cards, names, videoItemIds, want, now, AT, onTrial) {
  const out = [];
  for (const c of cards) {
    if (/archived/i.test(clean(c.status))) continue;
    const slug = clean(c.client);
    const client = names.get(slug) || slug;
    if (want && !norm(slug).includes(want) && !norm(client).includes(want)) continue;
    for (const [part, kind, statusCol, atCol] of PARTS) {
      if (clean(c[statusCol]) !== AT) continue;
      if (part !== "title" && onTrial.has(clean(c.id))) continue;   // listed per version instead
      if (part === "video" && (clean(c.video_deliverable_id) && videoItemIds.has(clean(c.video_deliverable_id)))) continue;
      const has = part === "video" ? clean(c.asset_url) : part === "graphic" ? clean(c.thumbnail_url) : part === "title" ? ytTitle(c) : (clean(c.caption) || clean(c.caption_alt));
      if (!has) continue;
      const t = new Date(clean(c[atCol])).getTime();
      const o = {
        client, kind, part: kind, card: clean(c.name) || null, card_id: clean(c.id),
        waiting_since: Number.isFinite(t) ? new Date(t).toISOString().slice(0, 16).replace("T", " ") + " UTC" : null,
        days_waiting: Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / 86400000)) : null,
        syncview_card: `${SYNCVIEW}/#calendar/${encodeURIComponent(slug)}/${encodeURIComponent(clean(c.id))}`,
      };
      if (part === "graphic") o.image = firstLink(c.thumbnail_url) || clean(c.thumbnail_url);
      if (part === "title") o.title = ytTitle(c).slice(0, 300);
      if (part === "caption") o.caption = (clean(c.caption) || clean(c.caption_alt)).slice(0, 1500);
      if (part === "video") o.latest_edit = firstLink(c.asset_url) || clean(c.asset_url);
      out.push(o);
    }
  }
  return out.sort((x, y) => (y.days_waiting ?? -1) - (x.days_waiting ?? -1) || x.client.localeCompare(y.client));
}

export async function reviewQueue(deps0, args) {
  const a = args && typeof args === "object" ? args : {};
  if (!(await deps0.allowed())) return "Not allowed: this link is not active, or the shared team link was used without a first name (who). Nothing was read.";
  const stage = stageOf(a);
  const who = WHO[stage];
  // Cards on trial leave the one link lists and come back as one line per version. Off (the default): nothing changes.
  const trials = await readTrials(deps0, stage);
  const onTrial = trials.on ? trials.cards : new Set();
  const deps = onTrial.size ? { ...deps0, items: async (s) => (await deps0.items(s)).filter((d) => !onTrial.has(clean(d.card_id))) } : deps0;
  const [v, versions] = await Promise.all([videoQueue(deps, a, stage), trials.on ? deps.clientNames().then((names) => versionList(deps, a, trials, names)) : { list: [], notes: [] }]);
  if (trials.error) versions.notes.push(`Could not check for trial cards (${trials.error}). A card on trial may show here with one link only: do not decide on it until this works again.`);
  let parts = [];
  if (a.parts !== false && typeof deps.parts === "function") {
    const [cards, names, items] = await Promise.all([deps.parts(stage), deps.clientNames(), deps.items(stage)]);
    parts = cardParts(cards, names, new Set(items.map((d) => clean(d.id))), norm(a.client), Date.now(), AT_OF[stage], onTrial);
  }
  if (!parts.length && !versions.list.length && !versions.notes.length) return v.message || `${v.head}\n${JSON.stringify(v.body, null, 1)}`;
  const body = v.body || { waiting: [], notes: [] };
  if (versions.list.length) body.trial_versions = versions.list;
  if (parts.length) body.other_parts = parts;
  // A reader stops at "Nothing is waiting", so say that only when nothing below waits either.
  const below = [versions.list.length ? "trial_versions" : "", parts.length ? "other_parts" : ""].filter(Boolean).join(" and ");
  if (v.message) body.notes = [below ? `No ordinary videos are waiting on ${who}, but these are: see ${below} below.${v.old ? " " + v.old : ""}` : v.message];
  body.notes.push(...versions.notes);
  const head = `${(v.body ? v.body.waiting.length : 0)} video${v.body && v.body.waiting.length === 1 ? "" : "s"} and ${parts.length} other part${parts.length === 1 ? "" : "s"} (thumbnails, titles, captions)${versions.list.length ? ` and ${versions.list.length} trial version${versions.list.length === 1 ? "" : "s"}` : ""} waiting on ${who} (read only, oldest first).`;
  return `${head}\n${JSON.stringify(body, null, 1)}`;
}

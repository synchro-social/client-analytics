// The connector's video_cards tool: everything a studio session needs to do a
// client's tweaks, read straight from SyncView. Read only: nothing is written
// anywhere (the one activity row per call is written by index.ts, as for
// every tool).
//
//   video_cards(client, videos?, batch?, frameio?)
//
// For each video it answers the batch, the video number, the title, the brief
// (the editor brief from the work item, which usually holds the script or the
// footage notes), the status, every note and tweak (from the SyncView card,
// from SyncLinear and, when the card links a Frame.io video, from Frame.io with
// the time in the video), the latest edit link, the raw footage folder, and a
// way to download the files.
//
// Plain JavaScript with no Deno parts, so a unit test can run it; index.ts
// passes in the database reads (and the Frame.io lookup) as deps:
//   findClient(query)       -> { plan?: { client_slug, client_name }, choices?: string[] }
//   batches(slug)           -> [{ id, name, status, purpose, created_at, footage_folder_url, filming_doc_url, delivery_folder_url }]
//   deliverables(slug)      -> [{ id, batch_id, kind, title, brief, status, status_at, file_url, card_id, updated_at }]
//   cards(slug)             -> [{ id, name, status, video_status, asset_url, video_tweaks, tweaks, video_deliverable_id, scheduled_date, updated_at }]
//   comments(ids)           -> production_comments rows for those work item ids
//   frameio(link) (optional)-> the frameio-view lookup body ({ video, comments, comments_error, open_url }) or throws

import { SAVE_REMINDER } from "./profile.mjs";
import { BOT_LABEL, isOwnComment } from "./editbot.mjs";

export const MAX_VIDEOS = 30;
export const MAX_FRAMEIO = 8;
export const MAX_CHARS = 60_000;
// The database answers at most 1000 rows per request, whatever .limit() asks for, so a
// client with more calendar cards than that lost the rest without any error (the test
// client has about 18,000 cards: its Video 1 to 4 cards were never read, and review_notes
// said the work items and cards did not point at each other). Read every page, in a
// stable order. `page(from, to)` returns a query for that row range.
export const PAGE_ROWS = 1000;
export const MAX_PAGES = 100;
export async function readAllPages(page) {
  const rows = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const { data, error } = await page(i * PAGE_ROWS, (i + 1) * PAGE_ROWS - 1);
    if (error) return { data: null, error };
    const got = data || [];
    rows.push(...got);
    if (got.length < PAGE_ROWS) return { data: rows, error: null };
  }
  return { data: null, error: { message: "more rows than can be read in one call" } };
}
export const SYNCVIEW = "https://syncview.synchrosocial.com";

const clean = (v) => String(v == null ? "" : v).trim();
const norm = (s) => clean(s).toLowerCase().replace(/[^a-z0-9]/g, "");
const time = (t) => {
  const d = new Date(clean(t));
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 16).replace("T", " ") + " UTC" : "";
};
// 75.4 -> "1:15"
export function clock(seconds) {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n < 0) return "";
  const s = Math.floor(n);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const two = (x) => String(x).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(r)}` : `${m}:${two(r)}`;
}

// "Video 7 — Hook test" -> 7. Also "Video #7", "video7". Null when there is no number.
export function videoNumber(...names) {
  for (const n of names) {
    const m = clean(n).match(/\bvideo\s*#?\s*(\d{1,3})\b/i);
    if (m) return Number(m[1]);
  }
  return null;
}

// SyncView numbers the videos of a batch itself and puts the team's own name behind that, so one video can carry two
// numbers: "Video 4 — Video 14, A study" is the batch's 4th video and the filming plan's Video 14 ("Video 4 — 14 - A
// study" too). This is the second number, or null when there is none or it is the same.
const LEAD = /^\s*video\s*#?\s*(\d{1,3})\b\s*(?:[—–:|,-]\s*)*/i;
export function namedNumber(...names) {
  const name = names.map(clean).find((n) => LEAD.test(n));
  if (!name) return null;
  const m = name.replace(LEAD, "").match(/^(?:video\s*#?\s*(\d{1,3})\b|(\d{1,3})\s+[—–:|-]\s)/i);
  const n = m ? Number(m[1] || m[2]) : null;
  return n === videoNumber(name) ? null : n;
}

// "Video 7 — Hook test" -> "Hook test"; "Video 6 — Video 6 - Short 3" -> "Short 3"; "Video 7" -> "".
// A different second number is part of the name: "Video 4 — Video 14, A study" -> "Video 14, A study".
export function titleOf(...names) {
  for (const n of names) {
    let t = clean(n);
    const num = videoNumber(t);
    for (let m = t.match(LEAD); m && Number(m[1]) === num; m = t.match(LEAD)) t = t.replace(LEAD, "").trim();
    if (t) return t;
  }
  return "";
}

// The video numbers asked for: [7, 8, 12], "7, 8 and 12", "7-9". Answers [] for none, null when unreadable.
export function parseVideos(raw) {
  if (raw == null || raw === "") return [];
  const parts = Array.isArray(raw) ? raw : [raw];
  const out = new Set();
  for (const p of parts) {
    if (typeof p === "number") {
      if (!Number.isInteger(p) || p < 1 || p > 999) return null;
      out.add(p);
      continue;
    }
    const text = clean(p);
    if (!text) continue;
    if (!/^[\d\s,;&+\-–to and]*$/i.test(text.replace(/video/gi, ""))) return null;
    const t = text.replace(/video/gi, "");
    for (const m of t.matchAll(/(\d{1,3})\s*(?:-|–|to)\s*(\d{1,3})|(\d{1,3})/gi)) {
      if (m[3]) { out.add(Number(m[3])); continue; }
      const a = Number(m[1]), b = Number(m[2]);
      if (b < a || b - a > MAX_VIDEOS) return null;
      for (let i = a; i <= b; i++) out.add(i);
    }
  }
  return [...out].filter((n) => n >= 1).sort((a, b) => a - b);
}

// Legacy note rules, the same ones the comment feedback reader uses
// (../production-comments/feedback.mjs, sourceComment): a note is deleted when
// deleted, is_deleted (true, 1, "true", "1", "yes") or deleted_at says so; done
// when done, resolved or resolved_at says so; a note stored in a *_tweaks
// column counts as a change request even when is_tweak is missing or false.
const truthy = (v) => v === true || v === 1 || ["true", "1", "yes"].includes(clean(v).toLowerCase());
export const noteDeleted = (n) => truthy(n.deleted) || truthy(n.is_deleted) || !!clean(n.deleted_at);
export const noteDone = (n) => truthy(n.done) || truthy(n.resolved) || !!clean(n.resolved_at);
export const LEGACY_AUTHOR = "Older note kept from before notes were per person";

// The card's notes: a JSON list in video_tweaks (older cards: tweaks). Plain
// text there is an older single note; it comes back as one change request,
// the way the Calendar shows it.
export function cardNotes(card) {
  const fromVideo = clean(card && card.video_tweaks);
  const field = fromVideo ? "video_tweaks" : "tweaks";
  const raw = fromVideo || clean(card && card.tweaks);
  if (!raw) return [];
  let list = null;
  if (raw.startsWith("[")) {
    try { const parsed = JSON.parse(raw); if (Array.isArray(parsed)) list = parsed; } catch { /* plain text below */ }
  }
  if (!list) {
    return [{ id: "", from: "SyncView card", who: LEGACY_AUTHOR, role: "", when: "", at: "", text: raw, tweak: true, round: null, done: false, reply_to: null, for_client: false, legacy_text: true }];
  }
  return list.filter((n) => n && typeof n === "object" && !noteDeleted(n) && !truthy(n.hidden)
    && (!clean(n.component) || clean(n.component) === "video") && clean(n.body)).map((n) => ({
    id: clean(n.id),
    from: "SyncView card",
    who: clean(n.author) || "someone",
    role: clean(n.role),
    when: time(n.created_at),
    at: clean(n.created_at),
    text: clean(n.body),
    // Stored in a *_tweaks column: a change request (same rule as the feedback reader).
    tweak: n.is_tweak === true || /_tweaks$/.test(field),
    round: Number.isInteger(n.round) ? n.round : null,
    done: noteDone(n),
    reply_to: clean(n.parent_id) || null,
    for_client: clean(n.audience) === "client",
  }));
}

function workItemNotes(rows) {
  return (rows || []).filter((c) => !c.deleted_at && clean(c.body) && (!c.component || c.component === "video")).map((c) => ({
    id: clean(c.id),
    native: clean(c.native_comment_id),
    from: "SyncLinear",
    who: clean(c.author_name) || "someone",
    role: clean(c.role),
    when: time(c.source_created_at || c.created_at),
    at: clean(c.source_created_at || c.created_at),
    text: clean(c.body),
    tweak: c.is_tweak === true,
    round: Number.isInteger(c.round) ? c.round : null,
    done: !!c.resolved_at,
    reply_to: clean(c.parent_id) || null,
    for_client: clean(c.audience) === "client",
  }));
}

// SyncMate has one Frame.io login, a person's, so Frame shows that person's name on everything posted through it.
// frame_comment opens each of those with a label: say who really wrote it. Only our own bots' labels count, so what a
// person wrote always keeps their name.
const FRAME_BOTS = ["ALFRED", BOT_LABEL, "Trial Bot", "Graphics Bot"];
export function frameAuthor(author, text) {
  const name = clean(author) || "a guest";
  const label = (clean(text).match(/^\[([^\]]{1,20})\]/) || [])[1] || "";
  const bot = FRAME_BOTS.find((b) => b.toLowerCase() === label.trim().toLowerCase());
  return bot ? `${bot} (a bot, posted through ${name}'s Frame.io login; ${name} did not write this)` : name;
}

function frameNotes(found) {
  const out = [];
  for (const c of (found && found.comments) || []) {
    // The edit bot's own comments (its question, "Done in v2") are not notes. A person's reply under one is, so then it stays.
    const own = isOwnComment(c.text);
    if (own && !(c.replies || []).some((r) => clean(r.text) && !isOwnComment(r.text))) continue;
    const at = c.time_seconds == null ? "" : clock(c.time_seconds);
    out.push({
      from: "Frame.io",
      who: frameAuthor(c.author, c.text),
      when: time(c.created_at),
      at: clean(c.created_at),
      time_in_video: at || null,
      seconds: c.time_seconds == null ? null : c.time_seconds,
      text: clean(c.text),
      done: c.done === true,
      replies: (c.replies || []).filter((r) => clean(r.text)).map((r) => ({ who: frameAuthor(r.author, r.text), when: time(r.created_at), text: clean(r.text) })),
      ...(own ? { written_by_edit_bot: "The bot wrote this comment itself. Only the replies are notes." } : {}),
    });
  }
  return out;
}

// SyncLinear keeps a copy of most card notes; show each note once.
function merge(card, linear) {
  const seen = new Set(card.map((n) => n.id).filter(Boolean));
  const extra = linear.filter((n) => !seen.has(n.id) && !(n.native && seen.has(n.native)));
  return [...card, ...extra].sort((a, b) => a.at.localeCompare(b.at)).map(({ native: _n, at: _a, ...n }) => n);
}

export const isFrame = (link) => /^https?:\/\/(f\.io|next\.frame\.io|app\.frame\.io|[a-z0-9-]+\.frame\.io)\//i.test(clean(link));
export const firstLink = (raw) => (clean(raw).match(/https?:\/\/[^\s<>"']+/) || [""])[0].replace(/[),.;]+$/, "");

// A batch name that reads like a throwaway or a test.
const THROWAWAY = /\b(test|tests|testing|demo|dummy|sandbox|scratch|throwaway|sample)\b/i;

export function batchLabel(b) {
  return b ? clean(b.name) || b.id : "no batch";
}

// The batches to choose from, one per line. Two with the same name also show their id, which works as the batch too.
export function batchList(list) {
  const shown = list.slice(0, 15);
  const twice = (b) => list.filter((x) => norm(batchLabel(x)) === norm(batchLabel(b))).length > 1;
  return shown.map((b) => `- ${batchLabel(b)}${twice(b) && b.id !== batchLabel(b) ? ` (batch: ${b.id})` : ""}`).join("\n");
}

// The batch asked for: its id, words from its name or date ("19 Oct", "October 2026"), or "latest".
export function pickBatches(all, asked) {
  const q = clean(asked);
  if (!q) return { list: all };
  if (/^(latest|newest|last|current)$/i.test(q)) return { list: all.slice(0, 1) };
  const exact = all.filter((b) => b.id === q || norm(b.name) === norm(q));
  if (exact.length) return { list: exact.slice(0, 1) };
  const words = q.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const hits = all.filter((b) => {
    const name = clean(b.name).toLowerCase();
    // A number is a whole number: "2 Dec" is not 12 Dec, 22 Dec or the 2 in 2026.
    const numbers = (name.match(/\d+/g) || []).map(Number);
    return words.every((w) => /^\d+(st|nd|rd|th)?$/.test(w) ? numbers.includes(parseInt(w, 10)) : name.includes(w) || (w.length >= 3 && name.split(/[^a-z0-9]+/).some((p) => p.startsWith(w) || w.startsWith(p) && p.length >= 3)));
  });
  if (hits.length === 1) return { list: hits };
  return hits.length ? { ask: hits } : { ask: all, none: true };
}

const fullName = (v) => `"${clean((v.item && v.item.title) || (v.card && v.card.name))}"`;

export async function videoCards(deps, args) {
  const a = args && typeof args === "object" ? args : {};
  if (!clean(a.client)) return "Give client: whose video notes? Send the client's name as SyncView shows it.";
  const found = await deps.findClient(clean(a.client));
  if (!found.plan) return `Which client? ${found.choices && found.choices.length ? "Options: " + found.choices.join(", ") : "No match."}`;
  const slug = found.plan.client_slug, name = found.plan.client_name;
  const wanted = parseVideos(a.videos);
  if (wanted === null) return 'Give videos as numbers, for example [7, 8, 12] or "7-9".';
  if (wanted.length > MAX_VIDEOS) return `At most ${MAX_VIDEOS} videos in one call. Ask for fewer, or for one batch at a time.`;

  const [batches, items, cards] = await Promise.all([deps.batches(slug), deps.deliverables(slug), deps.cards(slug)]);
  const byNew = (x, y) => clean(y.created_at).localeCompare(clean(x.created_at));
  const allBatches = [...batches].sort(byNew);
  const batchById = new Map(allBatches.map((b) => [b.id, b]));
  const cardById = new Map(cards.map((c) => [c.id, c]));
  // Cards that point back at each work item (a card can carry a stale link).
  const backTo = new Map();
  for (const c of cards) {
    const id = clean(c.video_deliverable_id);
    if (!id) continue;
    if (!backTo.has(id)) backTo.set(id, []);
    backTo.get(id).push(c);
  }

  // One entry per video work item (canceled and duplicate ones left out), plus
  // older cards that have no work item, so nothing SyncView shows is missed.
  // A card is joined to a work item only when the two point at each other:
  // the work item's card_id names the card AND the card's video_deliverable_id
  // names the work item. With no card_id, only a single card pointing back counts.
  const videos = [];
  for (const d of items) {
    if (d.kind !== "video" || d.status === "canceled" || d.status === "duplicate") continue;
    const back = backTo.get(d.id) || [];
    let card = null, cardProblem = "";
    if (clean(d.card_id)) {
      const c = cardById.get(clean(d.card_id));
      if (c && clean(c.video_deliverable_id) === d.id) card = c;
      else cardProblem = "The work item and its Calendar card do not point at each other, so the card's status, notes and edit link are left out. Check the card in SyncLinear.";
    } else if (back.length === 1) {
      card = back[0];
    } else if (back.length > 1) {
      cardProblem = "More than one Calendar card points at this work item, so none is used. Check the card in SyncLinear.";
    }
    const num = videoNumber(d.title, card && card.name);
    videos.push({ item: d, card, cardProblem, batch: batchById.get(d.batch_id) || null, num, named: namedNumber(d.title, card && card.name) });
  }
  for (const c of cards) {
    // Only cards with no work item at all; a card pointing at a work item is never shown on its own.
    if (clean(c.video_deliverable_id) || /archived/i.test(clean(c.status))) continue;
    const num = videoNumber(c.name);
    if (num === null) continue;
    videos.push({ item: null, card: c, cardProblem: "", batch: null, num, named: namedNumber(c.name) });
  }

  // post_id: the one video whose Calendar card has this id, whatever its batch name or number (batch names and video
  // numbers repeat across batches). Everything below then works on that single video.
  if (clean(a.post_id)) {
    const mine = videos.filter((v) => v.card && clean(v.card.id) === clean(a.post_id));
    if (!mine.length) return `No card with post_id ${clean(a.post_id)} for ${name}. Check the post_id, or ask by batch and video number.`;
    videos.length = 0;
    videos.push(...mine);
  }
  // Which batch: the one asked for; otherwise, for each number, the newest
  // batch that has it (a card with no work item counts as the newest).
  const picked = pickBatches(allBatches.filter((b) => videos.some((v) => v.batch === b)), a.batch);
  if (picked.ask) {
    const list = batchList(picked.ask);
    return `Which batch? ${clean(a.batch) ? `"${clean(a.batch)}" matches ${picked.none ? "none" : "more than one"}. ` : ""}${name}'s batches, newest first:\n${list || "- none"}`;
  }
  const inBatch = clean(a.batch) ? videos.filter((v) => picked.list.includes(v.batch)) : videos;
  // A video answers to both its numbers (see namedNumber).
  const answers = (v, n) => v.num === n || v.named === n;
  // Newest batch first; a card with no work item comes last.
  const rank = (v) => (v.batch ? allBatches.indexOf(v.batch) : allBatches.length);
  let chosen = [];
  const otherBatches = [];
  if (wanted.length) {
    // The newest batch that has any of the numbers; a number it lacks comes from the newest batch that has it.
    const main = [...inBatch].filter((v) => wanted.some((n) => answers(v, n))).sort((x, y) => rank(x) - rank(y))[0];
    // No batch asked for: do not silently pick when a number is in more than one batch,
    // or when the batch it would come from looks like a throwaway while a newer real one exists.
    if (!clean(a.batch) && main) {
      const withNum = (n) => [...new Set(inBatch.filter((v) => answers(v, n) && v.batch).map((v) => v.batch))];
      const several = wanted.filter((n) => withNum(n).length > 1);
      const looksTest = (b) => THROWAWAY.test(clean(b && b.name));
      const newerReal = main.batch && looksTest(main.batch) ? allBatches.filter((b) => allBatches.indexOf(b) < allBatches.indexOf(main.batch) && !looksTest(b)) : [];
      if (several.length || newerReal.length) {
        const options = [...new Set([...several.flatMap(withNum), ...newerReal, ...(newerReal.length ? [main.batch] : [])])].sort((x, y) => allBatches.indexOf(x) - allBatches.indexOf(y));
        const why = several.length ? `Video${several.length > 1 ? "s" : ""} ${several.join(", ")} ${several.length > 1 ? "are" : "is"} in more than one batch` : `The newest batch with video ${wanted.join(", ")} looks like a test batch, and ${name} has a newer one`;
        return `Which batch? ${why}. ${name}'s batches, newest first:\n${batchList(options)}\nAsk the person which one, then call again with batch.`;
      }
    }
    for (const n of wanted) {
      const hits = inBatch.filter((v) => answers(v, n)).sort((x, y) => rank(x) - rank(y) || Number(y.num === n) - Number(x.num === n));
      if (!hits.length) continue;
      const pick = hits.find((v) => v.batch === main.batch) || hits[0];
      // One number can fit several videos of a batch (one video's place, another's own name, or the same name twice):
      // show them all, never guess. Old cards with no batch are not one group, so there only the first is shown.
      const same = pick.batch ? hits.filter((v) => v.batch === pick.batch) : [pick];
      for (const v of same) if (!chosen.includes(v)) chosen.push(v);
      if (same.length > 1) otherBatches.push(`${same.length} videos answer to ${n} in ${batchLabel(pick.batch)}: ${same.map(fullName).join(" and ")}. All are shown; ask the person which one they mean before changing anything.`);
      if (pick.batch !== main.batch) otherBatches.push(`Video ${n} is not in ${batchLabel(main.batch)}; shown from ${batchLabel(pick.batch)}.`);
      const rest = [...new Set(hits.filter((v) => !same.includes(v)).map((v) => batchLabel(v.batch)))];
      if (rest.length) otherBatches.push(`Video ${n} is also in: ${rest.join("; ")} (pass batch to pick one).`);
    }
  } else {
    const batch = clean(a.batch) ? picked.list[0] : allBatches.find((b) => videos.some((v) => v.batch === b));
    chosen = inBatch.filter((v) => v.batch === batch).sort((x, y) => (x.num ?? 999) - (y.num ?? 999));
    if (chosen.length > MAX_VIDEOS) {
      otherBatches.push(`This batch has ${chosen.length} videos; the first ${MAX_VIDEOS} are shown. Ask for the rest by number.`);
      chosen = chosen.slice(0, MAX_VIDEOS);
    }
  }
  const missing = wanted.filter((n) => !chosen.some((v) => answers(v, n)));
  if (!chosen.length) {
    const from = clean(a.batch) ? picked.list[0] : allBatches.find((b) => videos.some((v) => v.batch === b && v.num !== null));
    const nums = wanted.length ? [...new Set(videos.filter((v) => v.batch === from && v.num !== null).flatMap((v) => (v.named === null ? [v.num] : [v.num, v.named])))].sort((x, y) => x - y) : [];
    const has = nums.length ? ` ${from ? batchLabel(from) : "The Calendar"} has video${nums.length > 1 ? "s" : ""} ${nums.join(", ")}.` : "";
    return `Could not find ${wanted.length ? `video${wanted.length > 1 ? "s" : ""} ${wanted.join(", ")}` : "any videos"} for ${name}${clean(a.batch) ? ` in ${batchLabel(picked.list[0])}` : ""}.${has} Check the numbers, or leave videos out to see the newest batch.`;
  }

  const comments = await deps.comments(chosen.map((v) => v.item && v.item.id).filter(Boolean));
  const byItem = new Map();
  for (const c of comments) {
    if (!byItem.has(c.deliverable_id)) byItem.set(c.deliverable_id, []);
    byItem.get(c.deliverable_id).push(c);
  }

  // Frame.io: notes with the time in the video, and a download link. A few at a
  // time, and never more than MAX_FRAMEIO per call.
  const wantFrame = a.frameio !== false && typeof deps.frameio === "function";
  const frameFor = new Map();
  const frameSkipped = [];
  if (wantFrame) {
    const todo = chosen.filter((v) => v.card && isFrame(firstLink(v.card.asset_url)));
    const now = todo.slice(0, MAX_FRAMEIO);
    for (const v of todo.slice(MAX_FRAMEIO)) frameSkipped.push(v.num);
    let at = 0;
    const worker = async () => {
      while (at < now.length) {
        const v = now[at++];
        try { frameFor.set(v, await deps.frameio(firstLink(v.card.asset_url))); } catch (e) { frameFor.set(v, { error: clean(e && e.message) || "Frame.io did not answer." }); }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }

  const out = chosen.map((v) => {
    const d = v.item, c = v.card, b = v.batch;
    const frame = frameFor.get(v);
    const edit = firstLink(c && c.asset_url) || firstLink(d && d.file_url);
    const notes = merge(cardNotes(c), workItemNotes(d ? byItem.get(d.id) : []));
    const fnotes = frame && !frame.error ? frameNotes(frame) : [];
    const card = {
      batch: batchLabel(b),
      video: v.num,
      ...(v.named === null ? {} : { named_video: v.named }),
      title: titleOf(d && d.title, c && c.name) || clean((d && d.title) || (c && c.name)),
      status: clean(c && c.video_status) || clean(c && c.status) || clean(d && d.status).replace(/_/g, " "),
      work_item_status: d ? clean(d.status).replace(/_/g, " ") : null,
      brief: clean(d && d.brief) || null,
      // Tweaks still to do: change requests not marked done, and every Frame.io note not marked done.
      open_tweaks: notes.filter((n) => n.tweak && !n.done).length + fnotes.filter((n) => !n.done).length,
      notes,
      frameio_notes: fnotes,
      latest_edit: edit || null,
      raw_footage: firstLink(b && b.footage_folder_url) || null,
      filming_doc: firstLink(b && b.filming_doc_url) || null,
      syncview_card: c ? `${SYNCVIEW}/#calendar/${encodeURIComponent(slug)}/${encodeURIComponent(c.id)}` : null,
      synclinear: d ? `${SYNCVIEW}/?prod=1&d=${encodeURIComponent(d.id)}#production` : null,
      download: null,
    };
    if (v.cardProblem) card.card_problem = v.cardProblem;
    if (frame && frame.error) card.frameio_problem = frame.error;
    else if (frame && frame.comments_error) card.frameio_problem = "The Frame.io notes could not be read this time; the video link still works.";
    else if (frame && frame.comments_truncated) card.frameio_problem = `This video has more than ${fnotes.length} Frame.io notes; only the first ${fnotes.length} are listed. Open latest_edit in Frame.io to see the rest.`;
    if (frame && frame.video) {
      const r = frame.video.renditions || {};
      card.download = {
        edit_video: r.original || r.high_quality || frame.video.url || null,
        edit_video_small: r.efficient || null,
        file_name: clean(frame.video.name) || null,
        link_expires: clean(frame.video.expires_at) || null,
      };
    }
    return card;
  });

  const how = [
    "How to get the files: download.edit_video is a direct download of the latest edit from Frame.io (it expires; ask for the card again for a fresh one).",
    "raw_footage is a Google Drive (or Dropbox) folder: open it in the browser and download the clips, or use the Google Drive connector to list and download them.",
    "For one shared file (not a folder), import_file turns its Drive or Dropbox link into a direct link.",
    "The script is usually in the brief; if not, read it from the filming plan with client_filming_plan.",
  ].join(" ");
  const notes = [...otherBatches];
  if (missing.length) notes.push(`Not found: video${missing.length > 1 ? "s" : ""} ${missing.join(", ")}${clean(a.batch) ? ` in ${batchLabel(picked.list[0])}` : ""}.`);
  if (frameSkipped.length) notes.push(`Frame.io notes were read for the first ${MAX_FRAMEIO} videos only; ask again for video${frameSkipped.length > 1 ? "s" : ""} ${frameSkipped.join(", ")} to get theirs.`);
  if (a.frameio === false) notes.push("Frame.io was not asked (frameio false): no time-stamped notes and no download link.");

  const head = `${name}: ${out.length} video card${out.length > 1 ? "s" : ""} from SyncView (read only).`;
  const body = { client: name, save_to_profile: SAVE_REMINDER, videos: out, how_to_download: how, ...(notes.length ? { notes: notes } : {}) };
  let text = JSON.stringify(body, null, 1);
  if (head.length + text.length > MAX_CHARS) {
    // Too long: keep every card, drop the longest note texts first, and say so.
    const cut = [];
    for (const v of out) {
      for (const n of [...v.notes, ...v.frameio_notes]) if (n.text.length > 600) { n.text = n.text.slice(0, 600) + " [cut]"; if (!cut.includes(v.video)) cut.push(v.video); }
      if (v.brief && v.brief.length > 3000) { v.brief = v.brief.slice(0, 3000) + " [cut]"; if (!cut.includes(v.video)) cut.push(v.video); }
    }
    body.notes = [...(body.notes || []), `Some long notes or briefs were shortened (marked [cut]) for video${cut.length > 1 ? "s" : ""} ${cut.join(", ")}; ask for one video at a time to read them in full.`];
    text = JSON.stringify(body, null, 1);
    if (head.length + text.length > MAX_CHARS) {
      // Still too long: leave out the notes already marked done, and say so.
      for (const v of out) {
        v.notes = v.notes.filter((n) => !n.done);
        v.frameio_notes = v.frameio_notes.filter((n) => !n.done);
      }
      body.notes.push("Notes already marked done were left out for length; ask for one video at a time to see them.");
      text = JSON.stringify(body, null, 1);
      // Still too long: keep the newest notes of the longest list, and count what was left out.
      while (head.length + text.length > MAX_CHARS) {
        const v = [...out].sort((x, y) => (y.notes.length + y.frameio_notes.length) - (x.notes.length + x.frameio_notes.length))[0];
        const total = v.notes.length + v.frameio_notes.length;
        if (total === 0) break;
        const drop = Math.max(1, Math.ceil(total / 4));
        const fromNotes = Math.min(drop, v.notes.length);
        v.notes = v.notes.slice(fromNotes);
        v.frameio_notes = v.frameio_notes.slice(0, Math.max(0, v.frameio_notes.length - (drop - fromNotes)));
        v.older_notes_left_out = (v.older_notes_left_out || 0) + drop;
        if (!body.notes.some((n) => n.startsWith("Older notes were left out"))) body.notes.push("Older notes were left out for length (older_notes_left_out says how many); ask for one video at a time, or open the card in SyncView to read them.");
        text = JSON.stringify(body, null, 1);
      }
    }
  }
  return `${head}\n${text}`;
}

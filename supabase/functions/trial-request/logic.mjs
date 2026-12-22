// trial-request: the Make trial reels button on an approved video card (Sidney, 2026-12-03).
// Plain JavaScript with no Deno parts, so the rules are unit tested (test/trial-request-logic.js).
//
// A staff page asks for trial reels of a card's approved video: one studio_trial_requests row (the same queue the
// studio_action "request_trials" writes), which the trial reels bot picks up. The card shows that row's state.
// The server decides the video link from the card (never the page): the video sub-issue's file_url, else the card's
// asset_url, the link Production and the card show. A card whose Video is not Approved is refused.

export const FN = "trial-request";
export const ACTIONS = ["status", "create"];
// change_wake: called only by the database trigger zzz_trial_change_wake (vault key, not a staff key); see below.
export const WAKE_ACTION = "change_wake";
export const OPEN = ["queued", "working"];
export const MAX_CARDS = 60;

export const clean = (v, max) => String(v == null ? "" : v).trim().slice(0, max);

export function validLink(s) {
  if (!/^https?:\/\/\S+$/i.test(s) || s.length > 2000) return false;
  try { const u = new URL(s); return (u.protocol === "http:" || u.protocol === "https:") && !!u.hostname; } catch { return false; }
}

// The card's one video link: the sub-issue's file, else the card's own link. "" when neither is a web link.
export function cardLink(card, deliverable) {
  const sub = clean(deliverable && deliverable.file_url, 2001);
  if (sub && validLink(sub)) return sub;
  const own = clean(card && card.asset_url, 2001);
  return own && validLink(own) ? own : "";
}

export function approved(card) {
  return !!card && clean(card.video_status, 40) === "Approved";
}

export function versionsOf(v) {
  if (v == null || v === "") return 3;
  const n = Number(v);
  return Number.isInteger(n) && n >= 2 && n <= 6 ? n : null;
}

// What the card shows for its newest request row: null (the button), or the state the chip draws.
export function shapeOf(row) {
  if (!row) return null;
  const status = clean(row.status, 20).toLowerCase();
  if (!["queued", "working", "done", "failed"].includes(status)) return null; // cancelled: the button again
  const out = { id: clean(row.id, 60), status, versions: Number(row.versions) || 3, created_at: row.created_at || null };
  if (status === "done") out.result_link = validLink(clean(row.result_link, 2001)) ? clean(row.result_link, 2000) : null;
  if (status === "failed") out.error = clean(row.error, 500) || "Something went wrong.";
  return out;
}

// The newest row for each link (rows may come in any order).
export function newestByLink(rows) {
  const by = {};
  for (const r of rows || []) {
    const link = clean(r && r.video_link, 2001);
    if (!link) continue;
    const have = by[link];
    if (!have || String(r.created_at || "") > String(have.created_at || "")) by[link] = r;
  }
  return by;
}

// The request a card shows (Connector report, 4 Dec 2026: after a retried run the card kept the first run's Frame link).
// It is the newest of the rows made for this card (post_id) and of the older rows that carry no card id but this card's
// video link. A row made for another card with the same link is never this card's. So a newer request for this card,
// such as a retry with its own result_link, replaces the earlier one's state and Frame link on the card.
export function rowForCard(postId, link, rows) {
  const id = clean(postId, 120);
  let best = null;
  for (const r of rows || []) {
    if (!r) continue;
    const pid = clean(r.post_id, 120);
    const mine = pid ? pid === id : !!link && clean(r.video_link, 2001) === link;
    if (mine && (!best || String(r.created_at || "") > String(best.created_at || ""))) best = r;
  }
  return best;
}

// The request row a create writes. requested_by is the signed-in staff member's name as the page sends it.
// post_id: the card the request is for, so the bot attaches its versions to that card (column added 4 Dec 2026).
export function requestRow({ clientName, link, versions, actor, postId }) {
  const row = { requested_by: clean(actor, 120) || null, client: clean(clientName, 80), video_link: link, note: null, versions, status: "queued" };
  const id = clean(postId, 120);
  if (id) row.post_id = id;
  return row;
}

// Before the post_id column exists the insert is refused for that column; the row is then written without it.
export function missingPostIdColumn(error) {
  const text = String((error && (error.message || error.details || error.hint)) || "");
  const code = String((error && error.code) || "");
  return /post_id/.test(text) && (code === "42703" || code === "PGRST204" || /column|schema cache/i.test(text));
}

export function withoutPostId(row) {
  const out = Object.assign({}, row);
  delete out.post_id;
  return out;
}

// THE CLAUDE TRIAL BOT (AI editor lane, 4 Dec 2026). A new request wakes the bot's Claude routine once: one POST to
// the routine's fire URL (secrets CLAUDE_TRIAL_BOT_URL and CLAUDE_TRIAL_BOT_TOKEN) with a short text naming the request.
// The routine has no duplicate guard, so it is never retried. Only the test client by default; the secret
// CLAUDE_TRIAL_BOT_CLIENTS (comma list of slugs, or "all") widens it without a code change.
export { BOT_DEFAULT_CLIENTS, botWanted } from "../_shared/trial-maker.mjs";
export function botText(row) {
  const r = row || {};
  return clean("New SyncView trial request " + (clean(r.id, 60) || "(no id)") + ": " + (clean(r.client, 80) || "unknown client") + ", "
    + (Number(r.versions) || 3) + " versions of " + (clean(r.video_link, 2000) || "(no link)")
    + (clean(r.post_id, 120) ? ", card " + clean(r.post_id, 120) : "") + (clean(r.requested_by, 120) ? ", asked by " + clean(r.requested_by, 120) : "") + ".", 4000);
}
// What one call's answer means, for the log line (never retried whatever it is).
export function botOutcome(status) {
  if (status >= 200 && status < 300) return "sent";
  if (status === 429) return "daily_cap";
  return "status_" + status;
}

// CHANGE NOTES WAKE THE TRIAL BOT (owner, 18 Dec 2026). A version of a trial card moved to "change asked" (by the SMM,
// Kasper, the client or, later, a review bot: anyone) wakes the trial bot once, which makes the new cut from the note.
// One wake per card per burst: a reviewer who asks changes on B and C one after the other wakes it once (the bot takes
// every open change of the card). A thumbnail-only change is not the trial bot's job; version A is the editor's own
// video, so a change on A is not either; and a version a person made goes back to that person (Sidney, 21 Dec 2026).
export const WAKE_WINDOW_MS = 10 * 60 * 1000;
// The open change on a version's own video, on a card whose versions carry their parts; undefined on an older card, which has none.
const videoChange = (v) => {
  const parts = v && v.parts && typeof v.parts === "object" && !Array.isArray(v.parts) && Object.keys(v.parts).length ? v.parts : null;
  return parts ? (parts.video && parts.video.change) || null : undefined;
};
export function changeWanted(v) {
  if (!v || clean(v.status, 20) !== "change asked") return "not_change_asked";
  if (!clean(v.post_id, 120)) return "no_card";
  if (clean(v.letter, 1).toUpperCase() === "A") return "version_a";
  if (clean(v.change_part, 20).toLowerCase() === "thumbnail") return "thumbnail_only";
  if (videoChange(v) === null) return "no_video_change";
  return "";
}
// Another version of the same card already asked within the window, before this one: that one woke the bot. (Siblings: the bot's own.)
const askedAt = (v) => Date.parse(clean((videoChange(v) || {}).at || (v && v.change_at), 40));
export function wokenBy(v, siblings) {
  const at = askedAt(v);
  if (!Number.isFinite(at)) return null;
  for (const s of siblings || []) {
    if (!s || s.id === v.id || changeWanted(s)) continue;
    const t = askedAt(s);
    if (Number.isFinite(t) && (t < at || (t === at && String(s.id) < String(v.id))) && at - t <= WAKE_WINDOW_MS) return clean(s.letter, 1);
  }
  return null;
}
// Who asked and what they wrote: on a v2 card the change sits in parts.<part>.change, and change_note stays empty.
export function changeOf(v) {
  const top = { by: clean(v && v.change_by, 40), note: clean(v && v.change_note, 300) };
  if (top.note) return top;
  const parts = v && v.parts && typeof v.parts === "object" && !Array.isArray(v.parts) ? v.parts : null;
  if (!parts) return top;
  const want = clean(v.change_part, 20).toLowerCase();
  const order = [want, "video", ...Object.keys(parts)].filter((k, i, a) => k && a.indexOf(k) === i);
  for (const k of order) {
    const c = parts[k] && parts[k].change;
    if (c && typeof c === "object" && clean(c.note, 300)) return { by: top.by || clean(c.by, 40), note: clean(c.note, 300) };
  }
  return top;
}
// `people`: the letters with a change asked that a person made, which the bot leaves alone.
export function changeText({ postId, client, cardName, letter, by, note, people }) {
  const mine = people || [], many = mine.length > 1;
  const not = mine.length ? ", but not version" + (many ? "s " : " ") + mine.join(", ") + ": a person made " + (many ? "those" : "it") : "";
  return clean("Trial reel change asked on card " + (clean(postId, 120) || "(no card)") + ": " + (clean(client, 80) || "unknown client") + ", "
    + (clean(cardName, 200) || "untitled card") + ", version " + (clean(letter, 1) || "?") + (clean(by, 40) ? " (asked by " + clean(by, 40) + ")" : "")
    + (clean(note, 300) ? ": \"" + clean(note, 300) + "\"" : "") + ". Do the CHANGE JOB: every version of this card with a change asked" + not + ".", 4000);
}

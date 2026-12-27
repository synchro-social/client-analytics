// A POST NEVER FAILS IN SILENCE. What Today and the Calendar are told about posts that did not go out, beside the cards
// whose post failed (failedCards in card-upload.mjs). No network and no database here; test/posts-told.js drives it.
//
//  1. NO ANSWER. Post For Me can take a post and never say how it went: no result comes, and asking gives nothing. The row
//     then stands at "processing" for good. After NO_ANSWER_MS it is told as not gone out, in words that say it is not known.
//     The row itself is not changed, so an answer that does come still settles it.
//  2. NO CARD. A post made from a file belongs to no card, so it was on no list but the Post page's own.
//
// Only posts due from TOLD_FROM on: what was already over when this went live is not brought up again.
import { findClientProfile, OPEN } from "./tiktok-queue.mjs";

export const TOLD_FROM = Date.parse("2026-12-27T00:00:00Z");
export const NO_ANSWER_MS = 3 * 3600000;   // the Post page's own limit (300 TK_OVERDUE_MS)
export const NO_ANSWER_MSG = "No answer about this post, so it could not be confirmed. Look at the account before you post it again.";
export const LOOSE_DAYS = 5;               // how long a post without a card is told
const ASK_EVERY_MS = 10 * 60000;
const NETWORKS = new Set(["instagram", "facebook", "youtube", "linkedin", "tiktok"]);

const clean = (v) => String(v == null ? "" : v).trim();
const at = (v) => Date.parse(clean(v)) || 0;
const optionsOf = (row) => (row && (row.options || row.options_json)) || {};
const isOpen = (status) => OPEN.includes(clean(status));
export const dueOf = (row) => Math.max(at(row && row.scheduled_for), at(row && row.created_at));
// Every network's own part of a row, after the row's first network.
const partsOf = (o) => [o.facebook, ...Object.values(o.networks || {})].filter(Boolean);

/** Due, with a network that has not answered, and not asked about lately: worth asking Post For Me. */
export function worthAsking(row, nowMs) {
  const due = dueOf(row);
  if (due > nowMs - 2 * 60000 || due < nowMs - LOOSE_DAYS * 86400000 || nowMs - at(row.last_checked_at) < ASK_EVERY_MS) return false;
  return clean(row.status) !== "cancelled" && [row.status, ...partsOf(optionsOf(row)).map((p) => p.status)].some(isOpen);
}

/** The database filter for posts that are due while a network has not answered. `parts`: where the row keeps the status of
 *  each network after its first one, as ["options->facebook"]. */
export const unansweredFilter = (nowMs, parts = []) => ["status", ...parts.map((p) => p + "->>status")]
  .map((field) => `${field}.in.(${OPEN})`)
  .flatMap((open) => [`and(${open},scheduled_for.is.null)`, `and(${open},scheduled_for.lte.${new Date(nowMs).toISOString()})`]).join(",");

/** The row as it is told: each network that never answered counts as not gone out. The same row when there is none. */
export function sayNoAnswer(row, nowMs) {
  const due = dueOf(row);
  if (due < TOLD_FROM || due + NO_ANSWER_MS > nowMs || clean(row.status) === "cancelled") return row;
  const o = optionsOf(row);
  if (![row.status, ...partsOf(o).map((p) => p.status)].some(isOpen)) return row;
  const say = (part) => (part && isOpen(part.status) ? { ...part, status: "failed", error: NO_ANSWER_MSG } : part);
  const next = say(row), key = row.options ? "options" : "options_json";
  const told = { ...o };
  if (o.facebook) told.facebook = say(o.facebook);
  if (o.networks) told.networks = Object.fromEntries(Object.entries(o.networks).map(([k, p]) => [k, say(p)]));
  return { ...next, [key]: told };
}

const words = (row) => clean(row.title).replace(/\s+/g, " ").toLowerCase();
const firstLine = (row) => { const s = clean(row.title).split(/\r?\n/)[0].trim(); return s.length > 80 ? s.slice(0, 79).trim() + "…" : s; };

/** For Today: posts made from a file that did not go out, { client, id, side, name, nets }. `rows`: { instagram, tiktok },
 *  every post without a card of the last days, already through sayNoAnswer. `lines(row, side)`: one line per network.
 *  It ends when the same words went out there after it, when somebody says "Done", or after LOOSE_DAYS. */
export function looseFailed(rows, profiles, lines, nowMs) {
  const out = [];
  for (const side of ["instagram", "tiktok"]) {
    const all = (rows[side] || []).filter((r) => !clean(optionsOf(r).card_id));
    for (const row of all) {
      const due = dueOf(row);
      if (due < TOLD_FROM || due > nowMs || due + LOOSE_DAYS * 86400000 < nowMs) continue;
      if (at(optionsOf(row).seen) > at(row.updated_at)) continue;   // a failure after "Done" is a new one
      const again = (n) => all.some((r) => r !== row && at(r.created_at) > at(row.created_at) && clean(r.client) === clean(row.client) && words(r) === words(row)
        && lines(r, side).some((m) => m.name === n.name && !["failed", "cancelled"].includes(m.status)));
      const nets = lines(row, side).filter((n) => NETWORKS.has(n.name) && n.status === "failed" && !again(n));
      const profile = nets.length ? findClientProfile(profiles, row.client) : null;
      if (profile) out.push({ client: profile.slug, id: clean(row.id), side, name: firstLine(row), nets });
    }
  }
  return out;
}

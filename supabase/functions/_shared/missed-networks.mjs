// A VIDEO WENT OUT, BUT NOT EVERYWHERE (Sidney, 29 Dec 2026). A client's videos were scheduled for TikTok and never for
// LinkedIn, eleven times in a row, and nobody saw it: a card says Posted without looking at each network.
// Used by instagram-upload, for Today and for the lists of the Post page. No network and no database here;
// test/missed-networks.js drives it.
//
// A video is every post with the same card, or with the same words. A network is missing on it when all of this holds:
//  - the client has an account there, and it is a network they USE: at least MIN_USED other videos went there (or are set
//    to) in the last USED_DAYS, and that is at least one in SHARE of their videos since the first of those. An account
//    that is connected and not used never warns, and neither does an Instagram that is mostly posted by hand, on the phone.
//    A video from before the first of those does not count;
//  - no post of the video is there: not out, not scheduled, not failed ("Didn't go out" tells that one);
//  - nobody said it is skipped.
// Trial reels and photo posts are left out: a trial with the same words does not stand in for the video on Instagram. A video posted by hand has no post here, so nothing is said about it.
import { noteOn, rowNets } from "./card-upload.mjs";
import { findClientProfile } from "./tiktok-queue.mjs";
import { NETWORK_SLOTS } from "./postforme-accounts.mjs";

const DAY = 86400000;
export const USED_DAYS = 45;
export const MIN_USED = 3;
export const SHARE = 3;
export const TELL_AFTER_MS = 12 * 3600000;   // the other network often follows by hand, the same day
export const TELL_DAYS = 14;
/** Only videos that went out from here on: what was missed before this went live is not brought up again. */
export const MISSED_FROM = Date.parse("2026-12-30T00:00:00Z");

const clean = (v) => String(v == null ? "" : v).trim();
const at = (v) => Date.parse(clean(v)) || 0;
const optionsOf = (row) => (row && (row.options || row.options_json)) || {};
const dueOf = (row) => at(row.scheduled_for) || at(row.posted_at) || at(row.created_at);
const words = (v) => clean(v).replace(/\s+/g, " ").toLowerCase();
const firstLine = (v) => words(clean(v).split(/\r?\n/)[0]);
const isTrial = (row) => !!clean(optionsOf(row).trial_reel_type);
const isPhoto = (row) => optionsOf(row).placement === "timeline" || (Array.isArray(row.media) && row.media.some((m) => /\.(jpe?g|png|webp)(\?|$)/i.test(clean(m && m.url))));
const GONE = ["cancelled", "canceled"];

export function hasAccount(profile, network) {
  const slot = NETWORK_SLOTS[network];
  if (!slot || !profile) return false;
  return !!clean(slot.field === "postforme_account_id" ? profile[slot.field] : profile.extra && profile.extra[slot.field]);
}

/* The posts of one client, gathered into videos. The same card, or the same words within TELL_DAYS. An Instagram caption is
   often the TikTok one with more under it, so the same first line within four days counts too, once it is long enough. */
function videosOf(rows) {
  const videos = [];
  for (const row of rows) {
    const o = optionsOf(row), card = clean(o.card_id), said = words(row.title), line = firstLine(row.title), due = dueOf(row);
    const same = (v) => v.rows.some((r) => {
      const theirs = clean(optionsOf(r).card_id);
      if (card && theirs) return card === theirs;
      const gap = Math.abs(dueOf(r) - due);
      return !!said && ((words(r.title) === said && gap <= TELL_DAYS * DAY) || (line.length >= 20 && firstLine(r.title) === line && gap <= 4 * DAY));
    });
    const mine = videos.filter(same), into = mine[0] || { rows: [] };
    into.rows.push(row);
    for (const other of mine.slice(1)) { into.rows.push(...other.rows); videos.splice(videos.indexOf(other), 1); }
    if (!mine.length) videos.push(into);
  }
  return videos;
}

/** Every video of the last weeks that misses a network: { client, key, card, name, words, nets, missing, out, at }.
 *  `rows`: { instagram, tiktok }. `key`: { side, id }, the post a skip is kept on. `nets`: where it is, one line per network.
 *  `out`: it went out somewhere, long enough ago for Today to say so. */
export function missedNetworks(rows, profiles, nowMs, from = MISSED_FROM) {
  const byClient = new Map(), sideOf = new Map();
  for (const side of ["instagram", "tiktok"]) for (const row of rows[side] || []) {
    const profile = findClientProfile(profiles, optionsOf(row).card_client || row.client) || findClientProfile(profiles, row.client);
    if (!profile || isTrial(row) || GONE.includes(clean(row.status)) || dueOf(row) < nowMs - USED_DAYS * DAY) continue;
    sideOf.set(row, side);
    const mine = byClient.get(profile.slug) || { profile, rows: [] };
    mine.rows.push(row);
    byClient.set(profile.slug, mine);
  }
  const found = [];
  for (const { profile, rows: mine } of byClient.values()) {
    const videos = videosOf(mine).map((v) => {
      const lines = v.rows.flatMap((row) => rowNets(row, sideOf.get(row))).filter((n) => !GONE.includes(n.status));
      const good = lines.filter((n) => n.status !== "failed");
      return {
        rows: v.rows, lines, good, on: new Set(lines.map((n) => n.name)), went: new Set(good.map((n) => n.name)),
        skipped: new Set(v.rows.flatMap((row) => optionsOf(row).skipped || [])),
        at: Math.min(...v.rows.map(dueOf)), counts: !v.rows.some(isPhoto),
      };
    }).filter((v) => v.counts);
    const uses = (network, but) => {
      const others = videos.filter((v) => v !== but && v.good.length), there = others.filter((v) => v.went.has(network));
      if (there.length < MIN_USED) return false;
      const first = Math.min(...there.map((v) => v.at));
      if (but.at < first) return false;
      return there.length * SHARE >= others.filter((v) => v.at >= first).length;
    };
    for (const v of videos) {
      if (!v.good.length) continue;
      const missing = Object.keys(NETWORK_SLOTS).filter((n) => hasAccount(profile, n) && !v.on.has(n) && !v.skipped.has(n) && uses(n, v));
      if (!missing.length) continue;
      const nets = [...new Map(v.good.sort((a, b) => at(a.made) - at(b.made)).map((n) => [n.name, n])).values()];
      const posted = nets.filter((n) => n.status === "posted").map((n) => at(n.posted) || at(n.due) || at(n.made));
      const went = posted.length ? Math.min(...posted) : 0;
      if (went ? went < from || went < nowMs - TELL_DAYS * DAY : !nets.some((n) => (at(n.due) || at(n.made)) > nowMs - TELL_DAYS * DAY)) continue;
      const lead = v.rows.find((r) => clean(r.status) === "posted") || v.rows[0], line = clean(lead.title).split(/\r?\n/)[0].trim();
      found.push({
        client: profile.slug, key: { side: sideOf.get(lead), id: clean(lead.id) }, posts: v.rows.map((r) => clean(r.id)),
        card: clean((v.rows.map(optionsOf).find((o) => clean(o.card_id)) || {}).card_id),
        name: line.length > 80 ? line.slice(0, 79).trim() + "…" : line, words: words(lead.title), nets, missing,
        out: !!went && went + TELL_AFTER_MS <= nowMs, at: new Date(went || v.at).toISOString(),
      });
    }
  }
  return found;
}

/** Puts the Calendar card behind each video: its own, or the client's only card with exactly these words. `cards`: { client,
 *  id, name, status, sample, caption, caption_alt }. The words stay here: no caption goes back to the page twice. */
export function withCards(found, cards) {
  return found.map(({ words: said, ...f }) => {
    const mine = (cards || []).filter((c) => c.client === f.client);
    const same = f.card ? mine.filter((c) => c.id === f.card)
      : mine.filter((c) => clean(c.sample) !== "1" && clean(c.status).toLowerCase() !== "archived" && !!said && [c.caption, c.caption_alt].some((t) => words(t) === said));
    const card = same.length === 1 ? same[0] : null;
    return { ...f, card: card ? card.id : "", name: (card && clean(card.name)) || f.name };
  });
}

/** "Skip": these networks are left out of this video on purpose, or it was posted there by hand. Kept on the post. */
export async function skipNetworks(db, row, networks) {
  const names = (Array.isArray(networks) ? networks : []).map(clean).filter((n) => Object.hasOwn(NETWORK_SLOTS, n));
  if (!names.length) return false;
  return noteOn(db, row, { skipped: [...new Set([...(optionsOf(row).skipped || []), ...names])] });
}

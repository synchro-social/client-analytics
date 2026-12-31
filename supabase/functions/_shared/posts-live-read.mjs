// What a page may know about the live posts of one client: per card the address of the post on Instagram and TikTok, and its
// numbers with the day they were counted. Nothing else leaves: not that a post is missing, not why, not that two posts fit one card (that card is left out).
const LIVE_HOST = { instagram: /^https:\/\/(www\.)?instagram\.com\//, tiktok: /^https:\/\/(www\.)?tiktok\.com\// };

export const READ_COLUMNS = "card_id,network,state,reason,url,views,likes,comments,checked_at";

// The daily check first ran on 31 Dec 2026, 14:00 UTC. What stands from before it are December's links with the numbers of the
// Monday after each post, days or weeks old: the link leaves, those numbers do not, until a daily check has counted them again.
const FIRST_CHECK = Date.parse("2026-12-31T14:00:00Z");

export function publicResults(rows) {
  const live = {}, stats = {};
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || r.state !== "found" || r.reason || !r.card_id || !LIVE_HOST[r.network]?.test(String(r.url || ""))) continue;
    (live[r.card_id] ||= {})[r.network] = r.url;
    const said = Object.fromEntries(["views", "likes", "comments"].filter((k) => r[k] != null && Number.isFinite(Number(r[k])) && Number(r[k]) >= 0).map((k) => [k, Number(r[k])]));
    if (Object.keys(said).length && Date.parse(r.checked_at) >= FIRST_CHECK) (stats[r.card_id] ||= {})[r.network] = { ...said, day: new Date(r.checked_at).toISOString().slice(0, 10) };
  }
  return { live, stats };
}

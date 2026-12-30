// What a page may know about the live posts of one client: per card the address of the post on Instagram and TikTok, and its
// numbers. Nothing else leaves: not that a post is missing, not why, not that two posts fit one card (that card is left out).
const LIVE_HOST = { instagram: /^https:\/\/(www\.)?instagram\.com\//, tiktok: /^https:\/\/(www\.)?tiktok\.com\// };

export const READ_COLUMNS = "card_id,network,state,reason,url,views,likes,comments";

export function publicResults(rows) {
  const live = {}, stats = {};
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || r.state !== "found" || r.reason || !r.card_id || !LIVE_HOST[r.network]?.test(String(r.url || ""))) continue;
    (live[r.card_id] ||= {})[r.network] = r.url;
    const said = Object.fromEntries(["views", "likes", "comments"].filter((k) => r[k] != null && Number.isFinite(Number(r[k])) && Number(r[k]) >= 0).map((k) => [k, Number(r[k])]));
    if (Object.keys(said).length) (stats[r.card_id] ||= {})[r.network] = said;
  }
  return { live, stats };
}

// DID A POST REALLY GO LIVE? (the owner, 30 Dec 2026; docs/ops/repairs/2026-12-31-posts-really-live.md). A card says Posted because
// somebody, or a timer, said so. This compares the cards of the last days with what is on the client's public page. Pure
// rules, no network and no database: robot-posts-live drives them, test/posts-live.js proves them.
//
// What the paid source shows is not the whole page: it holds the newest 10 to 12 posts, leaves out some public TikToks, and
// never shows stories or trial reels. A client also deletes posts. So the answer is one of:
//   found      a post with the card's words, within DAYS_APART days. Its address is the live link.
//   gone       it was found on an earlier day and is not on the page now.
//   not_found  the page reaches back past the card's day, nothing on it fits, and (TikTok) the public embed page agrees.
//   unsure     anything else, with a reason. Nobody is ever told about these.
const DAY = 86400000;
export const LOOK_BACK_DAYS = 10;
export const DAYS_APART = 5;
export const SAME = 0.7;          // this part of the public words must be in the card's words
export const MIN_WORDS = 4;       // fewer words prove nothing
export const PER_TICK = 4;

const clean = (v) => String(v == null ? "" : v).trim();
const dayMs = (d) => Date.parse(clean(d).slice(0, 10) + "T12:00:00Z");
export const wordsOf = (v) => (clean(v).normalize("NFKD").replace(/\p{M}/gu, "").replace(/https?:\/\/\S+/g, " ").toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);

/** How much of the public words are in the card's words, 0 to 1. Counted, so a repeated word does not count twice. */
export function likeness(publicText, cardText) {
  const said = wordsOf(publicText), have = new Map();
  if (said.length < MIN_WORDS) return 0;
  for (const w of wordsOf(cardText)) have.set(w, (have.get(w) || 0) + 1);
  let hit = 0;
  for (const w of said) if (have.get(w) > 0) { hit++; have.set(w, have.get(w) - 1); }
  return hit / said.length;
}

/** The page reaches back to here (ms), or null. Pinned posts stand first with an old date and say nothing about the reach. */
export function reachOf(posts) {
  const at = posts.map((p) => Date.parse(p.posted_at)).filter(Number.isFinite);
  while (at.length > 1 && at[0] < Math.max(...at.slice(1))) at.shift();
  return at.length ? Math.min(...at) : null;
}

/** TikTok's own embed page: { posts } or { error_class }. The day of a video is in its number (the first 32 bits). */
export function readTiktokEmbed(status, html, handle) {
  if (status === 429) return { error_class: "rate_limited" };
  if (status >= 400) return { error_class: status === 404 ? "not_found" : "provider_error" };
  const m = /<script id="__FRONTITY_CONNECT_STATE__" type="application\/json"[^>]*>([\s\S]*?)<\/script>/.exec(clean(html));
  let pages = null;
  try { pages = JSON.parse(m[1]).source.data; } catch (_e) { return { error_class: "unexpected_shape" }; }
  const page = Object.values(pages || {}).find((p) => p && Array.isArray(p.videoList));
  if (!page || page.isError) return { error_class: "unexpected_shape" };
  const posts = [];
  for (const v of page.videoList) {
    const id = clean(v && v.id);
    if (!/^\d{15,20}$/.test(id) || v.privateItem) continue;
    posts.push({ url: `https://www.tiktok.com/@${clean(handle).replace(/^@/, "")}/video/${id}`, title: clean(v.desc) || null, posted_at: new Date(Number(BigInt(id) >> 32n) * 1000).toISOString() });
  }
  return { posts };
}

// The numbers a page gave for a post. Null is "the page did not say", never zero.
const NUMBERS = ["views", "likes", "comments"];
// All from one day: what the page says now, or, when it says no number at all, what was known. Never a mix under one date.
const counted = (p) => NUMBERS.some((k) => Number.isFinite(p && p[k]));
const numbersOf = (p, before = {}) => Object.fromEntries(NUMBERS.map((k) => [k, (counted(p) ? (Number.isFinite(p[k]) ? p[k] : null) : before[k]) ?? null]));

const NOT_A_POST = /\b(story|stories|thumbnails?)\b/i;

/**
 * The cards this page can answer for: { id, day, texts }.
 * cards: calendar_posts rows. trialOnly: ids of cards that only went out as a trial reel. sent: tiktok_uploads rows that went out.
 * Instagram: every posted card with words of its own. TikTok: only a card SyncView itself sent to TikTok, because nothing
 * else says a card was meant for it. `since`: a first day further back, for the December links.
 */
export function cardsToCheck(network, { cards, trialOnly = [], sent = [] }, today, since = "") {
  const trial = new Set(trialOnly), last = dayMs(today) - DAY, first = since ? dayMs(since) : dayMs(today) - LOOK_BACK_DAYS * DAY, out = [];
  for (const c of cards || []) {
    const at = dayMs(c.scheduled_date);
    if (clean(c.status) !== "Posted" || clean(c.sample) === "1" || !(at >= first && at <= last) || NOT_A_POST.test(clean(c.name))) continue;
    const texts = [c.caption, c.caption_alt].filter((t) => wordsOf(t).length >= MIN_WORDS), only = clean(c.platforms).toLowerCase();
    if (network === "instagram") {
      if (trial.has(clean(c.id)) || !texts.length || (only && !only.includes("instagram"))) continue;
      out.push({ id: clean(c.id), day: clean(c.scheduled_date).slice(0, 10), texts });
      continue;
    }
    const mine = (sent || []).filter((s) => {
      const card = clean(s.options_json && s.options_json.card_id);
      if (card) return card === clean(c.id);
      return Math.abs(Date.parse(s.posted_at || s.scheduled_for) - at) <= DAYS_APART * DAY && texts.some((t) => likeness(s.title, t) >= SAME);
    });
    const all = [...texts, ...mine.map((s) => clean(s.title)).filter((t) => wordsOf(t).length >= MIN_WORDS)];
    if (!mine.length || !all.length) continue;
    const went = mine.map((s) => Date.parse(s.posted_at || s.scheduled_for)).filter(Number.isFinite);
    out.push({ id: clean(c.id), day: went.length ? new Date(Math.min(...went)).toISOString().slice(0, 10) : clean(c.scheduled_date).slice(0, 10), texts: all });
  }
  return out;
}

/**
 * Every card with its answer: [{ card_id, card_day, state, reason, url, posted_at, score, views, likes, comments }]. One post answers one card.
 * A card found with the reason more_than_one_fits has the nearest post, but another post or card had the same words: it did go
 * out, and nobody is shown that link, because it can be the wrong video.
 */
export function decide(cards, posts, before = []) {
  const known = new Map(before.map((b) => [b.card_id, b])), here = new Map(posts.map((p) => [videoNo(p.url), p]));
  const answers = new Map(), taken = new Set(), pairs = [];
  // Found on an earlier day: it keeps its post, so a later look never moves the link to another one.
  // Every post ever given is taken, also when its card is too old to be looked at now: a newer card with the same words never gets it.
  for (const b of before) if (settled(b)) taken.add(videoNo(b.url));
  for (const c of cards) {
    const b = known.get(c.id);
    if (settled(b) && here.has(videoNo(b.url))) answers.set(c.id, { state: "found", reason: b.reason || null, url: b.url, posted_at: b.posted_at, score: b.score, ...numbersOf(here.get(videoNo(b.url)), b) });
  }
  for (const c of cards) for (const p of posts) {
    const score = Math.max(...c.texts.map((t) => likeness(p.title, t))), gap = Math.abs(Date.parse(p.posted_at) - dayMs(c.day)) / DAY;
    if (score >= SAME && gap <= DAYS_APART + 0.5) pairs.push({ c, p, score, gap });
  }
  pairs.sort((a, b) => Math.round(a.gap) - Math.round(b.gap) || b.score - a.score || a.gap - b.gap);
  // Counted before anything is handed out. A post that already belongs to a card is no choice for another one.
  const free = pairs.filter((x) => !taken.has(videoNo(x.p.url))), many = (c, p) => free.filter((x) => x.c === c).length > 1 || pairs.filter((x) => x.p === p).length > 1;
  for (const { c, p, score } of pairs) {
    if (answers.has(c.id) || taken.has(videoNo(p.url))) continue;
    if (settled(known.get(c.id))) continue;
    taken.add(videoNo(p.url));
    answers.set(c.id, { state: "found", reason: many(c, p) ? "more_than_one_fits" : null, url: p.url, posted_at: p.posted_at, score: Math.round(score * 100) / 100, ...numbersOf(p) });
  }
  const reach = reachOf(posts), said = (state, reason) => ({ state, reason, url: null, posted_at: null, score: null, ...numbersOf() });
  return cards.map((c) => {
    let a = answers.get(c.id);
    if (!a) {
      const b = known.get(c.id), was = settled(b) ? { url: b.url, posted_at: b.posted_at, score: b.score, ...numbersOf(null, b) } : null;
      const from = was ? Date.parse(was.posted_at) : dayMs(c.day) - DAY;
      // A look that proves nothing changes nothing about a post that was found before.
      if (was && (reach === null || reach >= from)) a = { ...was, state: b.state, reason: b.reason || null };
      else if (reach === null) a = said("unsure", "page_empty");
      else if (reach >= from) a = said("unsure", "page_too_short");
      else if (was) a = { ...was, state: "gone", reason: null };
      else if (pairs.some((x) => x.c === c)) a = said("unsure", "same_words_as_another_card");
      else if (posts.some((p) => !taken.has(videoNo(p.url)) && Math.abs(Date.parse(p.posted_at) - dayMs(c.day)) <= 1.5 * DAY)) a = said("unsure", "other_words_that_day");
      else a = said("not_found", null);
    }
    return { card_id: c.id, card_day: c.day, ...a };
  });
}

/**
 * When this answer's numbers were counted: now if the page just read says numbers for its post, else the day they already had. A look that
 * proves nothing keeps the old numbers, so it keeps their day too.
 */
export const countedAt = (a, posts, b, now) => a.state === "found" && settled(b) && !posts.some((p) => videoNo(p.url) === videoNo(a.url) && counted(p)) ? b.checked_at || now : now;

/** The page just read also shows older posts, whose cards are no longer looked at: their numbers are renewed with it, for free. */
export function olderPosts(before, posts, answers) {
  const done = new Set(answers.map((a) => a.card_id)), here = new Map(posts.map((p) => [videoNo(p.url), p]));
  return before.filter((b) => b.state === "found" && b.url && !done.has(b.card_id) && here.has(videoNo(b.url)))
    .map((b) => ({ card_id: b.card_id, card_day: b.card_day, state: b.state, reason: b.reason || null, url: b.url, posted_at: b.posted_at, score: b.score, ...numbersOf(here.get(videoNo(b.url)), b) }));
}

/** The links of older posts (the owner, 30 Dec 2026: December, links only). Only what was found: an old post that is not there is nobody's work. */
export const linksOnly = (cards, posts, before = []) => {
  const known = new Set(before.map((b) => b.card_id)), used = new Set(before.map((b) => videoNo(b.url)));
  return decide(cards.filter((c) => !known.has(c.id)), posts.filter((p) => !used.has(videoNo(p.url)))).filter((a) => a.state === "found");
};

export const needsSecondLook = (network, answers) => network === "tiktok" && answers.some((a) => a.state === "not_found" || a.state === "gone");

/** TikTok's second look: only when both pages agree is a video not there. Without the second page nothing is claimed. */
export function withSecondLook(cards, first, embed, before = []) {
  const left = first.filter((a) => a.state === "not_found" || a.state === "gone");
  if (!left.length) return first;
  const ids = new Set(left.map((a) => a.card_id)), used = new Set(first.filter((a) => a.state === "found").map((a) => videoNo(a.url)));
  const known = new Map(before.map((b) => [b.card_id, b]));
  const unsure = (a) => { const b = known.get(a.card_id); return settled(b) ? { ...a, state: b.state, reason: b.reason || null } : { ...a, state: "unsure", reason: "second_look_failed" }; };
  if (!embed || !embed.posts) return first.map((a) => (ids.has(a.card_id) ? unsure(a) : a));
  const kept = before.map((b) => ({ ...b, url: sameVideo(embed.posts, b.url) || b.url }));
  const again = new Map(decide(cards.filter((c) => ids.has(c.id)), embed.posts.filter((p) => !used.has(videoNo(p.url))), kept).map((a) => [a.card_id, a]));
  return first.map((a) => again.get(a.card_id) || a);
}
// This card has its post: found once, on the page or taken down since.
const settled = (b) => !!(b && b.url && ["found", "gone"].includes(b.state));
const videoNo = (url) => (/\/video\/(\d+)/.exec(clean(url)) || [])[1] || clean(url);
const sameVideo = (posts, url) => { const hit = url && posts.find((p) => videoNo(p.url) === videoNo(url)); return hit ? hit.url : ""; };

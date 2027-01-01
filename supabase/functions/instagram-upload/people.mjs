// Collabs and tagged people of an Instagram post (post_people_v1). No network of its own, tested under Node
// (test/instagram-people.js).
//
// Read 30 Dec 2026. Meta's publishing page: up to 3 collaborators, by username, on feed images, Reels and carousels; tags take
// PUBLIC usernames, and a picture needs a place for each (x, y from 0 to 1) where a video takes none. At most 20 tags.
// A trial reel takes no collaborators. One wrong or private name makes Instagram refuse the WHOLE post ("Invalid user id"),
// at the hour it goes out. So names are looked up first (action check_people), and only a clear "no such account" or
// "private" stops the post: a look-up that does not answer never does.
import { readScrapeCreators } from "../_shared/analytics-weekly-followers.mjs";

export const COLLABS_MAX = 3;
export const TAGS_MAX = 20;
export const USERNAME_RE = /^(?!\.)(?!.*\.\.)(?!.*\.$)[a-z0-9._]{1,30}$/;

// Instagram's own page addresses, so nobody's username. A pasted post link ("instagram.com/reel/DAbc/") must never tag "@reel".
export const NOT_A_PERSON = new Set(['reel', 'reels', 'p', 'tv', 'stories', 'explore', 'share', 's', 'direct', 'accounts']);

const nameOf = (v) => String(v == null ? '' : v).trim().replace(/^@/, '').toLowerCase();

function readList(raw, what, max) {
  if (raw == null || raw === '') return { error: '', names: [] };
  if (!Array.isArray(raw)) return { error: what + ' must be a list of usernames', names: [] };
  const names = [...new Set(raw.map(nameOf).filter(Boolean))];
  if (names.some((n) => NOT_A_PERSON.has(n))) return { error: 'That is a link to a post, not a person. Type the username instead.', names: [] };
  const bad = names.find((n) => !USERNAME_RE.test(n));
  if (bad) return { error: '"' + bad.slice(0, 60) + '" is not an Instagram username.', names: [] };
  if (names.length > max) return { error: 'Instagram takes at most ' + max + ' ' + what + ' on a post.', names: [] };
  return { error: '', names };
}

/** From the browser's create request: { error, collabs, tags }, both empty on a post without them. */
export function peopleFromInput(body, { trial = false, instagramOn = true } = {}) {
  const none = { collabs: [], tags: [] };
  const c = readList(body.collabs, 'collabs', COLLABS_MAX), t = readList(body.tags, 'tagged people', TAGS_MAX);
  if (c.error || t.error) return { error: c.error || t.error, ...none };
  if (!c.names.length && !t.names.length) return { error: '', ...none };
  if (!instagramOn) return { error: 'collabs and tags are for Instagram, which is not ticked', ...none };
  if (trial) return { error: 'a trial reel takes no collabs or tags', ...none };
  return { error: '', collabs: c.names, tags: t.names };
}

/** The tags of one media item. On a picture they stand in a row near its foot; a video takes no place. */
export function mediaTags(tags, isImage) {
  return tags.map((id, i) => ({
    id, type: 'user', platform: 'instagram',
    ...(isImage ? { x: Math.round((i + 1) / (tags.length + 1) * 100) / 100, y: 0.8 } : {}),
  }));
}

/** Puts them on a built post and its row. Without any, both stay exactly as they were. */
export function applyPeople({ row, postBody }, { collabs, tags }, firstIsImage) {
  if (collabs.length) {
    postBody.account_configurations[0].configuration.collaborators = collabs;
    row.options.collabs = collabs;
  }
  if (tags.length) {
    postBody.media[0].tags = mediaTags(tags, firstIsImage);
    row.options.tags = tags;
  }
}

/** ask(name) -> { status, body } from the profile look-up; may throw. Answers { name: 'ok' | 'missing' | 'private' | 'unknown' }. */
export async function checkPeople(raw, ask) {
  const names = [...new Set((Array.isArray(raw) ? raw : []).map(nameOf))].filter((n) => USERNAME_RE.test(n) && !NOT_A_PERSON.has(n)).slice(0, COLLABS_MAX + TAGS_MAX);
  const said = { not_found: 'missing', private_profile: 'private' };
  const all = await Promise.all(names.map(async (n) => {
    try {
      const r = await ask(n), read = readScrapeCreators('instagram', r.status, r.body);
      // "No" without the words "not found" may only be the look-up having a bad moment.
      if (read.error_class === 'not_found' && r.status !== 404 && !/not.?found|not exist|n't exist/i.test(JSON.stringify(r.body))) return [n, 'unknown'];
      return [n, read.error_class ? said[read.error_class] || 'unknown' : 'ok'];
    } catch { return [n, 'unknown']; }
  }));
  return Object.fromEntries(all);
}

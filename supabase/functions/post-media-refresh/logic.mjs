// Pure logic for the post-media-refresh Edge Function (no network, no Deno APIs, so test/post-media-refresh.js
// runs it under Node with Post For Me faked).
//
// Why it exists: SyncView sends a post's video to Post For Me the moment the SMM schedules it. Post For Me's
// stored copy goes bad after about 4 to 5 days: every post sent 4 days or less ahead published, and three posts
// sent 5+ days ahead (26 to 27 Nov, due 2 Dec) all failed with "Media failed to process, please check media URLs".
//
// The fix: while a post is still waiting, every hour look for posts whose copy is 2+ days old, copy each file
// again into fresh Post For Me storage and swap the new address into the SAME Post For Me post (Post For Me's
// "Update Post"). Same post id, same time, same queue row: nothing is cancelled and re-created, so a post can
// never be published twice, and the SMM's queue shows exactly what it showed before. A post that is due within
// 3 hours, already processing, or anything that does not check out afterwards is left alone.

export const STALE_MS = 2 * 24 * 3600 * 1000; // a copy this old is renewed
export const MIN_LEAD_MS = 3 * 3600 * 1000;   // never touch a post due sooner than this
export const MEDIA_HOST_RE = /^https:\/\/data\.postforme\.dev\//;

const clean = (v) => String(v == null ? '' : v).trim();
const ms = (v) => { const t = Date.parse(clean(v)); return Number.isNaN(t) ? NaN : t; };

// kind: 'instagram' (table instagram_uploads: Instagram, Facebook, LinkedIn, YouTube) or 'tiktok' (tiktok_uploads).
export function postIdOf(row, kind) {
  return clean(kind === 'tiktok' ? row && row.upload_post_id : row && row.post_id);
}
export function triedOf(row, kind) {
  const o = (kind === 'tiktok' ? row && row.options_json : row && row.options) || {};
  return clean(o.media_refresh_tried_at);
}
export const RETRY_MS = 6 * 3600 * 1000; // a post that could not be renewed is retried after this, so it cannot block the others
export function markerOf(row, kind) {
  const o = (kind === 'tiktok' ? row && row.options_json : row && row.options) || {};
  return clean(o.media_refreshed_at);
}

// Is this queue row's copy old enough to renew, and the post far enough away to renew safely?
export function isDue(row, kind, nowMs) {
  if (!row || clean(row.status).toLowerCase() !== 'scheduled') return false;
  if (!postIdOf(row, kind)) return false;
  const when = ms(row.scheduled_for);
  if (Number.isNaN(when) || when - nowMs < MIN_LEAD_MS) return false;
  const tried = ms(triedOf(row, kind));
  if (!Number.isNaN(tried) && nowMs - tried < RETRY_MS) return false;
  const since = ms(markerOf(row, kind)) || ms(row.created_at);
  if (Number.isNaN(since)) return false;
  return nowMs - since >= STALE_MS;
}

// A post whose per-platform or per-account settings carry their own media list is not touched: only the top
// level list is renewed here, so renewing part of it would report success and still fail at publish.
export function hasOverrideMedia(post) {
  const has = (o) => !!(o && typeof o === 'object' && Array.isArray(o.media) && o.media.length);
  const pc = post && post.platform_configurations;
  if (pc && typeof pc === 'object' && Object.values(pc).some(has)) return true;
  const ac = post && post.account_configurations;
  return Array.isArray(ac) && ac.some((a) => has(a && a.configuration));
}

// Every Post For Me storage address a post holds (video or image, plus a cover image), without repeats.
export function mediaUrls(post) {
  const out = [];
  const add = (u) => { const s = clean(u); if (MEDIA_HOST_RE.test(s) && !out.includes(s)) out.push(s); };
  for (const m of (post && Array.isArray(post.media) ? post.media : [])) { add(m && m.url); add(m && m.thumbnail_url); }
  return out;
}

// The body for Post For Me's Update Post: what the post already says, with only the storage addresses swapped.
export function updateBody(post, map) {
  const swap = (u) => (map[clean(u)] || u);
  const body = {
    caption: post.caption == null ? '' : post.caption,
    social_accounts: (Array.isArray(post.social_accounts) ? post.social_accounts : []).map((a) => (a && typeof a === 'object' ? a.id : a)).filter(Boolean),
    media: (Array.isArray(post.media) ? post.media : []).map((m) => {
      const o = { ...m, url: swap(m.url) };
      if (m.thumbnail_url) o.thumbnail_url = swap(m.thumbnail_url);
      for (const k of Object.keys(o)) if (o[k] === null || o[k] === undefined) delete o[k];
      return o;
    }),
  };
  for (const k of ['scheduled_at', 'platform_configurations', 'account_configurations', 'external_id']) {
    if (post[k] !== null && post[k] !== undefined && post[k] !== '') body[k] = post[k];
  }
  body.isDraft = false;
  return body;
}

// One row. pfm(method, path, body?) -> { ok, status, data }, never throws. copyMedia(url) -> new url or '' (never
// throws). Returns { result, ... }; result 'refreshed' means the post now points at fresh copies and was checked.
// Anything else leaves the post exactly as it was.
export async function refreshPost({ row, kind, pfm, copyMedia, nowMs }) {
  const postId = postIdOf(row, kind);
  const path = '/social-posts/' + encodeURIComponent(postId);
  const got = await pfm('GET', path);
  if (got.status === 404) return { result: 'skipped', reason: 'post_gone' };
  if (!got.ok || !got.data) return { result: 'skipped', reason: 'post_read_failed' };
  const post = got.data;
  if (clean(post.status).toLowerCase() !== 'scheduled') return { result: 'skipped', reason: 'not_scheduled_' + clean(post.status) };
  const due = ms(post.scheduled_at);
  if (Number.isNaN(due) || due - nowMs < MIN_LEAD_MS) return { result: 'skipped', reason: 'too_close' };
  if (hasOverrideMedia(post)) return { result: 'skipped', reason: 'override_media' };
  const urls = mediaUrls(post);
  if (!urls.length) return { result: 'skipped', reason: 'no_storage_media' };

  const map = {};
  for (const u of urls) {
    const fresh = await copyMedia(u);
    if (!fresh || !MEDIA_HOST_RE.test(fresh)) return { result: 'failed', reason: 'copy_failed' };
    map[u] = fresh;
  }
  // The post may have started publishing while the files were copying: look again just before the swap.
  const again = await pfm('GET', path);
  if (!again.ok || clean(again.data && again.data.status).toLowerCase() !== 'scheduled') return { result: 'skipped', reason: 'changed_while_copying' };
  if (clean(again.data.updated_at) !== clean(post.updated_at) || mediaUrls(again.data).join('|') !== urls.join('|')) return { result: 'skipped', reason: 'changed_while_copying' };
  const put = await pfm('PUT', path, updateBody(again.data, map));
  if (!put.ok) return { result: 'failed', reason: 'update_refused_' + put.status };
  const check = await pfm('GET', path);
  const nowUrls = check.ok ? mediaUrls(check.data) : [];
  const wanted = Object.values(map);
  const good = check.ok && clean(check.data.status).toLowerCase() === 'scheduled' && wanted.every((u) => nowUrls.includes(u));
  if (!good) return { result: 'failed', reason: 'verify_failed' };
  // The swap must not have changed anything else (Post For Me's update replaces the post). If it did, put the
  // original back, so the post still publishes exactly as the SMM scheduled it.
  const ids = (p) => (Array.isArray(p.social_accounts) ? p.social_accounts : []).map((a) => (a && typeof a === 'object' ? a.id : a)).sort().join(',');
  const cfg = (p) => (Array.isArray(p.account_configurations) ? p.account_configurations.length : 0);
  const same = clean(check.data.caption) === clean(post.caption) && ms(check.data.scheduled_at) === ms(post.scheduled_at)
    && ids(check.data) === ids(post) && cfg(check.data) === cfg(post);
  if (!same) {
    const back = await pfm('PUT', path, updateBody(post, {}));
    return { result: 'failed', reason: back.ok ? 'changed_other_fields_restored' : 'changed_other_fields_restore_failed' };
  }
  return { result: 'refreshed', map, post_id: postId };
}

// What to write back on the queue row after a refresh. Only the marker (and, for TikTok, the saved copy of the
// request body) changes; status, time and caption stay as the SMM left them.
export function rowPatch(row, kind, result, nowIso) {
  if (kind === 'tiktok') {
    const patch = { options_json: { ...(row.options_json || {}), media_refreshed_at: nowIso } };
    delete patch.options_json.media_refresh_error;
    const pb = row.post_body;
    if (pb && Array.isArray(pb.media)) {
      patch.post_body = { ...pb, media: pb.media.map((m) => ({ ...m, url: result.map[m.url] || m.url, ...(m.thumbnail_url ? { thumbnail_url: result.map[m.thumbnail_url] || m.thumbnail_url } : {}) })) };
    }
    return patch;
  }
  const options = { ...(row.options || {}), media_refreshed_at: nowIso };
  delete options.media_refresh_error;
  return { options };
}

// A renewal that did not happen (or is about to be tried): the attempt time is written, so the post is retried
// only after RETRY_MS, and the reason is kept on the row (media_refresh_error) for whoever looks.
export function triedPatch(row, kind, nowIso, reason = '') {
  const key = kind === 'tiktok' ? 'options_json' : 'options';
  const next = { ...(row[key] || {}), media_refresh_tried_at: nowIso };
  if (reason) next.media_refresh_error = reason; else delete next.media_refresh_error;
  return { [key]: next };
}

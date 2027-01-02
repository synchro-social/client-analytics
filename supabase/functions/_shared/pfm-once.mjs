// ONE PRESS, ONE POST. Used by tiktok-upload, instagram-upload and calendar-auto-posted; no network of its own.
//
// Post For Me can take a post and still not get its answer back to us (a timeout, a 502). Reading that as "it failed" put
// "Didn't go out" on a card whose post went out, and the next press made a second one. So an answer that says neither yes
// nor no is followed by a question: every post carries our row id as external_id, and Post For Me lists posts by it.
//
//   pfm(method, path, body?) -> { ok, status, data }   never throws (status 0 = no answer)

const clean = (v) => String(v == null ? '' : v).trim();
const idOf = (row) => clean(row && (row.post_id || row.upload_post_id));
const optionsOf = (row) => (row && (row.options || row.options_json)) || {};
const UNCONFIRMED_RE = /could not be confirmed/i;
const LOOK_AGAIN_MS = [800, 2500];
const FIND_DAYS = 3;          // how long an unconfirmed post is still looked for
const NEVER_CAME_MS = 15 * 60000;

/** Posts of this row that are known to have failed: a later look-up must never take one of them for the new try. */
export const triedIds = (row) => { const t = optionsOf(row).tried_post_ids; return Array.isArray(t) ? t.map(clean).filter(Boolean) : []; };

/** { ok: false } when Post For Me could not be asked, else { ok: true, hit } with the post that carries this row's id. */
export async function findPost(pfm, rowId, tried = []) {
  const r = await pfm('GET', '/social-posts?external_id=' + encodeURIComponent(rowId));
  const list = r && r.ok && r.data && Array.isArray(r.data.data) ? r.data.data : null;
  if (!list) return { ok: false, hit: null };
  const hit = list.find((x) => x && x.id && clean(x.external_id) === rowId && !tried.includes(clean(x.id)));
  // "processed" only says Post For Me has handled it: the networks' own answers are still to be read.
  return { ok: true, hit: hit ? { ...hit, status: clean(hit.status) === 'processed' ? 'processing' : hit.status } : null };
}

/** Creates the post and answers what applyCreateResponse reads: the post, or { message } with the reason. */
export async function createPost(pfm, postBody, { tried = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const r = await pfm('POST', '/social-posts', postBody);
  if (r.ok && r.data && r.data.id) return r.data;
  if (!r.ok && r.status >= 400 && r.status < 500 && r.status !== 408) {
    return { message: (r.data && (r.data.message || r.data.error)) || ('Post For Me answered ' + r.status) };
  }
  for (const ms of LOOK_AGAIN_MS) {
    await sleep(ms);
    const found = await findPost(pfm, clean(postBody.external_id), tried);
    if (found.hit) return found.hit;
  }
  return { message: 'Post For Me did not answer (' + (r.status || 'timeout') + '), so this post could not be confirmed.' };
}

// A row still being sent: no post id, not failed, and written moments ago. The function that wrote it may still be waiting
// on Post For Me (one send and its look-ups can take about 80 seconds), so the same press arriving again must not send it
// as well: a look-up would not find a post that is still on its way.
const IN_FLIGHT_MS = 100000;
export const stillSending = (row, nowMs) => !!row && !idOf(row) && ['queued', 'uploading', 'processing', 'scheduled'].includes(row.status)
  && nowMs - Date.parse(row.updated_at || row.created_at) < IN_FLIGHT_MS;
export const STILL_SENDING = { ok: false, code: 'still_sending', error: 'The last press is still being sent, so nothing was sent again. Wait two minutes and check the queue.' };

export const isUnconfirmed = (row) => !!row && row.status === 'failed' && !idOf(row) && UNCONFIRMED_RE.test(clean(row.error));

// "Could not be confirmed" also covers a send Post For Me is still working on, and no look-up finds that one yet. So for a
// few minutes nothing is sent again; after that a post that truly never arrived can be sent.
const SETTLE_MS = 5 * 60000;
export const mayStillArrive = (row, nowMs) => isUnconfirmed(row) && nowMs - Date.parse(row.updated_at || row.created_at) < SETTLE_MS;
export const MAY_STILL_ARRIVE = { ok: false, code: 'still_sending', error: 'That try could not be confirmed and may still be on its way, so nothing was sent again. Wait five minutes, check the queue, then press again.' };

/** A row whose post may exist although we hold no id for it: worth looking up. */
export function wantsFind(row, nowMs) {
  if (!row || idOf(row)) return false;
  const age = nowMs - Date.parse(row.created_at);
  if (!(age < FIND_DAYS * 86400000)) return false;
  return isUnconfirmed(row) || (['queued', 'uploading', 'processing', 'scheduled'].includes(row.status) && age > 2 * 60000);
}
/** After this long, "not there" from Post For Me means it never got the post. Counted from the last send (updated_at),
    not from the row's birth: a Retry of an old row is still on its way. */
export const neverCame = (row, nowMs) => nowMs - Date.parse(row.updated_at || row.created_at) > NEVER_CAME_MS;
export const NEVER_CAME_MSG = 'Post For Me never got this post. Send it again.';

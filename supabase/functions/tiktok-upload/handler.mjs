// The tiktok-upload Edge Function's actions, with every outside thing passed in, so the whole flow runs under
// Node against a fake Post For Me and a fake table (test/tiktok-upload-source.js, test/tiktok-upload-browser.js).
// index.ts only wires the real ones: supabase-js for the table, fetch for Post For Me and Google.
//
// pfm(method, path, body?) -> { ok, status, data }   never throws (status 0 = network failure or timeout)
// store: get(id) -> row|null, insert(row), save(row), list(limit) -> rows (newest sort_at first),
//        profiles() -> [{ slug, display_name, postforme_account_id }], copy(rows) -> number of rows added
//        (rows whose id is already there are kept as they are)
//        dueOpen(limit) -> open rows whose time has come, least recently asked first (the safety net)
//        byPostId(postId) -> row|null
//        startRetry(row, next) -> true when the row was still the failed one we read, and now is `next`
//        cardTries({ card_id, card_client }) -> { instagram, tiktok }: every queue row made from that card
//        cardIsSample({ card_id, card_client }) -> true when that card is a sample, which is never posted
// readSheet: () -> values (the TikTokUpload tab, first row = headers), or null when no Sheet is configured
// webhookUrl: the URL Post For Me should POST results to (admin webhook_status / webhook_register)
import {
  applyCreateResponse, applyResults, buildCreate, expectedAccountId, findClientProfile, planSheetCopy,
  platformMismatch, publicRow, refreshCandidates, retryPlan, sameSecret, sweepCandidates, WEBHOOK_EVENT, webhookFor,
} from '../_shared/tiktok-queue.mjs';
import { alreadyOut, alreadyOutBody, cardRef, SAMPLE_BODY, sentAlongside, SAME_MOMENT, SAME_MOMENT_NOTE } from '../_shared/card-upload.mjs';
import { createPost, findPost, isUnconfirmed, triedIds, wantsFind, stillSending, STILL_SENDING, mayStillArrive, MAY_STILL_ARRIVE } from '../_shared/pfm-once.mjs';
import { settleTiktokRow } from '../_shared/tiktok-settle.mjs';

export const LIST_LIMIT = 100;
export const REFRESH_PER_LIST = 10;
export const SWEEP_LIMIT = 25;
export const COPY_CHUNK = 200;

const COULD_NOT_CHECK = 'Could not check Post For Me for an earlier attempt, so nothing was sent. Try again.';
const clean = (v) => String(v == null ? '' : v).trim();
const reply = (status, body) => ({ status, body });

const OPEN_STATUSES = ['queued', 'uploading', 'processing', 'scheduled'];

// Post For Me's result webhook. No staff key: the request proves itself with the webhook's secret.
// expectedSecret() -> the secret Post For Me holds for this URL, or null when it cannot be found.
// Always 2xx for anything that is not a bad secret, so Post For Me does not retry events we choose to ignore.
export async function handleResultWebhook(args) {
  const { secret, body, expectedSecret, store, now } = args;
  const nowIso = new Date(typeof now === 'function' ? now() : Date.now()).toISOString();
  const expected = await expectedSecret();
  if (!expected) return reply(503, { ok: false, error: 'webhook_not_configured' });
  if (!sameSecret(secret, expected)) return reply(401, { ok: false, error: 'bad_secret' });
  const event = body && typeof body === 'object' ? body : {};
  if (clean(event.event_type) !== WEBHOOK_EVENT) return reply(200, { ok: true, ignored: 'event_type' });
  const data = event.data && typeof event.data === 'object' ? event.data : {};
  const postId = clean(data.post_id);
  if (!postId) return reply(200, { ok: true, ignored: 'no_post_id' });
  const row = await store.byPostId(postId);
  // Not a TikTok queue post (an Instagram post on the same Post For Me account, or an older one): nothing to do.
  if (!row) return reply(200, { ok: true, matched: false });
  const next = { ...applyResults(row, { data: [{ ...data, post_id: postId }] }, nowIso), last_checked_at: nowIso };
  await store.save(next);
  return reply(200, { ok: true, matched: true, status: next.status });
}

export async function handleTiktokUpload(args) {
  const { body, role, actor, pfm, store, readSheet, now, webhookUrl, sleep } = args;
  const input = body && typeof body === 'object' ? body : {};
  const action = clean(input.action);
  const nowMs = () => (typeof now === 'function' ? now() : Date.now());
  const nowIso = () => new Date(nowMs()).toISOString();

  // Asks Post For Me how a post went; saves the answer when the row can still change.
  const refresh = async (row) => {
    const out = await settleTiktokRow(row, pfm, nowIso());
    // No answer changes nothing, but a post id that was found is worth keeping.
    if (out.row !== row && (out.asked || out.found)) { try { await store.save(out.row); } catch { return { row, pfm: out.state }; } }
    return { row: out.row, pfm: out.state };
  };

  const isSample = async (row) => {
    const ref = cardRef({ cardId: (row.options_json || {}).card_id, cardClient: (row.options_json || {}).card_client });
    return !!(ref.card_id && store.cardIsSample && await store.cardIsSample(ref));
  };

  // Sends a built post to Post For Me and stores the answer on the row.
  const send = async (row, postBody) => {
    const next = applyCreateResponse(row, await createPost(pfm, postBody, { tried: triedIds(row), sleep }), nowIso());
    await store.save(next);
    return next;
  };
  const created = (row) => reply(200, { ok: row.status !== 'failed', id: row.id, status: row.status, scheduled_for: publicRow(row).scheduled_for, error: row.error || undefined, row: publicRow(row) });

  if (action === 'mint') {
    const r = await pfm('POST', '/media/create-upload-url');
    const uploadUrl = clean(r.data && r.data.upload_url), mediaUrl = clean(r.data && r.data.media_url);
    if (!r.ok || !uploadUrl || !mediaUrl) return reply(502, { ok: false, error: 'Post For Me did not return an upload url' });
    return reply(200, { ok: true, upload_url: uploadUrl, media_url: mediaUrl });
  }

  if (action === 'create') {
    const built = buildCreate(input, nowMs(), actor);
    if (!built.ok) return reply(400, { ok: false, error: built.error });
    const row = built.row;
    // Same idempotency key twice = the same post, never two.
    const existing = await store.get(row.id);
    if (existing && existing.upload_post_id) return created(existing);

    // The account must be the one on file for this client: a caller cannot swap in another client's account.
    const expected = expectedAccountId(findClientProfile(await store.profiles(), row.client));
    if (!expected) return reply(409, { ok: false, error: 'The synced Clients Info copy has no TikTok account for this client.' });
    if (expected !== row.profile) return reply(403, { ok: false, error: 'That account is not the one on file for this client.' });

    // Post For Me must say this account is a TikTok one. Fail closed on anything else.
    const acct = await pfm('GET', '/social-accounts/' + encodeURIComponent(row.profile));
    if (!acct.ok) {
      return acct.status === 404
        ? reply(400, { ok: false, error: 'Post For Me does not know that account id.' })
        : reply(502, { ok: false, error: 'Could not check the account with Post For Me. Try again.' });
    }
    const mismatch = platformMismatch(acct.data);
    if (mismatch) return reply(400, { ok: false, error: mismatch });

    if (existing) {
      // An earlier attempt with this key never got a post id back. If Post For Me did accept it, adopt it.
      const found = await findPost(pfm, row.id, triedIds(existing));
      if (!found.ok) return reply(502, { ok: false, error: COULD_NOT_CHECK });
      if (found.hit) {
        const adopted = applyCreateResponse({ ...existing }, found.hit, nowIso());
        await store.save(adopted);
        return created(adopted);
      }
      // Not there yet may only mean not there YET. 503, not a 4xx: the page keeps this press's key.
      if (stillSending(existing, nowMs())) return reply(503, STILL_SENDING);
      if (mayStillArrive(existing, nowMs())) return reply(503, MAY_STILL_ARRIVE);
      if (await isSample(row)) return reply(409, SAMPLE_BODY);
      // Its card may have gone out by another press since this one failed: ask, as a first press does.
      const card = cardRef({ cardId: row.options_json.card_id, cardClient: row.options_json.card_client });
      if (card.card_id && input.again !== true && store.cardTries) {
        const tries = await store.cardTries(card);
        const nets = alreadyOut(tries.instagram.filter((r) => r.id !== row.id), tries.tiktok.filter((r) => r.id !== row.id), ['tiktok']);
        if (nets.length) return reply(409, alreadyOutBody(nets));
      }
      // Two presses arriving together both got this far: only the one that takes the row sends.
      if (!await store.claim(existing, { ...existing, ...row, created_at: existing.created_at })) return reply(503, STILL_SENDING);
    } else {
      if (await isSample(row)) return reply(409, SAMPLE_BODY);
      const ref = cardRef({ cardId: row.options_json.card_id, cardClient: row.options_json.card_client });
      if (ref.card_id && input.again !== true && store.cardTries) {
        const tries = await store.cardTries(ref);
        const nets = alreadyOut(tries.instagram, tries.tiktok, ['tiktok']);
        if (nets.length) return reply(409, alreadyOutBody(nets));
      }
      await store.insert(row);
    }
    const ref = cardRef({ cardId: row.options_json.card_id, cardClient: row.options_json.card_client });
    if (ref.card_id && store.cardTries && sentAlongside(await store.cardTries(ref), ['tiktok'], row.id, input.again === true, nowMs())) {
      // Nothing was sent: our row goes back to what it was, or says so.
      await store.save(existing || { ...row, status: 'cancelled', error: SAME_MOMENT_NOTE });
      return reply(503, SAME_MOMENT);
    }
    return created(await send(row, built.postBody));
  }

  // The safety net: ask Post For Me about open rows whose time has come, wherever they sit in the queue.
  const sweep = async (pageRows, limit) => {
    const due = sweepCandidates((await store.dueOpen(limit)).concat(refreshCandidates(pageRows || [], nowMs(), limit)), nowMs(), limit);
    const fresh = new Map();
    due.push(...(pageRows || []).filter((r) => isUnconfirmed(r) && wantsFind(r, nowMs())).slice(0, 5));
    await Promise.all(due.map(async (r) => { fresh.set(r.id, (await refresh(r)).row); }));
    return fresh;
  };

  if (action === 'list') {
    const rows = await store.list(LIST_LIMIT);
    const fresh = await sweep(rows, REFRESH_PER_LIST);
    return reply(200, { ok: true, rows: rows.map((r) => publicRow(fresh.get(r.id) || r)) });
  }

  if (action === 'refresh_due') {
    const fresh = await sweep([], SWEEP_LIMIT);
    const after = [...fresh.values()];
    return reply(200, { ok: true, checked: after.length, still_open: after.filter((r) => OPEN_STATUSES.includes(r.status)).length,
      posted: after.filter((r) => r.status === 'posted').length, failed: after.filter((r) => r.status === 'failed').length });
  }

  if (action === 'webhook_status' || action === 'webhook_register' || action === 'webhook_remove') {
    if (role !== 'admin') return reply(403, { ok: false, error: 'admin key required' });
    const listed = await pfm('GET', '/webhooks');
    if (!listed.ok) return reply(502, { ok: false, error: 'Could not read the webhooks from Post For Me.' });
    const all = Array.isArray(listed.data && listed.data.data) ? listed.data.data : (Array.isArray(listed.data) ? listed.data : []);
    // Never the secrets: ids, urls and events only.
    const shown = (w) => ({ id: w.id, url: w.url, event_types: w.event_types || [], points_here: w.url === webhookUrl });
    if (action === 'webhook_status') return reply(200, { ok: true, webhook_url: webhookUrl, webhooks: all.map(shown) });
    if (action === 'webhook_register') {
      const mine = webhookFor(all, webhookUrl);
      if (mine) return reply(200, { ok: true, created: false, webhook: shown(mine) });
      const made = await pfm('POST', '/webhooks', { url: webhookUrl, event_types: [WEBHOOK_EVENT] });
      if (!made.ok || !made.data || !made.data.id) return reply(502, { ok: false, error: 'Post For Me did not create the webhook.' });
      return reply(200, { ok: true, created: true, webhook: shown(made.data) });
    }
    const id = clean(input.id);
    const target = all.find((w) => w && w.id === id);
    if (!target) return reply(404, { ok: false, error: 'No Post For Me webhook with that id.' });
    if (target.url === webhookUrl) return reply(409, { ok: false, error: 'That is this function\'s own webhook; it is not removed from here.' });
    const gone = await pfm('DELETE', '/webhooks/' + encodeURIComponent(id));
    if (!gone.ok) return reply(502, { ok: false, error: 'Post For Me did not remove the webhook.' });
    return reply(200, { ok: true, removed: shown(target) });
  }

  if (action === 'status' || action === 'retry') {
    const id = clean(input.id);
    if (!id) return reply(400, { ok: false, error: 'id required' });
    const row = await store.get(id);
    if (action === 'status') {
      if (!row) return reply(404, { ok: false, row: null, pfm: null });
      const out = await refresh(row);
      return reply(200, { ok: true, row: publicRow(out.row), pfm: out.pfm });
    }
    const plan = retryPlan(row, nowMs());
    if (!plan.ok) return reply(plan.code === 'not_found' ? 404 : 409, { ok: false, code: plan.code, error: plan.error });
    // The try that failed may have been taken after all: ask first, and never send past a question nobody answered.
    const known = clean(row.upload_post_id), tried = [...new Set(triedIds(row).concat(known || []))];
    const found = await findPost(pfm, row.id, tried);
    if (!found.ok) return reply(502, { ok: false, code: 'not_checked', error: COULD_NOT_CHECK });
    if (found.hit) {
      const adopted = applyCreateResponse(row, found.hit, nowIso());
      await store.save(adopted);
      const now = (await refresh(adopted)).row;
      return reply(200, { ok: now.status !== 'failed', error: now.error || undefined, row: publicRow(now) });
    }
    if (mayStillArrive(row, nowMs())) return reply(503, MAY_STILL_ARRIVE);
    if (await isSample(row)) return reply(409, SAMPLE_BODY);
    // Its card may have gone out by another try since ("Try again" on the card makes a new row).
    const ref = cardRef({ cardId: (row.options_json || {}).card_id, cardClient: (row.options_json || {}).card_client });
    if (ref.card_id && store.cardTries) {
      const tries = await store.cardTries(ref);
      if (alreadyOut([], tries.tiktok.filter((r) => r.id !== row.id), ['tiktok']).length) {
        return reply(409, { ok: false, code: 'card_already_out', error: 'This card already has a newer post on TikTok, so nothing was sent.' });
      }
    }
    const again = { ...plan.row, options_json: { ...(row.options_json || {}), ...(tried.length ? { tried_post_ids: tried } : {}) } };
    // Two people pressing Retry on one row: the second finds it no longer failed.
    if (!await store.startRetry(row, again)) return reply(409, { ok: false, code: 'not_failed', error: 'Somebody else is already sending this one again.' });
    // And asked once more, now that this row shows as on its way: a press on the card at the same instant sees it.
    if (ref.card_id && store.cardTries && sentAlongside(await store.cardTries(ref), ['tiktok'], row.id, false, nowMs())) {
      await store.save(row);
      return reply(503, SAME_MOMENT);
    }
    const next = await send(again, plan.postBody);
    return reply(200, { ok: next.status !== 'failed', error: next.error || undefined, row: publicRow(next) });
  }

  if (action === 'import_sheet') {
    if (role !== 'admin') return reply(403, { ok: false, error: 'admin key required' });
    const values = await readSheet();
    if (values == null) return reply(503, { ok: false, error: 'sheet_not_configured' });
    const plan = planSheetCopy(values, nowIso());
    if (!plan.ok) return reply(422, { ok: false, error: plan.error });
    const counts = { ...plan.counts, copied: 0, already_here: 0 };
    if (input.dry_run === true) return reply(200, { ok: true, dry_run: true, counts });
    for (let i = 0; i < plan.rows.length; i += COPY_CHUNK) {
      const chunk = plan.rows.slice(i, i + COPY_CHUNK);
      const added = await store.copy(chunk);
      counts.copied += added;
      counts.already_here += chunk.length - added;
    }
    return reply(200, { ok: true, counts });
  }

  return reply(400, { ok: false, error: 'unknown action' });
}

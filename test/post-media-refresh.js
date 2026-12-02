'use strict';
// post-media-refresh: the renewal rules under Node with Post For Me faked. No network.
// The rules under test: a post is renewed in place (same post id, PUT), only when its copy is 2+ days old and the
// post is still scheduled and due in 3+ hours; any failure leaves the post exactly as it was; never cancel/create.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const ROOT = path.resolve(__dirname, '..');
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };

const H = 'https://data.postforme.dev/storage/v1/object/public/post-media/p/';
const NOW = Date.parse('2026-12-02T21:00:00Z');
const DAY = 86400000;
const iso = (t) => new Date(t).toISOString();

function fakePfm(post, { putOk = true, flipOnPut = false, statusAfterFirstGet = null } = {}) {
  const calls = [];
  let gets = 0;
  const state = { post: JSON.parse(JSON.stringify(post)) };
  const fn = async (method, p, body) => {
    calls.push(method + ' ' + p);
    if (method === 'GET') {
      gets++;
      if (statusAfterFirstGet && gets >= 2) return { ok: true, status: 200, data: { ...state.post, status: statusAfterFirstGet } };
      return { ok: true, status: 200, data: state.post };
    }
    if (method === 'PUT') {
      calls.putBody = body;
      if (!putOk) return { ok: false, status: 400, data: {} };
      if (!flipOnPut) state.post = { ...state.post, ...body, social_accounts: state.post.social_accounts, status: 'scheduled' };
      return { ok: true, status: 200, data: {} };
    }
    return { ok: false, status: 405, data: {} };
  };
  fn.calls = calls;
  return fn;
}
const post = () => ({
  id: 'sp_1', status: 'scheduled', caption: 'hello', scheduled_at: iso(NOW + 2 * DAY), external_id: 'row1',
  social_accounts: [{ id: 'spc_a', platform: 'tiktok' }], account_configurations: [{ social_account_id: 'spc_a', configuration: { x: 1 } }],
  platform_configurations: null, media: [{ url: H + 'old1', thumbnail_url: null, thumbnail_timestamp_ms: 1000 }],
});
const copyOk = async (u) => u.replace('/old', '/new');

(async () => {
  const L = await import(pathToFileURL(path.join(ROOT, 'supabase/functions/post-media-refresh/logic.mjs')).href);

  // ---- who is due
  const row = (o) => ({ status: 'scheduled', post_id: 'sp_1', scheduled_for: iso(NOW + 2 * DAY), created_at: iso(NOW - 5 * DAY), options: {}, ...o });
  ok(L.isDue(row(), 'instagram', NOW), 'old copy, post 2 days away: due');
  ok(!L.isDue(row({ created_at: iso(NOW - 1 * DAY) }), 'instagram', NOW), 'copy only 1 day old: not due');
  ok(!L.isDue(row({ scheduled_for: iso(NOW + 2 * 3600000) }), 'instagram', NOW), 'post due in 2h: leave alone');
  ok(!L.isDue(row({ scheduled_for: iso(NOW - 3600000) }), 'instagram', NOW), 'post already past: leave alone');
  ok(!L.isDue(row({ status: 'posted' }), 'instagram', NOW), 'posted: leave alone');
  ok(!L.isDue(row({ post_id: '' }), 'instagram', NOW), 'no post id: leave alone');
  ok(!L.isDue(row({ options: { media_refreshed_at: iso(NOW - 3600000) } }), 'instagram', NOW), 'renewed an hour ago: not due again');
  ok(L.isDue(row({ options: { media_refreshed_at: iso(NOW - 3 * DAY) } }), 'instagram', NOW), 'renewed 3 days ago: due again');
  ok(L.isDue({ status: 'scheduled', upload_post_id: 'sp_2', scheduled_for: iso(NOW + 2 * DAY), created_at: iso(NOW - 5 * DAY), options_json: {} }, 'tiktok', NOW), 'tiktok row due');

  // ---- renewed in place
  const pfm = fakePfm(post());
  const out = await L.refreshPost({ row: row(), kind: 'instagram', pfm, copyMedia: copyOk, nowMs: NOW });
  eq(out.result, 'refreshed', 'refreshed');
  eq(pfm.calls.filter((c) => c.startsWith('PUT')), ['PUT /social-posts/sp_1'], 'one PUT to the same post');
  ok(!pfm.calls.some((c) => c.startsWith('DELETE') || c.startsWith('POST')), 'never cancels or creates');
  eq(pfm.calls.putBody.media[0].url, H + 'new1', 'new address swapped in');
  eq(pfm.calls.putBody.social_accounts, ['spc_a'], 'accounts sent as ids');
  eq(pfm.calls.putBody.scheduled_at, iso(NOW + 2 * DAY), 'time unchanged');
  eq(pfm.calls.putBody.caption, 'hello', 'caption unchanged');
  ok(!('thumbnail_url' in pfm.calls.putBody.media[0]), 'null thumbnail not sent');
  eq(pfm.calls.putBody.media[0].thumbnail_timestamp_ms, 1000, 'cover frame kept');

  // ---- a cover image copy is renewed too
  const p2 = post(); p2.media[0].thumbnail_url = H + 'oldcover';
  const out2 = await L.refreshPost({ row: row(), kind: 'instagram', pfm: fakePfm(p2), copyMedia: copyOk, nowMs: NOW });
  eq(Object.keys(out2.map).sort(), [H + 'old1', H + 'oldcover'], 'video and cover both copied');

  // ---- every failure leaves the post alone
  let f = fakePfm(post());
  eq((await L.refreshPost({ row: row(), kind: 'instagram', pfm: f, copyMedia: async () => '', nowMs: NOW })).reason, 'copy_failed', 'copy fails');
  ok(!f.calls.some((c) => c.startsWith('PUT')), 'no PUT after a failed copy');
  f = fakePfm({ ...post(), status: 'processing' });
  eq((await L.refreshPost({ row: row(), kind: 'instagram', pfm: f, copyMedia: copyOk, nowMs: NOW })).result, 'skipped', 'processing post skipped');
  ok(!f.calls.some((c) => c.startsWith('PUT')), 'no PUT on a processing post');
  f = fakePfm(post(), { statusAfterFirstGet: 'processing' });
  eq((await L.refreshPost({ row: row(), kind: 'instagram', pfm: f, copyMedia: copyOk, nowMs: NOW })).reason, 'changed_while_copying', 'started publishing during copy');
  ok(!f.calls.some((c) => c.startsWith('PUT')), 'no PUT if it started publishing');
  f = fakePfm({ ...post(), scheduled_at: iso(NOW + 3600000) });
  eq((await L.refreshPost({ row: row(), kind: 'instagram', pfm: f, copyMedia: copyOk, nowMs: NOW })).reason, 'too_close', 'Post For Me time inside 3h');
  eq((await L.refreshPost({ row: row(), kind: 'instagram', pfm: fakePfm(post(), { putOk: false }), copyMedia: copyOk, nowMs: NOW })).result, 'failed', 'update refused');
  eq((await L.refreshPost({ row: row(), kind: 'instagram', pfm: fakePfm(post(), { flipOnPut: true }), copyMedia: copyOk, nowMs: NOW })).reason, 'verify_failed', 'not proven afterwards');
  eq((await L.refreshPost({ row: row(), kind: 'instagram', pfm: fakePfm({ ...post(), media: [{ url: 'https://other.example/x.mp4' }] }), copyMedia: copyOk, nowMs: NOW })).reason, 'no_storage_media', 'foreign media left alone');

  // ---- the swap must not change anything else; if it does, the original is put back
  const dropCfg = fakePfm(post());
  const orig = dropCfg;
  const wrapped = async (m, p2, b) => { const r = await orig(m, p2, b); if (m === 'GET' && orig.calls.some((c) => c.startsWith('PUT')) && r.data) r.data = { ...r.data, account_configurations: [] }; return r; };
  wrapped.calls = orig.calls;
  const lost = await L.refreshPost({ row: row(), kind: 'instagram', pfm: wrapped, copyMedia: copyOk, nowMs: NOW });
  eq(lost.reason, 'changed_other_fields_restored', 'lost settings detected and original restored');
  eq(orig.calls.filter((c) => c.startsWith('PUT')).length, 2, 'second PUT is the restore');

  // ---- overrides with their own media are left alone; a change during the copy stops the swap; failed rows back off
  eq((await L.refreshPost({ row: row(), kind: 'instagram', pfm: fakePfm({ ...post(), account_configurations: [{ social_account_id: 'spc_a', configuration: { media: [{ url: H + 'o' }] } }] }), copyMedia: copyOk, nowMs: NOW })).reason, 'override_media', 'override media skipped');
  let g = 0;
  const moving = fakePfm(post());
  const mv = async (m, p2, b) => { const r = await moving(m, p2, b); if (m === 'GET' && ++g >= 2 && r.data) r.data = { ...r.data, updated_at: 'later' }; return r; };
  mv.calls = moving.calls;
  eq((await L.refreshPost({ row: row(), kind: 'instagram', pfm: mv, copyMedia: copyOk, nowMs: NOW })).reason, 'changed_while_copying', 'post edited during the copy');
  ok(!moving.calls.some((c) => c.startsWith('PUT')), 'no PUT after an edit during the copy');
  ok(!L.isDue(row({ options: { media_refresh_tried_at: iso(NOW - 3600000) } }), 'instagram', NOW), 'failed an hour ago: waits');
  ok(L.isDue(row({ options: { media_refresh_tried_at: iso(NOW - 7 * 3600000) } }), 'instagram', NOW), 'failed 7 hours ago: tried again');
  eq(L.triedPatch({ options: { a: 1 } }, 'instagram', 'T', 'copy_failed'), { options: { a: 1, media_refresh_tried_at: 'T', media_refresh_error: 'copy_failed' } }, 'attempt marker and reason');
  eq(L.triedPatch({ options: { media_refresh_error: 'x' } }, 'instagram', 'T').options.media_refresh_error, undefined, 'a clean attempt clears the reason');

  // ---- row patches
  const ig = L.rowPatch({ options: { network: 'linkedin' } }, 'instagram', out, iso(NOW));
  eq(ig, { options: { network: 'linkedin', media_refreshed_at: iso(NOW) } }, 'instagram marker only');
  const tt = L.rowPatch({ options_json: { post_mode: 'DIRECT_POST' }, post_body: { caption: 'c', media: [{ url: H + 'old1', thumbnail_timestamp_ms: 1000 }] } }, 'tiktok', out, iso(NOW));
  eq(tt.post_body.media[0].url, H + 'new1', 'tiktok saved body points at the new copy');
  eq(tt.post_body.caption, 'c', 'tiktok caption untouched');
  eq(tt.options_json.post_mode, 'DIRECT_POST', 'tiktok options kept');

  // ---- wiring
  const src = fs.readFileSync(path.join(ROOT, 'supabase/functions/post-media-refresh/index.ts'), 'utf8');
  ok(/pfm_account_link_key_ok/.test(src) && /authorizeStaffKey/.test(src), 'timer key or admin key only');
  ok(!/"DELETE"|'DELETE'/.test(src), 'index.ts never deletes a post');
  const mig = fs.readFileSync(path.join(ROOT, 'migrations/2026-12-02-post-media-refresh-schedule.sql'), 'utf8');
  ok(/post-media-refresh-hourly/.test(mig) && /pfm_account_link_key/.test(mig), 'schedule migration present');
  console.log(`post-media-refresh: ${checks} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });

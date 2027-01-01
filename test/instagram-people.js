'use strict';
// Collabs and tagged people through instagram-upload (post_people_v1): what is sent to Post for Me, what is refused, and that a post
// without them is built exactly as before. Pure logic, no network.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const load = (p) => import(pathToFileURL(path.resolve(__dirname, '..', 'supabase/functions', p)).href);
let checks = 0;
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };

(async () => {
  const L = await load('instagram-upload/logic.mjs'), P = await load('instagram-upload/people.mjs'), H = await load('_shared/account-health.mjs');
  const NOW = Date.parse('2026-12-30T12:00:00.000Z');
  const IG = 'spc_fixtureInstagram01', YT = 'spc_fixtureYouTube001', FB = 'spc_fixtureFacebook01';
  const url = (n) => 'https://data.postforme.dev/' + n;
  const base = { clientName: 'Fixture Client A', socialAccountId: IG, title: 'Words', mediaUrl: url('x.mp4'), idempotencyKey: 'key1' };
  const reel = (extra) => L.buildCreate({ ...base, ...extra }, NOW, 'smm');
  const { mediaUrl, ...noVideo } = base;
  const carousel = (extra) => L.buildCreate({ ...noVideo, kind: 'carousel', mediaUrls: [url('1'), url('2')], ...extra }, NOW, 'smm');

  // A Reel: collaborators on Instagram's settings, tags on the video, without a place.
  const r = reel({ collabs: ['@One.Two', 'three_3', 'one.two'], tags: ['four'], alsoFacebook: true, facebookAccountId: FB });
  eq(r.postBody.account_configurations, [
    { social_account_id: IG, configuration: { placement: 'reels', collaborators: ['one.two', 'three_3'] } },
    { social_account_id: FB, configuration: { placement: 'reels' } }], 'collaborators on Instagram only, without @, once each');
  eq(r.postBody.media, [{ url: url('x.mp4'), tags: [{ id: 'four', type: 'user', platform: 'instagram' }] }], 'a video takes no place');
  eq([r.row.options.collabs, r.row.options.tags], [['one.two', 'three_3'], ['four']], 'kept on the row');
  eq([L.publicRow(r.row).collabs, L.publicRow(r.row).tags], [['one.two', 'three_3'], ['four']], 'and shown in the queue');

  // A carousel: on the first item; a picture needs a place, inside 0 to 1, a video refuses one.
  const pic = carousel({ tags: ['a1', 'b2'], itemTypes: ['image', 'video'], collabs: ['c3'] });
  eq(pic.postBody.media, [{ url: url('1'), tags: [{ id: 'a1', type: 'user', platform: 'instagram', x: 0.33, y: 0.8 }, { id: 'b2', type: 'user', platform: 'instagram', x: 0.67, y: 0.8 }] }, { url: url('2') }], 'the first picture');
  eq(pic.postBody.account_configurations[0].configuration, { placement: 'timeline', collaborators: ['c3'] }, 'a carousel takes collabs');
  eq(carousel({ tags: ['a1'], itemTypes: ['video', 'image'] }).postBody.media[0].tags, [{ id: 'a1', type: 'user', platform: 'instagram' }], 'a first video takes no place');
  eq(carousel({ tags: ['a1'] }).error, 'tags on a carousel need itemTypes, one per item', 'its type must be known');

  // Empty is today's post, byte for byte.
  for (const make of [reel, carousel]) for (const none of [{ collabs: [], tags: [] }, { collabs: '', tags: null }]) {
    eq(JSON.stringify(make(none)), JSON.stringify(make({})), 'empty boxes change nothing');
  }
  eq(/collab|tags/.test(JSON.stringify([reel({}), L.publicRow(reel({}).row)])), false, 'and leave no trace');

  // Refused, with words a person can use.
  eq(reel({ collabs: ['not a name'] }).error, '"not a name" is not an Instagram username.', 'a space');
  for (const link of ['reel', '@reels', 'p', 'tv', 'Stories', 'explore', 'share', 's']) eq([reel({ tags: [link] }).error, reel({ collabs: ['studio', link] }).error].every(e => /link to a post, not a person/.test(e)), true, 'a post link is nobody: ' + link);
  for (const bad of ['.dot', 'dot.', 'a..b', 'é', 'x'.repeat(31), 'a-b']) eq(/is not an Instagram username/.test(reel({ tags: [bad] }).error), true, bad);
  eq(reel({ collabs: ['a', 'b', 'c', 'd'] }).error, 'Instagram takes at most 3 collabs on a post.', 'four collabs');
  eq(reel({ collabs: ['a', 'b', 'c'] }).ok, true, 'three are fine');
  eq(/at most 20/.test(reel({ tags: Array.from({ length: 21 }, (_, i) => 'u' + i) }).error), true, '21 tags');
  eq(/must be a list/.test(reel({ collabs: 'one' }).error), true, 'a list only');
  eq(reel({ collabs: ['a'], options: { trial_reel_type: 'manual' } }).error, 'a trial reel takes no collabs or tags', 'a trial reel');
  eq(/for Instagram, which is not ticked/.test(L.buildCreate({ ...base, socialAccountId: '', instagram: false, youtube: { accountId: YT, title: 'T' }, tags: ['a'] }, NOW, 'smm').error), true, 'Instagram not ticked');

  // The look-up: only a clear no stops a post.
  const answers = {
    good: { status: 200, body: { data: { user: { is_private: false, edge_followed_by: { count: 5 } } } } },
    shut: { status: 200, body: { data: { user: { is_private: true } } } },
    lost: { status: 404, body: null },
    gone: { status: 200, body: { success: false, message: 'Account does not exist' } },
    busy: { status: 429, body: null }, refused: { status: 401, body: null }, odd: { status: 200, body: { success: false } },
  };
  const asked = [];
  eq(await P.checkPeople(['good', '@Good', 'shut', 'lost', 'gone', 'busy', 'refused', 'odd', 'throws', 'not a name'], async (n) => { asked.push(n); if (!answers[n]) throw new Error('timeout'); return answers[n]; }),
    { good: 'ok', shut: 'private', lost: 'missing', gone: 'missing', busy: 'unknown', refused: 'unknown', odd: 'unknown', throws: 'unknown' }, 'each answer');
  eq(asked.filter((n) => n === 'good').length, 1, 'each name is asked for once');
  eq(await P.checkPeople('nonsense', async () => { throw new Error('asked'); }), {}, 'nothing to ask');

  // A refused name is not a signed-out Instagram, although Instagram's error carries the same word.
  const failed = (error) => [{ status: 'failed', created_at: '2026-12-30T10:00:00Z', error }];
  eq(H.accountHealth({ status: 'connected' }, failed('{"message":"Invalid user id","type":"OAuthException","code":110}')).state, '', 'a wrong name');
  eq(H.accountHealth({ status: 'connected' }, failed('{"message":"Error validating access token","type":"OAuthException","code":190}')).state, 'signed_out', 'a lost sign-in still counts');
  console.log(`instagram-people: ${checks} checks passed ✅`);
})().catch((e) => { console.error(e); process.exit(1); });

'use strict';
/*
 * A video that went out while a network its client uses was left out (supabase/functions/_shared/missed-networks.mjs).
 *
 *  - Told: a video on TikTok and not on LinkedIn, for a client whose videos go to LinkedIn too, whether the posts share a card or
 *    only their words.
 *  - Not told: an account that is connected and never used, one used far less than the rest, a video older than the first post
 *    there, a trial reel, a photo post, a failed try (told elsewhere), "Also post to Facebook", a skip, anything from before.
 *  - Today hears it twelve hours after it went out, the Post page at once.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
let checks = 0;
const ok = (v, m) => { assert.ok(v, m); checks++; };
const same = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };

(async () => {
  const M = await import(pathToFileURL(path.join(__dirname, '..', 'supabase/functions/_shared/missed-networks.mjs')).href);
  const H = 3600000, D = 24 * H, NOW = M.MISSED_FROM + 20 * D;
  const iso = (t) => new Date(t).toISOString();
  const LI = { extra: { postforme_linkedin_account_id: 'spc_l' } };
  const profile = (over) => ({ slug: 'fixtureclient', display_name: 'Fixture Client', postforme_account_id: 'spc_t', extra: {}, ...over });
  let n = 0;
  const post = (days, title, over) => ({ id: 'p' + n++, client: 'Fixture Client', title, status: days < 0 ? 'posted' : 'scheduled', scheduled_for: iso(NOW + days * D), posted_at: days < 0 ? iso(NOW + days * D) : null, created_at: iso(NOW + Math.min(days, 0) * D - H), ...over });
  const tk = (days, title, o = {}, over) => post(days, title, { options_json: o, ...over });
  const ig = (days, title, o = {}, over) => post(days, title, { options: o, ...over });
  const li = (days, title, o, over) => ig(days, title, { network: 'linkedin', ...o }, over);
  // Four videos that went to both, then one that did not.
  const both = (net = li) => { const days = [-12, -10, -8, -6]; return { tiktok: days.map((d) => tk(d, 'Video ' + d)), instagram: days.map((d) => net(d + 0.1, 'Video ' + d)) }; };
  const find = (rows, p = LI, now = NOW, from) => M.missedNetworks(rows, [profile(p)], now, from);
  const withOne = (row, base = both()) => ({ ...base, tiktok: [...base.tiktok, row] });

  const told = find(withOne(tk(-2, 'The one\nwith more words')));
  same(told.map((f) => [f.client, f.name, f.missing, f.nets.map((x) => x.name), f.out]), [['fixtureclient', 'The one', ['linkedin'], ['tiktok'], true]], 'on TikTok only: LinkedIn is missing');
  same(told[0].key, { side: 'tiktok', id: told[0].posts[0] }, 'with the post a skip is kept on');
  ok(!find(both()).length, 'on both, joined by their words: nothing');
  const cards = both(); cards.tiktok.push(tk(-2, 'Tik words', { card_id: 'c1' })); cards.instagram.push(li(-2, 'Other words', { card_id: 'c1' }));
  ok(!find(cards).length, 'on both, joined by their card: nothing');

  // WHEN
  ok(find(withOne(tk(3, 'Soon')))[0].out === false, 'still to go out: for the Post page, not for Today');
  ok(find(withOne(tk(-0.25, 'Just now')))[0].out === false, 'six hours ago: Today waits');
  ok(!find(withOne(tk(-15, 'Long ago'), { tiktok: both().tiktok, instagram: [-20, -19, -18].map((d) => li(d, 'Early ' + d)).concat(both().instagram) })).length, 'more than two weeks ago: over');
  ok(!find(withOne(tk(-2, 'The one')), LI, NOW, NOW - D).length, 'from before this went live: not brought up');

  // WHICH NETWORKS A CLIENT USES
  ok(!find(withOne(tk(-2, 'The one')), {}).length, 'no account there');
  ok(!find({ instagram: [], tiktok: both().tiktok }).length, 'connected and never used');
  const few = both(); few.instagram = few.instagram.slice(0, 2);
  ok(!find(few).length, 'used twice: not a habit yet');
  const rare = { tiktok: Array.from({ length: 13 }, (_, i) => tk(-13 + i, 'Often ' + i)), instagram: [0, 1, 2].map((i) => li(-13 + i, 'Often ' + i)) };
  ok(!find(rare).length, 'three of thirteen: mostly posted by hand, so nothing is known');
  ok(!find(withOne(tk(-13, 'Before the first')), LI).some((f) => f.name === 'Before the first'), 'a video from before the first post there');

  // WHAT IS LEFT OUT
  ok(!find(withOne(tk(-2, 'Slides', {}, { media: [{ url: 'https://x.test/a.JPG?x' }] }))).length, 'a photo post');
  const IG = { extra: { postforme_instagram_account_id: 'spc_i', postforme_facebook_account_id: 'spc_f' } }, meta = (d, t, o, over) => ig(d, t, { facebook: { status: 'posted' }, ...o }, over);
  ok(!find({ tiktok: both().tiktok, instagram: both(meta).instagram }, IG).length, 'one post to Instagram and Facebook counts for both');
  const trial = both(meta); trial.instagram.push(ig(-2, 'A trial', { trial_reel_type: 'manual' }));
  ok(!find(trial, IG).length, 'a trial reel');
  const twin = both(meta); twin.tiktok.push(tk(-2, 'Also a trial')); twin.instagram.push(ig(-2, 'Also a trial', { trial_reel_type: 'manual' }));
  same(find(twin, IG).map((f) => [f.name, f.missing]), [['Also a trial', ['instagram', 'facebook']]], 'a trial with the same words is not the video on Instagram');
  same(find({ ...both(meta), instagram: both(meta).instagram.concat(ig(-2, 'No Facebook')) }, IG)[0].missing, ['tiktok', 'facebook'], 'Facebook unticked, and TikTok forgotten');
  const failed = withOne(tk(-2, 'The one')); failed.instagram.push(li(-2, 'The one', {}, { status: 'failed', posted_at: null }));
  ok(!find(failed).length, "a failed try is under Didn't go out");
  const gone = withOne(tk(-2, 'The one')); gone.instagram.push(li(-2, 'The one', {}, { status: 'cancelled', posted_at: null }));
  ok(find(gone).length === 1, 'a cancelled one is not there');
  ok(!find(withOne(tk(-2, 'The one', { skipped: ['linkedin'] }))).length, 'skipped');
  const line = 'A first line that is long enough'; const more = withOne(tk(-2, line)); more.instagram.push(li(-1.5, line + '\n\nand hashtags'));
  ok(!find(more).length, 'the same first line, with more under it');

  // THE CARD
  const card = (over) => ({ client: 'fixtureclient', id: 'c9', name: 'Video 9', status: 'Posted', sample: '', caption: 'The  one\nwith more words', caption_alt: '', ...over });
  same(M.withCards(told, [card()]).map((f) => [f.card, f.name, 'words' in f]), [['c9', 'Video 9', false]], 'the only card with these words');
  same(M.withCards(told, [card(), card({ id: 'c8' })]).map((f) => [f.card, f.name]), [['', 'The one']], 'two cards with them: no guess');
  same(M.withCards(told, [card({ client: 'other' }), card({ status: 'Archived' }), card({ sample: '1' })])[0].card, '', "another client's, an archived one, a sample");

  // SKIP
  const store = { options_json: { card_id: 'c1', skipped: ['youtube'] } };
  const db = { from: (table) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: store }) }) }), update: (patch) => ({ eq: async () => { assert.equal(table, 'tiktok_uploads'); Object.assign(store, patch); return { error: null }; } }) }) };
  ok(await M.skipNetworks(db, { id: 'x', ...store }, ['linkedin', 'nonsense', 'linkedin']), 'kept');
  same(store.options_json, { card_id: 'c1', skipped: ['youtube', 'linkedin'] }, 'on the post, beside what was there, known networks only');
  ok(!await M.skipNetworks(db, { id: 'x', ...store }, ['nonsense']), 'nothing to skip');
  console.log(`missed-networks: ${checks} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });

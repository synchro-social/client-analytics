'use strict';
/*
 * A post never fails in silence (supabase/functions/_shared/posts-told.mjs).
 *
 *  - A post nobody ever answered for counts as not gone out after three hours, on every network that is still waiting.
 *  - A post made from a file, which belongs to no card, is told too: until the same words went out after it, or "Done".
 *  - Nothing from before this went live is brought up again.
 */
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const load = (f) => import(pathToFileURL(path.join(__dirname, '..', 'supabase/functions/_shared', f)).href);
let checks = 0;
const ok = (v, m) => { assert.ok(v, m); checks++; };
const same = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };

(async () => {
  const T = await load('posts-told.mjs'), U = await load('card-upload.mjs');
  const NOW = Date.parse('2026-12-30T12:00:00Z');
  const tk = (over) => ({ id: 't1', client: 'Fixture Client', title: 'First line\nmore', status: 'processing', upload_post_id: 'sp_1', scheduled_for: null, created_at: '2026-12-30T08:00:00Z', updated_at: '2026-12-30T08:00:05Z', options_json: {}, ...over });
  const ig = (over, options) => ({ id: 'i1', client: 'fixtureclient', title: 'Words', status: 'scheduled', post_id: 'sp_2', scheduled_for: '2026-12-30T08:00:00Z', created_at: '2026-12-28T08:00:00Z', updated_at: '2026-12-28T08:00:00Z', options: options || {}, ...over });

  // NO ANSWER
  ok(T.sayNoAnswer(tk(), NOW).status === 'failed' && /could not be confirmed/.test(T.sayNoAnswer(tk(), NOW).error), 'four hours without an answer: told as not gone out, and that it is not known');
  for (const [row, why] of [
    [tk({ created_at: '2026-12-30T10:00:00Z' }), 'two hours: still waiting'],
    [tk({ status: 'posted' }), 'it went out'],
    [tk({ status: 'cancelled' }), 'cancelled'],
    [tk({ scheduled_for: '2027-01-02T08:00:00Z', status: 'scheduled' }), 'still to go out'],
    [tk({ created_at: '2026-12-21T16:00:00Z' }), 'an old one, from before this went live'],
  ]) ok(T.sayNoAnswer(row, NOW) === row, why + ': untouched');
  ok(T.sayNoAnswer(ig({ scheduled_for: '2026-12-30T08:00:00Z', created_at: '2026-12-21T08:00:00Z' }), NOW).status === 'failed', 'made long ago but due now: told');
  const mixed = ig({ status: 'posted' }, { facebook: { status: 'processing' }, networks: { youtube: { status: 'posted' }, linkedin: { status: 'scheduled' } } });
  const said = T.sayNoAnswer(mixed, NOW);
  same([said.status, said.options.facebook.status, said.options.networks.youtube.status, said.options.networks.linkedin.status], ['posted', 'failed', 'posted', 'failed'], 'each network by itself');
  ok(mixed.options.facebook.status === 'processing', 'and the row that is kept is not changed');

  // What the database is asked for: every network, not only the first.
  same(T.unansweredFilter(NOW, ['options->facebook']).split(/,(?=and\()/), ['status', 'options->facebook->>status'].flatMap((field) =>
    ['is.null', 'lte.2026-12-30T12:00:00.000Z'].map((when) => `and(${field}.in.(queued,uploading,processing,scheduled),scheduled_for.${when})`)), 'a post out on its first network while Facebook never answered is asked for too');

  // On a card: Today's own list has it.
  const card = { client: 'fixture', id: 'c1', name: 'Post one', scheduled_date: '2026-12-30', status: 'Scheduled' }, ref = { card_id: 'c1', card_client: 'fixture' };
  same(U.failedCards([], [tk({ options_json: ref })], [card], NOW), [], 'without this rule a card with no answer is on no list');
  same(U.failedCards([], [T.sayNoAnswer(tk({ options_json: ref }), NOW)], [card], NOW).map((c) => c.id), ['c1'], 'with it, it is');

  // WORTH ASKING
  ok(T.worthAsking(tk(), NOW) && T.worthAsking(ig(), NOW) && T.worthAsking(ig({ status: 'failed' }, { facebook: { status: 'processing' } }), NOW), 'due and unanswered: asked');
  ok(!T.worthAsking(tk({ last_checked_at: '2026-12-30T11:55:00Z' }), NOW) && !T.worthAsking(tk({ status: 'posted' }), NOW) && !T.worthAsking(tk({ scheduled_for: '2027-01-02T08:00:00Z' }), NOW) && !T.worthAsking(tk({ created_at: '2026-12-21T16:00:00Z' }), NOW), 'not one asked just now, settled, still to come, or long over');

  // NO CARD
  const profiles = [{ slug: 'fixtureclient', display_name: 'Fixture Client' }], failed = (over) => tk({ status: 'failed', error: 'Too long', ...over });
  const told = (t, i) => T.looseFailed({ instagram: i || [], tiktok: t }, profiles, U.rowNets, NOW);
  same(told([failed()]).map((f) => [f.client, f.id, f.side, f.name, f.nets.map((n) => n.name + ':' + n.error).join()]), [['fixtureclient', 't1', 'tiktok', 'First line', 'tiktok:Too long']], 'a failed post from a file is told, with its first line and why');
  same(told([], [ig({ status: 'posted' }, { facebook: { status: 'failed', error: 'x' } })]).map((f) => f.nets.map((n) => n.name).join()), ['facebook'], 'only the network that did not take it');
  same(told([failed({ options_json: ref })]), [], 'one with a card is told as its card');
  same(told([failed({ created_at: '2026-12-21T16:00:00Z' })]).concat(told([failed({ created_at: '2026-12-26T20:00:00Z' })])), [], 'nothing from before this went live');
  same(told([failed(), tk({ id: 't2', status: 'posted', created_at: '2026-12-30T09:00:00Z' })]), [], 'over once the same words went out there');
  ok(told([failed(), tk({ id: 't2', status: 'posted', title: 'Other', created_at: '2026-12-30T09:00:00Z' })]).length === 1 && told([failed({ created_at: '2026-12-30T09:30:00Z' }), tk({ id: 't2', status: 'posted' })]).length === 1, 'not because of another post, or an earlier one');
  same(told([failed({ options_json: { seen: '2026-12-30T10:00:00Z' } })]), [], '"Done": not told again');
  ok(told([failed({ options_json: { seen: '2026-12-30T10:00:00Z' }, updated_at: '2026-12-30T11:00:00Z' })]).length === 1, 'but a new failure after that is');
  same(told([failed({ client: 'Nobody' })]), [], 'a name that is no client');

  // "Done" keeps everything else that is on the post.
  const rows = { tiktok_uploads: [{ id: 't1', options_json: { is_aigc: true } }] };
  const db = { from: (t) => ({ select: () => ({ eq: (_, id) => ({ maybeSingle: async () => ({ data: rows[t].find((r) => r.id === id) || null }) }) }), update: (p) => ({ eq: async (_, id) => { Object.assign(rows[t].find((r) => r.id === id), p); return {}; } }) }) };
  ok(await U.noteSeen(db, rows.tiktok_uploads[0], NOW) === true, 'Done is saved');
  same(rows.tiktok_uploads[0].options_json, { is_aigc: true, seen: new Date(NOW).toISOString() }, 'on the post, beside its settings');
  console.log(`posts-told: ${checks} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });

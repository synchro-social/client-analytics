#!/usr/bin/env node
// Cards on trial in review_queue and review_decide (trialreview.mjs). Offline; every name and link is made up.
'use strict';
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');
const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');
const load = (f) => import(pathToFileURL(path.join(dir, f)).href);

(async () => {
  const { reviewQueue } = await load('reviewqueue.mjs');
  const { reviewDecide } = await load('reviewdecide.mjs');
  const W = [
    { client: 'alpha', post_id: 'p1', card: 'Card one', trial_only: true, letter: 'B', parts: ['video'], revs: { video: 3 }, frame_url: 'https://f.io/bbb', thumbnail_url: 'https://img.example/b.png', caption: 'Cap B', cta: 'Go', hook: 'Hook B', since: '2026-12-20T10:00:00Z' },
    { client: 'alpha', post_id: 'p1', card: 'Card one', letter: 'C', parts: ['video', 'caption'], revs: { video: 1, caption: 2 }, frame_url: 'https://f.io/ccc', since: '2026-12-19T10:00:00Z' },
  ];
  const on = { status: 200, json: { ok: true, on: true, waiting: W, trial_cards: ['p1', 'p3'] } };
  const off = { status: 200, json: { ok: true, on: false, waiting: [], trial_cards: ['p1'] } };
  const unknown = { status: 400, json: { ok: false, error: 'unknown_action' } };

  // ---- the queue
  const items = [{ id: 'd1', batch_id: 'b', client_slug: 'alpha', title: 'Video 1', status_at: '2026-12-20T10:00:00Z', card_id: 'p1' }, { id: 'd2', batch_id: 'b', client_slug: 'alpha', title: 'Video 2', status_at: '2026-12-20T10:00:00Z', card_id: 'p2' }];
  const cardRow = (id, over) => ({ id, client: 'alpha', name: 'Card ' + id, asset_url: 'https://f.io/' + id, video_deliverable_id: 'd' + id.slice(1), ...over });
  const parts = [cardRow('p1', { video_status: 'Alfred Review', caption_status: 'Alfred Review', caption: 'x', title_status: 'Alfred Review', youtube_title: 'YT' }), cardRow('p4', { caption_status: 'Alfred Review', caption: 'y' })];
  const q = (answer) => ({ allowed: async () => true, items: async () => items, clientNames: async () => new Map([['alpha', 'Alpha Co']]), batches: async () => [{ id: 'b', name: 'B' }],
    cards: async (ids) => ids.map((id) => cardRow('p' + id.slice(1))), parts: async () => parts, frameio: async (l) => ({ video: { renditions: { original: l + '.mp4' }, expires_at: 'soon' } }),
    ...(answer ? { trials: async (b) => { assert.deepStrictEqual(b, { action: 'waiting', stage: 'alfred' }); if (answer instanceof Error) throw answer; return answer; } } : {}) });
  const read = async (d, a) => { const text = await reviewQueue(d, { stage: 'alfred', ...a }); return { text, body: JSON.parse(text.slice(text.indexOf('\n') + 1)) }; };
  const old = (await read(q(null))).text;
  assert.strictEqual((await read(q(off))).text, old, 'switched off: exactly as before');
  assert.strictEqual((await read(q(unknown))).text, old, 'a trial-reels without the action: exactly as before');
  let r = await read(q(on));
  assert.deepStrictEqual(r.body.waiting.map((v) => v.deliverable_id), ['d2'], 'a trial card leaves the video list');
  assert.deepStrictEqual(r.body.other_parts.map((p) => p.card_id + p.part), ['p1title', 'p4caption'], 'and the parts list, except its YouTube title');
  assert.deepStrictEqual(r.body.trial_versions.map((v) => v.letter), ['C', 'B'], 'one line per version, oldest first');
  const b = r.body.trial_versions[1];
  assert(b.client === 'Alpha Co' && b.card_id === 'p1' && b.revs.video === 3 && b.download.edit_video === 'https://f.io/bbb.mp4' && b.trial_only === true && b.hook === 'Hook B');
  assert(/2 trial versions waiting/.test(r.text.split('\n')[0]));
  assert(!('trial_versions' in (await read(q(on), { client: 'zzz', parts: false }).catch(() => ({ body: {} }))).body));
  const none = { ...q({ status: 200, json: { ok: true, on: true, waiting: W, trial_cards: ['p1', 'p2'] } }) };
  r = await read(none, { parts: false });
  assert(r.body.trial_versions.length === 2 && !r.body.waiting.length && !/Nothing is waiting/.test(r.text) && /see trial_versions below/.test(r.body.notes[0]), 'only versions waiting: never says nothing waits');
  assert(/see trial_versions and other_parts below/.test((await read(none)).body.notes[0]));
  r = await read({ ...none, items: async () => [{ id: 'd9', batch_id: 'b', client_slug: 'alpha', title: 'Video 9', status_at: '2026-01-01T10:00:00Z', card_id: '' }], cards: async () => [] }, { parts: false });
  assert(/see trial_versions below\. 1 old item /.test(r.body.notes[0]), 'hidden old items are still named: ' + r.body.notes[0]);
  r = await read(q(new Error('down')));
  assert(r.body.waiting.length === 2 && r.body.notes.some((n) => /Could not check for trial cards \(down\)/.test(n)), 'an unreadable switch is said, not hidden');

  // ---- decisions
  const RID = /^t[0-9a-z]+-abcd1234$/;
  function world(over) {
    const log = [], o = over || {};
    const cards = { p1: { id: 'p1', client: 'alpha', updated_at: 'u1', video_deliverable_id: 'd1', graphic_deliverable_id: '', caption_tweaks: '[]', video_status: 'Alfred Review', caption_status: 'Alfred Review', caption: 'x' }, p2: { id: 'p2', client: 'alpha', updated_at: 'u1', caption_status: 'Alfred Review', caption: 'x', video_status: 'Approved', graphic_status: 'Approved' } };
    const deps = { allowed: async () => true, allowedKasper: async () => true, id: () => 'abcd1234', now: () => Date.parse('2026-12-21T12:00:00Z'),
      item: async (id) => ({ d1: { id: 'd1', kind: 'video', status: 'alfred_review', card_id: 'p1' } }[id] || null), card: async (id) => (cards[id] ? { ...cards[id] } : null),
      post: async (x) => { log.push(['post', x]); return o.post || { status: 200, json: { ok: true, native_committed: true } }; },
      writeCard: async (x) => { log.push(['card', x]); Object.assign(cards[x.post.id], x.post); return { status: 200, json: { ok: true } }; },
      trials: async (x) => { if (x.action === 'waiting') return o.waiting || on; log.push(['answer', x]); return o.answer || { status: 200, json: { ok: true } }; } };
    return { log, cards, deps, go: (a) => reviewDecide(deps, a) };
  }
  const B = { card_id: 'p1', letter: 'b', revs: { video: 3 } };
  let w = world(); let d = await w.go({ ...B, part: 'video', decision: 'approve' });
  assert(d.saved === true && RID.test(d.request_id) && w.log.length === 1);
  assert.deepStrictEqual(w.log[0][1], { action: 'answer', stage: 'alfred', client: 'alpha', post_id: 'p1', letter: 'B', kind: 'approve', part: 'video', expected: { B: { video: 3 } }, request_id: 'mcp-review-' + d.request_id });

  w = world(); d = await w.go({ ...B, stage: 'kasper', part: 'video', decision: 'ask_change', text: 'Trim it' });
  assert(d.saved && w.log.map((x) => x[0]).join() === 'answer,post', 'the change first, then the note, and no status move');
  assert(w.log[0][1].kind === 'change' && w.log[0][1].note === 'Trim it' && w.log[0][1].stage === 'kasper');
  const c = w.log[1][1];
  assert(c.operation === 'comment' && c.id === 'd1' && c.comment.body === 'Version B: [Review bot] Trim it' && c.comment.is_tweak === true && !('expected_status' in c));
  const first = JSON.stringify(w.log); w.log.length = 0;
  await w.go({ ...B, stage: 'kasper', part: 'video', decision: 'ask_change', text: 'Trim it', request_id: d.request_id });
  assert.strictEqual(JSON.stringify(w.log), first, 'a retry sends the very same calls');

  w = world(); d = await w.go({ card_id: 'p1', letter: 'C', part: 'caption', revs: { video: 1, caption: 2 }, decision: 'ask_change', text: 'Shorter' });
  assert.deepStrictEqual(w.log[0][1].expected, { C: { caption: 2 } }, 'only the part decided on');
  assert(d.saved && w.log[1][0] === 'card' && !('caption_status' in w.log[1][1].post) && JSON.parse(w.cards.p1.caption_tweaks)[0].body === 'Version C, caption: [Review bot] Shorter');
  await w.go({ card_id: 'p1', letter: 'C', part: 'caption', revs: { caption: 2 }, decision: 'ask_change', text: 'Shorter', request_id: d.request_id });
  assert.strictEqual(JSON.parse(w.cards.p1.caption_tweaks).length, 1, 'a retry never doubles the note');

  w = world(); d = await w.go({ ...B, part: 'video', decision: 'comment', text: 'Nice' });
  assert(d.saved && w.log.length === 1 && w.log[0][1].comment.is_tweak === false, 'a comment is a note only');

  // nothing is written when it should not be
  const refused = async (a, re, over) => { const x = world(over); const out = await x.go(a); assert(out.saved === false && re.test(out.error) && !x.log.some((l) => l[0] !== 'answer'), JSON.stringify(out)); return x; };
  await refused({ card_id: 'p1', part: 'video', decision: 'approve' }, /several versions/);
  await refused({ deliverable_id: 'd1', decision: 'approve' }, /several versions/);
  await refused({ ...B, part: 'video', decision: 'approve', revs: undefined }, /Give revs/);
  await refused({ ...B, decision: 'ask_change', text: 'x' }, /needs part/);
  await refused({ card_id: 'p1', letter: 'C', revs: { video: 1 }, decision: 'approve' }, /give revs for caption too, or name one part/);
  w = world(); d = await w.go({ card_id: 'p1', letter: 'C', revs: { video: 1, caption: 2 }, decision: 'approve' });
  assert(d.saved && !('part' in w.log[0][1]) && w.log[0][1].expected.C.caption === 2, 'the whole version, with every waiting part seen');
  assert((await w.go({ card_id: 'p1', letter: 'C', revs: { video: 1 }, decision: 'approve', request_id: d.request_id })).saved, 'a retry skips that check');
  await refused({ ...B, card_id: 'p2', part: 'video', decision: 'approve' }, /not on trial/);
  await refused({ ...B, part: 'video', decision: 'approve' }, /not switched on yet/, { waiting: off });
  await refused({ card_id: 'p1', part: 'video', decision: 'approve' }, /Could not check/, { waiting: { status: 500, json: { ok: false, error: 'request_failed' } } });
  await refused({ ...B, part: 'video', decision: 'ask_change', text: 'x' }, /changed since you looked/, { answer: { status: 409, json: { ok: false, error: 'conflict' } } });
  d = await world({ answer: { status: 500, json: {} } }).go({ ...B, part: 'video', decision: 'approve' });
  assert(d.saved === false && d.failed_step === 'answer' && RID.test(d.request_id));
  d = await world({ post: { status: 500, json: {} } }).go({ ...B, part: 'video', decision: 'ask_change', text: 'x' });
  assert(d.saved === false && d.failed_step === 'note' && /change is saved on version B/.test(d.card_state));

  // switched off, or a card not on trial: the old way
  for (const waiting of [off, unknown]) { w = world({ waiting }); await w.go({ deliverable_id: 'd1', decision: 'approve' }); assert(w.log.length === 1 && w.log[0][1].operation === 'status'); }
  w = world(); d = await w.go({ card_id: 'p2', part: 'caption', decision: 'approve' });
  assert(d.saved === true && w.cards.p2.caption_status === 'Kasper Approval');
  console.log('higgsfield-trial-review: ok');
})().catch((e) => { console.error(e); process.exit(1); });

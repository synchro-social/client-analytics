'use strict';
/* A post sent from a Calendar card (owner, 2026-12-23): what the queue row keeps, what the Calendar reads back, and the
   card's own move to Scheduled (supabase/functions/_shared/card-upload.mjs). Offline: every call is answered here. */
const path = require('path');
let failed = 0, passed = 0;
const ok = (c, m) => { if (c) { passed++; console.log('  ok  ' + m); } else { failed++; console.error('FAIL  ' + m); } };
const same = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : ' -- got ' + JSON.stringify(a)));
(async () => {
  const U = await import(path.join(__dirname, '..', 'supabase', 'functions', '_shared', 'card-upload.mjs'));
  same(U.cardRef({ cardId: 'p_abc-1', cardClient: 'fixture-client' }), { card_id: 'p_abc-1', card_client: 'fixture-client' }, 'a post made from a card keeps the card');
  same(U.cardRef({}), {}, 'a post from a file keeps none');
  same(U.cardRef({ cardId: 'p"1', cardClient: 'fixture' }), {}, 'a card id that is not one is dropped, not refused');

  const row = (o) => ({ id: 'ig_1', status: 'scheduled', scheduled_for: '2026-12-24T01:00:00Z', timezone: 'America/New_York', created_at: '2026-12-20T10:00:00Z', posted_at: null, error: '', account_id: 'spc_secret1', title: 'words',
    options: { card_id: 'c1', card_client: 'fixture' }, ...o });
  const many = U.cardPosts([row({ options: { card_id: 'c1', facebook: { status: 'failed', error: 'no', account_id: 'spc_secret2' }, networks: { youtube: { status: 'posted', posted_at: '2026-12-24T01:01:00Z' } } } })],
    [{ id: 't', status: 'failed', options_json: { card_id: 'c1' }, error: 'x', created_at: '2026-12-20T10:00:00Z' }]);
  same(many.c1.map((n) => n.name + ':' + n.status + ':' + n.side), ['instagram:scheduled:instagram', 'facebook:failed:instagram', 'youtube:posted:instagram', 'tiktok:failed:tiktok'], 'every network says how it went, both queues');
  ok(!/spc_|words/.test(JSON.stringify(many)), 'no account id and no caption goes to the page');
  const older = row({ status: 'failed', error: 'no' }), newer = row({ created_at: '2026-12-21T10:00:00Z', status: 'posted' });
  ok(U.cardPosts([older, newer]).c1[0].status === 'posted' && U.cardPosts([newer, older]).c1[0].status === 'posted', 'a retry that went out replaces the try that failed, in any order');
  same(U.cardPosts([row({ status: 'cancelled' })]), {}, 'a cancelled post is not shown');
  same(U.cardPosts([row({ options: {} }), row({ options: { card_id: '__proto__' } })]), {}, 'a post with no card is not shown');
  ok(U.cardFailed([older]) && !U.cardFailed([older, newer]) && !U.cardFailed([], []), 'a card counts as failed only while its newest try did');
  ok(U.dayOf(row()) === '2026-12-23', 'the day is the one in the time zone it was scheduled in (' + U.dayOf(row()) + ')');

  // One card and its work items, with the two write functions as they behave: the bridge moves the card's part itself.
  const world = (over) => {
    const w = { calls: [], held: false, refuse: '', conflict: 0, items: { v1: { id: 'v1', status: 'approved', updated_at: 'T1' }, g1: { id: 'g1', status: 'approved', updated_at: 'T2' } },
      card: { client: 'fixture', id: 'c1', status: 'Approved', updated_at: 'C1', scheduled_date: '2026-12-23', video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', video_deliverable_id: 'v1', graphic_deliverable_id: 'g1', ...over } };
    w.deps = {
      card: async (c, id) => (w.card && w.card.id === id ? { ...w.card } : null), items: async () => w.items, held: async () => w.held,
      push: async (x) => { w.calls.push('push:' + x.component); if (w.refuse === x.component) return { ok: false }; w.card[x.component + '_status'] = 'Scheduled'; w.card.updated_at += '+'; return { ok: true }; },
      save: async (c, id, patch, base) => { w.calls.push('save:' + Object.keys(patch).sort()); if (w.conflict-- > 0) { w.card.updated_at += '!'; return { ok: false, conflict: true }; } if (base !== w.card.updated_at) return { ok: false, conflict: true }; Object.assign(w.card, patch); return { ok: true }; },
    };
    return w;
  };
  const words = (w) => [w.card.video_status, w.card.graphic_status, w.card.caption_status, w.card.status].join();
  let w = world(), out = await U.moveToScheduled(w.deps, row());
  ok(out.moved && words(w) === 'Scheduled,Scheduled,Scheduled,Scheduled', 'an approved card is Scheduled on every part and overall');
  same(w.calls, ['push:video', 'push:graphic', 'save:caption_status,status'], 'work items first, then one save for the rest');

  w = world({ graphic_status: 'N/A', graphic_deliverable_id: '', caption_status: 'Client Approval', status: 'Client Approval', scheduled_date: '' });
  out = await U.moveToScheduled(w.deps, row());
  ok(words(w) === 'Scheduled,N/A,Client Approval,Client Approval' && w.card.scheduled_date === '2026-12-23', 'N/A and a part still waiting stay; a card with no day gets the day it goes out (' + words(w) + ', ' + w.card.scheduled_date + ')');

  w = world(); w.refuse = 'video'; out = await U.moveToScheduled(w.deps, row());
  ok(words(w) === 'Approved,Scheduled,Scheduled,Approved' && out.refused.join() === 'video', 'a refused work item keeps its part of the card too');

  w = world(); w.items.v1.status = 'in_progress'; out = await U.moveToScheduled(w.deps, row());
  ok(w.card.video_status === 'Approved' && !w.calls.includes('push:video'), 'a work item that disagrees with its card is left alone');

  w = world(); w.conflict = 1; out = await U.moveToScheduled(w.deps, row());
  ok(out.moved && w.card.caption_status === 'Scheduled', 'a save somebody got in between is judged again on a fresh read');
  w = world(); w.conflict = 9; out = await U.moveToScheduled(w.deps, row());
  ok(!out.moved && out.why === 'changed_meanwhile', 'and given up after the second time, never forced');

  for (const [name, set, r, why] of [
    ['a failed post', () => {}, row({ status: 'failed' }), 'not_sent'], ['a cancelled post', () => {}, row({ status: 'cancelled' }), 'not_sent'],
    ['a post with no card', () => {}, row({ options: {} }), 'no_card'], ['an open trial', (x) => { x.held = true; }, row(), 'trial'],
    ['an archived card', (x) => { x.card.status = 'Archived'; }, row(), 'no_card'],
    ['a card already Posted', (x) => { Object.assign(x.card, { video_status: 'Posted', graphic_status: 'Posted', caption_status: 'Posted', status: 'Posted' }); }, row(), 'nothing_approved']]) {
    w = world(); set(w); const before = words(w); out = await U.moveToScheduled(w.deps, r);
    ok(!out.moved && out.why === why && !w.calls.length && words(w) === before, name + ' changes nothing (' + out.why + ')');
  }
  console.log(failed ? '\n' + failed + ' check(s) failed' : '\ncard-upload: ' + passed + ' checks passed');
  process.exit(failed ? 1 : 0);
})();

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
  // What Today says did not go out: the newest try per network, of cards that still stand ready.
  {
    const NOW = Date.parse('2026-12-24T12:00:00Z'), card = (over) => ({ client: 'fixture', id: 'c1', name: ' Post one ', scheduled_date: '2026-12-24', status: 'Scheduled', ...over });
    const bad = (over = {}) => ({ id: 'r1', status: 'failed', error: 'Too long', scheduled_for: '2026-12-24T01:00:00Z', created_at: '2026-12-23T01:00:00Z', title: '', options: { card_id: 'c1', card_client: 'fixture' }, ...over });
    const names = (ig, tk, c) => U.failedCards(ig, tk, [c || card()], NOW).map((x) => [x.client, x.id, x.name, x.date, x.nets.map((n) => n.name + ':' + n.id).join()].join('|')).join();
    ok(names([], [bad()]) === 'fixture|c1|Post one|2026-12-24|tiktok:r1', 'a failed post of a scheduled card is told, with its row (' + names([], [bad()]) + ')');
    ok(names([], [bad(), bad({ id: 'r2', status: 'scheduled', created_at: '2026-12-24T02:00:00Z' })]) === '', 'not once it is on its way again');
    ok(names([], [bad()], card({ status: 'Posted' })) === '' && names([], [bad()], card({ status: 'Tweaks Needed' })) === '', 'not for a card marked Posted, or sent back for changes');
    ok(names([], [bad({ scheduled_for: '2026-12-01T01:00:00Z', created_at: '2026-12-01T00:00:00Z' })]) === '', 'and not for ever: two weeks');
    ok(names([], [bad({ options: { card_id: 'c1', card_client: 'other' } })]) === '', "another client's card with the same id is not this one");
  }
  same(U.cardPosts([row({ status: 'cancelled' })]), {}, 'a cancelled post is not shown');
  same(U.cardPosts([row({ options: {} }), row({ options: { card_id: '__proto__' } })]), {}, 'a post with no card is not shown');
  const at = (t) => Date.parse(t), DAY = '2026-12-24T12:00:00Z';
  ok(U.cardHold([older], [], at(DAY)) === 'failed' && !U.cardHold([older, newer], [], at(DAY)) && !U.cardHold([], [], at(DAY)), 'a failed post holds its card until a newer try went out; a card with no post is never held');
  const later = row({ scheduled_for: '2026-12-26T18:00:00Z', created_at: '2026-12-22T10:00:00Z' });
  ok(U.cardHold([later], [], at(DAY)) === 'waiting' && U.cardHold([older, later], [], at(DAY)) === 'waiting', 'a post, or a retry, set for a later day holds the card');
  ok(U.cardHold([row({ status: 'posted', options: { card_id: 'c1', facebook: { status: 'processing' } } })], [], at(DAY)) === 'waiting', 'one network still going holds it too');
  ok(U.cardHold([], [{ status: 'scheduled', options_json: { card_id: 'c1' }, scheduled_for: '2027-01-20T10:00:00Z', created_at: '2026-12-01T10:00:00Z' }], at('2027-01-21T10:00:00Z')) === 'waiting', 'a post made weeks before its day still counts on that day');
  ok(U.cardHold([older], [], at('2027-01-07T00:59:00Z')) === 'failed' && !U.cardHold([older], [], at('2027-01-07T01:01:00Z')), 'the hold ends 14 days after the post was due');

  // Past due, and nobody has asked yet: the row still says "scheduled" while Post For Me knows it failed.
  const S = await import(path.join(__dirname, '..', 'supabase', 'functions', '_shared', 'instagram-settle.mjs'));
  const NOW = '2026-12-24T12:00:00.000Z', due = row({ post_id: 'sp_1' }), saves = [];
  const io = (r) => ({ pfm: async () => r, save: async (id, patch) => { saves.push([id, patch.status]); return {}; } });
  ok(U.isPastDue(due, at(NOW)) && !U.isPastDue(later, at(NOW)), 'only a post whose time has come is asked about');
  let got = await S.settleInstagramRow(due, io({ ok: true, data: { data: [{ post_id: 'sp_1', success: false, error: 'expired' }] } }), NOW);
  ok(got.row.status === 'failed' && got.asked && saves.join() === 'ig_1,failed' && U.cardHold([got.row], [], at(NOW)) === 'failed', 'a failure nobody had read is read, saved, and holds the card');
  got = await S.settleInstagramRow(due, io({ ok: true, data: { data: [{ post_id: 'sp_1', success: true, platform_data: { url: 'u' } }] } }), NOW);
  ok(got.row.status === 'posted' && !U.cardHold([got.row], [], at(NOW)), 'one that went out lets the card go');
  got = await S.settleInstagramRow(due, io({ ok: false }), NOW);
  ok(!got.asked && U.cardHold([got.row], [], at(NOW)) === 'waiting' && saves.length === 2, 'no answer: nothing is saved and the card waits');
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
  w = world(); 
  w.deps.push = async (x) => { w.card[x.component + '_status'] = 'Scheduled'; w.card.status = 'Archived'; w.card.updated_at += '+'; return { ok: true }; };
  out = await U.moveToScheduled(w.deps, row());
  ok(w.card.status === 'Archived' && !w.calls.length && !out.moved, 'a card archived meanwhile stays archived');
  w = world(); w.deps.save = async () => { w.card.status = 'Archived'; w.card.updated_at += '!'; return { ok: false, conflict: true }; };
  out = await U.moveToScheduled(w.deps, row());
  ok(w.card.status === 'Archived' && !out.moved, 'also when it was archived between the read and the save');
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

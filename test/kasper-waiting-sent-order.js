'use strict';
/*
 * "Waiting for your review" is ordered oldest hand-off first: by when each card reached Kasper, not by scheduled date.
 * Urgent pings stay a separate section above, untouched by this order.
 *
 * When a card reached him is the time the database stamps on a part whenever its status changes (video_status_at and
 * its three siblings), so the order needs no read of its own (until 21 Dec 2026 every load read the hand-over log).
 *
 * Executes the shipped helpers.
 */
const fs = require('fs');
const path = require('path');
const { extractFunction } = require('./helpers/extract-function');

const part = name => fs.readFileSync(path.join(__dirname, '../src/index', name), 'utf8');
const QUEUE = part('330-kasper-review-history.js.part'), SHARED = part('305-core-kasper-shared.js.part'), TRIALS = part('189-trial-reels-card.js.part');

let failures = 0;
function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures++; console.error('FAIL  ' + message); }
}

const world = board => {
  const window = { __svAlfredBoard: !!board, __svBoardAt: () => board };
  const cards = {};
  const api = new Function('window', '_kasperIsFinished', '_calKasperUrgentActive', '_trlSlug', '_trlCards', '_kasperScrapping',
    [QUEUE.match(/const _KASPER_PARTS = .*;/)[0], QUEUE.match(/const _kasperBoardStatus = .*;/)[0],
      extractFunction(TRIALS, 'svTrialWaitsSince'), extractFunction(QUEUE, '_kasperSentAtMs'),
      extractFunction(QUEUE, '_kasperSortBySentAt'), extractFunction(SHARED, '_kasperPartitionItems')].join('\n')
    + '\nreturn { _kasperSortBySentAt, _kasperPartitionItems };')(
    window, p => !!p.finished, p => !!p.urgent, slug => slug, cards, new Set());
  return Object.assign(api, { cards, order: items => api._kasperSortBySentAt(items).map(it => it.post.id).join() });
};

const KA = 'Kasper Approval', on = day => '2026-09-' + day + 'T00:00:00Z', at = day => Date.parse(on(day));
const item = (id, post) => ({ client: 'Test client', post: Object.assign({ id, client: 'test' }, post) });
const kasper = world('');

// Scheduled dates deliberately run OPPOSITE to hand-off order.
const A = item('a', { video_status: KA, video_status_at: on(20), scheduled_date: '2026-10-01' });
const B = item('b', { caption_status: KA, caption_status_at: on(22), scheduled_date: '2026-09-25' });
const C = item('c', { video_status: KA, video_status_at: on(23), graphic_status: KA, graphic_status_at: on(18), scheduled_date: '2026-09-24' });
const D = item('d', { video_status: KA, video_status_at: on(19), caption_status: 'Client Approval', caption_status_at: on('01'), scheduled_date: '2026-09-26' });
const E = item('e', { title_status: KA, scheduled_date: '2026-09-20' });   // no stamp at all
const U = item('u', { video_status: KA, video_status_at: on(24), urgent: true, scheduled_date: '2026-12-01' });

const items = [E, A, U, B, D, C];
kasper._kasperSortBySentAt(items);
const { urgent, waiting } = kasper._kasperPartitionItems(items);
const order = waiting.map(it => it.post.id).join();
ok(order === 'c,d,a,b,e', 'waiting is oldest hand-off first, not scheduled date (got ' + order + ')');
ok(urgent.length === 1 && urgent[0].post.id === 'u', 'an urgent ping stays in its own section above');
ok(C.sentAtMs === at(18), 'a card with two waiting parts is dated by the one that has waited longest');
ok(D.sentAtMs === at(19), 'a part that is no longer with Kasper does not date the card');
ok(E.sentAtMs === Infinity, 'a card with no stamp sorts last');

const dated = kasper.order([item('f1', { video_status: KA, scheduled_date: '2026-09-30' }), item('f2', { video_status: KA, scheduled_date: '2026-09-28' })]);
ok(dated === 'f2,f1', 'with no stamps at all it falls back to the scheduled date');

// A trial card can be with Kasper for one of its versions while its own parts are with the client.
kasper.cards.test = { cards: { t: { versions: [
  { waits: { kasper: true }, smm_ok_at: on(21) },
  { waits: { kasper: true }, updated_at: on(17) },
  { waits: { kasper: false }, smm_ok_at: on('02') },
] } } };
const T = item('t', { video_status: 'Client Approval', video_status_at: on('03') });
ok(kasper.order([A, T, D]) === 't,d,a' && T.sentAtMs === at(17), 'a card here for its trial versions goes by the version that has waited longest');

// With the editors: the card he sent back first is on top.
const W1 = item('w1', { finished: true, video_status: 'Tweaks Needed', video_status_at: on(15), graphic_status: 'Client Approval', graphic_status_at: on('04') });
const W2 = item('w2', { finished: true, video_status: 'Tweaks Needed', video_status_at: on(12) });
ok(kasper.order([W1, W2]) === 'w2,w1', 'cards with the editors go by when he sent them back');

// A side board goes by its own status.
const alfred = world('Alfred Review');
const S1 = item('s1', { video_status: 'Alfred Review', video_status_at: on(16), graphic_status: KA, graphic_status_at: on('05') });
const S2 = item('s2', { video_status: 'Alfred Review', video_status_at: on(14) });
ok(alfred.order([S1, S2]) === 's2,s1', 'a side board orders by the parts at its own status');

/* A card he answered in this sitting keeps its place on the next refresh: nothing of it waits on him any more, so by its
   times alone it would drop to the end, and Next post would open the last card instead of the one after it. */
const was = (items, id, extra) => new Map(items.map(it => [it.post.id, it.post.id === id ? Object.assign({}, it, extra) : it]));
const P = item('p', { video_status: KA, video_status_at: on(11) }), Q = item('q', { video_status: KA, video_status_at: on(12) }), R = item('r', { video_status: KA, video_status_at: on(13) });
kasper.order([P, Q, R]);
const sent = { video_status: 'Client Approval', video_status_at: on(25) };
const approved = () => item('p', sent);
ok(kasper._kasperSortBySentAt([approved(), Q, R], was([P, Q, R], 'p', { _touchedComps: new Set(['video']) })).map(i => i.post.id).join() === 'p,q,r', 'a card he approved keeps its place');
ok(kasper._kasperSortBySentAt([approved(), Q, R], was([P, Q, R], 'p', {})).map(i => i.post.id).join() === 'q,r,p', 'a card answered elsewhere goes last, as before');
ok(kasper._kasperSortBySentAt([approved(), Q, R], was([P, Q, R], 'p', { _heldPlace: true })).map(i => i.post.id).join() === 'p,q,r', 'it keeps the place on later refreshes, and a trial version answer does too');
const back = item('p', { video_status: KA, video_status_at: on(26) });
ok(kasper._kasperSortBySentAt([back, Q, R], was([Object.assign(approved(), { post: Object.assign({ finished: true }, approved().post), sentAtMs: P.sentAtMs }), Q, R], 'p', { _heldPlace: true })).map(i => i.post.id).join() === 'q,r,p', 'sent back after he finished it, it joins the end');

ok(!/calendar_post_events/.test(QUEUE), 'the queue reads no hand-over log');

if (failures) { console.error('\n' + failures + ' check(s) failed'); process.exit(1); }
console.log('\nKasper waiting-order checks passed');

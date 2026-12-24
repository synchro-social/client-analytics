'use strict';
/*
 * Trial version card, step 4 part 3 (plan docs/plans/2026-11-trial-version-card/plan.md, 2.2 items 1 to 7): the
 * placement reconcile's rules, supabase/functions/trial-reels/route.mjs, offline. The real function is driven end to end
 * in test/trial-reels-function-deno.ts.
 */
const path = require('node:path');
let passed = 0;
const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : ' (got ' + JSON.stringify(a) + ')'));

(async () => {
  const R = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'route.mjs'));
  const V = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'v2.mjs'));
  const okP = () => Object.assign(V.emptyPart(), { smm_ok_at: 't', kasper_ok_at: 't', client_ok_at: 't' });
  const tw = () => Object.assign(V.emptyPart(), { change: { by: 'smm', note: 'x', at: 't', needs_client: true }, rev: 1 });
  const v = (l, o) => Object.assign({ id: 'v' + l, letter: l, status: 'waiting', frame_url: 'https://f.io/' + l, parts: { video: okP(), thumbnail: okP(), caption: okP() } }, o || {});

  // Statuses
  eq(['in_progress', 'tweak', 'smm_approval', 'scheduled', 'posted', 'backlog', 'todo', 'triage'].map(R.slugToCal),
    ['In Progress', 'Tweaks Needed', 'For SMM Approval', 'Scheduled', 'Posted', 'In Progress', 'In Progress', null], 'status words follow production_native_calendar_status_map');
  eq(R.CAL_TO_SLUG['Kasper Approval'], 'kasper_approval', 'and back to Production\'s slug');

  // Scope (round 17 M2, 21.1)
  const sw = (o) => Object.assign({ rules: 'v2', enabled: true, winner_letter: null, trial_closed_at: null, swap_record: null }, o || {});
  const two = [v('A'), v('B')];
  ok(R.inScope(sw(), two), 'scope: an open v2 trial with two counted versions');
  ok(!R.inScope(sw({ rules: 'v1' }), two) && !R.inScope(sw({ rules: null }), two), 'scope: never a v1 or undecided card');
  ok(!R.inScope(sw({ winner_letter: 'B' }), two), 'scope: never after the winner (21.9 L8)');
  ok(!R.inScope(sw({ trial_closed_at: 't' }), two), 'scope: never a closed trial (21.1)');
  ok(!R.inScope(sw({ enabled: false }), two), 'scope: never a switched-off card');
  ok(!R.inScope(sw(), [v('A'), v('B', { status: 'dropped' })]), 'scope: one counted version that never went on trial is an ordinary card (21.1)');
  ok(R.inScope(sw(), [v('A', { status: 'on trial' }), v('B', { status: 'dropped' })]), 'scope: a running trial a drop left with one version stays in scope');
  ok(R.inScope(sw({ enabled: false, swap_record: { state: 'pending' } }), [v('A')]), 'scope: a pending swap, enabled or not');

  // Ours (2.2 item 2 (b))
  const ev = (id, from, to, key) => ({ id, from_status: from, to_status: to, payload: key ? { outbound: { dedup_key: 'write-ui:status:deliverable:del_x:' + key } } : {} });
  ok(R.isOurs(ev(1, 'a', 'b', 'trial-route:p1:video:abcd1234')), 'ours: a receipt whose request id starts with trial-route:');
  ok(!R.isOurs(ev(1, 'a', 'b', 'ui-12345678')) && !R.isOurs(ev(1, 'a', 'b')), 'a person\'s: any other receipt');
  const rid = R.requestIdFor('p_native_ab.c_1', 'video', 'Q9z!x');
  ok(/^[a-zA-Z0-9][a-zA-Z0-9:_-]{7,199}$/.test(rid) && rid.startsWith('trial-route:p_native_ab-c_1:video:'), 'request id: validRequestId accepts it, no dots (' + rid + ')');

  // Seed (2.2 item 6)
  eq(R.seedComp({ events: [ev(3), ev(9), ev(5)], W: 'In Progress', computed: 'For SMM Approval' }), { judged_id: 9, yield: 'For SMM Approval', blocked: null }, 'seed: judged_id is the newest receipt; the differing column stands as yield');
  eq(R.seedComp({ events: [], W: 'Scheduled', computed: 'Scheduled' }), { judged_id: 0, yield: null, blocked: null }, 'seed: no receipt, column already right');

  // Judge (2.2 item 2 (c))
  const st = { judged_id: 5, yield: null, blocked: null };
  eq(R.judge(st, [ev(4, 'tweak', 'in_progress'), ev(6, 'in_progress', 'tweak', 'trial-route:p:video:aaaa1111')], 'Tweaks Needed'),
    { judged_id: 6, yield: null, person: null, changed: true }, 'judge: only our receipt is new: advance, no yield');
  const j2 = R.judge(st, [ev(6, 'tweak', 'in_progress'), ev(7, 'in_progress', 'smm_approval')], 'Tweaks Needed');
  eq([j2.judged_id, j2.yield, j2.person.from, j2.person.to], [7, 'Tweaks Needed', 'Tweaks Needed', 'For SMM Approval'], 'judge: a person\'s moves yield the computed value; the batch\'s first from, its newest to (round 18 L5)');
  eq(R.judge(st, [ev(8, 'in_progress', 'scheduled')], 'Scheduled').yield, null, 'judge: a move onto the computed value yields nothing (the person agrees; round 18 M6)');

  // Archive and restore (24 Dec 2026)
  const cal = (id, from, to) => ({ id, from_status: from, to_status: to, payload: { surface: 'calendar' } });
  eq(R.judge(st, [cal(6, 'kasper_approval', 'backlog')], 'Kasper Approval'), { judged_id: 6, yield: null, person: null, changed: true }, 'judge: an archive that parks the task in Backlog is nobody\'s move');
  eq(R.judge(st, [cal(6, 'kasper_approval', 'backlog'), cal(7, 'backlog', 'backlog'), cal(8, 'backlog', 'kasper_approval')], 'Kasper Approval').person, null, 'judge: nor is the restore that brings it back, parked twice or not');
  eq(R.judge(st, [cal(6, 'kasper_approval', 'backlog'), cal(7, 'backlog', 'smm_approval')], 'Kasper Approval').person.to, 'For SMM Approval', 'judge: a move to anywhere else is a person\'s');
  eq(R.judge(st, [cal(6, 'backlog', 'kasper_approval')], 'For SMM Approval').person.to, 'Kasper Approval', 'judge: so is a press on a task that simply started in Backlog');
  eq(R.judge(st, [{ ...cal(6, 'smm_approval', 'backlog'), payload: { surface: 'production' } }], 'For SMM Approval').person.to, 'In Progress', 'judge: and Backlog set in Production');

  // What a person's move does to the versions (map rules 14 to 16)
  const held = () => Object.assign(V.emptyPart(), { held: true });
  const smm = () => V.emptyPart(), client = () => Object.assign(V.emptyPart(), { smm_ok_at: 't', kasper_ok_at: 't' });
  const vid = (l, video, o) => v(l, Object.assign({ thumbnail_url: 'https://e/' + l + '.jpg', caption: 'Words ' + l, parts: { video, thumbnail: okP(), caption: okP() } }, o || {}));
  const c0 = { one: false, placed: false, cardLetter: 'A', alfred: false };
  const says = (list) => list.map((m) => [m.letter, m.part, m.how, m.word, m.by].join(' '));
  const move = (from, to, by) => ({ from, to, client: by === 'client' ? to : null });
  const many = (m, versions, comp, o) => says(R.carried(m, versions, comp || 'video', Object.assign({}, c0, o || {})));
  const handOver = move('Tweaks Needed', 'For SMM Approval');
  eq(many(handOver, [vid('A', okP()), vid('C', tw())]), ['C video cut For SMM Approval smm'], 'hand-over: the one version being fixed has its new cut');
  eq(many(handOver, [vid('B', tw()), vid('C', tw())]), [], 'hand-over: with two being fixed nobody can tell which one, so none moves');
  eq(many(move('In Progress', 'For SMM Approval'), [vid('A', held()), vid('B', held()), vid('C', held(), { frame_url: null })]), ['A video cut For SMM Approval smm', 'B video cut For SMM Approval smm'],
    'hand-over: every version still being made that has its file goes to the SMM, the one without a link does not');
  eq(many(move(null, 'For SMM Approval'), [vid('A', okP()), vid('B', tw())]), ['B video cut For SMM Approval smm'], 'hand-over: from Rocio\'s look too');
  eq(many(move('Kasper Approval', 'For SMM Approval'), [vid('A', okP()), vid('B', tw())]), [], 'a move back from Kasper is no new cut');
  eq(many(move('Tweaks Needed', 'In Progress'), [vid('A', okP()), vid('C', tw())]), [], 'an editor who starts on the change (In Progress) has not made it yet');
  eq(many(move('Tweaks Needed', 'Approved'), [vid('A', okP()), vid('C', tw())]), [], 'several versions: Approved on the card says nothing about one of them');
  eq(many(handOver, [vid('A', okP()), vid('C', tw())], 'video', { placed: true }), [], 'scheduled, on trial or won: the card no longer speaks for the versions');
  eq(many(handOver, [vid('A', okP()), vid('C', tw(), { bot_made: true, bot_on: true })]), [], 'a version the trial bot is fixing is the bot\'s to hand over');
  eq(many(handOver, [v('A'), v('C', { thumbnail_url: 'https://e/x.jpg', parts: { video: okP(), thumbnail: tw(), caption: okP() } })], 'graphic'), ['C thumbnail cut For SMM Approval smm'], 'the thumbnail work item speaks for the thumbnail');
  eq(many(move('Client Approval', 'Approved', 'client'), [vid('A', client()), vid('B', client())]), ['A video client_ok Approved client'], 'the client\'s ordinary OK is for the card\'s own version');
  eq(many(move('Client Approval', 'Approved', 'client'), [v('A', { parts: { video: okP(), thumbnail: okP(), caption: client() } }), vid('B', okP())], 'caption'), ['A caption client_ok Approved client'], 'also on the caption, which has no work item (21 Dec 2026: it was put back within seconds)');
  eq(many(move('Client Approval', 'Tweaks Needed', 'client'), [vid('A', client()), vid('B', okP())]), ['A video word Tweaks Needed client'], 'and so is the change they ask for');
  eq(many(move('Client Approval', 'Approved', 'client'), [vid('A', smm()), vid('B', okP())]), [], 'the client cannot approve what does not wait on them');
  const one1 = { one: true };
  eq(many(move('For SMM Approval', 'Kasper Approval'), [vid('A', smm())], 'video', one1), ['A video word Kasper Approval smm'], 'one version left: the card is that version, so it takes the word');
  eq(many(move('Tweaks Needed', 'For SMM Approval'), [vid('A', tw())], 'video', one1), ['A video cut For SMM Approval smm'], 'one version left: For SMM Approval after a change is its new cut');
  eq(many(move('Approved', 'Scheduled'), [vid('A', okP())], 'video', one1), [], 'one version left: Scheduled and Posted are the card\'s, not the version\'s');
  eq(many(move('For SMM Approval', 'Alfred Review'), [vid('A', smm())], 'video', one1), [], 'Alfred\'s word reaches no version while his step is off');
  eq(many(move('For SMM Approval', 'Alfred Review'), [vid('A', smm())], 'video', { one: true, alfred: true }), ['A video word Alfred Review smm'], 'and does once it is on');
  eq(many(move('For SMM Approval', 'Approved'), [vid('A', okP())], 'video', one1), [], 'a word it already has changes nothing');

  // A part with no work item (21 Dec 2026): judged from the card's own column and its history line
  const line = (action, to, o) => Object.assign({ id: 5, action, to_status: to, from_status: 'For SMM Approval', actor: 'Someone', role: 'smm', ts: '2026-12-21T10:00:00.000Z' }, o || {});
  const mem = (last, y) => ({ last, yield: y || null });
  eq(R.judgeWord(mem('Approved'), 'Approved', 'In Progress', {}), { person: null, mem: mem('Approved') }, 'word: the same as at the last look, nobody moved it');
  eq(R.judgeWord(mem('Approved', 'In Progress'), 'Approved', 'In Progress', {}).mem.yield, 'In Progress', 'word: a person\'s move goes on standing');
  eq(R.judgeWord(mem('Approved'), 'Tweaks Needed', 'Tweaks Needed', { line: line(R.FOLLOWS, 'Tweaks Needed') }).person, null, 'word: our own write is nobody\'s move');
  const pw = R.judgeWord(mem('Client Approval'), 'Approved', 'Client Approval', { line: line('status_change', 'Approved', { role: 'client' }) });
  eq([pw.person.from, pw.person.to, pw.person.client, pw.mem.yield], ['Client Approval', 'Approved', 'Approved', 'Client Approval'], 'word: the client\'s own answer is told apart, and stands');
  eq(R.judgeWord(mem('Approved'), 'Kasper Approval', 'Kasper Approval', { line: line('status_change', 'Kasper Approval') }).mem.yield, null, 'word: a move onto what the versions say yields nothing');
  eq([!!R.judgeWord(null, 'Approved', 'In Progress', { columnAt: 20, versionsAt: 10 }).person, !!R.judgeWord(null, 'Approved', 'In Progress', { columnAt: 10, versionsAt: 20 }).person], [true, false],
    'word: at the very first look what changed last counts, the column or a version');
  const at0 = Date.parse('2026-12-21T10:00:00.000Z');
  eq([R.lineComing(null, 'Approved', at0, at0 + 1000), R.lineComing(null, 'Approved', at0, at0 + 60000), R.lineComing(line('status_change', 'Approved'), 'Approved', at0 + 300, at0 + 1000)], [true, false, false],
    'word: a save\'s history line comes after its answer, so a fresh word waits for it, but not for ever');

  // What the card may leave, and its one status
  eq(['', 'pick', 'clear', 'unschedule'].map((own) => R.mayLeave('Posted', 'Approved', { own })), [false, false, true, false], 'leave: only Clear winner takes a card back from Posted');
  eq([R.mayLeave('Scheduled', 'Approved', {}), R.mayLeave('Scheduled', 'Approved', { ours: true }), R.mayLeave('Scheduled', 'Posted', {}), R.mayLeave('Scheduled', 'Approved', { own: 'unschedule' })], [false, true, true, true],
    'leave: a Scheduled set by hand stands; our own goes, and Unschedule takes back any');
  eq([R.forced('', 'Scheduled'), R.forced('unschedule', 'Scheduled'), R.forced('unschedule', 'Approved'), R.forced('pick', 'Approved')], [false, true, false, true], 'forced: a step that places the card itself');
  const cardOf = (video, graphic, caption) => ({ video_status: video, graphic_status: graphic, caption_status: caption });
  eq([R.overallStatus(cardOf('Approved', 'Approved', 'Approved')), R.overallStatus(cardOf('Approved', 'Tweaks Needed', 'In Progress')), R.overallStatus(cardOf('Approved', 'N/A', 'Client Approval')), R.overallStatus(cardOf('Approved', 'Approved', '')),
    R.overallStatus(cardOf('N/A', 'N/A', 'N/A')), R.overallStatus(cardOf('Approved', 'Something else', 'Approved'))], ['Approved', 'Tweaks Needed', 'Client Approval', 'In Progress', 'N/A', null],
    'overall: the least advanced part; N/A does not count, blank is In Progress, an unknown word is left alone');

  // Push or not (2.2 item 2 (e), item 5)
  const s0 = { judged_id: 1, yield: null, blocked: null };
  ok(R.shouldPush({ W: 'In Progress', computed: 'Tweaks Needed', state: s0, candidateHash: 'h' }), 'push: the column differs and nothing is yielded');
  ok(!R.shouldPush({ W: 'Tweaks Needed', computed: 'Tweaks Needed', state: s0, candidateHash: 'h' }), 'push: never when the column is the computed value');
  ok(!R.shouldPush({ W: 'In Progress', computed: 'Tweaks Needed', state: Object.assign({}, s0, { yield: 'Tweaks Needed' }), candidateHash: 'h' }), 'push: never over a judged move while the computed value equals what was yielded');
  ok(R.shouldPush({ W: 'In Progress', computed: 'For SMM Approval', state: Object.assign({}, s0, { yield: 'Tweaks Needed' }), candidateHash: 'h' }), 'push: once a version change moves the computed value off the yield');
  ok(!R.shouldPush({ W: 'In Progress', computed: 'Approved', state: Object.assign({}, s0, { blocked: { code: 'artifact_not_resolvable', candidate_url_hash: 'h' } }), candidateHash: 'h' }), 'push: skipped while blocked on the same candidate URL');
  ok(R.shouldPush({ W: 'In Progress', computed: 'Approved', state: Object.assign({}, s0, { blocked: { code: 'artifact_not_resolvable', candidate_url_hash: 'h' } }), candidateHash: 'h2' }), 'push: a changed candidate URL unblocks');
  ok(!R.shouldPush({ W: 'In Progress', computed: null, state: s0, candidateHash: 'h' }), 'push: no counted version, no opinion');

  // Computed value (routeStatusFor through route.mjs)
  eq(R.computedFor([v('A'), v('B', { parts: { video: tw(), thumbnail: okP(), caption: okP() } })], { card_letter: 'A' }, 'video'), 'Tweaks Needed', 'computed: Tweaks Needed on any counted version wins');
  eq(R.computedFor([v('A'), v('B')], { scheduled_at: 't' }, 'video'), 'Scheduled', 'computed: Scheduled once scheduled');
  eq(R.computedFor([v('A'), v('B')], { winner_letter: 'B' }, 'video'), 'Posted', 'computed: Posted with a winner');
  const fixing = (l) => vid(l, tw(), { bot_made: true, bot_on: true });
  eq(R.computedFor([vid('A', okP()), fixing('B')], { card_letter: 'A' }, 'video'), 'Approved', 'computed: a version the trial bot is fixing asks nothing of the team');
  eq(R.computedFor([fixing('B')], { card_letter: 'B' }, 'video'), 'In Progress', 'computed: with only such versions left the card is In Progress');
  eq(R.computedFor([vid('A', okP()), vid('B', tw(), { bot_made: true, bot_on: false })], { card_letter: 'A' }, 'video'), 'Tweaks Needed', 'computed: where the bot does not work, its versions are the team\'s to fix');
  eq([R.CAL_TO_SLUG['Alfred Review'], R.slugToCal('alfred_review')], ['alfred_review', 'Alfred Review'], 'Alfred Review is a place for the work item too');
  eq(R.nextRouteWritten({ rv: 4, video: { judged_id: 1 } }, 'graphic', { judged_id: 2, yield: null, blocked: null }),
    { rv: 5, video: { judged_id: 1 }, graphic: { judged_id: 2, yield: null, blocked: null } }, 'route_written: one component replaced, rv bumped');

  const oneV = [{ letter: 'A', status: 'waiting' }], twoV = [{ letter: 'A', status: 'waiting' }, { letter: 'B', status: 'waiting' }];
  const swOnV = { rules: 'v2', enabled: true, winner_letter: null, trial_closed_at: null, swap_record: null };
  eq(R.mirrorsOne(swOnV, oneV), true, 'oneV live version: the card mirrors it');
  eq(R.mirrorsOne(swOnV, twoV), false, 'twoV live versions: that is the placement (inScope), not a mirror');
  eq(R.mirrorsOne(Object.assign({}, swOnV, { enabled: false }), oneV), false, 'switch off: no mirror');
  eq(R.mirrorsOne(Object.assign({}, swOnV, { winner_letter: 'A' }), oneV), false, 'a winner: no mirror');
  eq(R.mirrorsOne(swOnV, [{ letter: 'A', status: 'waiting' }, { letter: 'B', status: 'dropped' }]), true, 'a dropped version does not count');
  eq(R.mirrorsOne(swOnV, [{ letter: 'A', status: 'on trial' }]), false, 'on trial: the trial rules');
  console.log(`\ntrial-route-logic: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

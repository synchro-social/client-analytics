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

  // Exactly one (2.2)
  const p = { from: 'Tweaks Needed', to: 'In Progress' };
  eq(R.exactlyOne(p, [v('A'), v('C', { parts: { video: tw(), thumbnail: okP(), caption: okP() } })], 'video'), { letter: 'C', part: 'video' }, 'exactly one: the one version waiting for a video fix');
  eq(R.exactlyOne(p, [v('B', { parts: { video: tw(), thumbnail: okP(), caption: okP() } }), v('C', { parts: { video: tw(), thumbnail: okP(), caption: okP() } })], 'video'), null, 'exactly one: two waiting, no version changes');
  eq(R.exactlyOne({ from: 'Tweaks Needed', to: 'Approved' }, [v('C', { parts: { video: tw(), thumbnail: okP(), caption: okP() } })], 'video'), null, 'exactly one: never a move to Approved or Scheduled (round 9 L5)');
  eq(R.exactlyOne(p, [v('C', { parts: { video: tw(), thumbnail: okP(), caption: okP() } })], 'video', { scheduled: true }), null, 'exactly one: never after Schedule');
  eq(R.exactlyOne(p, [v('A'), v('C', { thumbnail_url: 'https://e/x.jpg', parts: { video: okP(), thumbnail: tw(), caption: okP() } })], 'graphic'), { letter: 'C', part: 'thumbnail' }, 'exactly one: the thumbnail sub-issue maps the thumbnail part');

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
  // The caption follows the video (23 Nov 2026): it has no work item, so it is moved from the video's placement value
  eq(R.captionFollows('Scheduled', 'Approved'), 'Scheduled', 'caption: follows the video to Scheduled');
  eq(R.captionFollows('Posted', 'Approved'), 'Posted', 'caption: follows the video to Posted');
  eq(R.captionFollows('Posted', 'Scheduled'), 'Posted', 'caption: Scheduled goes on to Posted');
  eq(R.captionFollows('Posted', 'In Progress'), 'Posted', 'caption: even from In Progress');
  eq(R.captionFollows('Posted', 'Posted'), null, 'caption: already Posted, nothing to write');
  eq(R.captionPlacement('Approved', 'In Progress'), 'Approved', 'caption placement: all versions approved moves an In Progress caption');
  eq(R.captionPlacement('Approved', 'Approved'), null, 'caption placement: already there');
  eq(R.captionPlacement('Tweaks Needed', 'Approved'), 'Tweaks Needed', 'caption placement: a change asked moves it too');
  eq(R.captionPlacement('Scheduled', 'Approved'), null, 'caption placement: Scheduled is captionFollows');
  eq(R.captionPlacement('Approved', 'Scheduled'), null, 'caption placement: never takes back a Scheduled');
  eq(R.captionPlacement('Approved', 'Scheduled', { takeBack: true }), 'Approved', 'caption placement: a plain one-version card takes back a leftover Scheduled');
  eq(R.captionPlacement('Approved', 'Posted', { takeBack: true }), 'Approved', 'caption placement: and a leftover Posted');
  eq(R.captionPlacement('Scheduled', 'Posted', { takeBack: true }), null, 'caption placement: never to Scheduled even with takeBack');
  eq(R.captionPlacement(null, 'In Progress'), null, 'caption placement: nothing computed');
  eq(R.captionFollows('Scheduled', 'Posted'), null, 'caption: never taken back from Posted');
  eq(R.captionFollows('Scheduled', 'Scheduled'), null, 'caption: already Scheduled, nothing to write');
  eq(R.captionFollows('Approved', 'Scheduled'), 'Approved', 'caption: a Scheduled the trial set is taken back when the card is unscheduled');
  eq(R.captionFollows('Approved', 'Approved'), null, 'caption: unscheduled and unmoved, nothing to write');
  eq(R.captionFollows('Approved', 'Posted'), null, 'caption: a Posted caption is left alone on Clear');
  eq(R.captionFollows(null, 'Scheduled'), null, 'caption: no video value, no opinion');
  eq(R.captionFollows('Scheduled', null), 'Scheduled', 'caption: no status yet follows too');
  eq([R.captionFollows('Scheduled', 'N/A'), R.captionFollows('Posted', 'N/A'), R.captionPlacement('Approved', 'N/A', { takeBack: true })], [null, null, null], 'caption: a caption marked N/A stays N/A');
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

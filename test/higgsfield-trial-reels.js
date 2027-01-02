#!/usr/bin/env node
// studio_action "trial_reels" (trialreels.mjs). Offline: the table is an array. The test client is spelled
// with an underscore here; any other client is made up.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

(async () => {
  const sa = await import(path.join(dir, 'studioaction.mjs'));
  const T = 'Sidney_Laruel';
  let table = [];
  let n = 0;
  const key = (r) => [r.client, r.batch, r.video, r.letter].join('|');
  const deps = (missing) => () => ({
    author: 'Ana',
    cardClient: async (id) => (/^p_gone/.test(id) ? null : T),
    insert: async (rows) => {
      if (missing) return { missing: true };
      if (rows.some((r) => table.some((t) => key(t) === key(r)))) return { duplicate: true };
      rows.forEach((r) => table.push({ ...r, id: `00000000-0000-0000-0000-${String(++n).padStart(12, '0')}`, created_at: 'now' }));
      return {};
    },
    list: async (q) => (missing ? { missing: true } : table.filter((r) => (!q.client || r.client.toLowerCase() === q.client.toLowerCase()) && (!q.video || r.video === q.video))),
    get: async (id) => (missing ? { missing: true } : table.find((t) => t.id === id) || null),
    find: async (q) => (missing ? { missing: true } : table.find((t) => key(t) === key(q)) || null),
    findByPost: async (q) => (missing ? { missing: true } : table.find((t) => t.post_id === q.post_id && t.letter === q.letter) || null),
    update: async (id, patch) => { const r = table.find((t) => t.id === id); if (!r) return null; Object.assign(r, patch); return r; },
  });
  const run = (args, missing) => sa.studioAction({ trials: deps(missing) }, 'trial reels', args);

  assert.ok(sa.ACTION_NAMES.includes('trial_reels'), 'listed as an action');
  assert.ok(!/name: "trial_reels"/.test(fs.readFileSync(path.join(dir, 'index.ts'), 'utf8')), 'no new top-level tool');
  const guide = await run({});
  assert.ok(/SAMPLES FIRST/.test(guide), 'guide by default');
  assert.ok(!/views|no clear winner|watch_time/.test(guide), 'guide asks for no numbers (Sidney: the SMM just picks)');

  const rows = [
    { client: T, batch: 'B1', video: '1', letter: 'A', hook: null, hook_type: 'original' },
    { client: T, batch: 'B1', video: '1', letter: 'b', hook: 'A made-up hook', hook_type: 'Situation call-out', other_change: 'music: x.mp3' },
  ];
  assert.ok(/not switched on/.test(await run({ step: 'log', rows }, true)), 'copes without the table');
  // Open to every client (Sidney, 2026-12-03): a made-up other client logs and lists like the test client.
  assert.ok(/^Logged 1 version/.test(await run({ step: 'log', rows: [{ client: 'Other Co', batch: 'B9', video: '1', letter: 'A' }] })), 'another client logs');
  assert.ok(/Other Co|B9/.test(await run({ step: 'list', client: 'Other Co' })), 'another client lists');
  assert.ok(/^Every client's unfinished versions[\s\S]*Other Co: B9 1A/.test(await run({ step: 'list' })), 'no client lists every client');
  table = table.filter((r) => r.client !== 'Other Co');
  n = 0;
  assert.ok(/^Logged 2 versions/.test(await run({ step: 'log', rows })));
  assert.strictEqual(table[1].letter, 'B');
  assert.strictEqual(table[1].member, 'Ana');
  assert.ok(/already logged/.test(await run({ step: 'log', rows })), 'no double log');
  assert.ok(/needs its hook/.test(await run({ step: 'log', rows: [{ client: T, batch: 'B1', video: '2', letter: 'C' }] })));
  assert.ok(/A to G/.test(await run({ step: 'log', rows: [{ client: T, batch: 'B1', video: '2', letter: 'Z', hook: 'x' }] })));
  assert.ok(/same letter twice/.test(await run({ step: 'log', rows: [{ client: T, batch: 'B1', video: '3', letter: 'A' }, { client: T, batch: 'B1', video: '3', letter: 'A' }] })));
  assert.ok(/needs batch/.test(await run({ step: 'log', rows: [{ client: T, video: '3', letter: 'A' }] })));
  assert.ok(/not an id/.test(await run({ step: 'log', rows: [{ client: T, batch: 'B1', video: '3', letter: 'A', deliverable_id: 'x' }] })));
  assert.strictEqual(table.length, 2, 'refusals write nothing');
  assert.ok(/^Logged 1 version/.test(await run({ step: 'log', rows: [{ client: T, batch: 'B2', video: '1', letter: 'A', post_id: 'p_1', deliverable_id: '11111111-1111-4111-8111-111111111111' }] })), 'same video number in a later batch is a new version');
  assert.strictEqual(table[2].post_id, 'p_1', 'post_id kept');
  assert.strictEqual(table[2].deliverable_id, '11111111-1111-4111-8111-111111111111');

  // Replace a cut only after a change was asked.
  const swap = [{ ...rows[1], hook: 'A second made-up hook', replace: true }];
  table[1].member = 'Someone Else';
  assert.ok(/only after a change was asked/.test(await run({ step: 'log', rows: swap })), 'a waiting version logged by someone else is not replaced');
  table[1].member = 'Ana';
  const retry = [{ ...rows[1], hook: 'A retry hook', replace: true }];
  assert.ok(/^Replaced 1 version/.test(await run({ step: 'log', rows: retry })), 'a retry replaces your own waiting version');
  assert.strictEqual(table[1].hook, 'A retry hook');
  table[1].status = 'approved';
  assert.ok(/is "approved"/.test(await run({ step: 'log', rows: swap })), 'an approved version is never replaced');
  table[1].status = 'change asked';
  assert.ok(/^Replaced 1 version/.test(await run({ step: 'log', rows: swap })));
  assert.strictEqual(table[1].hook, 'A second made-up hook');
  assert.ok(/not logged yet/.test(await run({ step: 'log', rows: [{ ...swap[0], video: '9' }] })));

  const listed = await run({ step: 'list', client: T.toLowerCase() });
  assert.ok(listed.includes('B1 1B [change asked] "A second made-up hook" + music: x.mp3'));
  const id = table[1].id;
  assert.ok(/on trial/.test(await run({ step: 'update', id, status: 'on trial' })));
  assert.ok(table[1].posted_at, 'posted time set');
  // The winner is picked only on the SyncView card (Sidney, 2026-10-27).
  for (const s of ['winner', 'lost', 'no clear winner']) {
    assert.ok(/SyncView card, never by the studio/.test(await run({ step: 'update', id, status: s })), s + ' refused');
  }
  assert.strictEqual(table[1].status, 'on trial', 'status unchanged by a refused winner');
  assert.ok(/cannot be logged/.test(await run({ step: 'log', rows: [{ client: T, batch: 'B9', video: '1', letter: 'A', status: 'winner' }] })));
  assert.ok(!/"winner" for one/.test(guide), 'guide no longer tells the SMM to pick the winner here');
  assert.ok(/must be one of/.test(await run({ step: 'update', id, status: 'great' })));
  assert.ok(/Give id/.test(await run({ step: 'update', id: 'x', status: 'lost' })));
  assert.ok(/No trial version/.test(await run({ step: 'update', id: '00000000-0000-0000-0000-000000000099', status: 'lost' })));

  // On a card, approvals and change requests belong to SyncView.
  const carded = table[2].id;
  for (const s of ['approved', 'change asked', 'dropped', 'waiting']) {
    assert.ok(/on a SyncView card/.test(await run({ step: 'update', id: carded, status: s })), s + ' refused on a card');
  }
  assert.ok(/on trial/.test(await run({ step: 'update', id: carded, status: 'on trial' })));
  table.push({ id: '00000000-0000-0000-0000-000000000077', client: 'Other Co', letter: 'A', status: 'waiting' });
  assert.ok(/^Updated/.test(await run({ step: 'update', id: '00000000-0000-0000-0000-000000000077', status: 'dropped' })), 'update works for any client');
  assert.ok(/Unknown step/.test(await run({ step: 'post' })), 'never posts');

  // SyncView seeds Video A on a card (batch = post_id, video "card"): the studio fills it in, never adds a second A.
  table.push({ id: '00000000-0000-0000-0000-000000000088', client: T, batch: 'P42', video: 'card', letter: 'A', post_id: 'P42', status: 'approved', hook: null });
  const before = table.length;
  const seeded = await run({ step: 'log', rows: [
    { client: T, batch: 'B7', video: '3', letter: 'A', post_id: 'P42', hook_type: 'original' },
    { client: T, batch: 'B7', video: '3', letter: 'B', post_id: 'P42', hook: 'A third made-up hook', hook_type: 'question' },
  ] });
  assert.ok(/filled in A already on the card/.test(seeded), seeded);
  assert.strictEqual(table.length, before + 1, 'only B is added');
  const a = table.find((t) => t.id === '00000000-0000-0000-0000-000000000088');
  assert.strictEqual(a.status, 'approved', 'the card keeps its status');
  assert.strictEqual(a.hook_type, 'original');
  assert.ok(/already logged/.test(await run({ step: 'log', rows: [{ client: T, batch: 'B7', video: '3', letter: 'A', post_id: 'P42', hook_type: 'other' }] })), 'a filled row is never overwritten');
  assert.strictEqual(a.hook_type, 'original');

  // Step 2 (plan 2026-11-trial-version-card, round 7 H4, round 8 L3, round 20 L1): the log is closed around the card's
  // gates. cardRules answers the card's switch row; v2On the client's trial_versions_v2.
  const cards = { PV2: { rules: 'v2', enabled: true, scheduled_at: null }, PNULL: { rules: null, enabled: true, scheduled_at: null },
    PV1: { rules: 'v1', enabled: true, scheduled_at: null }, PV2OFF: { rules: 'v2', enabled: false, scheduled_at: null },
    PV2DATE: { rules: 'v2', enabled: false, scheduled_at: '2026-11-20T09:00:00Z' } };
  let flag = true;
  const gated = () => ({ ...deps(false)(), cardRules: async (pid) => cards[pid] || null, v2On: async () => flag });
  const runG = (args) => sa.studioAction({ trials: gated }, 'trial reels', args);
  const addRow = (pid, letter, extra) => ({ id: `00000000-0000-0000-0000-0000000001${String(table.length).padStart(2, '0')}`, client: T, batch: pid, video: 'card', letter, post_id: pid, status: 'waiting', ...extra });
  for (const pid of ['PV2', 'PNULL', 'PV1', 'PV2OFF', 'PV2DATE']) table.push(addRow(pid, 'A', { hook: 'x' }));
  const rowOf = (pid) => table.find((t) => t.post_id === pid && t.letter === 'A');
  // update: "on trial" is refused on a v2 card, and on a card not decided yet while the switch is on; the row is unchanged.
  for (const pid of ['PV2', 'PNULL']) {
    const r = rowOf(pid);
    const said = await runG({ step: 'update', id: r.id, status: 'on trial' });
    assert.ok(/The trial starts on the card: Start trial, or the morning of the scheduled date/.test(said), pid + ': ' + said);
    assert.strictEqual(r.status, 'waiting', pid + ': row unchanged');
    assert.ok(!r.posted_at, pid + ': no posted time');
  }
  // A card on the old rules, and an undecided card while the switch is off, keep today's "on trial".
  assert.ok(/^Updated: .*\[on trial\]/.test(await runG({ step: 'update', id: rowOf('PV1').id, status: 'on trial' })), 'v1 card keeps on trial');
  flag = false;
  const nullOff = table.find((t) => t.post_id === 'PNULL' && t.letter === 'A');
  assert.ok(/^Updated: .*\[on trial\]/.test(await runG({ step: 'update', id: nullOff.id, status: 'on trial' })), 'undecided card with the switch off keeps on trial');
  flag = true;
  // Numbers still go in on a v2 card (only the status is gated).
  assert.ok(/^Updated: /.test(await runG({ step: 'update', id: rowOf('PV2').id, views: 10 })), 'numbers allowed on a v2 card');
  // log: a new letter on a v2 card that is enabled or has a date is refused; on a switched-off undated v2 card, a v1 card
  // or an undecided card it is added as before.
  for (const pid of ['PV2', 'PV2DATE']) {
    const n0 = table.length;
    const said = await runG({ step: 'log', rows: [{ client: T, batch: 'B8', video: pid, letter: 'B', post_id: pid, hook: 'A made-up hook' }] });
    assert.ok(/added on the SyncView card, not here/.test(said), pid + ': ' + said);
    assert.strictEqual(table.length, n0, pid + ': nothing logged');
  }
  for (const pid of ['PV2OFF', 'PV1', 'PNULL']) {
    assert.ok(/^Logged 1 version/.test(await runG({ step: 'log', rows: [{ client: T, batch: 'B8', video: pid, letter: 'B', post_id: pid, hook: 'A made-up hook' }] })), pid + ' adds B');
  }
  // The trial bot with a live trial_runner claim for the same card may add B to E on a v2 card; nobody else.
  const claims = new Set(['PV2']);
  const gatedC = () => ({ ...gated(), runnerClaim: async (pid) => claims.has(pid) });
  const runC = (args) => sa.studioAction({ trials: gatedC }, 'trial reels', args);
  const logRow = (pid, letter, video) => ({ client: T, batch: 'B9', video, letter, post_id: pid, hook: 'A made-up hook' });
  assert.ok(/^Logged 1 version.*: B/.test(await runC({ step: 'log', rows: [logRow('PV2', 'B', 'c1')] })), 'claim for the same card adds B');
  const n1 = table.length;
  assert.ok(/added on the SyncView card, not here/.test(await runC({ step: 'log', rows: [logRow('PV2DATE', 'B', 'c2')] })), 'claim for another card is refused');
  assert.ok(/added on the SyncView card, not here/.test(await runG({ step: 'log', rows: [logRow('PV2', 'C', 'c3')] })), 'no claim is refused');
  claims.clear();
  assert.ok(/added on the SyncView card, not here/.test(await runC({ step: 'log', rows: [logRow('PV2', 'C', 'c4')] })), 'a finished claim is refused');
  assert.strictEqual(table.length, n1, 'refusals write nothing');
  claims.add('PV2');
  assert.ok(/a new version is A to E; F is past E/.test(await runC({ step: 'log', rows: [logRow('PV2', 'F', 'c5')] })), 'the E limit holds with a claim');
  assert.ok(/already logged/.test(await runC({ step: 'log', rows: [logRow('PV2', 'B', 'c1')] })), 'a second B on the card is not added');
  const bs = table.filter((t) => t.post_id === 'PV2' && t.letter === 'B');
  assert.strictEqual(bs.length, 1, 'one B row only');
  table.push(addRow('PV2', 'D', { hook: null }));
  assert.ok(/filled in D already on the card/.test(await runC({ step: 'log', rows: [logRow('PV2', 'D', 'c6')] })), 'an existing row is filled, not doubled');
  assert.strictEqual(table.filter((t) => t.post_id === 'PV2' && t.letter === 'D').length, 1, 'one D row only');
  // Filling in a version SyncView seeded on a v2 card is still allowed (it adds no letter).
  table.push(addRow('PV2', 'C', { hook: null }));
  assert.ok(/filled in C already on the card/.test(await runG({ step: 'log', rows: [{ client: T, batch: 'B8', video: 'x', letter: 'C', post_id: 'PV2', hook: 'A filled hook' }] })), 'seeded row filled');
  // A to E for adding: F and G are refused as new versions, on any card and with no card; nothing is written.
  for (const letter of ['F', 'G']) {
    const n0 = table.length;
    const said = await run({ step: 'log', rows: [{ client: T, batch: 'B10', video: '1', letter, hook: 'A made-up hook' }] });
    assert.ok(/a new version is A to E; [FG] is past E/.test(said), letter + ': ' + said);
    assert.strictEqual(table.length, n0, letter + ': nothing logged');
  }
  // An F already logged can still be replaced after a change was asked.
  table.push({ id: '00000000-0000-0000-0000-000000000199', client: T, batch: 'B11', video: '1', letter: 'F', status: 'change asked', hook: 'old' });
  assert.ok(/^Replaced 1 version/.test(await run({ step: 'log', rows: [{ client: T, batch: 'B11', video: '1', letter: 'F', hook: 'new', replace: true }] })), 'existing F replaceable');
  // The guide's last lines (round 7 H4) and the A to E hooks.
  assert.ok(/The trial starts on the SyncView card \(Start trial, or the morning of the date\); the winner is picked there, with no 24 hours\./.test(guide), 'guide: trial starts on the card');
  assert.ok(/Write 4 hooks \(B to E\)/.test(guide) && !/B to G|After 24 hours/.test(guide), 'guide: B to E, no 24 hours');
  // index.ts gives the two deps, reading the switch row and trial_versions_v2.
  const idx = fs.readFileSync(path.join(dir, 'index.ts'), 'utf8');
  assert.ok(/runnerClaim: async[\s\S]{0,400}from\("studio_trial_requests"\)[\s\S]{0,120}\.eq\("post_id", postId\)\.eq\("status", "working"\)/.test(idx), 'runnerClaim reads a working request for the card');
  assert.ok(/cardRules: async[\s\S]{0,200}from\("trial_reel_cards"\)\.select\("rules,enabled,scheduled_at"\)/.test(idx), 'cardRules reads the switch row');
  assert.ok(/v2On: async[\s\S]{0,200}eq\("key", "trial_versions_v2"\)/.test(idx), 'v2On reads trial_versions_v2');

  // frame_url (a Frame or f.io link) is kept on add, fill and replace, and a bad link is refused.
  {
    const F = 'https://f.io/abc123';
    const before = table.length;
    assert.ok(/^Logged 1 version/.test(await run({ step: 'log', rows: [{ client: T, batch: 'BF', video: '1', letter: 'A', frame_url: F }] })), 'a row with frame_url is logged');
    assert.strictEqual(table[before].frame_url, F, 'frame_url kept on add');
    assert.ok(/frame_url must be one https link/.test(await run({ step: 'log', rows: [{ client: T, batch: 'BF', video: '2', letter: 'A', frame_url: 'javascript:alert(1)' }] })), 'a non https link is refused');
    assert.ok(/frame_url must be one https link/.test(await run({ step: 'log', rows: [{ client: T, batch: 'BF', video: '2', letter: 'A', frame_url: 'https://f.io/' + 'a'.repeat(2000) }] })), 'a link over 2000 characters is refused');
    assert.strictEqual(table.length, before + 1, 'refused rows add nothing');
    table.push({ id: '00000000-0000-0000-0000-0000000009f1', client: T, batch: 'PFILL', video: 'card', letter: 'A', post_id: 'PFILL', status: 'waiting', hook: null });
    assert.ok(/filled in A/.test(await run({ step: 'log', rows: [{ client: T, batch: 'BF', video: '3', letter: 'A', post_id: 'PFILL', hook_type: 'original', frame_url: F }] })), 'seeded row filled');
    assert.strictEqual(table.find((t) => t.id === '00000000-0000-0000-0000-0000000009f1').frame_url, F, 'frame_url written on fill');
    const F2 = 'https://app.frame.io/reviews/xyz';
    table[before].status = 'change asked';
    assert.ok(/^Replaced 1 version/.test(await run({ step: 'log', rows: [{ client: T, batch: 'BF', video: '1', letter: 'A', hook_type: 'original', frame_url: F2, replace: true }] })), 'replace accepted');
    assert.strictEqual(table[before].frame_url, F2, 'frame_url written on replace');
  }

  // A new cut on a card's version after a change was asked restarts it through trial-reels version_new_cut (New cut ready).
  {
    const calls = [];
    const P = 'p_newcut';
    table.push({ id: '00000000-0000-0000-0000-0000000008c1', client: T, batch: P, video: 'card', letter: 'C', post_id: P, status: 'change asked', hook: 'old', member: 'Bot' });
    const withCut = (ok, claim) => () => ({ ...deps(false)(), runnerClaim: async () => claim, newCut: async (q) => { calls.push(q); return ok ? { ok: true } : { ok: false, error: 'swap_in_progress' }; } });
    const cut = (d) => sa.studioAction({ trials: d }, 'trial reels', { step: 'log', rows: [{ client: T, batch: P, video: 'card', letter: 'C', post_id: P, hook: 'new hook', replace: true }] });
    const out = await cut(withCut(true, true));
    assert.ok(/restarted C: back with the SMM/.test(out), 'restart reported: ' + out);
    assert.deepStrictEqual(calls[0], { client: T, post_id: P, letter: 'C', by_bot: true }, 'new cut asked for this card and letter, as the trial bot');
    assert.strictEqual(table.find((t) => t.id === '00000000-0000-0000-0000-0000000008c1').hook, 'new hook', 'hook swapped first');
    // A refused restart says so, and the swap stands.
    const out2 = await cut(withCut(false, false));
    assert.ok(/NOT restarted on the card: C \(swap_in_progress/.test(out2), 'refusal reported: ' + out2);
    assert.strictEqual(calls[1].by_bot, true, 'the studio log marks its new cut as the trial bot\'s even with no open claim (live test, 18 Dec)');
    // A version not on a card, or a retry of a still-waiting version, is not restarted.
    const before = calls.length;
    table.find((t) => t.id === '00000000-0000-0000-0000-0000000008c1').status = 'waiting';
    table.find((t) => t.id === '00000000-0000-0000-0000-0000000008c1').member = 'Ana';
    assert.ok(!/restarted/i.test(await cut(withCut(true, true))), 'own retry: no restart');
    assert.strictEqual(calls.length, before, 'no call on a retry');
  }
  // Versions logged from B on, on a card with no A yet, log A (the card's own video) first.
  {
    const P = 'p_noa';
    const out = await run({ step: 'log', rows: [{ client: T, batch: 'BA', video: '7', letter: 'B', post_id: P, hook: 'h1' }, { client: T, batch: 'BA', video: '7', letter: 'C', post_id: P, hook: 'h2' }] });
    assert.ok(/^Logged 3 versions .*: A, B, C/.test(out), 'A logged first: ' + out);
    const a = table.find((t) => t.post_id === P && t.letter === 'A');
    assert.ok(a && a.hook === null && a.hook_type === 'original' && a.status === 'waiting', 'A is the card video as made');
    assert.ok(/^Logged 1 version.*: D/.test(await run({ step: 'log', rows: [{ client: T, batch: 'BA', video: '7', letter: 'D', post_id: P, hook: 'h3' }] })), 'A not added twice');
    assert.strictEqual(table.filter((t) => t.post_id === P && t.letter === 'A').length, 1);
    assert.ok(/^Logged 1 version.*: B/.test(await run({ step: 'log', rows: [{ client: T, batch: 'BA', video: '8', letter: 'B', hook: 'h4' }] })), 'no card, no A');
  }
  // A card's versions are saved under the card's own client slug and post_id, whatever name and batch the row carries.
  {
    const P = 'p_slug';
    const slugDeps = () => ({ ...deps(false)(), cardClient: async (id) => (id === P ? 'fixture_slug' : null) });
    const out = await sa.studioAction({ trials: slugDeps }, 'trial reels', { step: 'log', rows: [{ client: 'Display Name', batch: 'free text', video: '15', letter: 'A', post_id: P }, { client: 'Display Name', batch: 'free text', video: '15', letter: 'B', post_id: P, hook: 'h' }] });
    assert.ok(/^Logged 2 versions/.test(out), out);
    const mine = table.filter((t) => t.post_id === P);
    assert.strictEqual(mine.length, 2, 'one A only');
    assert.ok(mine.every((t) => t.client === 'fixture_slug' && t.batch === P), 'slug and card id used');
    const gone = await sa.studioAction({ trials: slugDeps }, 'trial reels', { step: 'log', rows: [{ client: 'Display Name', batch: 'x', video: '1', letter: 'B', post_id: 'p_gone', hook: 'h' }] });
    assert.ok(/^Refused, nothing logged: .*no SyncView card/.test(gone), gone);
    assert.strictEqual(table.filter((t) => t.post_id === 'p_gone').length, 0, 'nothing saved');
  }
  // Review of PR 103: one letter per card whatever the video; a failing card read refuses plainly; old rows relabelled.
  {
    const P = 'p_two';
    const d = () => ({ ...deps(false)(), cardClient: async (id) => (id === P ? 'fixture_slug' : id === 'p_err' ? (() => { throw new Error('db down'); })() : null) });
    const two = await sa.studioAction({ trials: d }, 'trial reels', { step: 'log', rows: [{ client: 'X', batch: 'b', video: '1', letter: 'A', post_id: P }, { client: 'X', batch: 'b', video: '2', letter: 'A', post_id: P }] });
    assert.ok(/same letter twice/.test(two), 'two A rows on one card refused: ' + two);
    assert.strictEqual(table.filter((t) => t.post_id === P).length, 0);
    const err = await sa.studioAction({ trials: d }, 'trial reels', { step: 'log', rows: [{ client: 'X', batch: 'b', video: '1', letter: 'B', post_id: 'p_err', hook: 'h' }] });
    assert.ok(/^Refused, nothing logged: .*no SyncView card/.test(err), 'read error refuses plainly: ' + err);
    // Fill: a SyncView-seeded-shaped row under an old display name is moved under the slug and card id.
    table.push({ id: '00000000-0000-0000-0000-0000000007a1', client: 'Old Name', batch: 'old batch', video: 'card', letter: 'A', post_id: P, status: 'waiting', hook: null, hook_type: null });
    assert.ok(/filled in A/.test(await sa.studioAction({ trials: d }, 'trial reels', { step: 'log', rows: [{ client: 'X', batch: 'b', video: '1', letter: 'A', post_id: P, hook_type: 'original' }] })));
    const a = table.find((t) => t.id === '00000000-0000-0000-0000-0000000007a1');
    assert.ok(a.client === 'fixture_slug' && a.batch === P, 'fill relabels');
    // Replace: an old row at change asked is moved under the slug and card id too.
    table.push({ id: '00000000-0000-0000-0000-0000000007b1', client: 'Old Name', batch: 'old batch', video: '1', letter: 'C', post_id: P, status: 'change asked', hook: 'old', member: 'Bot' });
    assert.ok(/^Replaced 1 version/.test(await sa.studioAction({ trials: d }, 'trial reels', { step: 'log', rows: [{ client: 'X', batch: 'b', video: '1', letter: 'C', post_id: P, hook: 'new', replace: true }] })));
    const c = table.find((t) => t.id === '00000000-0000-0000-0000-0000000007b1');
    assert.ok(c.client === 'fixture_slug' && c.batch === P && c.hook === 'new', 'replace relabels');
  }
  const tr = fs.readFileSync(path.join(dir, '..', 'trial-reels', 'index.ts'), 'utf8');
  assert.ok(/new cut by the trial bot/.test(tr), 'trial-reels writes the trial bot ledger line');

  // index.ts drops post_id and deliverable_id when SyncView's columns are not there yet.
  const index = fs.readFileSync(path.join(dir, 'index.ts'), 'utf8');
  assert.ok(/post_id: _p, deliverable_id: _d, \.\.\.r/.test(index), 'insert retries without the card ids');
  console.log('higgsfield-trial-reels: ok');
})().catch((e) => { console.error(e); process.exit(1); });

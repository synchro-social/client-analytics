#!/usr/bin/env node
// The Synchro connector's studio_action action "calendar_trial_only" (calendartrial.mjs) and the trial state in
// calendar_read. Offline: the database and the trial writer are mocked; every name below is made up.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const PLAN = { client_slug: 'testclient', client_name: 'Test Client' };

(async () => {
  const m = await import(path.join(dir, 'calendartrial.mjs'));
  const cards = {
    a: { id: 'a', client: 'testclient', name: 'Video A', status: 'In Progress', video_status: 'In Progress', scheduled_date: '2026-12-10' },
    b: { id: 'b', client: 'testclient', name: 'Video B', status: 'In Progress', video_status: 'Scheduled', scheduled_date: '2026-12-20' },
    c: { id: 'c', client: 'testclient', name: 'Video C', status: 'In Progress', video_status: 'In Progress', scheduled_date: null },
    p: { id: 'p', client: 'testclient', name: 'Video P', status: 'In Progress', video_status: 'Posted', scheduled_date: '2026-11-01' },
    z: { id: 'z', client: 'testclient', name: 'Video Z', status: 'Archived', video_status: 'Approved', scheduled_date: '2026-01-01' },
    n: { id: 'n', client: 'testclient', name: 'Video N', status: 'In Progress', video_status: 'In Progress', scheduled_date: '2026-12-30' },
    s: { id: 'p_cal_settings', client: 'testclient', name: '__cal_settings__', status: '', video_status: '' },
  };
  const trials = { a: { enabled: true, trial_only: false }, b: { enabled: true, trial_only: true }, c: { enabled: true, trial_only: false }, p: { enabled: true, trial_only: false }, z: { enabled: true, trial_only: false }, n: { enabled: false, trial_only: false } };
  let allowed = true, ignoreWrites = false, refuseWith = '';
  const writes = [], logs = [];
  const deps = {
    allowed: async () => allowed,
    findClient: async (q) => (/^test/i.test(q) ? { plan: PLAN } : { choices: ['Test Client'] }),
    card: async (slug, id) => { assert.strictEqual(slug, 'testclient'); return cards[id === 'p_cal_settings' ? 's' : id] || null; },
    trial: async (slug, id) => trials[id] || null,
    write: async (body) => {
      writes.push(body);
      if (refuseWith) return { status: 403, json: { ok: false, error: refuseWith }, actor: 'Kasper' };
      if (!ignoreWrites) trials[body.post_id].trial_only = body.trial_only;
      return { status: 200, json: { ok: true, trial_only: body.trial_only }, actor: 'Kasper' };
    },
    log: { person: async () => ({ name: 'Pat Doe', id: 'm9' }), recent: async () => [], begin: async (row) => { logs.push({ ...row, state: 'started' }); return 'log' + logs.length; }, finish: async (id, patch) => { Object.assign(logs[Number(id.slice(3)) - 1], patch); } },
  };
  const ask = (extra) => ({ client: 'test', cards: [{ id: 'a', trial_only: true }], ...extra });

  // Not allowed: nothing is read or written.
  allowed = false;
  let r = await m.calendarTrialOnly(deps, ask());
  assert.ok(r.saved === false && /Not allowed/.test(r.error) && !writes.length);
  allowed = true;

  // Bad input.
  assert.ok(/Give the client/.test((await m.calendarTrialOnly(deps, {})).error));
  assert.ok(/Give cards/.test((await m.calendarTrialOnly(deps, { client: 'test' })).error));
  assert.ok(/Which client/.test((await m.calendarTrialOnly(deps, ask({ client: 'zzz' }))).error));
  assert.ok(/At most 10/.test((await m.calendarTrialOnly(deps, ask({ cards: Array.from({ length: 11 }, () => ({ id: 'a', trial_only: true })) }))).error));
  assert.ok(/listed twice/.test((await m.calendarTrialOnly(deps, ask({ cards: [{ id: 'a', trial_only: true }, { id: 'a', trial_only: false }] }))).error));
  assert.ok(/must be true/.test((await m.calendarTrialOnly(deps, ask({ cards: [{ id: 'a' }] }))).error));
  assert.ok(/needs the card's id/.test((await m.calendarTrialOnly(deps, ask({ cards: [{ trial_only: true }] }))).error));
  for (const [id, re] of [['p', /already posted/], ['z', /archived or N\/A/], ['s', /settings entry/], ['nope', /no such card/], ['n', /trial is not turned on/]]) {
    r = await m.calendarTrialOnly(deps, ask({ cards: [{ id, trial_only: true }] }));
    assert.ok(r.saved === false && re.test(r.error), id + ': ' + r.error);
  }
  assert.strictEqual(writes.length, 0, 'refusals write nothing');

  // Preview saves nothing; confirm needs the check code.
  r = await m.calendarTrialOnly(deps, ask({ cards: [{ id: 'a', trial_only: true }, { id: 'b', trial_only: true }] }));
  assert.ok(r.preview === true && r.saved === false && /to the feed -> trial only/.test(r.cards[0]) && /no change/.test(r.cards[1]) && r.check);
  assert.strictEqual(writes.length, 0);
  const check = r.check;
  assert.ok(/check code/.test((await m.calendarTrialOnly(deps, ask({ cards: [{ id: 'a', trial_only: true }, { id: 'b', trial_only: true }], confirm: true }))).error));
  assert.ok(/check code/.test((await m.calendarTrialOnly(deps, ask({ cards: [{ id: 'a', trial_only: true }, { id: 'b', trial_only: true }], confirm: true, check: 'wrong' }))).error));
  assert.strictEqual(writes.length, 0);

  // Save: only the changed card is written, through feed_set, then read back and logged with old and new values.
  r = await m.calendarTrialOnly(deps, ask({ cards: [{ id: 'a', trial_only: true }, { id: 'b', trial_only: true }], confirm: true, check }));
  assert.ok(r.saved === true && r.saved_count === 1 && r.of === 1 && r.saved_as === 'Kasper', JSON.stringify(r));
  assert.deepStrictEqual(writes, [{ action: 'feed_set', client: 'testclient', post_id: 'a', trial_only: true }]);
  assert.strictEqual(trials.a.trial_only, true);
  assert.ok(logs.length === 1 && logs[0].state === 'saved' && logs[0].undo.cards[0].trial_only === false && logs[0].undo.cards[0].id === 'a');

  // The card changed after the preview: refused.
  assert.ok(/changed since the preview/.test((await m.calendarTrialOnly(deps, ask({ cards: [{ id: 'a', trial_only: true }, { id: 'b', trial_only: true }], confirm: true, check }))).error));

  // Turn it off again; words are accepted too.
  r = await m.calendarTrialOnly(deps, ask({ cards: [{ id: 'a', trial_only: 'off' }] }));
  r = await m.calendarTrialOnly(deps, ask({ cards: [{ id: 'a', trial_only: 'off' }], confirm: true, check: r.check }));
  assert.ok(r.saved === true && trials.a.trial_only === false);

  // The writer's refusals come back in plain words and stop the run.
  writes.length = 0;
  refuseWith = 'switch_not_allowed';
  r = await m.calendarTrialOnly(deps, ask({ cards: [{ id: 'a', trial_only: true }, { id: 'c', trial_only: true }] }));
  r = await m.calendarTrialOnly(deps, ask({ cards: [{ id: 'a', trial_only: true }, { id: 'c', trial_only: true }], confirm: true, check: r.check }));
  assert.ok(r.saved === false && r.stopped_at === 'a' && /list of staff who may/.test(r.results[0].error) && /not tried/.test(r.results[1].note) && writes.length === 1);
  assert.strictEqual(logs[logs.length - 1].state, 'failed');
  refuseWith = '';

  // An editor or designer: SyncView matches the name with the SMM role only, so the refusal says who can do it.
  assert.ok(/only social media managers/.test(m.plainRefusal('roster_actor_not_unique')));

  // The write says OK but the card does not read it back.
  ignoreWrites = true;
  r = await m.calendarTrialOnly(deps, ask({ cards: [{ id: 'c', trial_only: true }] }));
  r = await m.calendarTrialOnly(deps, ask({ cards: [{ id: 'c', trial_only: true }], confirm: true, check: r.check }));
  assert.ok(r.saved === false && /does not read the new value/.test(r.results[0].error));
  ignoreWrites = false;

  // calendar_read shows each card's trial state.
  const rd = await import(path.join(dir, 'calendarread.mjs'));
  const out = await rd.calendarRead({
    allowed: async () => true, findClient: async () => ({ plan: PLAN }), today: () => new Date('2026-12-01T00:00:00Z'),
    cards: async () => [cards.a, cards.b, cards.c],
    trialStates: async () => [{ post_id: 'a', enabled: true, trial_only: false }, { post_id: 'b', enabled: true, trial_only: true }],
  }, { client: 'test', show: 'all' });
  const j = JSON.parse(out.slice(out.indexOf('JSON: ') + 6));
  const by = Object.fromEntries(j.cards.map((c) => [c.id, c]));
  assert.strictEqual(by.a.trial, 'on trial, goes to the feed');
  assert.strictEqual(by.b.trial, 'trial only');
  assert.ok(!('trial' in by.c));
  assert.ok(/\| trial only/.test(out));

  // Wiring.
  const sa = await import(path.join(dir, 'studioaction.mjs'));
  assert.ok(sa.ACTION_NAMES.includes('calendar_trial_only') && sa.TOOL_DESCRIPTION.includes('calendar_trial_only'));
  assert.ok(/only social media managers/.test(sa.STUDIO_ACTIONS.calendar_trial_only.does) && /previews/.test(sa.STUDIO_ACTIONS.calendar_trial_only.does));
  const prev = await sa.studioAction({ calendarTrial: () => deps }, 'calendar_trial_only', { client: 'test', cards: [{ id: 'c', trial_only: true }] });
  assert.ok(JSON.parse(prev).preview === true);
  const idx = read('index.ts');
  const block = idx.slice(idx.indexOf('function calendarTrialDeps('), idx.indexOf('// studio_action "watch_order"'));
  assert.ok(/calendarEditDeps\(member, teamLink, typed, teamOk\)/.test(block) && /allowed: base\.allowed/.test(block), 'same gate as the card edits: same people, same switch, same log');
  assert.ok(/functions\/v1\/trial-reels/.test(block) && /x-syncview-actor": who\.rosterName \|\| actor/.test(block) && /ROLE_KEY_SMM/.test(block));
  assert.ok(!/\.(insert|update|upsert|delete)\(/.test(block), 'never writes the table directly');
  assert.ok(/calendarTrial: \(\) => calendarTrialDeps\(member, isTeamLink\(member\), args\.who, \(\) => frameAccessFor\(member, args\.who, passOf\)\)/.test(idx), 'wired into studio_action');
  assert.ok(/WHO_REQUIRED_ACTIONS[\s\S]*calendar_trial_only/.test(read('who.mjs')), 'a save needs the asking name');

  console.log('higgsfield calendar trial only: ok');
})().catch((e) => { console.error(e); process.exit(1); });

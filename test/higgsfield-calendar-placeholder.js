#!/usr/bin/env node
// The Synchro connector's studio_action actions "calendar_placeholder" and "calendar_day_label" (calendarplace.mjs),
// and the placeholders and day labels in calendar_read. Offline: the database and the writer are mocked.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const PLAN = { client_slug: 'testclient', client_name: 'Test Client' };

(async () => {
  const m = await import(path.join(dir, 'calendarplace.mjs'));
  const ph = { ph_aaaaaaaa: { id: 'ph_aaaaaaaa', scheduled_date: '2026-12-10', kind: 'Reel', title: 'Old title' }, ph_bbbbbbbb: { id: 'ph_bbbbbbbb', scheduled_date: '2026-12-20', kind: 'Photo', title: 'Second' } };
  const labels = { '2026-12-25': 'Holiday' };
  let allowed = true, placeholdersOn = true, marksOn = true, ignoreWrites = false, failWith = '', n = 0;
  const writes = [], logs = [];
  const deps = {
    allowed: async () => allowed,
    findClient: async (q) => (/^test/i.test(q) ? { plan: PLAN } : { choices: ['Test Client'] }),
    switchOn: async (w) => (w === 'marks' ? marksOn : placeholdersOn),
    placeholder: async (slug, id) => { assert.strictEqual(slug, 'testclient'); return ph[id] || null; },
    dayLabel: async (slug, day) => labels[day] || '',
    write: async (b) => {
      writes.push(b);
      if (failWith) return { status: 403, json: { ok: false, error: failWith }, actor: 'Kasper' };
      if (ignoreWrites) return { status: 200, json: { ok: true, placeholder: { id: 'ph_zzzzzzzz' } }, actor: 'Kasper' };
      if (b.action === 'create') { const id = 'ph_new' + (++n) + 'xxxx'; ph[id] = { id, scheduled_date: b.scheduled_date, kind: b.kind, title: b.title }; return { status: 200, json: { ok: true, placeholder: ph[id] }, actor: 'Kasper' }; }
      if (b.action === 'update') { const { action, client, id, ...rest } = b; Object.assign(ph[id], rest); return { status: 200, json: { ok: true }, actor: 'Kasper' }; }
      if (b.action === 'delete') { delete ph[b.id]; return { status: 200, json: { ok: true }, actor: 'Kasper' }; }
      if (b.label) labels[b.date] = b.label; else delete labels[b.date];
      return { status: 200, json: { ok: true, label: b.label }, actor: 'Kasper' };
    },
    log: { person: async () => ({ name: 'Pat Doe', id: 'm9' }), recent: async () => [], begin: async (row) => { logs.push({ ...row, state: 'started' }); return 'log' + logs.length; }, finish: async (id, patch) => { Object.assign(logs[Number(id.slice(3)) - 1], patch); } },
  };

  // Refusals: not allowed, a writer switch off, bad input. Nothing is written.
  allowed = false;
  let r = await m.calendarPlaceholder(deps, { client: 'test', changes: [{ op: 'delete', id: 'ph_aaaaaaaa' }] });
  assert.ok(r.saved === false && /Not allowed/.test(r.error));
  allowed = true;
  placeholdersOn = false;
  r = await m.calendarPlaceholder(deps, { client: 'test', changes: [{ op: 'delete', id: 'ph_aaaaaaaa' }] });
  assert.ok(/placeholder switch is off/.test(r.error), r.error);
  placeholdersOn = true; marksOn = false;
  r = await m.calendarDayLabel(deps, { client: 'test', labels: [{ date: '2026-12-25', label: 'x' }] });
  assert.ok(/marks switch is off/.test(r.error), r.error);
  marksOn = true;
  const bad = (changes) => m.calendarPlaceholder(deps, { client: 'test', changes });
  assert.ok(/Give the client/.test((await m.calendarPlaceholder(deps, {})).error));
  assert.ok(/Give changes/.test((await m.calendarPlaceholder(deps, { client: 'test' })).error));
  assert.ok(/Which client/.test((await m.calendarPlaceholder(deps, { client: 'zzz', changes: [{ op: 'delete', id: 'ph_aaaaaaaa' }] })).error));
  assert.ok(/At most 10/.test((await bad(Array.from({ length: 11 }, () => ({ op: 'delete', id: 'ph_aaaaaaaa' })))).error));
  assert.ok(/op must be/.test((await bad([{ op: 'zap' }])).error));
  assert.ok(/needs a date/.test((await bad([{ op: 'create', title: 'x' }])).error));
  assert.ok(/needs a title/.test((await bad([{ op: 'create', date: '2026-12-12' }])).error));
  assert.ok(/not a date/.test((await bad([{ op: 'create', title: 'x', date: 'soon' }])).error));
  assert.ok(/kind must be/.test((await bad([{ op: 'create', title: 'x', date: '2026-12-12', kind: 'Song' }])).error));
  assert.ok(/longer than 80/.test((await bad([{ op: 'create', title: 'x'.repeat(81), date: '2026-12-12' }])).error));
  assert.ok(/give the placeholder's id/.test((await bad([{ op: 'update', id: 'a', title: 'x' }])).error));
  assert.ok(/was not found/.test((await bad([{ op: 'delete', id: 'ph_nothere1' }])).error));
  assert.ok(/listed twice/.test((await bad([{ op: 'delete', id: 'ph_aaaaaaaa' }, { op: 'update', id: 'ph_aaaaaaaa', title: 'y' }])).error));
  assert.ok(/give a title, kind and\/or date/.test((await bad([{ op: 'update', id: 'ph_aaaaaaaa' }])).error));
  assert.strictEqual(writes.length, 0);

  // Preview saves nothing; confirm needs the check code.
  const changes = [{ op: 'create', title: 'Podcast day', kind: 'podcast', date: '2026-12-30' }, { op: 'update', id: 'ph_aaaaaaaa', title: 'New title', date: '2026-12-11' }, { op: 'delete', id: 'ph_bbbbbbbb' }];
  r = await bad(changes);
  assert.ok(r.preview && writes.length === 0 && r.check && /create: 2026-12-30, Podcast, "Podcast day"/.test(r.entries[0]) && /title "Old title" -> "New title"/.test(r.entries[1]) && /delete ph_bbbbbbbb/.test(r.entries[2]), JSON.stringify(r));
  const check = r.check;
  r = await m.calendarPlaceholder(deps, { client: 'test', changes, confirm: true });
  assert.ok(r.saved === false && /check code/.test(r.error) && writes.length === 0);
  r = await m.calendarPlaceholder(deps, { client: 'test', changes, confirm: true, check: 'wrong' });
  assert.ok(r.saved === false && writes.length === 0);
  r = await m.calendarPlaceholder(deps, { client: 'test', changes, confirm: true, check });
  assert.ok(r.saved && r.saved_count === 3 && r.saved_as === 'Kasper', JSON.stringify(r));
  assert.deepStrictEqual(writes.map((w) => w.action), ['create', 'update', 'delete']);
  assert.ok(writes.every((w) => w.client === 'testclient'));
  assert.deepStrictEqual(Object.keys(writes[1]).sort(), ['action', 'client', 'id', 'scheduled_date', 'title']);
  assert.ok(ph.ph_aaaaaaaa.title === 'New title' && !ph.ph_bbbbbbbb);
  assert.ok(logs[0].state === 'saved' && logs[0].person === 'Pat Doe' && /"Old title" -> "New title"/.test(logs[0].lines[1]) && /2026-12-20, Photo, "Second"/.test(logs[0].lines[2])); // fixed-date-ok: mocked rows, no calendar view opens
  assert.deepStrictEqual(r.undo.args.changes, [{ op: 'delete', id: r.results[0].id }, { op: 'update', id: 'ph_aaaaaaaa', title: 'Old title', kind: 'Reel', date: '2026-12-10' }, { op: 'create', title: 'Second', kind: 'Photo', date: '2026-12-20' }]); // fixed-date-ok: mocked rows, no calendar view opens
  assert.ok((await bad(r.undo.args.changes)).preview, 'the undo is a valid call');

  // A card that changed after the preview is refused.
  writes.length = 0;
  const pre = await bad([{ op: 'update', id: 'ph_aaaaaaaa', title: 'Third' }]);
  ph.ph_aaaaaaaa.title = 'Someone else';
  r = await m.calendarPlaceholder(deps, { client: 'test', changes: [{ op: 'update', id: 'ph_aaaaaaaa', title: 'Third' }], confirm: true, check: pre.check });
  assert.ok(r.saved === false && /Run the preview again/.test(r.error) && writes.length === 0);

  // Already that way: nothing is written.
  const same = await bad([{ op: 'update', id: 'ph_aaaaaaaa', title: 'Someone else' }]);
  assert.ok(/no change/.test(same.entries[0]));
  r = await m.calendarPlaceholder(deps, { client: 'test', changes: [{ op: 'update', id: 'ph_aaaaaaaa', title: 'Someone else' }], confirm: true, check: same.check });
  assert.ok(r.saved && writes.length === 0);

  // The writer refusing (its switch turned off between preview and save) is said in plain words and stops the run.
  const two = [{ op: 'update', id: 'ph_aaaaaaaa', title: 'A' }, { op: 'create', title: 'B', date: '2026-12-31' }];
  const pre2 = await bad(two);
  failWith = 'placeholders_not_enabled';
  r = await m.calendarPlaceholder(deps, { client: 'test', changes: two, confirm: true, check: pre2.check });
  assert.ok(r.saved === false && r.saved_count === 0 && /placeholder switch is off/.test(r.results[0].error) && /not tried/.test(r.results[1].note), JSON.stringify(r));
  assert.strictEqual(writes.length, 1);
  assert.ok(logs[logs.length - 1].state === 'failed');
  failWith = '';

  // A write that answers OK but does not read back is not called saved.
  ignoreWrites = true;
  const one = [{ op: 'update', id: 'ph_aaaaaaaa', title: 'Not stored' }];
  const pre3 = await bad(one);
  r = await m.calendarPlaceholder(deps, { client: 'test', changes: one, confirm: true, check: pre3.check });
  assert.ok(r.saved === false && /does not read the new value/.test(r.results[0].error));
  ignoreWrites = false;

  // Day labels: set, change, clear, no change, validation.
  writes.length = 0; logs.length = 0;
  const L = (labelsArg, extra) => m.calendarDayLabel(deps, { client: 'test', labels: labelsArg, ...extra });
  assert.ok(/Give labels/.test((await m.calendarDayLabel(deps, { client: 'test' })).error));
  assert.ok(/not a date/.test((await L([{ date: 'x', label: 'a' }])).error));
  assert.ok(/longer than 40/.test((await L([{ date: '2026-12-26', label: 'x'.repeat(41) }])).error));
  assert.ok(/listed twice/.test((await L([{ date: '2026-12-26', label: 'a' }, { date: '2026-12-26', label: 'b' }])).error));
  const lab = [{ date: '2026-12-26', label: 'Shoot day' }, { date: '2026-12-25', label: 'clear' }, { date: '2026-12-27', label: 'Same' }];
  labels['2026-12-27'] = 'Same';
  r = await L(lab);
  assert.ok(r.preview && writes.length === 0 && /"\(none\)" -> "Shoot day"/.test(r.entries[0]) && /"Holiday" -> \(cleared\)/.test(r.entries[1]) && /no change/.test(r.entries[2]), JSON.stringify(r));
  r = await L(lab, { confirm: true, check: r.check });
  assert.ok(r.saved && r.saved_count === 2 && writes.length === 2, JSON.stringify(r));
  assert.deepStrictEqual(writes.map((w) => [w.action, w.date, w.label]), [['day_label_set', '2026-12-26', 'Shoot day'], ['day_label_set', '2026-12-25', '']]);
  assert.ok(labels['2026-12-26'] === 'Shoot day' && !labels['2026-12-25']);
  assert.ok(logs[0].state === 'saved' && logs[0].action === 'calendar_day_label');
  assert.deepStrictEqual(logs[0].undo.labels, [{ date: '2026-12-26', label: 'clear' }, { date: '2026-12-25', label: 'Holiday' }]); // fixed-date-ok: mocked rows, no calendar view opens
  failWith = 'marks_not_enabled';
  const pre4 = await L([{ date: '2026-12-28', label: 'Z' }]);
  r = await L([{ date: '2026-12-28', label: 'Z' }], { confirm: true, check: pre4.check });
  assert.ok(r.saved === false && /marks switch is off/.test(r.results[0].error));
  failWith = '';

  // calendar_read lists placeholders and day labels for its date range.
  const rd = await import(path.join(dir, 'calendarread.mjs'));
  const rdeps = {
    allowed: async () => true,
    findClient: async () => ({ plan: PLAN }),
    cards: async () => [],
    today: () => new Date('2026-12-15T10:00:00Z'),
    placeholders: async () => [{ id: 'ph_old00001', scheduled_date: '2026-12-01', kind: 'Reel', title: 'Past' }, { id: 'ph_new00001', scheduled_date: '2027-01-05', kind: 'Photo', title: 'Soon' }],
    dayLabels: async () => [{ key: '2026-12-01', label: 'Past label' }, { key: '2027-01-06', label: 'Later label' }, { key: '2027-01-07', label: '' }],
  };
  const js = (t) => JSON.parse(t.slice(t.indexOf('JSON: ') + 6));
  let o = js(await rd.calendarRead(rdeps, { client: 'test' }));
  assert.deepStrictEqual(o.placeholders.map((p) => p.id), ['ph_new00001']);
  assert.deepStrictEqual(o.day_labels, [{ date: '2027-01-06', label: 'Later label' }]);
  o = js(await rd.calendarRead(rdeps, { client: 'test', show: 'past' }));
  assert.deepStrictEqual(o.placeholders.map((p) => p.id), ['ph_old00001']);
  o = js(await rd.calendarRead(rdeps, { client: 'test', from: '2026-11-30', to: '2026-12-02' }));
  assert.deepStrictEqual(o.day_labels.map((d) => d.date), ['2026-12-01']);
  const text = await rd.calendarRead(rdeps, { client: 'test' });
  assert.ok(/Placeholders in this range: 1/.test(text) && /ph_new00001/.test(text));
  assert.ok(!('placeholders' in js(await rd.calendarRead({ ...rdeps, placeholders: undefined, dayLabels: undefined }, { client: 'test' }))), 'old deps still work');

  // Wiring.
  const sa = await import(path.join(dir, 'studioaction.mjs'));
  for (const name of ['calendar_placeholder', 'calendar_day_label']) {
    assert.ok(sa.ACTION_NAMES.includes(name) && sa.TOOL_DESCRIPTION.includes(name));
    assert.ok(/Open to everyone on the team/.test(sa.STUDIO_ACTIONS[name].does) && /previews/.test(sa.STUDIO_ACTIONS[name].does) && /switch is off/.test(sa.STUDIO_ACTIONS[name].does));
  }
  const out = await sa.studioAction({ calendarMarks: () => deps }, 'calendar_day_label', { client: 'test', labels: [{ date: '2027-02-01', label: 'Q' }] });
  assert.ok(JSON.parse(out).preview === true);
  const idx = read('index.ts');
  const block = idx.slice(idx.indexOf('function calendarMarksDeps('), idx.indexOf('// studio_action "watch_order"'));
  assert.ok(/calendar-placeholder-write/.test(block) && /x-syncview-actor": who\.rosterName \|\| actor/.test(block) && /x-syncview-role": who\.role/.test(block));
  assert.ok(/allowed: base\.allowed/.test(block), 'same gate and off switch as the card edits');
  assert.ok(!/\.(insert|update|upsert|delete)\(/.test(block), 'no direct table writes');
  assert.ok(/calendarMarks: \(\) => calendarMarksDeps\(member, isTeamLink\(member\), args\.who, \(\) => frameAccessFor\(member, args\.who, passOf\)\)/.test(idx), 'wired into studio_action');
  const rblock = idx.slice(idx.indexOf('function calendarReadDeps('), idx.indexOf('// studio_action "calendar_move"'));
  assert.ok(/placeholders: async/.test(rblock) && /dayLabels: async/.test(rblock) && !/\.(insert|update|upsert|delete)\(/.test(rblock), 'calendar_read stays read only');

  console.log('higgsfield calendar placeholder: ok');
})().catch((e) => { console.error(e); process.exit(1); });

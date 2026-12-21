#!/usr/bin/env node
// The Synchro connector's studio_action actions "calendar_move" and "calendar_caption" (calendaredit.mjs).
// Offline: the database and the card writer are mocked; every name below is made up.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const PLAN = { client_slug: 'testclient', client_name: 'Test Client' };

(async () => {
  const m = await import(path.join(dir, 'calendaredit.mjs'));
  const rows = {
    a: { id: 'a', client: 'testclient', name: 'Video A', status: 'In Progress', video_status: 'In Progress', caption_status: 'Draft', scheduled_date: '2026-12-10', caption: 'Old A', caption_alt: '', updated_at: 't1' },
    b: { id: 'b', client: 'testclient', name: 'Video B', status: 'In Progress', video_status: 'Scheduled', caption_status: 'Approved', scheduled_date: '2026-12-20', caption: 'Old B', caption_alt: 'Alt B', updated_at: 't1' },
    c: { id: 'c', client: 'testclient', name: 'Video C', status: 'In Progress', video_status: 'In Progress', caption_status: '', scheduled_date: null, caption: '', caption_alt: '', updated_at: 't1' },
    p: { id: 'p', client: 'testclient', name: 'Video P', status: 'In Progress', video_status: 'Posted', scheduled_date: '2026-11-01', caption: 'x', caption_alt: '', updated_at: 't1' },
    z: { id: 'z', client: 'testclient', name: 'Video Z', status: 'Archived', video_status: 'Approved', scheduled_date: '2026-01-01', caption: 'x', caption_alt: '', updated_at: 't1' },
    s: { id: 'p_cal_settings', client: 'testclient', name: '__cal_settings__', status: '', video_status: '', scheduled_date: '', caption: '{}', caption_alt: '', updated_at: 't1' },
  };
  let allowed = true, conflictOn = '', ignoreWrites = false;
  const writes = [], logs = [];
  const mk = () => ({
    allowed: async () => allowed,
    findClient: async (q) => (/^test/i.test(q) ? { plan: PLAN } : { choices: ['Test Client'] }),
    card: async (slug, id) => { assert.strictEqual(slug, 'testclient'); return rows[id === 'p_cal_settings' ? 's' : id] || null; },
    write: async (body) => {
      writes.push(body);
      if (body.post.id === conflictOn) return { status: 200, json: { ok: false, conflict: true, error: 'Not saved: someone else updated this card' }, actor: 'Kasper' };
      if (!ignoreWrites) Object.assign(rows[body.post.id], body.post);
      return { status: 200, json: { ok: true }, actor: 'Kasper' };
    },
    log: { person: async () => ({ name: 'Pat Doe', id: 'm9' }), recent: async () => [], begin: async (row) => { logs.push({ ...row, state: 'started' }); return 'log' + logs.length; }, finish: async (id, patch) => { Object.assign(logs[Number(id.slice(3)) - 1], patch); } },
  });
  const deps = mk();

  // Off or not allowed: refused before anything is read or written.
  allowed = false;
  let r = await m.calendarMove(deps, { client: 'test', moves: [{ id: 'a', date: '2026-12-12' }] });
  assert.ok(r.saved === false && /Not allowed/.test(r.error)); assert.strictEqual(writes.length, 0);
  allowed = true;

  // Input checks.
  assert.ok(/Give the client/.test((await m.calendarMove(deps, {})).error));
  assert.ok(/Give moves/.test((await m.calendarMove(deps, { client: 'test' })).error));
  assert.ok(/Which client/.test((await m.calendarMove(deps, { client: 'zzz', moves: [{ id: 'a', date: '2026-12-12' }] })).error));
  assert.ok(/not a date/.test((await m.calendarMove(deps, { client: 'test', moves: [{ id: 'a', date: 'next week' }] })).error));
  const eleven = Array.from({ length: 11 }, (_, i) => ({ id: 'a' + i, date: '2026-12-12' }));
  assert.ok(/At most 10/.test((await m.calendarMove(deps, { client: 'test', moves: eleven })).error));
  assert.ok(/listed twice/.test((await m.calendarMove(deps, { client: 'test', moves: [{ id: 'a', date: '2026-12-12' }, { id: 'a', date: '2026-12-13' }] })).error));
  for (const id of ['p', 'z', 'p_cal_settings', 'nope']) assert.ok(/Nothing was saved/.test((await m.calendarMove(deps, { client: 'test', moves: [{ id, date: '2026-12-12' }] })).error), id);
  assert.ok(/already posted/.test((await m.calendarMove(deps, { client: 'test', moves: [{ id: 'p', date: '2026-12-12' }] })).error));
  assert.ok(/settings entry/.test((await m.calendarMove(deps, { client: 'test', moves: [{ id: 'p_cal_settings', date: '2026-12-12' }] })).error));
  assert.strictEqual(writes.length, 0);

  // Preview saves nothing and says old -> new.
  const moves = [{ id: 'a', date: '2026-12-12' }, { id: 'b', date: 'unscheduled' }, { id: 'c', date: '12/30/2026' }];
  r = await m.calendarMove(deps, { client: 'test', moves });
  assert.ok(r.preview && r.saved === false && r.check && writes.length === 0);
  assert.ok(r.cards[0].includes('2026-12-10 -> 2026-12-12'), r.cards[0]);
  assert.ok(r.cards[1].includes('[already Scheduled]') && r.cards[1].includes('2026-12-20 -> unscheduled'), r.cards[1]);
  assert.ok(r.cards[2].includes('no date -> 2026-12-30'), r.cards[2]);
  const check = r.check;

  // Confirm without or with a wrong check is refused.
  assert.ok(/check code/.test((await m.calendarMove(deps, { client: 'test', moves, confirm: true })).error));
  assert.ok(/check code/.test((await m.calendarMove(deps, { client: 'test', moves, confirm: true, check: 'zzz' })).error));
  assert.strictEqual(writes.length, 0);
  // A card that changed after the preview is refused.
  rows.a.scheduled_date = '2026-12-11';
  assert.ok(/changed since the preview/.test((await m.calendarMove(deps, { client: 'test', moves, confirm: true, check })).error));
  rows.a.scheduled_date = '2026-12-10';
  assert.strictEqual(writes.length, 0);

  // Confirm saves through the writer, only the date, with the card's updated_at as the conflict base, and logs old and new.
  r = await m.calendarMove(deps, { client: 'test', moves, confirm: true, check });
  assert.ok(r.saved && r.saved_count === 3 && r.saved_as === 'Kasper', JSON.stringify(r));
  assert.deepStrictEqual(writes.map((w) => w.post), [{ id: 'a', scheduled_date: '2026-12-12' }, { id: 'b', scheduled_date: '' }, { id: 'c', scheduled_date: '2026-12-30' }]);
  assert.ok(writes.every((w) => w.client === 'testclient' && w.comments_base_at === 't1'));
  assert.strictEqual(logs.length, 1);
  assert.ok(logs[0].state === 'saved' && logs[0].person === 'Pat Doe' && logs[0].action === 'calendar_move' && logs[0].lines[0].includes('2026-12-10 -> 2026-12-12'), JSON.stringify(logs[0])); // fixed-date-ok: mocked rows, no calendar view opens
  // The undo is in the answer and in the log, and really puts the dates back.
  assert.deepStrictEqual(r.undo.args, { client: 'Test Client', moves: [{ id: 'a', date: '2026-12-10' }, { id: 'b', date: '2026-12-20' }, { id: 'c', date: 'unscheduled' }] }); // fixed-date-ok: mocked rows, no calendar view opens
  assert.deepStrictEqual(logs[0].undo, r.undo.args); assert.strictEqual(r.change_id, 'log1');
  const back = await m.calendarMove(deps, r.undo.args);
  assert.ok((await m.calendarMove(deps, { ...r.undo.args, confirm: true, check: back.check })).saved);
  assert.ok(rows.a.scheduled_date === '2026-12-10' && rows.b.scheduled_date === '2026-12-20' && !rows.c.scheduled_date); // fixed-date-ok: mocked rows, no calendar view opens
  Object.assign(rows.a, { scheduled_date: '2026-12-12' }); // fixed-date-ok: mocked rows, no calendar view opens

  // Caption edit: preview, caption only, caption_status never sent, a cleared field is allowed.
  writes.length = 0;
  const edits = [{ id: 'a', caption: 'New A' }, { id: 'b', caption_alt: '' }];
  r = await m.calendarCaption(deps, { client: 'test', edits });
  assert.ok(r.preview && writes.length === 0 && r.cards[0].includes('"Old A" -> "New A"') && r.cards[1].includes('"Alt B" -> "(empty)"'), JSON.stringify(r));
  r = await m.calendarCaption(deps, { client: 'test', edits, confirm: true, check: r.check });
  assert.ok(r.saved && rows.a.caption === 'New A' && rows.b.caption_alt === '' && rows.b.caption === 'Old B');
  assert.deepStrictEqual(r.undo.args.edits, [{ id: 'a', caption: 'Old A' }, { id: 'b', caption_alt: 'Alt B' }], 'the undo holds the whole old text');
  assert.deepStrictEqual(writes.map((w) => Object.keys(w.post)), [['id', 'caption'], ['id', 'caption_alt']]);
  assert.ok(/give caption/.test((await m.calendarCaption(deps, { client: 'test', edits: [{ id: 'a' }] })).error));
  assert.ok(/longer than/.test((await m.calendarCaption(deps, { client: 'test', edits: [{ id: 'a', caption: 'x'.repeat(m.MAX_CAPTION + 1) }] })).error));

  // The log keeps a long new caption whole.
  { const long = 'Line one\n\n' + 'word '.repeat(80) + 'THE END', edits = [{ id: 'c', caption: long }];
    const pv = await m.calendarCaption(deps, { client: 'test', edits });
    assert.ok(!pv.cards[0].includes('THE END'), 'the preview stays short');
    await m.calendarCaption(deps, { client: 'test', edits, confirm: true, check: pv.check });
    assert.ok(logs[logs.length - 1].lines[0].includes(long), 'the log keeps the whole new caption');
    rows.c.caption = ''; }

  // Already that way: nothing is written.
  writes.length = 0;
  r = await m.calendarMove(deps, { client: 'test', moves: [{ id: 'a', date: '2026-12-12' }] });
  assert.ok(/no change/.test(r.cards[0]));
  r = await m.calendarMove(deps, { client: 'test', moves: [{ id: 'a', date: '2026-12-12' }], confirm: true, check: r.check });
  assert.ok(r.saved && writes.length === 0);

  // A conflict stops the run, is reported in plain words and is never forced; the rest are not tried.
  rows.a.scheduled_date = '2026-12-10'; rows.b.scheduled_date = '2026-12-20'; rows.c.scheduled_date = '';
  conflictOn = 'a'; writes.length = 0;
  const pre = await m.calendarMove(deps, { client: 'test', moves: moves.slice(0, 2) });
  r = await m.calendarMove(deps, { client: 'test', moves: moves.slice(0, 2), confirm: true, check: pre.check });
  assert.ok(r.saved === false && r.saved_count === 0 && r.stopped_at === 'a' && /Someone changed this card first/.test(r.results[0].error) && /not tried/.test(r.results[1].note), JSON.stringify(r));
  assert.strictEqual(writes.length, 1);
  assert.ok(logs[logs.length - 1].state === 'failed' && logs[logs.length - 1].undo === null && !r.undo);

  // A save that lands but answers with an error (or no answer) keeps the old caption in the log and in the answer.
  { const was = conflictOn; conflictOn = '';
  for (const answer of [{ status: 500, json: { ok: false, error: 'boom' } }, null]) {
    const before = rows.a.caption;
    const lost = { ...deps, write: async (body) => { Object.assign(rows[body.post.id], body.post); if (!answer) throw new Error('timeout'); return answer; } };
    const edits = [{ id: 'a', caption: before + ' lost' }, { id: 'b', caption: 'never tried' }];
    const pv = await m.calendarCaption(lost, { client: 'test', edits });
    const out = await m.calendarCaption(lost, { client: 'test', edits, confirm: true, check: pv.check });
    const row = logs[logs.length - 1];
    assert.ok(out.saved === false && row.state === 'failed' && rows.a.caption === before + ' lost');
    assert.deepStrictEqual(row.undo.edits, [{ id: 'a', caption: before }], 'the old caption is kept; the card never tried is not in the undo');
    assert.deepStrictEqual(out.undo.args, row.undo); assert.ok(/Not every part was confirmed/.test(out.undo.how));
    const back = await m.calendarCaption(deps, row.undo);
    await m.calendarCaption(deps, { ...row.undo, confirm: true, check: back.check });
    assert.strictEqual(rows.a.caption, before);
  }
  conflictOn = was; }
  conflictOn = '';

  // A write that answers OK but does not read back is not called saved.
  ignoreWrites = true;
  const pre2 = await m.calendarMove(deps, { client: 'test', moves: [{ id: 'a', date: '2026-12-12' }] });
  r = await m.calendarMove(deps, { client: 'test', moves: [{ id: 'a', date: '2026-12-12' }], confirm: true, check: pre2.check });
  assert.ok(r.saved === false && /does not read the new value/.test(r.results[0].error));
  ignoreWrites = false;

  // Wiring.
  const sa = await import(path.join(dir, 'studioaction.mjs'));
  for (const n of ['calendar_move', 'calendar_caption']) {
    assert.ok(sa.ACTION_NAMES.includes(n) && sa.TOOL_DESCRIPTION.includes(n));
    assert.ok(/Open to everyone on the team/.test(sa.STUDIO_ACTIONS[n].does) && /previews/.test(sa.STUDIO_ACTIONS[n].does));
  }
  const out = await sa.studioAction({ calendarEdit: () => deps }, 'calendar_move', { client: 'test', moves: [{ id: 'c', date: '2027-01-05' }] });
  assert.ok(JSON.parse(out).preview === true);
  const idx = read('index.ts');
  const block = idx.slice(idx.indexOf('async function calendarEditOn('), idx.indexOf('// studio_action "watch_order"'));
  assert.ok(/\(await calendarEditOn\(\)\) && \(await teamOk\(\)\)/.test(block), 'the off switch, and the whole team rule');
  assert.ok(/calendar_edit_enabled/.test(block) && /calendar-card-write/.test(block) && /x-syncview-actor": who\.rosterName \|\| actor/.test(block));
  assert.ok(!/calendar-upsert/.test(block) && !/\.from\("calendar_posts"\)\s*\.(insert|update|upsert|delete)/.test(block) && !/\.(insert|update|upsert|delete)\(/.test(block.replace(/writeActivity[^;]*;/, '')), 'no direct table writes');
  assert.ok(/calendarEdit: \(\) => calendarEditDeps\(member, isTeamLink\(member\), args\.who, \(\) => frameAccessFor\(member, args\.who, passOf\)\)/.test(idx), 'wired into studio_action');

  console.log('higgsfield calendar edit: ok');
})().catch((e) => { console.error(e); process.exit(1); });

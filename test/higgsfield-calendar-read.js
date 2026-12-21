#!/usr/bin/env node
// The Synchro connector's studio_action tool, action "calendar_read" (calendarread.mjs): a client's calendar
// cards one by one with date, status and caption. Read only, personal links only. Offline: the database
// reads are mocked; every name below is made up.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'supabase', 'functions', 'higgsfield-mcp');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');

const PLAN = { client_slug: 'testclient', client_name: 'Test Client' };
const card = (id, video_status, scheduled_date, extra = {}) => ({ id, name: 'Video ' + id, status: 'In Progress', video_status, caption_status: 'Draft', scheduled_date, caption: 'Caption ' + id, caption_alt: '', ...extra });
const CARDS = [
  card('b', 'Scheduled', '2026-12-20'),
  card('a', 'In Progress', '2026-12-10'),
  card('c', 'Approved', ''),
  card('d', 'Posted', '2026-11-25'),
  card('e', 'N/A', '2026-12-11'),
  card('f', 'Scheduled', '2027-01-15T09:00:00Z', { caption: '', caption_status: '' }),
  card('g', 'Scheduled', '2026-11-20'),
  card('h', 'In Progress', '2026-12-15', { caption: 'x'.repeat(2000), caption_alt: 'Alt h' }),
  { id: 'p_cal_settings', name: '__cal_settings__', status: '', video_status: '', scheduled_date: '', caption: '{}' },
];
const TODAY = new Date('2026-12-02T18:00:00Z');
const json = (out) => JSON.parse(out.slice(out.indexOf('JSON: ') + 6));

(async () => {
  const m = await import(path.join(dir, 'calendarread.mjs'));
  let allowed = true;
  const calls = { cards: 0 };
  const deps = {
    allowed: async () => allowed,
    findClient: async (q) => (/^test/i.test(q) ? { plan: PLAN } : { choices: ['Test Client', 'Other One'] }),
    cards: async (slug) => { calls.cards++; assert.strictEqual(slug, 'testclient'); return CARDS; },
    today: () => TODAY,
  };

  // Not allowed: refused before anything is read.
  allowed = false;
  const refused = await m.calendarRead(deps, { client: 'test' });
  assert.ok(refused.startsWith('Not allowed'), refused);
  assert.strictEqual(calls.cards, 0, 'nothing is read when refused');
  allowed = true;

  // Default: today on, soonest first, undated last, past and N/A left out.
  let out = await m.calendarRead(deps, { client: 'test' });
  let j = json(out);
  assert.deepStrictEqual(j.cards.map((c) => c.id), ['a', 'h', 'b', 'f', 'c']);
  assert.deepStrictEqual(j.cards.map((c) => c.date), ['2026-12-10', '2026-12-15', '2026-12-20', '2027-01-15', null]);
  assert.strictEqual(j.cards[0].caption, 'Caption a');
  assert.strictEqual(j.cards[0].stage, 'waiting (not scheduled yet)');
  assert.strictEqual(j.cards[2].stage, 'scheduled');
  assert.strictEqual(j.cards[3].caption, null);
  assert.ok(j.cards[1].caption.length < 1700 && /cut, 500 more/.test(j.cards[1].caption), 'long captions are cut');
  assert.strictEqual(j.cards[1].caption_alt, 'Alt h');
  assert.ok(out.includes('1 N/A or archived left out') && out.includes('nothing changed'));

  // Past, newest first; date range; status filter.
  j = json(await m.calendarRead(deps, { client: 'test', show: 'past' }));
  assert.deepStrictEqual(j.cards.map((c) => c.id), ['d', 'g']);
  j = json(await m.calendarRead(deps, { client: 'test', from: '2026-12-12', to: '2026-12-31' }));
  assert.deepStrictEqual(j.cards.map((c) => c.id), ['h', 'b']);
  j = json(await m.calendarRead(deps, { client: 'test', show: 'all', status: 'scheduled' }));
  assert.deepStrictEqual(j.cards.map((c) => c.id), ['g', 'b', 'f']);

  // Paging.
  out = await m.calendarRead(deps, { client: 'test', limit: 2 });
  assert.ok(out.includes('3 more match. Ask again with offset 2'), out);
  j = json(await m.calendarRead(deps, { client: 'test', limit: 2, offset: 2 }));
  assert.deepStrictEqual(j.cards.map((c) => c.id), ['b', 'f']);
  const many = Array.from({ length: 300 }, (_, i) => card(String(1000 + i), 'In Progress', '2027-02-01'));
  assert.strictEqual(json(await m.calendarRead({ ...deps, cards: async () => many }, { client: 'test', limit: 5000 })).cards.length, m.MAX_LIMIT);

  // Questions.
  assert.ok((await m.calendarRead(deps, { client: 'zzz' })).startsWith('Which client? Options: Test Client, Other One'));
  assert.ok((await m.calendarRead(deps, {})).startsWith('Give the client'));

  // Wiring: the action exists, no new tool, gated like the review list, reads every page, never writes.
  const sa = await import(path.join(dir, 'studioaction.mjs'));
  assert.ok(sa.ACTION_NAMES.includes('calendar_read'));
  assert.ok(sa.TOOL_DESCRIPTION.includes('calendar_read'));
  assert.ok(/Open to everyone on the team/.test(sa.STUDIO_ACTIONS.calendar_read.does));
  assert.ok(/never the shared team link/.test(sa.STUDIO_ACTIONS.calendar_move.does), 'changing the calendar keeps its own list');
  assert.ok((await sa.studioAction({ calendarRead: () => deps }, 'Calendar-Read', { client: 'test' })).includes('Calendar cards for Test Client'));
  const idx = read('index.ts');
  const block = idx.slice(idx.indexOf('function calendarReadDeps('), idx.indexOf('// studio_action "watch_order"'));
  assert.ok(/pipelineGate\(fpSetting, \{ member, teamLink \}\)/.test(block), 'the filming plan user list still passes');
  assert.ok(/\|\| \(await teamOk\(\)\)/.test(block), 'reading is open to the team by the Frame rule');
  assert.ok(/readAllPages\(/.test(block), 'calendar cards are read page by page (lessons rule 12)');
  assert.ok(!/\.(insert|update|upsert|delete)\(/.test(block), 'read only');
  assert.ok(/calendarRead: \(\) => calendarReadDeps\(member, isTeamLink\(member\), \(\) => frameAccessFor\(member, args\.who, passOf\)\)/.test(idx), 'wired into studio_action');

  console.log('higgsfield calendar read: ok');
})().catch((e) => { console.error(e); process.exit(1); });

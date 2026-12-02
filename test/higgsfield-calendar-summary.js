#!/usr/bin/env node
// The Synchro connector's studio_action tool, action "calendar_summary" (calendarsummary.mjs): a client's
// calendar cards counted as waiting, scheduled and live, and by scheduled date. Read only. Offline: the
// database reads are mocked; every name below is made up.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'supabase', 'functions', 'higgsfield-mcp');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');

const PLAN = { client_slug: 'testclient', client_name: 'Test Client' };
const card = (id, video_status, scheduled_date, extra = {}) => ({ id, name: 'Video ' + id, status: 'In Progress', video_status, scheduled_date, ...extra });
const CARDS = [
  card('1', 'In Progress', '2026-12-10'),
  card('2', 'Client Approval', '2026-12-12'),
  card('3', 'Approved', ''),
  card('4', 'Scheduled', '2026-12-20'),
  card('5', 'Scheduled', '2027-01-15T09:00:00Z'),
  card('6', 'Posted', '2026-11-25'),
  card('7', 'Posted', '2026-09-01'),
  card('8', 'N/A', '2026-12-11'),
  card('9', 'Scheduled', '2026-11-20'),           // past its date, not live
  card('10', '', '2026-12-03', { status: 'Tweaks Needed' }), // no video status: card status used
  card('11', 'In Progress', '2026-12-14', { status: 'Archived' }),
  card('12', 'In Progress', '12/09/2026'),
];
const TODAY = new Date('2026-12-02T18:00:00Z');

(async () => {
  const m = await import(path.join(dir, 'calendarsummary.mjs'));

  // Dates
  assert.strictEqual(m.dayOf('2026-12-10'), '2026-12-10');
  assert.strictEqual(m.dayOf('2027-01-15T09:00:00Z'), '2027-01-15');
  assert.strictEqual(m.dayOf('12/09/2026'), '2026-12-09');
  assert.strictEqual(m.dayOf('2026-02-31'), '');
  assert.strictEqual(m.dayOf('soon'), '');
  assert.strictEqual(m.dayOf(null), '');

  // Buckets
  assert.strictEqual(m.bucketOf(card('a', 'Posted', '')), 'live');
  assert.strictEqual(m.bucketOf(card('a', 'scheduled', '')), 'scheduled');
  assert.strictEqual(m.bucketOf(card('a', 'N/A', '')), 'left_out');
  assert.strictEqual(m.bucketOf(card('a', 'Approved', '')), 'waiting');
  assert.strictEqual(m.bucketOf(card('a', '', '', { status: 'Posted' })), 'live');
  assert.strictEqual(m.bucketOf(card('a', 'In Progress', '', { status: 'Archived' })), 'left_out');

  const s = m.summarize(CARDS, TODAY);
  assert.strictEqual(s.total, 12);
  assert.deepStrictEqual(s.counts, { waiting: 5, scheduled: 3, live: 2, left_out: 2 });
  assert.strictEqual(s.counts.waiting + s.counts.scheduled + s.counts.live + s.counts.left_out, s.total);
  assert.strictEqual(s.dated.waiting_with_no_date, 1);
  assert.strictEqual(s.dated.past_date_not_live, 1);
  assert.strictEqual(s.dated.upcoming_cards, 6);
  assert.strictEqual(s.dated.next_date, '2026-12-03');
  assert.strictEqual(s.dated.last_date, '2027-01-15');
  assert.strictEqual(s.dated.days_covered, 45);
  assert.strictEqual(s.dated.live_in_last_30_days, 1);
  const w = Object.fromEntries(s.weeks.map((x) => [x.week_of, x]));
  assert.deepStrictEqual(w['2026-11-30'], { week_of: '2026-11-30', waiting: 1, scheduled: 0 });
  assert.ok(Object.keys(w).every((k) => new Date(k + 'T00:00:00Z').getUTCDay() === 1), 'weeks start on Monday');

  // The action
  const calls = { cards: 0 };
  const deps = {
    findClient: async (q) => (/^test/i.test(q) ? { plan: PLAN } : { choices: ['Test Client', 'Other One'] }),
    cards: async (slug) => { calls.cards++; assert.strictEqual(slug, 'testclient'); return CARDS; },
    today: () => TODAY,
  };
  const out = await m.calendarSummary(deps, { client: 'test' });
  assert.ok(out.includes('5 waiting (not scheduled yet), 3 scheduled, 2 live'), out);
  assert.ok(out.includes('Calendar for Test Client, as of 2026-12-02'));
  assert.ok(out.includes('nothing changed'));
  assert.ok(out.includes('JSON: {'));
  assert.ok((await m.calendarSummary(deps, { client: 'zzz' })).startsWith('Which client? Options: Test Client, Other One'));
  assert.ok((await m.calendarSummary(deps, {})).startsWith('Give the client'));
  assert.strictEqual(calls.cards, 1);
  assert.ok((await m.calendarSummary({ ...deps, cards: async () => [] }, { client: 'test' })).includes('Nothing is dated from today on'));

  // More than one page of cards is counted (the real read pages; the summary just counts what it is given).
  const many = Array.from({ length: 2500 }, (_, i) => card(String(i), 'Posted', '2026-11-01'));
  assert.strictEqual(m.summarize(many, TODAY).counts.live, 2500);

  // Wiring: the action exists, reads every page, never writes, and no new tool was added.
  const sa = await import(path.join(dir, 'studioaction.mjs'));
  assert.ok(sa.ACTION_NAMES.includes('calendar_summary'));
  assert.ok(sa.TOOL_DESCRIPTION.includes('calendar_summary'));
  assert.ok((await sa.studioAction({ calendar: () => deps }, 'Calendar-Summary', { client: 'test' })).includes('Calendar for Test Client'));
  const idx = read('index.ts');
  const block = idx.slice(idx.indexOf('function calendarDeps()'), idx.indexOf('// studio_action "frame_comment"'));
  assert.ok(/readAllPages\(/.test(block), 'calendar cards are read page by page (lessons rule 12)');
  assert.ok(!/\.(insert|update|upsert|delete)\(/.test(block), 'read only');
  assert.ok(/calendar: calendarDeps/.test(idx), 'wired into studio_action');

  console.log('higgsfield calendar summary: ok');
})().catch((e) => { console.error(e); process.exit(1); });

#!/usr/bin/env node
// The Synchro connector's studio_action tool, action "watch_order" (watchorder.mjs): a batch's
// videos in SyncView Calendar order. Read only. Offline: database reads are mocked; names are made up.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');

const PLAN = { client_slug: 'testclient', client_name: 'Test Client' };
const BATCHES = [
  { id: 'b-old', name: 'Batch 5 Oct', created_at: '2026-10-05T00:00:00Z' },
  { id: 'b-new', name: 'Batch 19 Nov', created_at: '2026-11-19T00:00:00Z' },
];
const item = (id, batch_id, n, card_id, extra = {}) => ({ id, batch_id, kind: 'video', title: `Video ${n} - Title ${n}`, status: 'in_progress', file_url: '', card_id, ...extra });
const card = (id, n, due, order_index, extra = {}) => ({ id, name: `Video ${n}`, status: 'In Progress', video_status: 'In Progress', asset_url: '', video_deliverable_id: 'w' + id, scheduled_date: due, order_index, ...extra });
const ITEMS = [
  item('wc1', 'b-new', 1, 'c1'), item('wc2', 'b-new', 2, 'c2'), item('wc3', 'b-new', 3, 'c3'),
  item('wc4', 'b-new', 4, 'c4'), item('wc5', 'b-new', 5, 'c5'), item('wc6', 'b-new', 6, 'c6', { status: 'canceled' }),
  item('wc7', 'b-new', 7, 'c7'), item('wc8', 'b-new', 8, 'other-card'),
  item('wc9', 'b-old', 1, 'c9'),
];
const CARDS = [
  card('c1', 1, '', '9'),                                   // undated: last, by position
  card('c2', 2, '2026-12-10', '5', { asset_url: 'see https://f.io/abc, ok' }),
  card('c3', 3, '2026-12-10', '2'),                         // same date as 2, earlier position
  card('c4', 4, '2026-12-01T09:00:00Z', '30', { video_status: 'Client Approval' }), // earliest date
  card('c5', 5, '', '1'),                                   // undated, position before video 1
  card('c6', 6, '2026-11-30', '1'),                         // canceled work item: left out
  card('c7', 7, '2026-12-05', '4', { status: 'Archived' }), // archived card: left out
  card('c8', 8, '2026-12-02', '3'),                         // work item points at another card: left out
  card('c9', 1, '2026-10-20', '1'),                         // older batch
  card('c10', 99, '2026-12-03', '1', { video_deliverable_id: '' }), // no work item: left out
];

const parse = (out) => JSON.parse(out.slice(out.indexOf('\n') + 1));

(async () => {
  const m = await import(path.join(dir, 'watchorder.mjs'));
  const calls = { cards: 0 };
  const deps = {
    findClient: async (q) => (/^test/i.test(q) ? { plan: PLAN } : { choices: ['Test Client', 'Other One'] }),
    batches: async () => BATCHES,
    deliverables: async () => ITEMS,
    cards: async (slug) => { calls.cards++; assert.strictEqual(slug, 'testclient'); return CARDS; },
  };

  // Default: the newest batch, in Calendar order (dated first by date then position, undated last by position).
  const out = await m.watchOrder(deps, { client: 'test' });
  assert.ok(out.startsWith('Test Client, Batch 19 Nov: 5 video cards in SyncView Calendar order'), out);
  assert.ok(out.includes('nothing changed'));
  const body = parse(out);
  assert.deepStrictEqual(body.videos.map((v) => v.video), [4, 3, 2, 5, 1]);
  assert.deepStrictEqual(body.videos.map((v) => v.order), [1, 2, 3, 4, 5]);
  assert.strictEqual(body.videos[0].due_date, '2026-12-01');
  assert.strictEqual(body.videos[0].status, 'Client Approval');
  assert.strictEqual(body.videos[0].title, 'Title 4');
  assert.strictEqual(body.videos[2].latest_edit, 'https://f.io/abc');
  assert.strictEqual(body.videos[3].due_date, null);
  assert.strictEqual(body.videos[0].position, 30);
  assert.ok(body.notes.join(' ').includes('2 videos have no due date'));

  // A batch asked for by words, and "latest".
  assert.deepStrictEqual(parse(await m.watchOrder(deps, { client: 'test', batch: 'oct' })).videos.map((v) => v.video), [1]);
  assert.ok((await m.watchOrder(deps, { client: 'test', batch: 'latest' })).includes('Batch 19 Nov'));
  assert.ok((await m.watchOrder(deps, { client: 'test', batch: 'batch' })).startsWith('Which batch?'));
  assert.ok((await m.watchOrder(deps, { client: 'test', batch: 'zzz' })).startsWith('Which batch? "zzz" matches none.'));

  // Unknown client, empty client.
  assert.ok((await m.watchOrder(deps, { client: 'zzz' })).startsWith('Which client? Options: Test Client, Other One'));
  assert.ok((await m.watchOrder({ ...deps, findClient: async () => ({ choices: [] }) }, {})).startsWith('Which client? No match.'));
  assert.ok((await m.watchOrder({ ...deps, cards: async () => [] }, { client: 'test' })).includes('no video cards in a batch'));

  // More than MAX_ROWS is cut and said so.
  const bigItems = Array.from({ length: 150 }, (_, i) => item('wb' + i, 'b-new', i + 1, 'b' + i));
  const bigCards = Array.from({ length: 150 }, (_, i) => card('b' + i, i + 1, '2026-12-01', String(i), { video_deliverable_id: 'wb' + i }));
  const big = parse(await m.watchOrder({ ...deps, deliverables: async () => bigItems, cards: async () => bigCards }, { client: 'test' }));
  assert.strictEqual(big.videos.length, 100);
  assert.ok(big.notes[0].includes('150 videos'));

  // Wiring: the action exists, reads every page, never writes, no new tool.
  const sa = await import(path.join(dir, 'studioaction.mjs'));
  assert.ok(sa.ACTION_NAMES.includes('watch_order'));
  assert.ok(sa.TOOL_DESCRIPTION.includes('watch_order'));
  assert.ok((await sa.studioAction({ watchOrder: () => deps }, 'Watch-Order', { client: 'test' })).includes('Calendar order'));
  const idx = read('index.ts');
  const block = idx.slice(idx.indexOf('function watchOrderDeps()'), idx.indexOf('// studio_action "frame_comment"'));
  assert.ok((block.match(/readAllPages\(/g) || []).length === 2, 'work items and cards are read page by page (lessons rule 12)');
  assert.ok(!/\.(insert|update|upsert|delete)\(/.test(block), 'read only');
  assert.ok(/watchOrder: watchOrderDeps/.test(idx), 'wired into studio_action');
  assert.ok(!/name:\s*"watch_order"/.test(idx), 'no new tool');

  console.log('higgsfield watch order: ok');
})().catch((e) => { console.error(e); process.exit(1); });

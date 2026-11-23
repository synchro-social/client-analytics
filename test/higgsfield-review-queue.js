#!/usr/bin/env node
// studio_action "review_queue" (reviewqueue.mjs): what waits on Kasper's approval.
// Offline: every read is mocked; every name and link is made up.
'use strict';
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');
const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

(async () => {
  const { reviewQueue } = await import(pathToFileURL(path.join(dir, 'reviewqueue.mjs')).href);
  const { studioAction } = await import(pathToFileURL(path.join(dir, 'studioaction.mjs')).href);
  const day = 86400000;
  const ago = (d) => new Date(Date.now() - d * day).toISOString();
  const items = Array.from({ length: 12 }, (_, i) => ({ id: 'd' + i, batch_id: 'b1', client_slug: i % 2 ? 'alpha' : 'beta', title: `Video ${i + 1} — Title ${i + 1}`, status_at: ago(12 - i), updated_at: ago(1), file_url: '' }));
  let frameCalls = 0;
  const deps = (allowed) => ({
    allowed: async () => allowed,
    items: async () => items,
    clientNames: async () => new Map([['alpha', 'Alpha Co'], ['beta', 'Beta Co']]),
    batches: async () => [{ id: 'b1', name: 'Batch One' }],
    cards: async (ids) => ids.filter((id) => !id.startsWith('old')).map((id) => ({ id: 'p' + id, client: 'x', name: '', asset_url: 'https://f.io/abc' + id, video_deliverable_id: id })),
    frameio: async () => { frameCalls++; return { video: { renditions: { original: 'https://dl.example/v.mp4' }, expires_at: '2026-12-01' } }; },
  });

  // refused on a link that is not allowed, and nothing is read
  assert(/^Not allowed/.test(await reviewQueue({ ...deps(false), items: async () => { throw new Error('read'); } }, {})));

  // 12 waiting: oldest first, 10 downloads, the rest on request
  let text = await reviewQueue(deps(true), {});
  let body = JSON.parse(text.slice(text.indexOf('\n') + 1));
  assert.strictEqual(body.waiting.length, 12);
  assert.strictEqual(body.waiting[0].video, 1);
  assert(body.waiting[0].days_waiting >= 11);
  assert.strictEqual(body.waiting.filter((v) => v.download).length, 10);
  assert.strictEqual(frameCalls, 10);
  assert(/downloads_from 10/.test(body.notes[0]));
  text = await reviewQueue(deps(true), { downloads_from: 10 });
  body = JSON.parse(text.slice(text.indexOf('\n') + 1));
  assert.strictEqual(body.waiting.filter((v) => v.download).length, 2);

  // client filter by name, and a client with nothing waiting
  text = await reviewQueue(deps(true), { client: 'alpha co', downloads: false });
  body = JSON.parse(text.slice(text.indexOf('\n') + 1));
  assert.strictEqual(body.waiting.length, 6);
  assert(body.waiting.every((v) => v.client === 'Alpha Co' && !v.download));
  assert(/^Nothing is waiting/.test(await reviewQueue(deps(true), { client: 'zzz' })));
  assert(/Nothing is waiting/.test(await reviewQueue({ ...deps(true), items: async () => [] }, {})));

  // old items with no card (waiting over 60 days) are hidden unless include_old is true
  const old = [{ id: 'old1', batch_id: 'b1', client_slug: 'alpha', title: 'Old one', status_at: ago(100), updated_at: ago(100), file_url: '' }, { id: 'old2', batch_id: 'b1', client_slug: 'beta', title: 'Old two', status_at: ago(300), updated_at: ago(300), file_url: '' }];
  const withOld = { ...deps(true), items: async () => [...items, ...old] };
  text = await reviewQueue(withOld, { downloads: false });
  body = JSON.parse(text.slice(text.indexOf('\n') + 1));
  assert.strictEqual(body.waiting.length, 12);
  assert(body.notes.some((n) => /2 old items with no card/.test(n)));
  text = await reviewQueue(withOld, { downloads: false, include_old: true });
  body = JSON.parse(text.slice(text.indexOf('\n') + 1));
  assert.strictEqual(body.waiting.length, 14);
  assert(/^Nothing current/.test(await reviewQueue({ ...withOld, items: async () => old }, {})));

  // wired into studio_action and listed
  assert(/review_queue/.test(await studioAction({}, 'nope', {})));
  assert(/^Not allowed/.test(await studioAction({ queue: () => deps(false) }, 'review-queue', {})));
  console.log('review queue: ok');
})().catch((e) => { console.error(e); process.exit(1); });

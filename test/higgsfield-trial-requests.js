#!/usr/bin/env node
// studio_action "request_trials" and "trial_requests" (trialrequests.mjs). Offline: the table is an array.
// The test client rule is injected (deps.isTestClient) so these fixtures use made-up names only.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

(async () => {
  const sa = await import(path.join(dir, 'studioaction.mjs'));
  const OK = 'Fake Test Co';
  const LINK = 'https://example.com/v/1.mp4';
  let table = [];
  let n = 0;
  const mk = (missing) => () => ({
    author: 'Ana',
    isTestClient: (c) => c === OK,
    insert: async (row) => {
      if (missing) return { missing: true };
      const r = { ...row, id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, created_at: `2026-11-29T00:00:${String(n).padStart(2, '0')}Z` };
      table.push(r);
      return { row: r };
    },
    findQueued: async (q) => (missing ? { missing: true } : table.find((t) => t.client === q.client && t.video_link === q.video_link && t.status === 'queued') || null),
    list: async (q) => (missing ? { missing: true } : table.filter((t) => (!q.id || t.id === q.id) && (!q.status || t.status === q.status)).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, q.limit)),
  });
  const req = (args, missing) => sa.studioAction({ trialRequests: mk(missing) }, 'request_trials', args);
  const lst = (args, missing) => sa.studioAction({ trialRequests: mk(missing) }, 'trial_requests', args);

  assert.ok(sa.ACTION_NAMES.includes('request_trials') && sa.ACTION_NAMES.includes('trial_requests'), 'listed as actions');
  assert.ok(!/name: "(request_trials|trial_requests)"/.test(fs.readFileSync(path.join(dir, 'index.ts'), 'utf8')), 'no new top-level tool');

  assert.ok(/test client/.test(await req({ client: 'Some Other Co', video_link: LINK })), 'other client refused');
  assert.ok(/Give video_link/.test(await req({ client: OK })), 'missing link');
  assert.ok(/http/.test(await req({ client: OK, video_link: 'ftp://x.com/a' })), 'non-http link');
  assert.ok(/http/.test(await req({ client: OK, video_link: 'not a link' })));
  assert.ok(/2 to 6/.test(await req({ client: OK, video_link: LINK, versions: 1 })));
  assert.ok(/2 to 6/.test(await req({ client: OK, video_link: LINK, versions: 7 })));
  assert.ok(/2 to 6/.test(await req({ client: OK, video_link: LINK, versions: 2.5 })));
  assert.strictEqual(table.length, 0, 'refusals write nothing');
  assert.ok(/not set up yet/.test(await req({ client: OK, video_link: LINK }, true)), 'copes without the table');
  assert.ok(/not set up yet/.test(await lst({}, true)));

  const a = await req({ client: OK, video_link: LINK, note: 'hello' });
  assert.ok(/queued, nothing is made yet/i.test(a) && /00000000-0000-4000-8000-000000000001/.test(a), a);
  assert.strictEqual(table[0].requested_by, 'Ana');
  assert.strictEqual(table[0].versions, 3, 'default 3');
  assert.strictEqual(table[0].status, 'queued');
  assert.ok(/Already queued/.test(await req({ client: OK, video_link: LINK })), 'duplicate refused');
  assert.strictEqual(table.length, 1);
  assert.ok(/^Request /.test(await req({ client: OK, video_link: 'https://example.com/v/2.mp4', versions: '5' })));
  assert.strictEqual(table[1].versions, 5);

  const all = await lst({});
  assert.strictEqual(all.split('\n').length, 2);
  assert.ok(all.split('\n')[0].includes('000000000002'), 'newest first');
  assert.ok(/Fake Test Co/.test(await lst({ id: table[0].id })));
  assert.ok(/No trial reel request with that id/.test(await lst({ id: '11111111-1111-4111-8111-111111111111' })));
  assert.ok(/Give id/.test(await lst({ id: 'x' })));
  assert.ok(/status must be/.test(await lst({ status: 'bogus' })));
  assert.ok(/No trial reel requests with status done/.test(await lst({ status: 'done' })));
  for (let i = 0; i < 25; i++) table.push({ id: `00000000-0000-4000-8000-9${String(i).padStart(11, '0')}`, created_at: `2026-11-30T00:00:${String(i).padStart(2, '0')}Z`, status: 'done', client: OK, video_link: 'https://e.com/' + i, versions: 3 });
  assert.strictEqual((await lst({})).split('\n').length, 20, 'max 20');

  // The real default rule is the trial reels test client rule (the module imports it, never a name of its own).
  const tr = await import(path.join(dir, 'trialrequests.mjs'));
  assert.ok(/test client/.test(await tr.requestTrials({ author: 'Ana', insert: async () => ({}), findQueued: async () => null }, { client: 'Some Other Co', video_link: LINK })));
  console.log('higgsfield-trial-requests: ok');
})().catch((e) => { console.error(e); process.exit(1); });

#!/usr/bin/env node
// The connector's guide_save and guide_history actions (guidesave.mjs).
// Offline: the table is an array; every name is made up.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');

(async () => {
  const gs = await import(path.join(dir, 'guidesave.mjs'));
  const sa = await import(path.join(dir, 'studioaction.mjs'));
  const who = await import(path.join(dir, 'who.mjs'));
  const guides = await import(path.join(dir, 'guides.mjs'));

  const rows = [];
  let n = 0;
  const deps = () => ({
    insert: async (r) => { rows.push({ ...r, created_at: new Date(Date.UTC(2026, 11, 9, 10, n++)).toISOString() }); },
    recent: async (topic, limit) => rows.filter((r) => r.topic === topic).slice().reverse().slice(0, limit),
  });
  const run = (action, args) => sa.studioAction({ guides: deps }, action, args);
  const good = { topic: 'pizarra', body: 'Step one.\nStep two.', written_by: 'Ana' };

  // Listed as actions, not as tools.
  for (const a of ['guide_save', 'guide_history']) assert.ok(sa.ACTION_NAMES.includes(a), a + ' listed');
  assert.ok(!/name: "guide_(save|history)"/.test(read('index.ts')), 'no new top-level tool');

  // Save makes a new row every time; the newest is live.
  assert.ok(/^Saved a new version of the guide "pizarra"/.test(await run('guide_save', good)));
  assert.ok(/^Saved a new version/.test(await run('Guide save', { ...good, topic: ' Pizarra ', body: 'Newer text.' })));
  assert.strictEqual(rows.length, 2, 'old version kept, no overwrite');
  assert.strictEqual(guides.latestGuides(rows).get('pizarra').body, 'Newer text.');

  // Body at exactly the limit is allowed.
  assert.ok(/^Saved/.test(await run('guide_save', { ...good, body: 'x'.repeat(20000), written_by: 'w'.repeat(80) })));
  assert.strictEqual(rows.length, 3);

  // History lists newest first.
  const hist = await run('guide_history', { topic: 'pizarra' });
  assert.ok(/^Last 3 versions/.test(hist) && hist.split('\n')[1].startsWith('live'), hist);
  assert.ok(/No versions of the guide/.test(await sa.studioAction({ guides: () => ({ recent: async () => [] }) }, 'guide_history', { topic: 'pizarra' })));

  // Refusals write nothing.
  const before = rows.length;
  const bad = [
    await run('guide_save', { ...good, topic: 'start' }),
    await run('guide_save', { ...good, topic: 'filming-plan' }),
    await run('guide_save', { ...good, topic: 'pizarra-2' }),
    await run('guide_save', { ...good, topic: '../start' }),
    await run('guide_save', { ...good, topic: '' }),
    await run('guide_save', { ...good, body: 'x'.repeat(20001) }),
    await run('guide_save', { ...good, body: '   ' }),
    await run('guide_save', { ...good, written_by: 'w'.repeat(81) }),
    await run('guide_save', { ...good, written_by: '' }),
    await run('guide_history', { topic: 'start' }),
    await run('guide_history', {}),
  ];
  assert.strictEqual(rows.length, before, 'refusals write nothing');
  assert.ok(/Refused: the guide "start"/.test(bad[0]));
  assert.ok(/Refused: the guide is 20001 characters/.test(bad[5]));
  for (const b of bad) assert.strictEqual(who.outcomeOf('studio_action', b).ok, false, b.slice(0, 40));
  assert.strictEqual(who.outcomeOf('studio_action', await run('guide_save', good)).ok, true);

  // Wiring and privilege.
  assert.ok(/guides: \(\) => guideSaveDeps\(\)/.test(read('index.ts')));
  const mig = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '20261209190000_hf_guides_insert_grant.sql'), 'utf8');
  assert.ok(/grant insert on table public\.hf_guides to service_role/.test(mig));
  assert.ok(!/grant[^;]*(update|delete)[^;]*hf_guides/i.test(mig), 'no update or delete grant');
  assert.ok(/ef-auto-deploy-applied-when/.test(mig));

  console.log('higgsfield-guide-save: ok');
})().catch((e) => { console.error(e); process.exit(1); });

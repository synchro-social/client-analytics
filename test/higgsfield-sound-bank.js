#!/usr/bin/env node
// studio_action "sound_bank" (soundbank.mjs): search the Sound Bank sheet. Offline: the sheet is a made-up CSV.
'use strict';
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');
const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

const CSV = [
  '"Sound","Type","Feel","Also feels","Energy","Best for","Also good for","Length","Pack","Keys","Open"',
  '"Dawn","Story loop","Techy","Hopeful","High","AI & tech","Teaching","0:43","Pack A","All 12","▶ Open folder"',
  '"Quiet, Hours","Full track","Soft","","Low","Coaching & mindset","","1:10","Pack B","All 12","▶ Open folder"',
  '"Ping ""One""","Hit","Tense","Soft","Medium","Teaching","","0:03","Pack B","All 12","▶ Open folder"',
].join('\n');
const deps = { csv: async (tab) => { assert(['Film Score', 'Viral Songs', 'SFX'].includes(tab)); return CSV; } };
const body = (t) => JSON.parse(t.slice(t.indexOf('\n') + 1));

(async () => {
  const sb = await import(pathToFileURL(path.join(dir, 'soundbank.mjs')).href);
  assert.deepStrictEqual(sb.parseCsv('a,"b,c","d ""e"""\n1,2,3\n')[0], ['a', 'b,c', 'd "e"']);
  assert.strictEqual(sb.parseCsv(CSV)[1][0], 'Dawn');

  let t = await sb.soundBank({ csv: deps.csv }, {});
  assert(/^Film Score: 3 of 3 sounds match\./.test(t));
  assert.strictEqual(body(t).sounds[1].Sound, 'Quiet, Hours');
  assert(!('Open' in body(t).sounds[0]), 'the unreadable link text is dropped');

  // filters: Feel also matches "Also feels"; best_for also matches "Also good for"; find searches every column
  assert.strictEqual(body(await sb.soundBank(deps, { feel: 'soft' })).sounds.length, 2);
  assert.strictEqual(body(await sb.soundBank(deps, { best_for: 'teaching' })).sounds.length, 2);
  assert.strictEqual(body(await sb.soundBank(deps, { type: 'hit', energy: 'medium' })).sounds[0].Sound, 'Ping "One"');
  assert.strictEqual(body(await sb.soundBank(deps, { find: 'pack b' })).sounds.length, 2);

  // paging, bad tab, bad column, a sheet that cannot be read
  t = await sb.soundBank(deps, { limit: 1 });
  assert(/showing 1/.test(t) && body(t).notes.some((n) => /offset 1/.test(n)));
  assert(/^Give tab as one of/.test(await sb.soundBank(deps, { tab: 'nope' })));
  assert(/has no "mood" column/.test(await sb.soundBank(deps, { mood: 'x' })));
  assert(/^Could not read the Sound Bank: boom/.test(await sb.soundBank({ csv: async () => { throw new Error('boom'); } }, {})));
  assert(/came back empty/.test(await sb.soundBank({ csv: async () => '' }, {})));

  // wired into studio_action, and the URL points at the named tab
  const { studioAction, ACTION_NAMES } = await import(pathToFileURL(path.join(dir, 'studioaction.mjs')).href);
  assert(ACTION_NAMES.includes('sound_bank'));
  assert(/^Film Score: 3 of 3/.test(await studioAction({ sounds: () => deps }, 'sound-bank', {})));
  assert(/sheet=Film%20Score$/.test(sb.csvUrl('Film Score')));
  console.log('sound bank: ok');
})().catch((e) => { console.error(e); process.exit(1); });

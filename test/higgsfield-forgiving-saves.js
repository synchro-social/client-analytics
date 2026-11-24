#!/usr/bin/env node
// forgive.mjs: profile sent as text and the change text under another name still work. Offline.
'use strict';
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');
const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');
const fs = require('fs');
(async () => {
  const { forgiveArgs } = await import(pathToFileURL(path.join(dir, 'forgive.mjs')).href);
  // profile as JSON text, fenced text, or under another name
  assert.deepStrictEqual(forgiveArgs('studio_profile_save', { client: 'x', profile: '{"music":"calm"}' }).profile, { music: 'calm' });
  assert.deepStrictEqual(forgiveArgs('studio_profile_save', { client: 'x', profile: '```json\n{"music":"calm"}\n```' }).profile, { music: 'calm' });
  assert.deepStrictEqual(forgiveArgs('studio_profile_save', { client: 'x', data: { music: 'calm' } }).profile, { music: 'calm' });
  assert.deepStrictEqual(forgiveArgs('studio_profile_save', { client: 'x', profile: JSON.stringify('{"music":"calm"}') }).profile, { music: 'calm' }, 'encoded twice');
  assert.strictEqual(forgiveArgs('studio_profile_save', { client: 'x', profile: 'not json' }).profile, 'not json');
  assert.strictEqual(forgiveArgs('studio_profile_save', { client: 'x', profile: '"just a word"' }).profile, '"just a word"');
  const good = { music: 'a' };
  assert.strictEqual(forgiveArgs('studio_profile_save', { profile: good, data: { music: 'b' } }).profile, good);
  // what_changed under another name; a good one is never replaced; summary only last
  assert.strictEqual(forgiveArgs('brain_change', { client: 'x', change: 'Prefers short reels' }).what_changed, 'Prefers short reels');
  assert.strictEqual(forgiveArgs('brain_change', { client: 'x', text: 'T', summary: 'S' }).what_changed, 'T');
  assert.strictEqual(forgiveArgs('brain_change', { client: 'x', summary: 'Only a summary' }).what_changed, 'Only a summary');
  assert.strictEqual(forgiveArgs('brain_change', { what_changed: 'Real', change: 'Other' }).what_changed, 'Real');
  assert.deepStrictEqual(forgiveArgs('brain_change', { client: 'x' }), { client: 'x' });
  assert.deepStrictEqual(forgiveArgs('create', { a: 1 }), { a: 1 });
  assert.deepStrictEqual(forgiveArgs('brain_change', null), {});
  // wired in, and the refusals show the shape and keep the openings who.mjs knows
  const index = fs.readFileSync(path.join(dir, 'index.ts'), 'utf8');
  assert(/const args = forgiveArgs\(name, rawArgs\)/.test(index));
  assert(/Say what changed first: send the new fact/.test(fs.readFileSync(path.join(dir, 'clientinfo.ts'), 'utf8')));
  console.log('forgiving saves: ok');
})().catch((e) => { console.error(e); process.exit(1); });

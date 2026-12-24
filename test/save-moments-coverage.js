'use strict';
/* save-moments-coverage.js -- a new save says what tests it at a bad moment (23 Dec 2026 testing review, idea 1).
 *
 * docs/syncview-design/tests/bad-moments-browser.js presses the everyday saves at the same bad moments: a refresh, a
 * lost answer, no internet, a refusal, a second change while the first is on its way. This suite keeps that honest:
 *
 *   1. Every save in test/fixtures/write-path-inventory.json has "moments": the bad-moments page whose rows go through
 *      it, the suites that lose its answer or refresh during it, or "not yet" with the reason.
 *   2. "not yet" only goes down. A new save comes with its test: a row in bad-moments-browser.js, or a suite of its own.
 *   3. Every field a card saves by itself is a row there, or named here with what covers it.
 *
 *   node test/save-moments-coverage.js --list    what is not tested yet
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { fragments, read } = require('./helpers/write-path-scan');
const { SAVES } = require('../docs/syncview-design/tests/bad-moments-browser.js');

const ROOT = path.resolve(__dirname, '..');
const SAVE_KINDS = ['reports', 'reports-in-callers', 'client-transport', 'public-form'];
const NOT_YET_AT_MOST = 47;   // lower it when a save gets its test; never raise it

const inventory = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'write-path-inventory.json'), 'utf8')).sites;
const saves = Object.keys(inventory).filter(key => SAVE_KINDS.includes(inventory[key].status));
const notYet = saves.filter(key => String(inventory[key].moments).startsWith('not yet'));
if (process.argv.includes('--list')) { notYet.forEach(key => console.log(key.split('|').slice(0, 2).join(' ') + ': ' + inventory[key].moments)); process.exit(0); }

for (const key of saves) {
  const moments = inventory[key].moments;
  if (/^not yet($|: .{12})/.test(moments)) continue;
  assert.ok(Array.isArray(moments) && moments.length, `${key}: "moments" names what tests this save at a bad moment (see the top of this file)`);
  for (const name of moments) {
    const page = /^bad-moments: (.+)$/.exec(name);
    assert.ok(page ? SAVES[page[1]] : fs.existsSync(path.join(ROOT, name)), `${key}: there is no ${name}`);
  }
}
console.log(`  ok  each of the ${saves.length} saves says what tests it at a bad moment, or that nothing does yet`);

assert.ok(notYet.length <= NOT_YET_AT_MOST, `${notYet.length} saves have no test at a bad moment, at most ${NOT_YET_AT_MOST} may: give the new one a row in bad-moments-browser.js`);
assert.ok(notYet.length === NOT_YET_AT_MOST, `only ${notYet.length} saves are left without a test: lower NOT_YET_AT_MOST to that`);
console.log(`  ok  ${notYet.length} saves wait for a test, and no new one joined them`);

// 3. The card's own fields, as the page queues them for its next save.
const ROWS = {
  name: 'title', caption: 'caption', cta: 'call to action', color: 'color', platforms: 'platforms', scheduled_date: 'date',
  video_status: 'video status', graphic_status: 'thumbnail status', caption_status: 'caption status',
};
const ELSEWHERE = {
  asset_url: 'test/typed-words-survive-refresh-browser.js',
  title_status: 'the same menu as the other three statuses',
  status: 'worked out from the parts, never pressed',
  caption_alt_platform: 'goes with the caption it belongs to',
  kasper_seen: 'a mark the page makes by itself',
};
const queued = new Set();
for (const fragment of fragments()) {
  for (const [, field] of read(fragment).matchAll(/_calPendingEdits\[[^\]]+\](?: \|\|= \{\}\))?\.(\w+) = /g)) queued.add(field);
}
const unknown = [...queued].filter(field => !ROWS[field] && !ELSEWHERE[field]);
assert.ok(queued.size >= 8, `the card's queued fields were found (${queued.size})`);
assert.deepStrictEqual(unknown, [], 'a card field that saves by itself has a row in bad-moments-browser.js (SAVES.Sheet) and its name here');
Object.values(ROWS).forEach(row => assert.ok(SAVES.Sheet[row], `bad-moments-browser.js has a row "${row}"`));
console.log(`  ok  every field a card saves by itself is pressed at the bad moments (${Object.keys(ROWS).length} rows)`);

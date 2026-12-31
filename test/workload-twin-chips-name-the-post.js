'use strict';
/*
 * Two post groups of one client showed as two identical chips on Workload
 * ("Client 1", "Client 1"). Each now names its post (31 Dec 2026).
 */
const fs = require('fs');
const path = require('path');

const INDEX = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');

let failures = 0;
function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures++; console.error('FAIL  ' + message); }
}

const at = INDEX.indexOf('function wlChipPostName(');
const end = INDEX.indexOf('return bits.join(', at);
ok(at > 0 && end > at, 'the post name helper is in the page');
if (at > 0 && end > at) {
  const source = INDEX.slice(at, INDEX.indexOf('}', INDEX.indexOf('\n', end)) + 1);
  const state = { parentById: new Map([['a', { title: 'SOME CLIENT | March 23-27 | Reels' }]]) };
  const name = new Function('wlState', source + '; return wlChipPostName;')(state);
  ok(name({ parentId: 'a', clientName: 'Some Client' }) === 'March 23-27 | Reels', 'the client name is not repeated');
  ok(name({ parentId: 'b', clientName: 'Some Client', anySub: { parentIdentifier: 'VID-9' } }) === 'VID-9', 'a post not on the board is named by its number');
  ok(name({ parentId: 'c', clientName: 'Some Client' }) === '', 'nothing to say leaves the chip as it was');
}
ok(/clients\.filter\(o => o\.clientName === client\.clientName\)\.length > 1/.test(INDEX), 'only a client listed twice in one box gets the post name');

if (failures) { console.error(failures + ' failure(s)'); process.exit(1); }
console.log('OK: twin Workload chips name their post');

'use strict';
/*
 * The Projects table counts every item (31 Dec 2026).
 *
 * "Show sub-issues" is a choice about the lists. The table read the same rows as
 * them, so with it off every client's counts went blank: the sub-issues are where
 * the work is.
 */
const fs = require('fs');
const path = require('path');

const INDEX = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');

let failures = 0;
function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures++; console.error('FAIL  ' + message); }
}

function grabFunc(name) {
  const at = INDEX.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('function not found: ' + name);
  let depth = 0, quote = '', escaped = false, comment = '';
  for (let j = INDEX.indexOf('{', at); j < INDEX.length; j++) {
    const c = INDEX[j], next = INDEX[j + 1];
    if (comment) {
      if (comment === 'line' && c === '\n') comment = '';
      else if (comment === 'block' && c === '*' && next === '/') { comment = ''; j++; }
      continue;
    }
    if (quote) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === quote) quote = '';
      continue;
    }
    if (c === '/' && next === '/') { comment = 'line'; j++; continue; }
    if (c === '/' && next === '*') { comment = 'block'; j++; continue; }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return INDEX.slice(at, j + 1); }
  }
  throw new Error('unclosed ' + name);
}

const board = grabFunc('_prodBoard');
const prodState = { view: 'board', showSubIssues: false, filters: [] };
const items = [
  { id: 'post', project: 'a' },
  { id: 'video', project: 'a', parent: 'post' },
  { id: 'graphic', project: 'a', parent: 'post' },
];
const seen = [];
const run = new Function(
  '_prodState', '_prodUniqueRows', '_prodCurIssuesUnfiltered', '_prodMatchFilters', '_prodIssueRows', '_prodBoardClients',
  board + '; return _prodBoard();'
);
run(prodState, rows => { seen.push(...rows.map(r => r.id)); return rows; }, () => items, () => true,
  () => items.filter(d => !d.parent), () => []);
ok(seen.join(',') === 'post,video,graphic', 'with sub-issues hidden in the lists, the table still counts them');
ok(/_prodState\.view === 'board' \? '' : '[^\n]*id="prodGroupBtn"/.test(INDEX), 'the table offers no Display button: grouping and ordering do nothing there');

if (failures) { console.error(failures + ' failure(s)'); process.exit(1); }
console.log('OK: the Projects table counts every item');

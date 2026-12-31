'use strict';
/*
 * The box on a SyncLinear group heading ticks the rows of that group (31 Dec 2026).
 *
 * It used to refuse every click with a sentence saying it was not wired up (sweep
 * item 87.10), leaving shift-click as the only way to take one group. It now takes
 * the same rows Ctrl/Cmd+A takes, narrowed to that group: a second press unticks
 * them, other ticks are left alone, and a closed group is opened so that nothing
 * is ticked out of sight.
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

const state = { selected: new Set(['z']), collapsed: new Set(['todo']), selAnchor: 'q', focusRow: 'q', hoverRow: 'q' };
let renders = 0;
const groups = [{ key: 'todo', items: [{ id: 'a' }, { id: 'b' }] }, { key: 'done', items: [{ id: 'c' }] }];
const select = new Function('_prodState', '_prodGroupsFor', '_prodIssueRows', '_prodRender',
  grabFunc('_prodSelectGroup') + '; return _prodSelectGroup;')(state, () => groups, () => [], () => { renders++; });
const ticked = () => Array.from(state.selected).sort().join(',');

select('todo');
ok(ticked() === 'a,b,z', 'the whole group is ticked and earlier ticks stay');
ok(!state.collapsed.has('todo'), 'a closed group opens, so nothing is ticked out of sight');
ok(renders === 1, 'and the list is drawn again');
select('todo');
ok(ticked() === 'z', 'a second press unticks that group only');
state.selected.add('a');
select('todo');
ok(ticked() === 'a,b,z', 'a partly ticked group is completed, not cleared');
select('nothing');
ok(ticked() === 'a,b,z', 'a group that is not there changes nothing');

const at = INDEX.indexOf('data-prod-group-check="\'');
ok(/_prodSelectGroup\(/.test(INDEX.slice(at, at + 300)), 'the heading box calls it');
ok(!/can’t select the whole group yet/.test(INDEX), 'and the refusal sentence is gone');

console.log(failures === 0
  ? '\nProduction group-select checks passed'
  : '\n' + failures + ' group-select check(s) failed');
process.exit(failures === 0 ? 0 : 1);

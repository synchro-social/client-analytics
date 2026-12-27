'use strict';
/*
 * The new phone interface's styles can reach nothing else.   Run: node test/phone-new-css-scope.js
 * In src/index/02x-phone-*.css.part every selector must start with #svp (the interface itself), or with html.sv-phone-new or
 * html.svp-typing (classes only the new interface puts on the page). @keyframes may stand there under an svp- name.
 */
const fs = require('fs'), path = require('path'), assert = require('assert');
const { stripBlockComments } = require('./helpers/strip-comments');
const DIR = path.join(__dirname, '..', 'src/index');
const ROOT_SEL = /^(#svp(?![\w-])|html\.(sv-phone-new|svp-typing)(?![\w-]))/;
function blocks(css) {
  const out = []; let i = 0;
  while (i < css.length) {
    if (/\s/.test(css[i])) { i++; continue; }
    const open = css.indexOf('{', i), semi = css.indexOf(';', i);
    if (open < 0 || (semi >= 0 && semi < open)) { out.push([css.slice(i, semi < 0 ? undefined : semi).trim(), null]); i = semi < 0 ? css.length : semi + 1; continue; }
    let d = 0, j = open; for (; j < css.length; j++) { if (css[j] === '{') d++; else if (css[j] === '}' && !--d) break; }
    assert(j < css.length, 'unbalanced braces'); out.push([css.slice(i, open).trim(), css.slice(open + 1, j)]); i = j + 1;
  }
  return out;
}
function selectors(list) { const out = []; let d = 0, from = 0; for (let i = 0; i <= list.length; i++) { const c = list[i]; if (c === '(' || c === '[') d++; else if (c === ')' || c === ']') d--; else if (i === list.length || (c === ',' && !d)) { out.push(list.slice(from, i).trim()); from = i + 1; } } return out; }
function check(css) {
  const bad = [];
  for (const [head, body] of blocks(stripBlockComments(css))) {
    if (body === null) { bad.push('loose statement: ' + head.slice(0, 80)); continue; }
    if (/^@media\s/.test(head)) { bad.push(...check(body)); continue; }
    if (/^@(-webkit-)?keyframes\s/.test(head)) { if (!/keyframes\s+svp-/.test(head)) bad.push('keyframes without svp-: ' + head); continue; }
    if (head[0] === '@') { bad.push('not allowed here: ' + head); continue; }
    for (const s of selectors(head)) if (!ROOT_SEL.test(s)) bad.push('not under #svp: ' + s.slice(0, 80));
  }
  return bad;
}
assert.deepStrictEqual(check('#svp .a, #svp[data-x="a,b"] .b { top: 0 } @media (max-height: 600px) { html.sv-phone-new.svp-own body > .header { top: 0 } } @keyframes svp-in { from { top: 0 } }'), []);
for (const b of ['.a { top: 0 }', '#svp .a, .b { top: 0 }', '#svpX { top: 0 }', 'html { top: 0 }', ':root { --x: 1 }', 'html.sv-phone-newer .a { top: 0 }', '@media (max-width: 767px) { .a { top: 0 } }', '@keyframes spin { from { top: 0 } }', '@import url(x.css);'])
  assert(check(b).length, 'the checker let this through: ' + b);
const files = fs.readdirSync(DIR).filter(f => /^02\d[a-z]?-phone-.*\.css\.part$/.test(f));
assert(files.length >= 2, 'the phone styles were not found');
const bad = files.flatMap(f => check(fs.readFileSync(path.join(DIR, f), 'utf8')).map(b => f + ': ' + b));
assert.deepStrictEqual(bad, [], 'phone styles could reach another screen:\n  ' + bad.join('\n  '));
console.log('phone-new-css-scope: OK (' + files.length + ' files, all under the phone switch)');

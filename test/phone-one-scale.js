'use strict';
/*
 * The new phone interface has one scale of letter sizes (--svp-t1 to --svp-t7, 025).   Run: node test/phone-one-scale.js
 * It follows what X and Instagram use on an iPhone, and every screen takes its sizes from it: the new screens, the older pages
 * in their phone dress, the team's and the clients'. So a size written anywhere else in these styles is a fault. A size may be
 * held back by the width of a small phone: min(var(--svp-t4), 3.9vw).
 */
const fs = require('fs'), path = require('path'), assert = require('assert');
const { stripBlockComments } = require('./helpers/strip-comments');
const DIR = path.join(__dirname, '..', 'src/index');
const T = 'var\\(--svp-t[1-7]\\)', SIZE = new RegExp(`^(${T}|min\\(${T}, ?[\\d.]+vw\\)|max\\(${T}, 1em\\)|inherit|0(px)?)$`);
const sizes = css => {
  const out = [];
  for (const m of stripBlockComments(css).matchAll(/(?<![\w-])(font-size|font)\s*:\s*([^;}]+)/g)) {
    const v = m[2].replace(/!important/, '').trim();
    if (m[1] === 'font-size') out.push(v);
    else if (v !== 'inherit') {      // font: 600 var(--svp-t4)/1.4 family
      let d = 0, at = 0, parts = [];
      for (let i = 0; i <= v.length; i++) { const c = v[i]; if (c === '(') d++; else if (c === ')') d--; else if (i === v.length || (!d && /[\s/]/.test(c))) { parts.push(v.slice(at, i)); at = i + 1; } }
      out.push(parts.find(p => !/^(\d{3}|normal|italic|bold|)$/.test(p)));
    }
  }
  return out;
};
const wrong = css => sizes(css).filter(v => !SIZE.test(v));
assert.deepStrictEqual(wrong('a { font-size: var(--svp-t4); } b { font: 600 var(--svp-t5)/1.4 X, sans-serif } i { font-size: min(var(--svp-t4), 3.9vw) !important; } u { font: inherit; }'), []);
for (const b of ['font-size: 15px', 'font: 600 17px/1.4 X', 'font-size: clamp(14px, 4vw, 16px)', 'font-size: 1.1em', 'font: italic 500 1rem X', 'font-size: var(--svp-t8)']) assert(wrong(`a { ${b}; }`).length, 'the checker let this through: ' + b);

const files = fs.readdirSync(DIR).filter(f => /^02\d[a-z]?-phone-.*\.css\.part$/.test(f)), read = f => fs.readFileSync(path.join(DIR, f), 'utf8');
assert(files.length >= 8, 'the phone styles were not found');
const bad = files.flatMap(f => wrong(read(f)).map(v => f + ': ' + v));
assert.deepStrictEqual(bad, [], 'sizes outside the one scale (025, --svp-t1 to --svp-t7):\n  ' + bad.join('\n  '));

const base = read(files.find(f => f.startsWith('025'))), t = [1, 2, 3, 4, 5, 6, 7].map(n => { const m = [...base.matchAll(new RegExp(`--svp-t${n}:\\s*([\\d.]+)px`, 'g'))]; assert.equal(m.length, 1, `--svp-t${n} is written once`); return +m[0][1]; });
assert(t.every((v, i) => !i || v < t[i - 1]), 'the scale goes down step by step: ' + t);
assert(t[0] <= 24 && t[6] >= 11, 'no larger than 24px, no smaller than 11px: ' + t);
assert(t[2] >= 16, 'what is typed in is never under 16px: an iPhone would zoom into it');
console.log(`phone-one-scale: ${files.length} files, sizes ${t.join(', ')}. All passed.`);

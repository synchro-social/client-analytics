'use strict';
/*
 * One form in two tabs (src/index/131-core-html.js.part, _svTabForm*): when one tab sends, the other tab's form stays unless
 * it is a copy of the one that was sent. The same caption with another file is another post (27 Dec 2026).
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { extractFunction } = require('./helpers/extract-function.js');

const source = fs.readFileSync(path.join(__dirname, '../src/index/131-core-html.js.part'), 'utf8');
const code = ['_svTabFormOwn', '_svTabFormSave', '_svTabFormWent', '_svTabFormRead', '_svTabFormDone', '_svTabFormSent']
  .map(name => extractFunction(source, name)).join('\n');
const store = () => {
  const kept = new Map();
  return { getItem: k => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => { kept.set(k, String(v)); }, removeItem: (k) => { kept.delete(k); } };
};
let checks = 0;
function sendFromTwo(one, two, sentBefore) {
  const localStorage = store();
  const [a, b] = [0, 1].map(() => {
    const tab = { localStorage, sessionStorage: store(), JSON, SV_TAB_FORM_SENT: ':sent', _svTabFormOwner: () => 'me' };
    vm.runInNewContext(code, tab);
    return tab;
  });
  a._svTabFormSave('form', 'form of one', one.words, one.files);
  b._svTabFormSave('form', 'form of two', two.words, two.files);
  if (sentBefore) localStorage.setItem('form:sent', sentBefore); else b._svTabFormDone('form');
  return a._svTabFormRead('form');
}
const check = (one, two, stays, why, sentBefore) => { assert.equal(sendFromTwo(one, two, sentBefore), stays ? 'form of one' : sentBefore ? 'form of two' : null, why); checks++; };

const words = '["Client","Caption"]';
check({ words, files: 'a.mp4' }, { words, files: 'b.mp4' }, true, 'the same caption with another file is another post');
check({ words, files: 'a.mp4' }, { words, files: 'a.mp4' }, false, 'the same caption and file is a copy');
check({ words }, { words, files: 'b.mp4' }, false, 'a copy from before the file was picked is a copy');
check({ words: '["Client","Other"]', files: 'b.mp4' }, { words, files: 'b.mp4' }, true, 'other words are another post');
check({ words }, { words }, false, 'a form without files goes by its words');
check({ words, files: 'a.mp4' }, { words, files: 'a.mp4' }, false, 'a note left by the page of before counts by its words', words);
console.log(`tab-form-copies: ${checks} checks passed`);

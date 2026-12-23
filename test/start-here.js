'use strict';
/*
 * The start page stays short and true. The page before it grew to 182 KB because every change added a status block, and then it was a
 * month out of date. So: a size limit, no dated status, and every link, path and command on it has to exist.
 */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const PAGE = 'docs/START_HERE.md';
const MAX_CHARS = 8000;
const text = fs.readFileSync(path.join(ROOT, PAGE), 'utf8');

assert.ok(text.length <= MAX_CHARS, `${PAGE} is ${text.length} characters, the limit is ${MAX_CHARS}. It is the one page every session reads. ` +
  'Fix: put what you wanted to say in the document it belongs to, or in a note in docs/ops/repairs/, and link it here only if every session needs it.');
const dated = text.split('\n').filter(l => /\b20\d\d-\d\d-\d\d\b|\bPR #?\d+|OPEN_REPAIRS \d+/.test(l));
assert.deepEqual(dated, [], `${PAGE} holds no dated status, pull request or note number: it goes stale. Say how to check it instead.`);

const missing = [];
for (const [, link] of text.matchAll(/\]\((?!https?:|#)([^)#\s]+)[^)]*\)/g)) if (!fs.existsSync(path.join(ROOT, 'docs', link))) missing.push(link);
// Built files and the other repository's file are named on purpose and are not in this checkout.
const elsewhere = new Set(['index.html', 'src/index/INDEX.md', 'js/', 'js/sv-*.js', 'supervisor/lanes/syncview.md']);
for (const [, raw] of text.matchAll(/`([^`\n]+)`/g)) {
  const cmd = /^node (\S+)/.exec(raw);
  const token = cmd ? cmd[1] : raw;
  if (/[\s*<>]/.test(token) || !token.includes('/') || /^https?:/.test(token) || elsewhere.has(token)) continue;
  if (!fs.existsSync(path.join(ROOT, token))) missing.push(token);
}
const scripts = require('../package.json').scripts;
for (const [, name] of text.matchAll(/npm run ([\w:-]+)/g)) if (!scripts[name]) missing.push('npm run ' + name);
assert.deepEqual(missing, [], `${PAGE} names something that does not exist`);

// It is the first page in both files a session loads by itself.
for (const f of ['CLAUDE.md', 'AGENTS.md']) assert.match(fs.readFileSync(path.join(ROOT, f), 'utf8'), /docs\/START_HERE\.md` first/, f + ' sends a new session to the start page');
// The old page is a pointer and stays one.
assert.ok(fs.readFileSync(path.join(ROOT, 'docs/STATE_OF_THINGS.md'), 'utf8').length < 1500, 'docs/STATE_OF_THINGS.md is only a pointer: do not add to it');
console.log('start page: ok (' + text.length + ' characters)');

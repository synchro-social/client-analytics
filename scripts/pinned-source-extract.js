#!/usr/bin/env node
'use strict';
/*
 * Writes test/fixtures/pinned-source/<sha>.json: the named functions of <file> at <sha>, for suites whose pinned
 * commit is not in a normal clone (see test/helpers/pinned-source.js). Run it in a clone that holds <sha>, e.g.
 * after fetching the code-history-backup project. Adds to an existing extract.
 *
 *   node scripts/pinned-source-extract.js <sha> <file> <symbol>[:<line>,<line>] [...]
 *
 * <symbol>:<lines> withholds those 1-based lines of the symbol (an old comment that names a person; see the
 * helper). Only withhold a line no suite reads.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { symbolSource, withhold } = require('../test/helpers/pinned-source');

const [sha, file, ...names] = process.argv.slice(2);
if (!/^[0-9a-f]{40}$/.test(sha || '') || !file || !names.length) {
  console.error('usage: node scripts/pinned-source-extract.js <40-char sha> <file> <symbol> [...]');
  process.exit(2);
}
const ROOT = path.join(__dirname, '..');
const source = execFileSync('git', ['show', `${sha}:${file}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const out = path.join(ROOT, 'test', 'fixtures', 'pinned-source', sha + '.json');
const doc = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : { commit: sha, files: {} };
doc.files[file] = doc.files[file] || { blob: null, symbols: {} };
doc.files[file].blob = execFileSync('git', ['rev-parse', `${sha}:${file}`], { cwd: ROOT, encoding: 'utf8' }).trim();
for (const spec of names) {
  const [n, lines] = spec.split(':');
  const held = lines ? lines.split(',').map(Number) : [];
  doc.files[file].symbols[n] = withhold(symbolSource(source, n), held);
  doc.files[file].withheld = doc.files[file].withheld || {};
  if (held.length) doc.files[file].withheld[n] = held; else delete doc.files[file].withheld[n];
  if (!Object.keys(doc.files[file].withheld).length) delete doc.files[file].withheld;
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(doc, null, 1) + '\n');
console.log(`${path.relative(ROOT, out)}: ${names.length} symbol(s) from ${file}`);

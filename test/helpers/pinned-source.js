'use strict';
/*
 * File bytes at a pinned commit, for suites that compare today's source with a reviewed baseline.
 *
 * The repository restarted on GitLab on 13 Nov 2026 from a one-commit snapshot (db3bf24), so every commit
 * before it is gone from a normal clone. The full GitHub history is kept in the private GitLab project
 * `code-history-backup`, but only what was on a branch: a feature-branch commit a suite pinned is often not
 * there, because main squashed that branch.
 *
 * pinnedShow(sha, file) therefore reads, in order:
 *   1. git, when the commit is in this clone (the full history after GitHub returns, or a clone that fetched
 *      the backup);
 *   2. test/fixtures/pinned-source/<sha>.json, a committed extract of the named symbols from that same commit
 *      (made by scripts/pinned-source-extract.js from a clone that holds it). It carries only the symbols the
 *      suite reads, so pinnedShow returns them joined, which is enough for extractFunction.
 * A suite that pinned a squashed branch commit pins the main commit that carries the same reviewed bytes
 * instead, and says so where it pins it.
 * When both exist, the extract must equal what git returns for every symbol it holds, so an extract can never
 * quietly drift from its commit.
 *
 * The repository is public and the identity gate (scripts/repo-identity-exposure-check.js) refuses any added
 * name. An old comment line that names a person is therefore WITHHELD from an extract: the extract lists its
 * line numbers under `withheld`, the line is replaced by WITHHELD (keeping its indentation), and the same
 * replacement is made on the git copy before the two are compared. Only lines a suite never reads may be withheld.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { extractFunction } = require('./extract-function');

const ROOT = path.join(__dirname, '..', '..');
const DIR = path.join(ROOT, 'test', 'fixtures', 'pinned-source');

function gitShow(sha, file) {
  const r = spawnSync('git', ['show', `${sha}:${file}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
}

function symbolSource(source, name) {
  return (source.includes('async function ' + name + '(') ? 'async ' : '') + extractFunction(source, name);
}

const WITHHELD = '* [line withheld from this public extract: it names a person]';
function withhold(src, lines) {
  if (!lines || !lines.length) return src;
  const out = src.split('\n');
  for (const n of lines) out[n - 1] = out[n - 1].replace(/\S.*$/, WITHHELD);
  return out.join('\n');
}

function readExtract(sha) {
  const p = path.join(DIR, sha + '.json');
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
}

function pinnedShow(sha, file) {
  const extract = readExtract(sha);
  const files = extract && extract.files && extract.files[file];
  const fromGit = gitShow(sha, file);
  if (fromGit !== null) {
    if (files) {
      for (const [name, src] of Object.entries(files.symbols || {})) {
        if (withhold(symbolSource(fromGit, name), (files.withheld || {})[name]) !== src) throw new Error(`pinned-source: ${sha} extract of ${name} in ${file} differs from git`);
      }
    }
    return fromGit;
  }
  if (!files) throw new Error(`pinned-source: ${sha}:${file} is not in this clone's history and has no extract in test/fixtures/pinned-source`);
  return Object.values(files.symbols || {}).join('\n\n') + '\n';
}

module.exports = { pinnedShow, symbolSource, withhold };

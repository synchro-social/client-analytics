'use strict';
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { newNotes, oldNotes, search } = require('../scripts/repair-notes');

const old = oldNotes('# Intro\n\n## 1. First caption note\n- tiktok\n## 2. Second\n- caption and tiktok\n## 2. Second again\n');
assert.deepEqual(old.map(n => n.title), ['Second again', 'Second', 'First caption note']); // newest first
assert.equal(old[2].where, 'docs/ops/OPEN_REPAIRS.md:3');
assert.deepEqual(search(old, ['caption']).map(n => n.title), ['First caption note', 'Second']); // title matches first
assert.deepEqual(search(old, ['Caption', 'tiktok']).length, 2);
assert.equal(search(old, ['2']).length, 2); // a number used twice shows both
assert.equal(search(old, ['nowhere']).length, 0);

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'repair-notes-'));
try {
  const dir = path.join(root, 'docs/ops/repairs');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'README.md'), '# How\n');
  fs.writeFileSync(path.join(dir, '2026-12-23-older.md'), '# Older\n');
  fs.writeFileSync(path.join(dir, '2026-12-24-newer.md'), '# Newer\n');
  assert.deepEqual(newNotes(root).map(n => n.ref + ' ' + n.title), ['repairs/2026-12-24-newer Newer', 'repairs/2026-12-23-older Older']);
} finally {
  fs.rmSync(root, { recursive: true, force: true }); // made by mkdtemp above
}

// The real logbook: every old note is still there and can be found by its number.
const real = oldNotes(fs.readFileSync(path.join(__dirname, '../docs/ops/OPEN_REPAIRS.md'), 'utf8'));
assert.ok(real.length >= 910, 'the closed logbook is kept whole (' + real.length + ' notes)');
assert.equal(real[0].number, '933');
assert.ok(newNotes(path.join(__dirname, '..')).length > 0);
console.log('repair notes: ok');

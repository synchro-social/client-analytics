#!/usr/bin/env node
'use strict';
/*
 * repair-notes.js -- list or search the logbook.
 *
 *   node scripts/repair-notes.js                  # the 20 newest notes
 *   node scripts/repair-notes.js caption tiktok   # every note with both words, title matches first
 *   node scripts/repair-notes.js 733              # an old note by its number
 *   options: --all (no limit)
 *
 * Reads both halves: one file per note in docs/ops/repairs/ (since 2026-12-23), and the numbered entries of the closed
 * docs/ops/OPEN_REPAIRS.md. Nothing is written: a stored list would clash the way the old file did.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const NOTES_DIR = 'docs/ops/repairs';
const OLD_FILE = 'docs/ops/OPEN_REPAIRS.md';
const NOTE_NAME_RE = /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(-[a-z0-9]+)+\.md$/;

function newNotes(root) {
  const dir = path.join(root, NOTES_DIR);
  return fs.readdirSync(dir).filter(f => NOTE_NAME_RE.test(f)).sort().reverse().map(f => {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    return { ref: 'repairs/' + f.slice(0, -3), title: text.split('\n')[0].replace(/^#\s*/, ''), text, where: `${NOTES_DIR}/${f}` };
  });
}

// Entries in the order they were written; the newest is at the bottom of the file.
function oldNotes(text) {
  const out = [];
  text.split('\n').forEach((line, i) => {
    const m = /^## (\d+)(?: \([^)]*\))?\.\s*(.*)$/.exec(line);
    if (m) out.push({ ref: 'OPEN_REPAIRS ' + m[1], number: m[1], title: m[2], lines: [line], where: `${OLD_FILE}:${i + 1}` });
    else if (out.length) out[out.length - 1].lines.push(line);
  });
  return out.reverse().map(({ lines, ...n }) => ({ ...n, text: lines.join('\n') }));
}

function search(notes, words) {
  const want = words.map(w => w.toLowerCase());
  if (want.length === 1 && /^\d+$/.test(want[0])) {
    const byNumber = notes.filter(n => n.number === want[0]);
    if (byNumber.length) return byNumber;
  }
  const has = s => want.every(w => s.toLowerCase().includes(w));
  const inTitle = notes.filter(n => has(n.ref + ' ' + n.title));
  return inTitle.concat(notes.filter(n => !inTitle.includes(n) && has(n.text)));
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const words = args.filter(a => !a.startsWith('--'));
  const notes = newNotes(ROOT).concat(oldNotes(fs.readFileSync(path.join(ROOT, OLD_FILE), 'utf8')));
  const found = words.length ? search(notes, words) : notes;
  const shown = args.includes('--all') ? found : found.slice(0, 20);
  for (const n of shown) console.log(`${n.ref}: ${n.title}\n    ${n.where}`);
  console.log(`\n${shown.length} of ${found.length} note(s)` + (shown.length < found.length ? ' (--all shows the rest)' : ''));
}
module.exports = { newNotes, oldNotes, search, NOTE_NAME_RE };

'use strict';
/*
 * Four small, fast safety checks on what a change ADDS (never on what is already there).
 * Each error names the exact fix. Run: node scripts/safety-checks.js --diff=origin/main
 *
 *  1. No hard-coded month in a Calendar/Week/Month test (it goes red when the month turns).
 *  2. A migration `revoke` must name all four roles: public, anon, authenticated, service_role.
 *  3. The logbook is one file per note in docs/ops/repairs/ (its README says how). No new entry in the closed
 *     docs/ops/OPEN_REPAIRS.md, and a new note has a dated name and a title on its first line.
 *  4. index.html (and js/sv-*.js) are build output: edit src/index/ instead.
 *
 * Opt-outs, on the line itself: `fixed-date-ok` (1), `revoke-roles-ok` (2, anywhere in the statement).
 */
const cp = require('child_process');
const { NOTE_NAME_RE } = require('./repair-notes');

const ROLES = ['public', 'anon', 'authenticated', 'service_role'];

// 1 -------------------------------------------------------------------------
const DATE_RE = /\b20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/;
const CAL_FILE_RE = /(calendar|week|month|cal-)/i;
function checkFixtureDates(file, addedLines, fullText) {
  if (!/^(test|qa|docs\/syncview-design\/tests)\/.*\.m?js$/.test(file)) return [];
  const t = fullText || '';
  if (!(CAL_FILE_RE.test(file.split('/').pop()) || /monthCursor|Month view|Week view/.test(t))) return [];
  if (/setFixedTime|clock\.install|monthCursor\s*=/.test(t)) return []; // clock pinned or view opened on the card's month
  return addedLines.filter(l => DATE_RE.test(l) && !/fixed-date-ok/.test(l)).map(l =>
    `${file}: hard-coded date "${l.match(DATE_RE)[0]}" in a Calendar/Week test. Month and Week open on today's month, so this card disappears when the month turns. ` +
    'Fix: build the date from today (new Date()), or open the view on the card\'s month (calState.monthCursor), or pin the clock (context.clock.setFixedTime). ' +
    'If the date is truly harmless, add the comment fixed-date-ok on that line.');
}

// 2 -------------------------------------------------------------------------
function checkRevokes(file, sql) {
  if (!/^(migrations|supabase\/migrations)\/.*\.sql$/.test(file)) return [];
  const byObject = new Map();
  for (const m of sql.matchAll(/\brevoke\b([^;]*?)\bon\b\s+([^;]*?)\bfrom\b([^;]*);/gi)) {
    if (/revoke-roles-ok/.test(m[0])) continue;
    const obj = m[2].replace(/\s+/g, ' ').trim().toLowerCase();
    const set = byObject.get(obj) || new Set();
    m[3].toLowerCase().split(/[,\s]+/).forEach(r => set.add(r.replace(/"/g, '')));
    byObject.set(obj, set);
  }
  const out = [];
  for (const [obj, set] of byObject) {
    const missing = ROLES.filter(r => !set.has(r));
    if (missing.length) out.push(`${file}: revoke on "${obj}" does not name ${missing.join(', ')}. Supabase grants every role on new objects, so a role you leave out keeps its access. ` +
      'Fix: revoke ... from public, anon, authenticated, service_role (or add the comment revoke-roles-ok inside that statement if keeping one on purpose).');
  }
  return out;
}

// 3 -------------------------------------------------------------------------
const HOW_TO_NOTE = 'Fix: put the note in its own file, docs/ops/repairs/YYYY-MM-DD-few-words.md (small letters, digits, hyphens), with "# Title" on the first line and no number. See docs/ops/repairs/README.md.';
// Rewording an old heading removes one and adds one, so only more headings than before is a new entry.
function checkClosedLogbook(addedLines, removedLines) {
  const heads = ls => ls.filter(l => /^## /.test(l));
  const added = heads(addedLines);
  if (added.length <= heads(removedLines).length) return [];
  return [`docs/ops/OPEN_REPAIRS.md: this file is closed to new entries, and this change adds "${added[added.length - 1].slice(0, 80)}". Every change wrote to its end, so changes made at the same time clashed. ${HOW_TO_NOTE}`];
}
function checkNoteFile(file, text) {
  if (!file.startsWith('docs/ops/repairs/') || file === 'docs/ops/repairs/README.md') return [];
  const out = [];
  if (!NOTE_NAME_RE.test(file.slice('docs/ops/repairs/'.length))) out.push(`${file}: the file name is not a date and a few words. ${HOW_TO_NOTE}`);
  if (!/^# \S/.test(text)) out.push(`${file}: the first line is not a title. ${HOW_TO_NOTE}`);
  return out;
}

// 4 -------------------------------------------------------------------------
function checkBuilt(files) {
  return files.filter(f => f === 'index.html' || /^js\/sv-.*\.js$/.test(f) || f === 'src/index/INDEX.md').map(f =>
    `${f}: this is build output, not source. Fix: undo the edit to ${f}, make the same change in the matching file under src/index/, then run npm run build:index.`);
}

function sh(args) { return cp.execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 }); }
function run(base) {
  const mb = sh(['merge-base', base, 'HEAD']).trim();
  const changed = sh(['diff', '--name-status', '--no-renames', mb, 'HEAD']).split('\n').filter(Boolean).map(l => l.split('\t'));
  const errs = [];
  const live = changed.filter(c => c[0] !== 'D').map(c => c[1]);
  errs.push(...checkBuilt(live));
  const lines = (f, sign) => sh(['diff', '-U0', '--no-renames', mb, 'HEAD', '--', f]).split('\n').filter(l => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).map(l => l.slice(1));
  const added = f => lines(f, '+');
  for (const [st, f] of changed) {
    if (st === 'D') continue;
    if (/^(test|qa|docs\/syncview-design\/tests)\/.*\.m?js$/.test(f)) errs.push(...checkFixtureDates(f, added(f), sh(['show', 'HEAD:' + f])));
    if (st === 'A') {
      const text = sh(['show', 'HEAD:' + f]);
      errs.push(...checkRevokes(f, text), ...checkNoteFile(f, text));
    }
    if (f === 'docs/ops/OPEN_REPAIRS.md') errs.push(...checkClosedLogbook(added(f), lines(f, '-')));
  }
  return errs;
}

if (require.main === module) {
  const arg = process.argv.find(a => a.startsWith('--diff='));
  if (!arg) { console.error('Use --diff=origin/main'); process.exit(2); }
  const errs = run(arg.slice(7));
  if (errs.length) { errs.forEach(e => console.error('::error::' + e)); console.error(errs.length + ' safety check problem(s)'); process.exit(1); }
  console.log('safety checks: nothing wrong with what this change adds');
}
module.exports = { checkFixtureDates, checkRevokes, checkClosedLogbook, checkNoteFile, checkBuilt };

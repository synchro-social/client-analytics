'use strict';
/*
 * A note saved back beside its own canonical twin must not hold the card.
 *
 * The stored note list can end up with two rows per note: the browser's own
 * copy (id c_...) and the server's twin (canonical: true, id pc_...). The
 * coverage test counted both against the one-per-note thread, failed, and the
 * card stayed on legacy_retained with every note button greyed out
 * ("Notes are still loading"). Rows already marked canonical are not legacy
 * messages and must not be counted.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SHIPPED = fs.readFileSync(path.join(__dirname, '..', 'src', 'index', '120-calendar-flags-write-repair.js.part'), 'utf8');
let failures = 0;
const ok = (c, m) => { if (c) console.log('  ok  ' + m); else { failures++; console.error('FAIL  ' + m); } };

function extract(name) {
  const start = SHIPPED.indexOf('function ' + name + '(');
  if (start < 0) throw new Error('missing ' + name);
  const end = SHIPPED.indexOf('\n    }\n', start);
  return SHIPPED.slice(start, end + 7);
}
const ctx = vm.createContext({});
vm.runInContext(['_prodCommentProvenanceKey', '_prodCommentInstant', '_prodDeletedInstants'].map(extract).join('\n') + '\n' + extract('_prodCanonicalCoversLegacy') + '\n' + extract('_prodDropCanonicalTwins') + '\n' + extract('_prodLegacyRawFieldCount'), ctx);
const covers = ctx._prodCanonicalCoversLegacy;

const base = { body: 'Tweaks are on Frame.', author: 'Alex', created_at: '2026-11-25T17:16:14.258+00:00' };
const mine = Object.assign({ id: 'c_1' }, base);
const twin = Object.assign({ id: 'pc_1', canonical: true }, base);

ok(covers([twin], [mine, twin]) === true, 'own copy plus its canonical twin is covered by one canonical row');
ok(covers([twin], [twin]) === true, 'a canonical-only list is covered');
ok(covers([twin], [mine]) === true, 'a plain legacy note with a canonical twin is covered');
ok(covers([], [mine]) === false, 'a legacy note with no canonical twin is still held');
ok(covers([twin], [mine, Object.assign({}, mine, { id: 'c_2', body: 'Other' })]) === false, 'a different legacy note is still held');
ok(covers([twin], [mine, Object.assign({}, mine, { id: 'c_3' })]) === false, 'two identical plain legacy notes still need two canonical copies');

// The source of the duplicate: a stored list holding a note and its twin is one note everywhere.
const drop = ctx._prodDropCanonicalTwins;
const ids = rows => rows.map(r => r.id).join(',');
ok(ids(drop([mine, twin])) === 'pc_1', 'a note and its canonical twin collapse to the canonical row');
ok(ids(drop([twin, mine])) === 'pc_1', 'order does not matter');
ok(ids(drop([mine])) === 'c_1', 'a plain note with no twin is kept');
const other = Object.assign({}, mine, { id: 'c_2', body: 'Other' });
ok(ids(drop([mine, twin, other])) === 'pc_1,c_2', 'a different plain note is kept');
const mine2 = Object.assign({}, mine, { id: 'c_3' });
ok(ids(drop([mine, mine2, twin])) === 'c_3,pc_1' || ids(drop([mine, mine2, twin])) === 'c_3,pc_1'.split(',').join(','), 'one canonical row absorbs only one identical plain row');
const list = [mine, twin];
ok(drop([twin]) !== undefined && drop(list) !== list, 'a changed list is a new array');
// The unread-column check counts the stored rows: a note plus its twin is one row, not two.
const raw = JSON.stringify([mine, twin]);
ok(ctx._prodLegacyRawFieldCount(raw) === 1, 'a stored note and its twin count as one stored row (the card is not held as unread)');
ok(ctx._prodLegacyRawFieldCount(JSON.stringify([mine, other])) === 2, 'two different stored notes count as two');
// The same note written two ways (first name only, "Z" against "+00:00") is the same note.
const plain = { id: 'c_9', body: 'Tweaks are on Frame.', author: 'Alex', created_at: '2026-11-10T14:55:23.878Z' };
const server = { id: 'pc_9', canonical: true, body: 'Tweaks are on Frame.', author: 'Alex Rivera', created_at: '2026-11-10T14:55:23.878+00:00' };
ok(covers([server], [plain]) === true, 'first name against full name, Z against +00:00: the same note is covered');
ok(ids(drop([plain, server])) === 'pc_9', 'and the pair collapses to the server row');
ok(covers([server], [Object.assign({}, plain, { body: 'Tweaks are on Frame' })]) === false, 'a different body is still a different note');
ok(covers([server], [Object.assign({}, plain, { created_at: '2026-11-10T14:55:24.878Z' })]) === false, 'a different time is still a different note');
ok(covers([server], [Object.assign({}, plain, { author: 'Synchro Social' })]) === true, 'the shared staff name against the real name: the same note');
// Deleted on the server: its words are gone, its instant is not. The page's copy goes with it, no other note does.
const tomb = Object.assign({}, twin, { body: 'Comment deleted.', deleted: true });
ok(ids(drop([mine, tomb])) === 'pc_1' && covers([tomb], [mine]) === true, 'a note deleted on the server takes the page\'s copy with it and does not hold the card');
const later = Object.assign({}, mine, { id: 'c_5', created_at: '2026-11-25T17:16:14.259+00:00' });
ok(ids(drop([later, tomb])) === 'c_5,pc_1' && covers([tomb], [later]) === false, 'a note written at another moment stays');
ok(ids(drop([Object.assign({}, mine, { created_at: '' }), Object.assign({}, tomb, { created_at: '' })])) === 'c_1,pc_1', 'and so does a note with no time on it');
// A reply that names the copy that goes hangs under the one that stays.
const reply = { id: 'c_7', parent_id: 'c_1', body: 'Yes', created_at: '2026-11-25T18:00:00.000Z' };
// The words were changed on the server: the page's own copy still holds the old ones (26 Dec 2026, shown as two notes).
const changed = Object.assign({}, twin, { body: 'Tweaks are on Frame, see 0:12.', edited: true });
ok(ids(drop([mine, changed])) === 'pc_1' && ids(drop([changed, mine])) === 'pc_1', 'an edited note is one note, with its new words');
ok(covers([changed], [mine]) === true, 'and its old copy does not hold the card');
ok(ids(drop([mine, Object.assign({}, changed, { edited: false })])) === 'c_1,pc_1' && covers([Object.assign({}, changed, { edited: false })], [mine]) === false, 'other words at the same instant, not marked as edited, are still two notes');
const after = Object.assign({}, other, { created_at: '2026-11-25T17:20:00.000+00:00' });
ok(ids(drop([mine, changed, after])) === 'pc_1,c_2' && covers([changed], [mine, after]) === false, 'a note written at another time is kept');
ok(ids(drop([mine, other, changed])) === 'c_2,pc_1' && covers([changed], [mine, other]) === false, 'one edited note takes one old copy, never two');
for (const t of [twin, tomb, changed]) ok(drop([mine, reply, t]).find(r => r.id === 'c_7').parent_id === 'pc_1' && reply.parent_id === 'c_1', 'a reply follows its note to the copy that stays' + (t.deleted ? ', a deleted one too' : ''));
if (failures) process.exit(1);
console.log('canonical-coverage-stale-twin: all passed');

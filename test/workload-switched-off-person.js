'use strict';
/*
 * Work left with someone who is switched off stands with the work that needs a person (Sidney, 1 Jan 2027). Reads the
 * real bucketing lines out of the app, with made-up rows.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const INDEX = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');

const from = INDEX.indexOf('for (const s of subs) {\n            const inProg');
const to = INDEX.indexOf('/* The predicate tests the roster of THIS ROW', from);
assert(from > 0 && to > from, 'the bucketing loop is there');
const run = new Function('subs', 'wlState', 'unassigned', 'excluded', 'wlIsInProgress', 'wlIsTweaksNeeded', 'wlPlanDate', 'wlDisplayDate', 'kept',
    INDEX.slice(from, to) + 'kept.push(s.id); }');
const row = (id, assigneeId, source, due) => ({ id, assigneeId, workloadSource: source, dueDate: due });
const go = activeMemberIds => {
    const unassigned = [], excluded = { noAssigneeNoDate: [] }, kept = [];
    run([row('here', 'a', 'native', '2027-01-05'), row('gone', 'z', 'native', '2027-01-05'), row('gone-undated', 'z', 'native', ''), row('old', 'z', 'legacy', '2027-01-05')],
        { activeMemberIds }, unassigned, excluded, () => false, () => false, () => '', s => s.dueDate, kept);
    return { unassigned: unassigned.map(s => s.id), counted: excluded.noAssigneeNoDate.map(s => s.id), kept };
};
assert.deepStrictEqual(go(new Set(['a'])), { unassigned: ['gone'], counted: ['gone-undated'], kept: ['here', 'old'] });
console.log('  ok  a switched off person\'s work needs a person; others stay');
assert.deepStrictEqual(go(null), { unassigned: [], counted: [], kept: ['here', 'gone', 'gone-undated', 'old'] });
console.log('  ok  nothing moves until the team list is read');
// Someone added after the page read the team list: the server says they can take this work, so they are not switched off.
const added = [];
run([{ ...row('new-hire', 'n', 'native', '2027-01-05'), nativeAssigneeEligible: true }], { activeMemberIds: new Set(['a']) }, added, { noAssigneeNoDate: [] },
    () => false, () => false, () => '', s => s.dueDate, []);
assert.deepStrictEqual(added.map(s => s.id), []);
console.log('  ok  a person added since the list was read keeps their work');

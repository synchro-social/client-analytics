'use strict';
/*
 * Alfred Review cannot be skipped by an SMM, and cards waiting at Alfred Review are not editor work on Workload.
 */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { extractFunction } = require('./helpers/extract-function');

const dir = path.resolve(__dirname, '..', 'src', 'index');
const INDEX = fs.readdirSync(dir).filter(f => f.endsWith('.part')).sort().map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');

// Workload: Alfred Review is parked, like the other review stages.
assert.ok(/'alfred review'/.test(INDEX.slice(INDEX.indexOf('const WL_PARKED_STATUSES'), INDEX.indexOf('const WL_PARKED_STATUSES') + 600)), 'Alfred Review is in the Workload parked list');

// Calendar gate.
const src = extractFunction(INDEX, '_calSmmSkipsAlfred');
function make(role, alfredOn, trial) {
  // eslint-disable-next-line no-new-func
  return new Function('_calNormStatus', 'svAlfredReviewOn', 'svTrialCardOn', '_syncviewStaffIdentityForHeaders', '_calAlfredSkipAllowed',
    src + '\nreturn _calSmmSkipsAlfred;')(s => s, () => alfredOn, () => trial, () => ({ role }), p => !!(p && p.allowed));
}
assert.equal(make('smm', true, false)({}, 'Kasper Approval'), true, 'SMM cannot send to Kasper');
assert.equal(make('smm', true, false)({}, 'Alfred Review'), false, 'SMM can send to Alfred');
assert.equal(make('smm', true, false)({}, 'Client Approval'), false, 'other statuses unchanged');
assert.equal(make('admin', true, false)({}, 'Kasper Approval'), false, 'admin (Kasper, Alfred board) can');
assert.equal(make('smm', false, false)({}, 'Kasper Approval'), false, 'switch off: as before');
assert.equal(make('smm', true, true)({}, 'Kasper Approval'), false, 'trial card keeps its own routing');
assert.equal(make('smm', true, false)({ allowed: true }, 'Kasper Approval'), false, 'Send to Kasper anyway lets that card through');

// Every Alfred refusal offers the way past it instead of a dead end.
assert.ok(/'Send to Kasper anyway'/.test(extractFunction(INDEX, '_calOfferKasperAnyway')), 'box has the Send to Kasper anyway button');
for (const fn of ['_calStatusPick', '_calSetAllStatus', '_calReviewApprove', '_calReviewApplyApprove']) {
  assert.ok(/_calNotifyReviewBlock|_calOfferKasperAnyway/.test(extractFunction(INDEX, fn)), fn + ' offers Send to Kasper anyway');
}
assert.ok(!/showNotify\('Nothing to review yet', _blocked/.test(INDEX.slice(INDEX.indexOf('onChoose: async function onChoose'), INDEX.indexOf('onChoose: async function onChoose') + 3000)), 'resolve chooser offers it too');
console.log('alfred no-skip checks passed');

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
  return new Function('_calNormStatus', 'svAlfredReviewOn', 'svTrialCardOn', '_syncviewStaffIdentityForHeaders',
    src + '\nreturn _calSmmSkipsAlfred;')(s => s, () => alfredOn, () => trial, () => ({ role }));
}
assert.equal(make('smm', true, false)({}, 'Kasper Approval'), true, 'SMM cannot send to Kasper');
assert.equal(make('smm', true, false)({}, 'Alfred Review'), false, 'SMM can send to Alfred');
assert.equal(make('smm', true, false)({}, 'Client Approval'), false, 'other statuses unchanged');
assert.equal(make('admin', true, false)({}, 'Kasper Approval'), false, 'admin (Kasper, Alfred board) can');
assert.equal(make('smm', false, false)({}, 'Kasper Approval'), false, 'switch off: as before');
assert.equal(make('smm', true, true)({}, 'Kasper Approval'), false, 'trial card keeps its own routing');
console.log('alfred no-skip checks passed');

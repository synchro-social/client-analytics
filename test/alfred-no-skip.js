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

// Trial versions: the same question, once the function says Alfred's step is on for the card.
const trialSrc = extractFunction(INDEX, '_trlSmmSkipsAlfred');
const trialAsks = (role, shape, status, post = {}) => new Function('_syncviewStaffIdentityForHeaders', '_calAlfredSkipAllowed',
  trialSrc + '\nreturn _trlSmmSkipsAlfred;')(() => ({ role }), p => !!(p && p.allowed))(post, shape, status);
const trialOn = { rules: 'v2', alfred: true };
assert.equal(trialAsks('smm', trialOn, 'Kasper Approval'), true, 'an SMM is asked before a version goes past Alfred');
assert.equal(trialAsks('admin', trialOn, 'Kasper Approval'), false, 'an admin is not asked');
assert.equal(trialAsks('smm', { rules: 'v2' }, 'Kasper Approval'), false, 'his step is off: as before');
assert.equal(trialAsks('smm', trialOn, 'Alfred Review'), false, 'sending a version to Alfred asks nothing');
assert.equal(trialAsks('smm', trialOn, 'Kasper Approval', { allowed: true }), false, 'Send to Kasper anyway lets the version through');
for (const fn of ['svTrialPartPick', 'svTrialSetAllPick']) {
  // Run for real: the first press saves nothing and asks; the button in the box repeats the same press, which then saves.
  const seen = { asked: 0, ran: [] };
  const post = { id: 'p' };
  const shape = { rules: 'v2', alfred: true, versions: [{ letter: 'B', frame_url: 'x', status: 'waiting' }] };
  const press = new Function('$', 'with ($) { ' + trialSrc + '\n' + (fn === 'svTrialSetAllPick' ? 'async ' : '') + extractFunction(INDEX, fn) + '\nreturn ' + fn + '; }')({
    _calCloseStatusMenu() {}, _trlPost: () => post, _trlShape: () => shape, _trlFind: (s, l) => s.versions.find(v => v.letter === l),
    _trlStatusWords: () => ['Kasper Approval'], TRL_STATUS_WORDS: ['Kasper Approval'], TRL_STATUS_REVIEW: [], TRL_PART_NAME: { video: 'video' }, _trlPartWord: () => 'For SMM Approval',
    _trlMenuWord: () => 'For SMM Approval', _trlSetWord: () => 'For SMM Approval',
    _trlScheduledV2: () => false, _calSaveLine() {}, _trlStatusRuns: {}, _calSaveInFlight: {}, _trlW: () => 'Version ', showToast() {}, _calRenderBody() {},
    _syncviewStaffIdentityForHeaders: () => ({ role: 'smm' }), _calAlfredSkipAllowed: p => !!p.allowed,
    _calOfferKasperAnyway: (p, retry) => { seen.asked++; seen.retry = () => { p.allowed = true; retry(); }; },
    // A part's status is written down before it is sent (OPEN_REPAIRS 923); here the press goes straight on.
    _trlStatusPress: (id, apply, key, body) => { seen.ran.push(body); return Promise.resolve({ ok: true }); },
    _trlOptimistic: (id, change, run) => Promise.resolve(run()), _trlRun: (id, key, body) => { seen.ran.push(body); return { ok: true }; },
  });
  if (fn === 'svTrialPartPick') press('p', 'B', 'video', 'Kasper Approval'); else press('p', 'Kasper Approval');
  assert.equal(seen.asked, 1, fn + ' asks first');
  assert.equal(seen.ran.length, 0, fn + ' saves nothing before the answer');
  seen.retry();
  assert.equal(seen.asked, 1, fn + ' asks once');
  assert.equal(seen.ran.length, 1, fn + ' saves after Send to Kasper anyway');
  assert.equal(seen.ran[0].status, 'Kasper Approval');
}

// Every Alfred refusal offers the way past it instead of a dead end.
assert.ok(/'Send to Kasper anyway'/.test(extractFunction(INDEX, '_calOfferKasperAnyway')), 'box has the Send to Kasper anyway button');
for (const fn of ['_calStatusPick', '_calSetAllStatus', '_calReviewApprove', '_calReviewApplyApprove']) {
  assert.ok(/_calNotifyReviewBlock|_calOfferKasperAnyway/.test(extractFunction(INDEX, fn)), fn + ' offers Send to Kasper anyway');
}
assert.ok(!/showNotify\('Nothing to review yet', _blocked/.test(INDEX.slice(INDEX.indexOf('onChoose: async function onChoose'), INDEX.indexOf('onChoose: async function onChoose') + 3000)), 'resolve chooser offers it too');
console.log('alfred no-skip checks passed');

'use strict';
/*
 * No pull-request runner seats (2026-12-15, OPEN_REPAIRS 798).
 *
 * From 17 Oct to 15 Dec 2026 every slow job of calendar-unit-tests.yml waited, on a
 * pull request, for one of fourteen named seats shared by all open pull requests, so
 * pull requests could not starve the production robots on the same account. The
 * robots moved to Supabase timers, and the seats became most of the wait: jobs that
 * ran 4 to 25 minutes waited up to 43 minutes for a seat. The owner approved removing
 * them, and the ready-to-merge label with them, on 2026-12-15.
 *
 * What must hold, from the workflow text:
 *   1. no job waits for a seat, here or in any other workflow;
 *   2. a newer push to a pull request still cancels the run it replaces, and a
 *      started run on main is never cancelled;
 *   3. a pull request runs its browser jobs without a label, each still gated on
 *      what the change can break; a push to main runs only the unit and module jobs;
 *   4. the Gauntlet Three keeps its reduced pull-request form.
 * Offline: reads files only.
 */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { jobBlock } = require('../scripts/ci-changes');

const ROOT = path.join(__dirname, '..');
const WF_DIR = path.join(ROOT, '.github/workflows');
const WF = fs.readFileSync(path.join(WF_DIR, 'calendar-unit-tests.yml'), 'utf8');
let checks = 0;
function ok(cond, msg) { assert(cond, msg); checks++; }

const jobIds = [...WF.slice(WF.indexOf('\njobs:\n')).matchAll(/\n {2}([A-Za-z0-9_-]+):\n/g)].map(m => m[1]);
ok(jobIds.length >= 10, 'found the jobs of calendar-unit-tests.yml');

for (const id of jobIds) ok(!/\n {4}concurrency:/.test(jobBlock(WF, id)), `${id} starts at once: no job-level queue`);
for (const file of fs.readdirSync(WF_DIR).filter(f => /\.ya?ml$/.test(f))) {
  ok(!/group: .*pr-runner-seat-/.test(fs.readFileSync(path.join(WF_DIR, file), 'utf8')), `${file} does not use a pull-request runner seat`);
}

// A newer push to a pull request cancels the run it replaces; main is never cancelled.
ok(/\nconcurrency:\n {2}group: calendar-unit-tests-\$\{\{ github\.event_name == 'pull_request' && format\('pr-\{0\}', github\.event\.pull_request\.number\) \|\| github\.event_name == 'push' && 'main' \|\| github\.sha \}\}\n {2}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}\n/.test(WF),
  'a newer push to a pull request still cancels the run it replaces; a started main run is never cancelled');
// Pushes to main share one group, so a newer merge replaces a main run that is still waiting instead of stacking
// one full run per merge (OPEN_REPAIRS 679); cancel-in-progress stays false for them, so a started run finishes.
ok(/github\.event_name == 'push' && 'main'/.test(WF) && !/cancel-in-progress: true/.test(WF.split('\njobs:')[0]),
  'pushes to main share one run group and never cancel a started run');

// No label (2026-12-15): a pull request runs its browser jobs on every push, each still
// gated on what the change can break; a manual run runs everything; a push to main
// runs only the unit and module jobs.
{
  const ch = jobBlock(WF, 'changes');
  ok(/full: \$\{\{ github\.event_name == 'workflow_dispatch' \|\| github\.event_name == 'schedule' \|\| github\.event_name == 'pull_request' \}\}/.test(ch), 'browser jobs run on every pull request, on a manual run and on the night run, not on a push to main');
  ok(!/\n {2}schedule:/.test(WF.split('\njobs:')[0]) && /\n {2}workflow_dispatch:/.test(WF.split('\njobs:')[0]), 'no GitHub timer: the night run is a manual run started by a Supabase timer');
  ok(/deep: \$\{\{ steps\.files\.outputs\.deep \}\}/.test(ch), 'the changes job says whether this run is a deep one');
  for (const j of ['staff-phone-rules', 'entry-links-boot', 'browser-guards', 'repair-checkpoint', 'split-preview', 'review-gauntlet-pr']) {
    ok((jobBlock(WF, j).match(/^ {4}env:$/gm) || []).length === 1, j + ' has one env block (GitHub refuses a workflow with two)');
    ok(/\n {4}env:\n(?: {6}.*\n)*? {6}CI_DEEP: \$\{\{ needs\.changes\.outputs\.deep \}\}\n/.test(jobBlock(WF, j)), j + ' hands the deep answer to its lanes');
  }
  ok((WF.match(/^ {10}\[night\] /gm) || []).length >= 40, 'the slow walks are marked for the night run, not deleted');
  ok(!/'ready-to-merge'/.test(WF) && /types: \[opened, synchronize, reopened, ready_for_review\]/.test(WF), 'no label is needed and adding one starts nothing; marking a draft ready does start the checks');
  // Fewer runs (OPEN_REPAIRS 837): a draft and a push whose tree its green pull request already tested run nothing.
  const gate = jobBlock(WF, 'gate');
  ok(/skip: \$\{\{ steps\.same\.outputs\.skip \}\}/.test(gate) && /DRAFT: \$\{\{ github\.event\.pull_request\.draft \}\}/.test(gate), 'the gate job decides the skip from the draft flag and the merged tree');
  ok(/\^\{tree\}/.test(gate) && /calendar-ci-result/.test(gate), 'the push skip needs the same tree AND a green calendar-ci-result on the merged head');
  for (const j of ['changes', 'unit', 'identity-exposure', 'module-check', 'f27-team-rollback-proof'])
    ok(/\n {4}needs: gate\n/.test(jobBlock(WF, j)) && /needs\.gate\.outputs\.skip != 'true'/.test(jobBlock(WF, j)), j + ' waits for the gate and skips with it');
  ok(/needs: \[gate, changes,/.test(WF), 'calendar-ci-result reads the gate too');
  for (const j of ['staff-phone-rules', 'entry-links-boot', 'browser-guards', 'review-stage-phones', 'repair-checkpoint', 'split-preview', 'review-gauntlet-pr'])
    ok(/\n {4}if: needs\.changes\.outputs\.full == 'true' && /.test(jobBlock(WF, j)), j + ' is gated on the full run and on what changed');
}

// The Gauntlet Three (session Pitstop, 2026-10-19): one reduced job on a pull request,
// the wider pass only off pull requests. Its nine legs once ran one after another on one
// shared seat for every page pull request (about 2 h 20 min of seat time each). Since
// 2026-12-16 the wider pass is two legs, chromium and webkit at 1440 (OPEN_REPAIRS 807).
{
  const pr = jobBlock(WF, 'review-gauntlet-pr');
  const full = jobBlock(WF, 'review-gauntlet-three');
  ok(/\n {4}if: needs\.changes\.outputs\.full == 'true' && github\.event_name == 'pull_request' && needs\.changes\.outputs\.review == 'true'\n/.test(pr), 'the reduced Gauntlet runs on a pull request only when the review page can change');
  ok(!/\n {4}strategy:/.test(pr) && /G3_ENGINES: chromium\n/.test(pr) && /G3_WIDTHS: '1440'\n/.test(pr), 'the reduced Gauntlet is one job: chromium at 1440');
  ok(/G3_ROLES=client node test\/review-stage-gauntlet3-browser\.js/.test(pr) && /G3_ROLES=kasper node test\/review-stage-gauntlet3-browser\.js/.test(pr) && /G3_TITLE=1 G3_MODE=matrix node test\/review-stage-gauntlet3-browser\.js/.test(pr),
    'the reduced Gauntlet still runs both roles and the YouTube title matrix');
  ok(/\n {4}if: github\.event_name == 'workflow_dispatch' \|\| github\.event_name == 'schedule'\n/.test(full), 'the full Gauntlet runs when started by hand and on the night run');
  ok(/engine: \[chromium, webkit\]/.test(full) && /width: \[1440\]/.test(full), 'the wider Gauntlet runs two legs: chromium and webkit at 1440');
  ok(/review-gauntlet-three\]/.test(jobBlock(WF, 'calendar-ci-result')), 'the full Gauntlet feeds the one summing check');
}

console.log(`ci-runner-seats: ${checks} checks passed (no seats)`);

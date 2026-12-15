'use strict';
/*
 * The outbound drain's schedule must be able to actually execute, and owner
 * dispatch must still be gated.
 *
 * WHAT THIS FIXES (2026-08-07).
 *
 * The drain is the retry lane for Linear pushes that failed. It is scheduled
 * every 10 minutes and its job carried `environment: production`. The lane ran
 * normally until 2026-08-06T15:15Z; then approval requirements landed on that
 * environment, one run (31120080907) stuck at "waiting", and with
 * cancel-in-progress:false every later run queued behind it and was displaced
 * by its successor — zero executions from that moment until the stuck run was
 * cancelled on 2026-08-08. `failed_write_count=1` alerted hourly through
 * 2026-08-07 with nothing able to clear it. (An earlier version of this
 * header claimed the schedule had NEVER executed; the run history refutes
 * that, and the correction is kept here on purpose.)
 *
 * The gate was not protecting the write. A drained row is a write SyncView
 * already decided to send and already attempted; the drainer retries it. The
 * gate blocked recovery, not risk.
 *
 * The split shipped here is not invented for the occasion — it is the one
 * `dispatchEligibility` has always encoded: `schedule` is a first-class route
 * needing no attestation, `workflow_dispatch` requires the owner actor and a
 * matching secret. The evidence lane was written expecting the schedule to run.
 *
 * This suite pins BOTH halves, because dropping the gate everywhere would be a
 * real weakening and is the obvious way to "simplify" this later.
 */
const fs = require('node:fs');
const path = require('node:path');
const { extractFunction } = require('./helpers/extract-function.js');

let failures = 0;
function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures++; console.error('FAIL  ' + message); }
}

const ROOT = path.join(__dirname, '..');
const evidence = fs.readFileSync(path.join(ROOT, 'scripts', 'graphics-f2-evidence.js'), 'utf8');

// --- 1. The drain workflow is deleted (2026-12-14), and nothing may bring it back by accident ----------
// linear-outbound-drain.yml ran the Linear mirror drainer every 10 minutes. Linear is gone and GitHub
// allows Actions only to build, test or deploy this repository's code, so the workflow was deleted. The
// sections that pinned its gate, schedule and write path described that file; what is left to pin is that
// it stays gone and that the evidence script's eligibility rules (the part that is still code) are intact.
ok(!fs.existsSync(path.join(ROOT, '.github', 'workflows', 'linear-outbound-drain.yml')),
  'the Linear outbound drain workflow stays deleted: nothing schedules a drainer for a mirror that is gone');

// --- 2. The evidence script's eligibility rules keep every one of their checks -----------------------
/* Scoped to the function, not to 1,400 characters: dispatchEligibility() is
   1,370 long, so the window reached 30 characters into dispatchRouteFromJobPages
   and any assertion below could have been satisfied by its neighbour. Caught by
   review on PR #1244; the same repair as write-ui-writer-durability.js. */
const eligibility = extractFunction(evidence, 'dispatchEligibility');
ok(/if \(event === 'schedule'\)/.test(eligibility) && /SCHEDULE_ROUTE/.test(eligibility),
  'a scheduled run is a first-class eligibility route needing no attestation (this predates the change)');
ok(/if \(event !== 'workflow_dispatch'\) throw new GateError\('drainer_dispatch_ineligible'\)/.test(eligibility),
  'any other event is still ineligible for the attested route');
ok(/actor !== OWNER_LOGIN \|\| triggeringActor !== OWNER_LOGIN/.test(eligibility)
  && /drainer_owner_attestation_missing/.test(eligibility)
  && /drainer_owner_attestation_rejected/.test(eligibility),
'owner dispatch still requires the owner actor AND a matching attestation — unchanged');

if (failures) {
  console.error(`\n${failures} outbound drain schedule check(s) failed`);
  process.exit(1);
}
console.log('\nOutbound drain schedule execution checks passed');

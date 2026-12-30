'use strict';
/*
 * A REFUSAL THE SERVER CAN NAME, AND A FALLBACK WRITTEN BEFORE IT IS NEEDED.
 *
 * 2026-08-26, from the edge logs: a videographer on the client link was refused
 * eleven times between 19:53 and 20:39, every one a 413 `public_intake_too_large`
 * from `production-write`. His request was 7,743 bytes — nothing was too large
 * except the COUNT. Video+thumbnail mode sends two deliverables per video, so a
 * shoot past twelve videos crossed the then-25-item public cap and the gateway
 * refused the whole submission before writing anything. The cap has since been
 * raised to a real shoot size on the owner's instruction; the arithmetic below
 * is derived from the constant so it stays true at any cap.
 *
 * Two things went wrong, and each has its own half of this file:
 *
 *   1. The form said "Submission was not completed. Your exact request is
 *      saved; retry to resume safely." That names no cause and, worse, its
 *      advice is WRONG here — retrying an oversized submission can only be
 *      refused again, which is exactly what happened eleven times. The count is
 *      known in the browser before anything is sent, so it is said there.
 *
 *   2. The `Linear Submissions` sheet — the fallback the owner reaches for when
 *      a submission does not land — was only appended AFTER the gateway
 *      accepted. The one case that needs a fallback wrote nothing, so the only
 *      copy of the work was in the videographer's own browser.
 *      (The Sheet log was retired 2026-12-30; section 5 says what replaced it.)
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const gateway = fs.readFileSync(
  path.join(ROOT, 'supabase', 'functions', 'production-write', 'index.ts'), 'utf8');

let failures = 0;
function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures++; console.error('FAIL  ' + message); }
}

// ---- 1. the two numbers are the same number -------------------------------
/* The browser can only warn early by knowing the server's cap, and a mirrored
   constant that drifts is worse than none: it would refuse submissions the
   server would have taken, or promise ones it will not. */
const gatewayCap = (gateway.match(/const MAX_PUBLIC_INTAKE_ITEMS = (\d+);/) || [])[1];
const browserCap = (html.match(/const LINEAR_INTAKE_MAX_ITEMS = (\d+);/) || [])[1];
ok(!!gatewayCap && !!browserCap, 'both caps are findable (harness is not vacuous)');
ok(gatewayCap === browserCap,
  'the form and the gateway agree on the cap (gateway ' + gatewayCap + ', browser ' + browserCap + ')');
ok(/MAX_PUBLIC_INTAKE_ITEMS/.test(html),
  'and the browser copy names the gateway constant it mirrors, so the next reader finds both');

// ---- 2. the message, EXECUTED ---------------------------------------------
const capSrc = html.slice(
  html.indexOf('const LINEAR_INTAKE_MAX_ITEMS ='),
  html.indexOf('\n    }', html.indexOf('function _linearIntakeTooLargeMessage')) + 6);
const scope = new Function(capSrc + '\nreturn { _linearIntakeTooLargeMessage, _linearIntakeItemsPerVideo, LINEAR_INTAKE_MAX_ITEMS };')();

ok(scope._linearIntakeItemsPerVideo('both') === 2,
  'video + thumbnail counts TWO deliverables per video — the whole reason the video limit is half the item cap');
ok(scope._linearIntakeItemsPerVideo('video') === 1 && scope._linearIntakeItemsPerVideo('thumbnail') === 1,
  'and a single-team submission counts one');

/* Derived from the constant, never hardcoded. The first version of this file
   pinned "25" and "12 videos" as literals, and raising the cap to a real shoot
   size the same evening failed three assertions that were never about those
   numbers — they are about the message doing the arithmetic for the reader. */
const cap = scope.LINEAR_INTAKE_MAX_ITEMS;
const bothVideoLimit = Math.floor(cap / 2);
const overBoth = cap + 6;
const bothMessage = scope._linearIntakeTooLargeMessage('both', overBoth);
ok(new RegExp('\\b' + overBoth + '\\b').test(bothMessage),
  'the message says how many deliverables the submission actually is');
ok(new RegExp('\\b' + cap + '\\b').test(bothMessage), 'and what the limit is');
ok(new RegExp('\\b' + bothVideoLimit + ' videos\\b').test(bothMessage),
  'and converts the limit into the unit the person is working in — videos, not deliverables');
ok(/two per video/.test(bothMessage),
  'and explains WHY that number, so "but I only added ' + bothVideoLimit + '" has an answer');

const videoMessage = scope._linearIntakeTooLargeMessage('video', cap + 1);
ok(new RegExp('\\b' + cap + ' videos\\b').test(videoMessage),
  'video-only mode gets its own number rather than the both-mode one');
ok(!/two per video/.test(videoMessage),
  'and is not told about a thumbnail it did not ask for');
/* The number the owner asked for by name: sixteen videos with thumbnails is a
   normal week and must go through in ONE submission. */
ok(16 * 2 <= cap,
  'sixteen videos in video+thumbnail mode fits in one submission (' + (16 * 2) + ' of ' + cap + ')');

ok(/[Nn]othing was sent/.test(bothMessage),
  'every version promises nothing was sent — true, because the cap is checked before any write');
ok(!/retry|try again/i.test(bothMessage),
  'and none of them advises a retry, which for this refusal can only fail again');

// ---- 3. it is said BEFORE the request is sent ------------------------------
const submitStart = html.indexOf('const publicIntake = !identity;');
ok(submitStart > -1, 'the pre-flight is present');
const preflight = html.slice(submitStart, submitStart + 500);
ok(/if \(publicIntake && intakeItemCount > LINEAR_INTAKE_MAX_ITEMS\)/.test(preflight),
  'oversized submissions are stopped in the form, not by a round trip');
ok(/_linearIntakeTooLargeMessage\(mode, intakeItemCount\)/.test(preflight),
  'and stopped with the same words the server refusal would produce');
ok(submitStart < html.indexOf('operation: \'intake_create\', surface: \'submission\''),
  'the check runs before the request is even built');
/* Keyed on the same condition the server uses. A signed-in staff submission
   takes the authenticated path, where the cap is MAX_INTAKE_ITEMS (100), so
   applying the public cap to staff would refuse work the server would accept. */
ok(/const publicIntake = !identity;/.test(preflight),
  'the cap applies only to the credential-less link, exactly as the gateway applies it');

// ---- 4. and named if the server is the one that catches it -----------------
ok(/String\(error && error\.code \|\| ''\) === 'public_intake_too_large'/.test(html),
  'a server refusal is recognised by code rather than falling into the generic message');

// ---- 5. the copies that survive a refusal ----------------------------------
/* Until 2026-12-30 the page also appended every request to the old main Sheet, through n8n.
   What keeps the work now: this browser saves the exact request before anything is sent, and
   the gateway stores the body as received before it builds anything (test/intake-raw-copy.js). */
const submitSrc = html.slice(html.indexOf('async function _submitLinearFormRoutedOnce('));
const savedAt = submitSrc.indexOf('pending = await _linearIntakeWithLock(() => _linearIntakePending(');
const sentAt = submitSrc.indexOf('_runNativeIntakeJob(pending)');
ok(savedAt > -1 && sentAt > savedAt, 'the browser saves the exact request BEFORE it is sent, so a refusal leaves the work there');
const runStart = html.indexOf('async function _runNativeIntakeJob(');
const runSrc = html.slice(runStart, html.indexOf('\n    }', runStart));
ok(runStart > -1 && runSrc.includes('PROD_WRITE_EF_URL'),
  'the intake runner is findable and contains the gateway call (harness is not vacuous)');
const refusedAt = runSrc.indexOf('if (!response.ok');
ok(refusedAt > -1 && !/_linearIntakeRemoveIfCurrent/.test(runSrc.slice(0, refusedAt)),
  'and the saved request is not dropped on the way to a refusal');
const createStart = gateway.indexOf('async function handleIntakeCreate(');
ok(gateway.indexOf('await recordIntakeRaw(', createStart) > createStart,
  'the gateway keeps its own raw copy of an accepted caller\'s request');
ok(!/log-linear-submission|LOG_SUBMISSION_WEBHOOK/.test(html), 'nothing is sent to the old Sheet log');

if (failures) {
  console.error(`\n${failures} intake submission-cap check(s) failed`);
  process.exit(1);
}
console.log('\nintake submission cap and saved-copy checks passed');

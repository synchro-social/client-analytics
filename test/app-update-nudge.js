'use strict';
/*
 * App auto-update nudge — wiring regression harness.
 *
 * Run:  node test/app-update-nudge.js   (exit 0 = all good)
 *
 * What it guards: SyncView is a single index.html on GitHub Pages with no build
 * step, so a browser tab left open keeps running whatever version it loaded — a
 * new deploy isn't picked up until a reload. SMMs/clients keep the tab open for
 * days, so they silently run stale code (e.g. a thumbnail rendering change that
 * shipped after they last loaded looks "broken" only for them). The nudge polls
 * the deployed file's version token (the GitHub Pages ETag / Last-Modified) and,
 * when it changes, acts on it. Owner ruling 2026-08-24: *"a tab should reload
 * itself when a new version is shipped, if it's in the background. But if
 * someone is in the tab, then they should just propose to reload it."*
 *
 * So the contract this pins has two halves, and the safety conditions on the
 * first half are the point of the harness: a VISIBLE tab is only ever offered
 * the banner, and a HIDDEN tab reloads itself only when nothing typed is
 * uncommitted, nothing is open on top of the page, and a per-tab loop guard
 * allows it. It must still never poll or nudge on file:// opens or a loopback
 * host (unit/e2e harnesses, offline opens).
 *
 * This pins the shipped wiring with static assertions on the real index.html —
 * the behavioral side (banner appears on a new version, Reload reloads, dismiss
 * re-arms) is covered by the headless test in scratchpad/qa. Mirrors the style
 * of test/calendar-folder-thumb.js check #10.
 */
const fs = require('fs');
const path = require('path');

const INDEX = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');

// Extract the nudge IIFE so assertions can't accidentally match unrelated code.
const at = INDEX.indexOf('function appUpdateNudge(');
if (at < 0) { console.log('FAIL  appUpdateNudge IIFE not found in index.html'); process.exit(1); }
let depth = 0, end = -1;
for (let j = INDEX.indexOf('{', at); j < INDEX.length; j++) {
  const c = INDEX[j];
  if (c === '{') depth++;
  else if (c === '}') { depth--; if (depth === 0) { end = j; break; } }
}
const NUDGE = INDEX.slice(at, end + 1);

let failures = 0;
function check(label, cond) {
  if (cond) console.log('  ok  ' + label);
  else { console.log('FAIL  ' + label); failures++; }
}

// ── Guards ────────────────────────────────────────────────────────────────
check('skips non-http(s) protocols (file:// — tests/offline never poll or nudge)',
  /location\.protocol !== 'http:' && location\.protocol !== 'https:'/.test(NUDGE) && /return;/.test(NUDGE.slice(0, 400)));
/*
 * Was: "skips Production preview so ?prod=1 keeps zero non-GET boot requests".
 * Replaced 2026-08-24, and the old rationale did not hold on inspection —
 * isWriteLikeRequest in prod-test-utils.js explicitly exempts HEAD, which is
 * the only request this nudge ever makes. What the ?prod=1 guard really bought
 * was determinism in the browser suites, and it bought it for the wrong set:
 * those suites serve over http://127.0.0.1, so it silenced every REAL user of
 * the Production tab while leaving the nudge running in the harnesses that
 * load the page WITHOUT that flag. At F1 the Production tab becomes the whole
 * video team's daily surface, and a week-old tab there is what produced 30
 * rows born "In Progress" (OPEN_REPAIRS item 35).
 * A loopback test covers strictly more harnesses and no real users.
 */
check('skips a loopback host, so every local harness stays silent',
  /location\.hostname/.test(NUDGE) && /localhost\|127/.test(NUDGE));
check('and no longer skips ?prod=1 — the Production tab is a real surface that goes stale',
  !/get\('prod'\) === '1'/.test(NUDGE));
/*
 * A backgrounded tab now DOES poll — that is what makes the self-reload
 * possible. The early `if (document.hidden) return;` that used to sit at the
 * top of check() must be gone, or the hidden half of the owner's ruling can
 * never fire.
 */
check('polls a backgrounded tab — the self-reload depends on it',
  !/function check\(\)\{?[\s\S]{0,200}?if \(document\.hidden\) return;/.test(NUDGE));

// ── Version probe ───────────────────────────────────────────────────────────
check('HEAD-fetches the app URL with cache: no-store (reads live deploy headers)',
  /fetch\('\/', \{ method: 'HEAD', cache: 'no-store' \}\)/.test(NUDGE));
// The app itself lives at '/': a clean path like /calendar/<client>/<card> is
// served by 404.html, whose headers would read as a new deploy every time.
check("targets the app root '/', so share params and clean paths never reach the check",
  /fetch\('\/',/.test(NUDGE) && !/fetch\(location\.href/.test(NUDGE) && !/fetch\(location\.pathname/.test(NUDGE));
check('version token prefers ETag and keeps Last-Modified separate',
  /tag = resp\.headers\.get\('etag'\), date = resp\.headers\.get\('last-modified'\)/.test(NUDGE)
  && /kind: tag \? 'etag' : 'date', t: tag \|\| date/.test(NUDGE));
check('first poll for each kind captures the running version separately from the dismissed value',
  /if \(!version\) \{\s*var initial = seen\.own \|\| t;\s*version = versions\[seen\.kind\] = \{ loaded: initial, baseline: initial \};\s*if \(!seen\.own\) return;/.test(NUDGE)
  && /firstBaseline = version\.loaded, baseline = version\.baseline/.test(NUDGE));
check('acts only when the deployed token differs from the baseline',
  // The floor (Codex review, 2026-08-27) added one exception: a DOCUMENT-stale
  // tab — restored from cache, its token matching by accident of timing — is
  // nudged anyway. `!stale` keeps the quiet path for genuinely current tabs.
  /if \(t === baseline && !stale\) return;/.test(NUDGE));
check('network errors are swallowed (offline → retry next tick, no crash)',
  /\.catch\(function\(\)\{\}\)/.test(NUDGE));

// ── Banner UX ───────────────────────────────────────────────────────────────
check('banner tells the user a new version is available and to reload',
  /A new version of SyncView is available — reload to get the latest\./.test(NUDGE));
check('banner has a one-click Reload button that reloads the page',
  /className = 'sv-up-reload'/.test(NUDGE) && /reload\.addEventListener\('click', function\(\)\{ location\.reload\(\); \}\)/.test(NUDGE));
// ── The self-reload, and every condition on it ──────────────────────────────
check('a VISIBLE tab is only ever offered the banner — it is never reloaded out from under someone',
  /document\.hidden && mayAutoReload\(\) && !wouldLoseWork\(\) && stampAutoReload\(\)/.test(NUDGE));
check('a hidden tab falls back to the (quiet) banner whenever the self-reload is refused',
  /if \(document\.getElementById\('svUpdateBar'\)\) return;/.test(NUDGE) && /\bshowBar\(t, version\);/.test(NUDGE));
check('uncommitted typing blocks the self-reload — a field moved off its default counts',
  /el\.value == null \? '' : el\.value\)\s*!==\s*String\(el\.defaultValue/.test(NUDGE));
check('...and so does a non-empty contenteditable',
  /el\.isContentEditable/.test(NUDGE) && /el\.textContent \|\| ''\)\.trim\(\)/.test(NUDGE));
check('...and so does anything open on top of the page',
  /\[role="dialog"\], \[aria-modal="true"\], dialog\[open\]/.test(NUDGE));
check('the dirty check ignores fields that are not actually rendered',
  /if \(!onRenderedSurface\(el\)\) continue;/.test(NUDGE));
/*
 * Visibility is judged from the PARENT for fields, because every branded
 * SyncView control that holds a value is invisible by construction: sv-select
 * uses a `type=hidden` input, sv-date a 1px opacity:0 one. Asking the control
 * about its own box answers "not visible" for all of them.
 */
check('field visibility is judged from the container, not the invisible control itself',
  /var node = el && el\.parentElement;/.test(NUDGE));
check('a tick is a choice — checkbox and radio compare checked against their default',
  /el\.checked !== el\.defaultChecked/.test(NUDGE));
/*
 * The marker is the only thing that can see an sv-select pick at all: a hidden
 * input uses HTML's "default" value mode, so assigning .value writes the
 * content attribute too and defaultValue moves with it. A Time Off request is
 * a select, two dates and a tick — value-vs-default calls the whole form clean.
 */
check('reader interaction is recorded on the element, via capture-phase input/change',
  /document\.addEventListener\('input', markEdited, true\)/.test(NUDGE)
  && /document\.addEventListener\('change', markEdited, true\)/.test(NUDGE));
check('...and a marked control on a rendered surface blocks the self-reload',
  /querySelectorAll\('\[data-sv-unsaved-edit\]'\)/.test(NUDGE));
check('...while Save/Submit buttons are never marked as unsaved work',
  /if \(type === 'button' \|\| type === 'submit' \|\| type === 'reset' \|\| type === 'image'\) return;/.test(NUDGE));
/*
 * The loop guard is the difference between "reloads once when a deploy lands"
 * and "reloads forever against a host whose token is unstable". It has to
 * survive the reload it causes, which is why the stamp is written BEFORE
 * location.reload() and lives in sessionStorage (per-tab, survives reload) —
 * and why no-storage fails to the banner instead of to a reload.
 */
check('one self-reload per tab per half hour, stamped before the reload fires',
  /AUTO_MIN_GAP_MS = 30 \* 60 \* 1000/.test(NUDGE)
  && /stampAutoReload\(\)\) \{\s*location\.reload\(\);/.test(NUDGE));
check('the guard is per-tab and survives the reload (sessionStorage, not localStorage)',
  /sessionStorage\.setItem\(AUTO_KEY/.test(NUDGE) && !/localStorage/.test(NUDGE));
check('storage blocked → no self-reload at all (fails to the banner, never to a loop)',
  /catch \(e\) \{ return false; \}/.test(NUDGE));
check('every reload is either behind a button or behind the guarded self-reload',
  // Exactly three: the guarded hidden-tab self-reload, the banner's Reload
  // button, and (since the 2026-08-27 version floor) the wall's Reload button.
  // A fourth is a new unconditional reload someone must justify here.
  (NUDGE.match(/location\.reload\(\)/g) || []).length === 3);
check('banner is a dismissible, fixed status bar (role=status)',
  /setAttribute\('role', 'status'\)/.test(NUDGE) && /className = 'sv-up-x'/.test(NUDGE));
/*
 * Was: "dismiss adopts the new token -> re-nudges only on a YET newer build".
 * Changed 2026-10-27 (OPEN_REPAIRS 552): a document-stale tab re-showed the bar
 * on the next poll or focus anyway, and every later publish re-armed it, so
 * the owner reloaded ten times in one afternoon. Dismiss now holds for every
 * later publish; the wall is the backstop. Behaviour: app-update-quiet-browser.js.
 */
check('dismiss means "not now" for every later publish, not just this build',
  /dismiss\.addEventListener\('click', function\(\)\{ version\.baseline = t; barDismissed = true; bar\.remove\(\); \}\)/.test(NUDGE));
check('a visible tab is asked only after BAR_AFTER_MS stale, and never while it holds unsaved work',
  /if \(!barDue\(Date\.now\(\), newerSince, barDismissed\) \|\| wouldLoseWork\(\)\) return;/.test(NUDGE));
check("the bar's Reload asks before it would lose a draft",
  /reload\.addEventListener\('click', reloadUnlessWork\)/.test(NUDGE) && /wouldLoseWork\(\) && !window\.confirm\(/.test(NUDGE));

// ── Cadence ─────────────────────────────────────────────────────────────────
check('re-checks on an interval and on tab focus / visibility',
  /setInterval\(check, POLL_MS\)/.test(NUDGE)
  && /addEventListener\('visibilitychange'/.test(NUDGE)
  && /addEventListener\('focus', check\)/.test(NUDGE));
check('captures the baseline shortly after load',
  /setTimeout\(check, \d+\)/.test(NUDGE));

console.log(failures === 0
  ? '\nAll app-update-nudge wiring checks passed.'
  : '\n' + failures + ' check(s) FAILED.');
process.exit(failures === 0 ? 0 : 1);

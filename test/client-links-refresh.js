'use strict';
/*
 * "Open profiles" (Instagram/TikTok/YouTube) must follow the ACTIVE client when
 * you switch tabs — not keep opening the previous client's accounts. Regression.
 *
 * Run:  node test/client-links-refresh.js   (exit 0 = all good)
 *
 * BUG. _calSyncClientLinks inserted the toolbar button once and then `if
 * (existing) return;` — so switching client tabs (which does NOT rebuild the
 * toolbar) left the PREVIOUS client's handles on the button. FIX. The button is
 * tagged data-client; _calSyncClientLinks rebuilds it when that differs from
 * calState.client, while still leaving it untouched for same-client background
 * refreshes (so an open menu isn't closed mid-click). Proven end-to-end with a
 * headless A/B (switch Chelsey→Danielle: old code keeps @chelsey, this build
 * updates to @dani).
 */
const fs = require('fs');
const path = require('path');
const INDEX = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
function grabFunc(name) {
  const at = INDEX.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('function not found: ' + name);
  let depth = 0;
  for (let j = INDEX.indexOf('{', at); j < INDEX.length; j++) {
    const c = INDEX[j];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return INDEX.slice(at, j + 1); }
  }
  throw new Error('unbalanced braces: ' + name);
}
let failures = 0;
function check(label, got, want) {
  const ok = got === want; if (!ok) failures++;
  console.log(`${ok ? '✓' : '✗ FAIL'}  ${label}  (got ${got}, want ${want})`);
}

const links = grabFunc('_calClientLinks');
// The list itself is built by _calSocialLinksFor(name), shared with the
// Templates client page; the Calendar passes it the current client.
check('handles are sourced from the CURRENT client (clientMap[calState.client])',
  /return _calSocialLinksFor\(calState\.client\)/.test(links)
    && /clientMap\[name\]/.test(grabFunc('_calSocialLinksFor')), true);

const html = grabFunc('_calClientLinksHtml');
check('the button is tagged with its client (data-client)',
  /id="calClientLinksWrap" data-client="\$\{_calEscAttr\(calState\.client/.test(html), true);

const sync = grabFunc('_calSyncClientLinks');
check('same client → keep the (maybe open) menu, only its rows are redrawn when they changed (early return)',
  /getAttribute\('data-client'\)\s*===\s*\(calState\.client \|\| ''\)\) \{ _calClientLinksRefresh\(\); return; \}/.test(sync)
    && /getAttribute\('data-key'\) === key\) return;/.test(grabFunc('_calClientLinksRefresh')), true);
check('different client → drop the stale button and rebuild',
  /existing\.remove\(\);/.test(sync), true);
check('no longer the blanket "if (existing) return;" that froze the handles',
  /if \(existing\) return;/.test(sync), false);

check('canonical client roster accessor exists',
  /function getClientRoster\(\) \{\s*return \[\.\.\.new Set\(WL_CLIENT_NAMES\.map\(wlCanonicalClient\)\)\]\.sort\(\(a, b\) => a\.localeCompare\(b\)\);/.test(INDEX), true);
check('Templates roster uses getClientRoster',
  INDEX.includes('function _tplAllNames() { return getClientRoster(); }'), true);
check('analytics search and pin lists use getClientRoster',
  (INDEX.match(/const allNames=getClientRoster\(\);/g) || []).length >= 5, true);
check('Templates deep links canonicalize through wlCanonicalClient',
  (INDEX.match(/_templatesSelected=wlCanonicalClient\(tn\)|_templatesSetSelected\(wlCanonicalClient\(tn\)\)/g) || []).length >= 2, true);
check('allowed roster clients without metrics get a blank analytics row',
  INDEX.includes('if(!deduped.length && wlIsAllowedClient(name)) return [_blankAnalyticsRow(wlCanonicalClient(name))];'), true);
check('data-less analytics clients render an empty state',
  INDEX.includes('No analytics yet'), true);

if (failures) { console.error(`\n${failures} check(s) failed.`); process.exit(1); }
console.log('\nAll client-links-refresh checks passed.');

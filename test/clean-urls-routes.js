'use strict';
// Clean addresses: the route translator (src/index/003-sv-route.html.part)
// maps every old address to its clean path and back, leaves client share
// links and onboarding forms alone, and every top-level page has its stub.
// The host's rule file (_redirects) is written from the same list: it serves
// the app page itself at every clean address and takes nothing else.
const assert = require('assert/strict');
const { execFileSync } = require('child_process');
const path = require('path');
const { routeTable, redirectsText } = require('../scripts/build-route-stubs.js');
const site = require('../scripts/pages-site.js');

const r = routeTable();
let n = 0;
const pairs = [
  ['', '#production', '/synclinear'],
  ['?prod=1&d=del_1', '#production', '/synclinear/del_1'],
  ['?prod=1&batch=b_1', '', '/synclinear/batch/b_1'],
  ['?prod=1&d=a%2Fb&group=status', '#production', '/synclinear/a%2Fb?group=status'],
  ['', '#linear', '/submit'],
  ['?prod=1', '', '/synclinear'],
  ['', '#time-off', '/time-off'],
  ['', '#smm-weekly-report', '/smm-weekly-report'],
  ['', '#samples/c1/p_1', '/sample-reviews/c1/p_1'],
  ['', '#calendar/c1/p_1', '/calendar/c1/p_1'],
  ['', '#templates/Some%20Client', '/templates/Some%20Client'],
  ['?sxr=1', '#sample-reviews/c1/p_1', '/sample-reviews/c1/p_1?sxr=1'],
  ['', '#smm-weekly-reports?week=2026-09-21&smm=x', '/smm-weekly-reports?week=2026-09-21&smm=x'],
  ['', '#kasper/hiring-process', '/kasper/hiring-process'],
  ['?Kasper=1', '', '/kasper'],
  ['?board=graphics', '#kasper', '/graphics_review'],
  ['?board=rocio', '#kasper', '/graphics_review'],
  ['?board=video', '#kasper', '/video_review'],
  ['?Kasper=1', '#workload', '/workload'],
  ['', '#staff-onboarding', '/onboarding'],
  ['', '#client-credentials', '/client-credentials'],
  ['?intake=1', '', '/intake'],
  ['?onboarding_view=c1', '', '/onboarding/c1'],
  ['?wl2=1', '', '/?wl2=1'],
  ['', '', '/'],
];
for (const [search, hash, clean] of pairs) {
  assert.equal(r.toClean(search, hash), clean, `${search}${hash} -> ${clean}`); n++;
  if (clean === '/' || clean.startsWith('/?') || search.includes('Kasper')) continue;
  const u = new URL(clean, 'https://x.invalid');
  const back = r.toLegacy(u.pathname, u.search);
  assert.equal(r.toClean(back.search, back.hash), clean, `${clean} round-trips`); n++;
}
const withCrm = routeTable({ localStorage: { getItem: k => (k === 'sv-crm-hub' ? '1' : null) } });
// Leads at /crm (docs/features/CRM_HUB.md): its addresses open the Leads page; they are written only in a browser that has the switch.
for (const [clean, view] of [['/crm', 'clients'], ['/crm/leads', 'paths'], ['/crm/list', 'pipeline'], ['/crm/automations', 'sequences'], ['/crm/today', 'today'], ['/crm/client/some%2Fone', 'client:some/one'], ['/crm/person/p-1', 'person:p-1'], ['/crm/step/2', 'step:2'], ['/crm/n8n/a_b', 'n8n:a_b']]) {
  const u = r.toLegacy(clean, ''); assert.equal(u.hash, '#leads'); assert.equal(new URLSearchParams(u.search).get('v'), view, clean); n++;
  assert.equal(r.toClean(u.search, u.hash), '/leads' + u.search, `${clean} without the switch is a /leads address`); n++;
  assert.equal(withCrm.toClean(u.search, u.hash), clean, `${clean} round-trips with it`); n++;
}
// The graphics board's first address still opens it.
{ const old = r.toLegacy('/rocio', ''); assert.equal(r.toClean(old.search, old.hash), '/graphics_review', '/rocio opens /graphics_review'); n++; }
// Never touched: client share links, onboarding forms, staff client profiles.
for (const [search, hash] of [['?c=X&v=calendar&t=T', ''], ['?sxr=1&c=X&v=sample-reviews&t=T', ''], ['?c=X', '#X'], ['?onboarding=1', ''], ['?onboarding=ai', ''], ['', '#Some%20Client']]) {
  assert.equal(r.toClean(search, hash), null, `${search}${hash} stays as it is`); n++;
}
for (const p of ['/onboarding_form', '/ai_onboarding_form', '/nav-icons/x.png', '/unknown']) {
  assert.equal(r.toLegacy(p, ''), null, `${p} is not a route`); n++;
}
execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'build-route-stubs.js'), '--check'], { stdio: 'pipe' }); n++;

// The rule file. Each rule is "<address> / 200": the host answers that address with the app page,
// as it is, with no redirect (Cloudflare Pages; an address is exact or ends in "/*").
const rules = redirectsText().split('\n').filter(line => line && line[0] !== '#');
for (const rule of rules) assert.match(rule, /^\/[a-z_-]+(\/\*)? \/ 200$/, `rule "${rule}" is an app address served the app page`);
n++;
// Cloudflare reads at most 100 rules with a "*" and 2,000 without.
assert.ok(rules.filter(x => x.includes('*')).length <= 100 && rules.length <= 2000, 'the rule file fits the host limits'); n++;
// Every rule is an address the router owns (so the app, served there, knows what to show) ...
for (const rule of rules) {
  const sample = rule.split(' ')[0].replace('*', 'x');
  assert.ok(r.toLegacy(sample, ''), `${sample} has a rule, so the router must own it`); n++;
}
// ... and every top-level page has its rule.
for (const name of r.TOP) { assert.ok(rules.includes('/' + name + ' / 200'), `/${name} has its rule`); n++; }
// What the host then answers: the app page for every clean address in the table above,
const served = p => path.basename(site.resolvePagesPath(site.ROOT, p).file);
for (const clean of pairs.map(x => x[2])) {
  const p = new URL(clean, 'https://x.invalid').pathname;
  assert.equal(served(p), 'index.html', `${p} is answered by the app page itself`); n++;
}
// and 404.html, as before, for the onboarding forms and anything the router does not own.
for (const p of ['/onboarding_form', '/ai_onboarding_form', '/unknown', '/intake/x', '/calendarx', '/nav-icons/x.png']) {
  assert.equal(served(p), '404.html', `${p} is left to 404.html`); n++;
}
console.log(`clean-urls-routes: ${n} checks passed ✅`);

'use strict';
/* client-link-copy-matches-client-browser.js -- the client link a person copies
 * is the link of the client they copied it on, in a real browser, offline.
 * Copy on one client, move to another, copy there, paste: the pasted link must
 * name the second client and carry the second client's token. Fixture names only. */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffGate } = require('../qa/staff-gate-seed.js');

const A = { name: 'Fixture Alpha', slug: 'fixturealpha' };
const B = { name: 'Fixture Beta', slug: 'fixturebeta' };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tokenFor = slug => 'tok-' + slug;

async function open(browser, origin, behave) {
  const state = { issued: [] };
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  const page = await ctx.newPage();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(String(e.message || e).slice(0, 200)));
  await seedStaffGate(page);
  await page.route('**/*', async route => {
    const r = route.request(); const u = new URL(r.url());
    if (r.url().startsWith(origin)) return route.continue();
    const json = (body, status) => route.fulfill({ status: status || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const p = u.pathname; const sp = u.searchParams;
    if (p === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: { id: 'm1', name: 'Browser Staff', role: 'admin', team: null } });
    if (p === '/functions/v1/client-review-link') {
      let body = {}; try { body = JSON.parse(r.postData() || '{}'); } catch (e) {}
      const slug = String(body.client || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      state.issued.push(slug);
      // The first answer is slow, so a later click can overtake it.
      if (behave.slowFirst && state.issued.length === 1) await sleep(behave.slowFirst);
      return json({ ok: true, token: tokenFor(slug) });
    }
    if (r.method() === 'POST') return json({ ok: true });
    if (p === '/rest/v1/clients') return json([A, B].map(c => ({ slug: c.slug, display_name: c.name, active: true, kind: 'video' })));
    if (p === '/rest/v1/team_members') return json([{ id: 'm1', name: 'Browser Staff', role: 'admin', team: null, active: true }]);
    if (p === '/rest/v1/syncview_runtime_flags') {
      const raw = sp.get('key') || '';
      const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
      return json(keys.filter(k => k !== 'calendar_card_write_clients').map(k => ({ key: k, value: k === 'prod_authority' ? { video: 'syncview', graphics: 'syncview' } : (/_clients$/.test(k) ? { clients: [A.slug, B.slug] } : { enabled: false }) })));
    }
    if (p === '/rest/v1/calendar_posts') return json([]);
    if (/\/rest\/v1\//.test(p)) return json([]);
    if (/\/functions\/v1\/|\/webhook\//.test(p)) return json({});
    if (/docs\.google\.com/.test(u.host)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    return route.abort();
  });
  await page.goto(`${origin}/index.html?v=calendar`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof _syncviewStaffCan === 'function' && typeof _calSavePins === 'function', null, { timeout: 30000 });
  await page.evaluate(names => { _syncviewStaffIdentityVerified = true; _calSavePins(names); calState.client = names[0]; navTo('calendar'); }, [A.name, B.name]);
  await page.waitForSelector('#calKebabMenu', { state: 'attached', timeout: 20000 });
  const pasted = () => page.evaluate(() => navigator.clipboard.readText());
  return { page, ctx, state, pageErrors, pasted };
}
const parse = s => { try { const u = new URL(s); return { c: u.searchParams.get('c'), t: u.searchParams.get('t'), v: u.searchParams.get('v') }; } catch (e) { return {}; } };

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    console.log('--- Calendar: copy on A, switch to B, copy, paste ---');
    let t = await open(browser, origin, {});
    await t.page.evaluate(() => { _calToggleKebab({stopPropagation(){}}); });
    await t.page.click('.cal-kebab-item[data-tip^="Copy the client link"]');
    await sleep(400);
    let got = parse(await t.pasted());
    expect(got.c === A.name && got.t === tokenFor(A.slug), 'Calendar: first copy is the first client link');
    await t.page.evaluate(n => svSharedClientPick(n), B.name);
    await sleep(600);
    await t.page.evaluate(() => { _calToggleKebab({stopPropagation(){}}); });
    await t.page.click('.cal-kebab-item[data-tip^="Copy the client link"]');
    await sleep(400);
    got = parse(await t.pasted());
    expect(got.c === B.name && got.t === tokenFor(B.slug), 'Calendar: second copy, pasted, is the second client link (' + got.c + ')');

    console.log('--- Calendar: a slow copy on A lands after the person moved to B and copied there ---');
    await t.ctx.close();
    t = await open(browser, origin, { slowFirst: 1500 });
    await t.page.evaluate(() => { calCopyShareLink(); });          // slow, client A (not awaited)
    await sleep(150);
    await t.page.evaluate(n => onCalClientChange(n), B.name);
    await t.page.evaluate(() => { calCopyShareLink(); });          // quick, client B
    await sleep(2600);
    got = parse(await t.pasted());
    expect(got.c === B.name && got.t === tokenFor(B.slug), 'Calendar: a late answer for the first client does not overwrite the second copy (' + got.c + ')');
    expect(!t.pageErrors.length, 'Calendar: no page errors');
    await t.ctx.close();

    console.log('--- Samples: a slow copy on A lands after the person moved to B and copied there ---');
    t = await open(browser, origin, { slowFirst: 1500 });
    await t.page.evaluate(() => navTo('sample-reviews'));
    await t.page.waitForFunction(() => typeof sxrState !== 'undefined' && sxrState.client, null, { timeout: 20000 });
    await t.page.evaluate(() => { _sxrCopyShareLink(); });
    await sleep(150);
    await t.page.evaluate(n => svSharedClientPick(n), B.name);
    await sleep(500);
    await t.page.evaluate(() => { _sxrCopyShareLink(); });
    await sleep(2600);
    got = parse(await t.pasted());
    expect(got.c === B.name && got.t === tokenFor(B.slug), 'Samples: a late answer for the first client does not overwrite the second copy (' + got.c + ')');
    await t.ctx.close();

    console.log('--- Calendar then Samples: the last copy is the one pasted ---');
    t = await open(browser, origin, { slowFirst: 1500 });
    await t.page.evaluate(() => { calCopyShareLink(); });      // slow, Calendar, client A
    await sleep(150);
    await t.page.evaluate(n => svSharedClientPick(n), B.name);
    await t.page.evaluate(() => navTo('sample-reviews'));
    await t.page.waitForFunction(() => typeof sxrState !== 'undefined' && sxrState.client === 'Fixture Beta', null, { timeout: 20000 });
    await t.page.evaluate(() => { _sxrCopyShareLink(); });
    await sleep(2600);
    got = parse(await t.pasted());
    expect(got.c === B.name && got.v === 'sample-reviews', 'Calendar then Samples: the pasted link is the last one copied (' + got.c + ', ' + got.v + ')');
    await t.ctx.close();
    console.log('--- Safari rule: the clipboard only accepts a write started inside the tap ---');
    // Safari and iPhone refuse a clipboard write that starts after the tap has
    // finished (for example after waiting for the link to be issued). Model that:
    // writes are accepted only while the click is still being handled.
    t = await open(browser, origin, { slowFirst: 400 });
    await t.page.evaluate(() => {
      window.__tap = false;
      document.addEventListener('click', () => { window.__tap = true; setTimeout(() => { window.__tap = false; }, 0); }, true);
      const refuse = () => Promise.reject(new DOMException('Not allowed', 'NotAllowedError'));
      const w = navigator.clipboard.write.bind(navigator.clipboard);
      const wt = navigator.clipboard.writeText.bind(navigator.clipboard);
      navigator.clipboard.write = items => window.__tap ? w(items) : refuse();
      navigator.clipboard.writeText = text => window.__tap ? wt(text) : refuse();
    });
    await t.page.evaluate(() => { _calToggleKebab({stopPropagation(){}}); });
    await t.page.click('.cal-kebab-item[data-tip^="Copy the client link"]');
    await sleep(1200);
    got = parse(await t.pasted());
    expect(got.c === A.name && got.t === tokenFor(A.slug), 'Calendar: the FIRST tap copies the link even though issuing it takes time (' + got.c + ')');
    await t.ctx.close();

  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(failures.length + ' check(s) failed'); process.exit(1); }
  console.log('Client link copy matches the client it was copied on.');
})().catch(e => { console.error(e); process.exit(1); });

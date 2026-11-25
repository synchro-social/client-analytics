'use strict';
/*
 * The Hub page (/hub) sign-in gate, run in Chromium against the real hub/ folder with fake network replies.
 *   1. nobody signed in: only the sign-in form, no data call is made;
 *   2. a stored key the server calls a non-admin key gets the admin-only message and no data call;
 *   3. a refused key asks to sign in again; a typed name and key that the server accepts opens the Hub;
 *   4. sign-out returns to the form; the sidebar lists Ads and Projects pages and the hash picks the page;
 *   5. the Kasper area no longer has Ads Hub or Projects Hub tabs.
 */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve, openHub } = require('./helpers/hub-page-harness');

let checks = 0;
function ok(cond, label) { assert.ok(cond, label); checks++; console.log('  ok  ' + label); }
const ads = () => ({ ok: true, meta: { generated_at: new Date().toISOString(), refresh_failed: false }, daily: [], entities: { campaigns: [], adsets: [], ads: [] }, weekly: { weeks: [], account: { reach: [], spend: [] }, campaigns: {} } });
const none = () => ({ ok: true, generated_at: new Date().toISOString(), projects: [], tasks: [] });

(async () => {
  const hub = await serve();
  const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  try {
    {
      const h = await openHub(browser, hub.base, { signedIn: false, bodies: { 'ads-hub-read': ads(), 'projects-hub-read': none() } }, ads);
      await h.page.goto(hub.base + '/hub/');
      await h.page.waitForSelector('#hubGate');
      ok(await h.page.locator('.ah-nav').count() === 0, 'signed out: no sidebar, no pages');
      ok(h.state.calls.ads === 0 && h.state.calls.projects === 0, 'signed out: no data is asked for');
      await h.page.fill('#hubName', 'Test Admin');
      await h.page.fill('#hubKey', 'typed-key');
      await h.page.click('#hubGate button.go');
      await h.page.waitForSelector('.ah-nav');
      ok(h.state.calls.verify === 1, 'the typed key was checked with the server');
      ok(await h.page.locator('.ah-nav').count() === 6, 'the sidebar lists the four Ads pages and the two Projects pages');
      ok(/Test Admin/.test(await h.page.locator('.ah-who').innerText()), 'the sidebar says who is signed in');
      await h.page.locator('.ah-nav', { hasText: 'Projects' }).click();
      ok((await h.page.evaluate(() => location.hash)) === '#projects/projects', 'the address remembers the page');
      await h.page.reload();
      await h.page.waitForSelector('.ah-nav.on');
      ok((await h.page.locator('.ah-nav.on').innerText()).trim() === 'Projects', 'a reload comes back to the same page');
      await h.page.click('#hubOut');
      await h.page.waitForSelector('#hubGate');
      ok(await h.page.locator('.ah-nav').count() === 0, 'sign-out returns to the form');
      ok(h.errors.length === 0, 'no page errors: ' + h.errors.join('; '));
      await h.ctx.close();
    }
    {
      const h = await openHub(browser, hub.base, { role: 'smm' }, ads);
      await h.page.goto(hub.base + '/hub/');
      await h.page.waitForSelector('#hubGate');
      ok(/admin keys only/.test(await h.page.locator('.err').innerText()), 'a non-admin key gets the admin-only message');
      ok(h.state.calls.ads === 0 && h.state.calls.projects === 0, 'a non-admin key never reaches the data');
      await h.ctx.close();
      const r = await openHub(browser, hub.base, { verifyStatus: 401 }, ads);
      await r.page.goto(hub.base + '/hub/');
      await r.page.waitForSelector('#hubGate');
      ok(/sign in again/i.test(await r.page.locator('.err').innerText()), 'a key the server refuses asks to sign in again');
      ok(r.state.calls.ads === 0, 'a refused key never reaches the data');
      await r.ctx.close();
    }
    {
      // SyncView's dark theme must not reach the Hub: it caused white text on white tiles and on the lime pill.
      const h = await openHub(browser, hub.base, { bodies: { 'ads-hub-read': ads(), 'projects-hub-read': none() } }, ads);
      await h.ctx.addInitScript(() => { try { localStorage.setItem('syncview_theme', 'dark'); } catch (e) {} });
      await h.page.goto(hub.base + '/hub/');
      await h.page.waitForSelector('.ah-nav');
      ok(await h.page.evaluate(() => document.documentElement.getAttribute('data-theme')) === null, 'a saved dark theme from SyncView does not turn the Hub dark');
      await h.ctx.close();
    }
    {
      const root = path.join(__dirname, '..');
      const parts = fs.readdirSync(path.join(root, 'src/index')).filter(f => /ads-hub|projects-hub/.test(f));
      ok(parts.length === 0, 'no Ads Hub or Projects Hub fragment is left in the app');
      const kasper = fs.readFileSync(path.join(root, 'src/index/320-core-kasper-subtabs.js.part'), 'utf8');
      ok(!/ads-hub|projects-hub/.test(kasper), 'the Kasper tab list has no Ads Hub or Projects Hub entry');
    }
  } finally {
    await browser.close();
    hub.server.close();
  }
  console.log('PASS hub-page-gate-browser: ' + checks + ' checks');
})().catch(e => { console.error('FAIL hub-page-gate-browser:', e && e.stack || e); process.exit(1); });

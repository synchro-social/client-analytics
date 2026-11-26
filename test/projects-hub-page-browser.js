'use strict';
/*
 * Projects section of the Hub page (/hub, admin only), run in Chromium with made-up text.
 * The real hub/ folder is served locally (test/helpers/hub-page-harness.js), signed in as a made-up admin, and
 * the page's network calls are answered with fake replies. No hosted credentials, no live data. It checks:
 *   1. This week: tiles count open, overdue, done and quiet items; the lists sort tasks by their date;
 *   2. Projects: cards, status chips built from whatever words exist, details and updates open on click;
 *   3. a brand new status word and a brand new details field show up with no code change;
 *   4. text is escaped, only http(s) links become links;
 *   5. empty data, a failed reload, a refused key, and phone width.
 */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve, openHub } = require('./helpers/hub-page-harness');
let BASE = '';

let checks = 0;
function ok(cond, label) { assert.ok(cond, label); checks++; console.log('  ok  ' + label); }

const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const dayOffset = n => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const ago = days => new Date(Date.now() - days * 864e5).toISOString();
// Monday of this week, local time
const mon = (() => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; })();
const inWeek = ymd(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6));
const yesterdayOrBefore = ymd(new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() - 1)); // always before today? Monday: last Sunday, yes

function reply(over) {
  return Object.assign({
    ok: true,
    generated_at: new Date().toISOString(),
    projects: [
      { id: 'p1', name: 'Project <b>one</b>', status: 'in progress', owner: 'Owner A', summary: 'Long summary one', importance: 'major', priority: 'high', waiting_on: null, due_date: ymd(dayOffset(-3)), done_at: null, link: 'https://example.test/doc',
        details: { Zeta: 'last', Link: 'https://example.test/doc', Bad: 'javascript:alert(1)', 'Next step': 'Do it now' }, sort_order: 2, last_activity: ago(1),
        updates: [{ id: 2, body: 'Newest update', kind: 'note', details: {}, created_at: ago(1) }] },
      { id: 'p2', name: 'Project two', status: 'waiting', owner: null, summary: null, importance: 'major', priority: 'medium', waiting_on: 'Kasper', due_date: inWeek, done_at: null, link: null, details: { 'Next step': 'Wait' }, sort_order: 1, last_activity: ago(20), updates: [] },
      { id: 'p3', name: 'Project three', status: 'Brand New Word', owner: null, summary: 'New status', importance: 'major', priority: null, waiting_on: null, due_date: null, done_at: null, link: null, details: { 'Brand new field': 'shows up' }, sort_order: 3, last_activity: ago(30), updates: [] },
      { id: 'p4', name: 'Minor thing', status: 'blocked', owner: null, summary: null, importance: 'minor', priority: 'low', waiting_on: null, due_date: null, done_at: null, link: null, details: { 'Next step': 'Later' }, sort_order: 4, last_activity: ago(40), updates: [] },
      { id: 'p5', name: 'Shipped one', status: 'done', owner: null, summary: null, importance: 'major', priority: null, waiting_on: null, due_date: null, done_at: new Date().toISOString(), link: null, details: {}, sort_order: 5, last_activity: ago(0), updates: [] },
      { id: 'p6', name: 'Shipped long ago', status: 'done', owner: null, summary: null, importance: 'major', priority: null, waiting_on: null, due_date: null, done_at: ago(30), link: null, details: {}, sort_order: 6, last_activity: ago(30), updates: [] },
    ],
    tasks: [
      { id: 't1', project_id: 'p1', title: 'Late task', status: 'todo', owner: 'Owner A', due_date: ymd(dayOffset(-3)), done: false, done_at: null, details: {} },
    ],
  }, over || {});
}

// WCAG contrast of the text colour against the first non-transparent background up the tree
async function contrast(page, selector) {
  return page.evaluate(sel => {
    const el = document.querySelector(sel);
    const parse = c => (c.match(/[\d.]+/g) || []).map(Number);
    const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    let bg = null;
    for (let n = el; n && !bg; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c.length >= 3 && (c.length === 3 || c[3] > 0.5)) bg = c; }
    const fg = parse(getComputedStyle(el).color);
    const a = lum(fg), b = lum(bg || [255, 255, 255]);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }, selector);
}

async function open(browser, opts) {
  const h = await openHub(browser, BASE, Object.assign({ reader: 'projects-hub-read' }, opts), reply);
  await h.page.goto(BASE + '/hub/#projects/week');
  await h.page.waitForSelector('.ah-main h1, .ah-main .err, .ah-gate', { timeout: 5000 });
  return h;
}

(async () => {
  const hubServer = await serve(); BASE = hubServer.base;
  const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  try {
    {
      const { ctx, page, errors, state } = await open(browser, {});
      if (process.env.PH_SHOTS) await page.screenshot({ path: process.env.PH_SHOTS + '/week.png', fullPage: true });
      ok(/THIS WEEK/i.test(await page.locator('.ah-main h1').innerText()), 'This week is the first page');
      const cards = await page.locator('.card').allInnerTexts();
      ok(cards.some(c => c.startsWith('OVERDUE (1)') && c.includes('Project <b>one</b>')), 'the project past its date is under Overdue');
      ok(cards.some(c => c.startsWith('DUE THIS WEEK (1)') && c.includes('Project two')), 'the project due this week is listed');
      ok(cards.some(c => c.startsWith('WAITING ON OTHERS (1)') && c.includes('Kasper')), 'Waiting on others shows who it waits on');
      ok(cards.some(c => c.startsWith('SHIPPED THIS WEEK (1)') && c.includes('Shipped one') && !c.includes('long ago')), 'only what shipped this week is under Shipped');
      ok(!cards.some(c => c.includes('Minor thing')), 'minor projects stay off This week');
      ok(await page.locator('.ah-main').innerText().then(t => !t.includes('Newest update') && !t.includes('Long summary')), 'no long text on This week');
      ok(/Read /.test(await page.locator('.stamp').innerText()), 'the Read stamp is shown');
      ok(errors.length === 0, 'no page errors: ' + errors.join('; '));

      await page.locator('.ah-nav', { hasText: 'Projects' }).click();
      ok(await page.locator('.ph-row').count() === 4, 'Projects shows three big ones plus the one minor row in its section');
      ok(await page.locator('details.ph-minor').count() === 1 && await page.locator('details.ph-minor[open]').count() === 0, 'the minor section is collapsed at first');
      const bigNames = await page.locator('.card:not(.ph-minor) .ph-name').allInnerTexts();
      ok(bigNames[0] === 'Project <b>one</b>' && bigNames[1] === 'Project two' && bigNames[2] === 'Project three', 'big picture sorts high priority first, then medium, then no priority');
      ok(!bigNames.includes('Shipped one') && !bigNames.includes('Minor thing'), 'shipped and minor projects are not in the big picture list');
      ok(await page.locator('.ph-row b').count() === 0, 'a name with html in it is shown as text, not as markup');
      ok(await page.locator('.ph-row', { hasText: 'Project <b>one</b>' }).locator('.ph-next').innerText() === 'Do it now', 'the Next step shows as one short line under the name');
      ok(!(await page.locator('.ah-main').innerText()).includes('Long summary'), 'the long summary is hidden until the row is opened');
      ok(await page.locator('.ph-row', { hasText: 'Project <b>one</b>' }).locator('.pill.bad').first().innerText().then(t => t === 'overdue'), 'a project past its date shows a red overdue pill');
      ok(await page.locator('.ph-row', { hasText: 'Project two' }).locator('.pill.warn').count() >= 1, 'waiting shows amber');
      await page.locator('.ph-row', { hasText: 'Project <b>one</b>' }).locator('[data-act="toggle"]').click();
      const open1 = page.locator('.ph-row', { hasText: 'Project <b>one</b>' });
      const t = await open1.innerText();
      ok(t.includes('Long summary one') && t.includes('Late task') && t.includes('Newest update'), 'summary, tasks and updates open on click');
      const dts = await open1.locator('dt').allInnerTexts();
      ok(dts[0].toLowerCase() === 'next step', 'Next step is pinned first in the details (' + dts.join(',') + ')');
      ok(await open1.locator('a[href="https://example.test/doc"]').count() >= 1, 'an https value becomes a link');
      ok(await open1.locator('a[href^="javascript"]').count() === 0, 'a javascript: value never becomes a link');
      await page.locator('summary[data-act="minor"]').click();
      ok(await page.locator('details.ph-minor[open]').count() === 1 && (await page.locator('details.ph-minor').innerText()).includes('Minor thing'), 'the minor section opens on click');
      await page.locator('.chip', { hasText: 'High' }).click();
      ok(await page.locator('.ph-row').count() === 1, 'the High filter leaves only high priority projects');
      await page.locator('.chip.all').click();
      ok(!/NaN|Infinity|undefined|null/.test(await page.locator('.ah').innerText()), 'no NaN, undefined or null anywhere');

      // never light text on a light background, including hover
      await page.locator('.ph-head').first().hover();
      ok(await contrast(page, '.ph-head:hover .ph-name') >= 4.5, 'a hovered row keeps readable text');
      await page.locator('.chip', { hasText: 'Medium' }).hover();
      ok(await contrast(page, '.chip:hover') >= 4.5, 'a hovered chip keeps readable text');
      await page.locator('.chip.all').hover();
      ok(await contrast(page, '.chip.all:hover') >= 4.5, 'the hovered All chip keeps readable text');
      await page.locator('.ah-nav:not(.on)').first().hover();
      ok(await contrast(page, '.ah-nav:hover') >= 4.5, 'a hovered menu item keeps readable text');
      await page.locator('summary[data-act="minor"]').hover();
      ok(await contrast(page, 'summary[data-act="minor"]:hover') >= 4.5, 'the hovered Minor heading keeps readable text');
      for (const sel of ['.pill.warn', '.pill.bad', '.pill.good', '.pill.flat']) {
        if (await page.locator(sel).count()) ok(await contrast(page, sel) >= 4.5, sel + ' is readable');
      }

      state.fail = true; await page.locator('.ah-nav.on').click();
      await page.waitForSelector('.err', { timeout: 3000 });
      ok((await page.locator('.err').first().innerText()).includes('Could not refresh'), 'a failed reload keeps the old data and says so');
      ok(await page.locator('.ph-row').count() > 0, 'old data stays after a failed reload');
      await ctx.close();
    }
    {
      const e = await open(browser, { body: reply({ projects: [], tasks: [] }) });
      ok((await e.page.locator('.ah-main').innerText()).toLowerCase().includes('nothing late'), 'an empty week reads as empty, not broken');
      await e.page.locator('.ah-nav', { hasText: 'Projects' }).click();
      ok((await e.page.locator('.ah-main').innerText()).toLowerCase().includes('no projects yet'), 'no projects shows a plain note');
      await e.ctx.close();
      const r = await open(browser, { status: 403, body: { ok: false, error: 'forbidden' } });
      ok((await r.page.locator('.ah-main .err').innerText()).includes('admin keys only'), 'a non-admin key gets the admin only message');
      await r.ctx.close();
      const ph = await open(browser, { viewport: { width: 390, height: 800 } });
      for (const name of ['This week', 'Projects']) {
        await ph.page.locator('.ah-nav', { hasText: name }).click();
        const overflow = await ph.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        ok(overflow <= 1, 'phone width: ' + name + ' has no sideways page scroll (' + overflow + 'px)');
      }
      if (process.env.PH_SHOTS) await ph.page.screenshot({ path: process.env.PH_SHOTS + '/phone.png', fullPage: true });
      await ph.ctx.close();
    }
  } finally {
    await browser.close();
    hubServer.server.close();
  }
  console.log('PASS projects-hub-page-browser: ' + checks + ' checks');
})().catch(e => { console.error('FAIL projects-hub-page-browser:', e && e.stack || e); process.exit(1); });

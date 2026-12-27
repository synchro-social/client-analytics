'use strict';
require('./helpers/closed-browser');
/*
 * Projects section of the Hub page (/hub, admin only), run in Chromium with made-up text.
 * The real hub/ folder is served locally (test/helpers/hub-page-harness.js), signed in as a made-up admin, and
 * the page's network calls are answered with fake replies. No hosted credentials, no live data. It checks:
 *   1. the page is a tree: projects, sub-projects, side things, in sort order (lower number first), collapsed at first;
 *   2. no status, overdue, waiting, priority or date labels appear on the rows or in the opened details;
 *   3. the arrow opens what is under a node, the name opens its details (summary, next step, notes, link, to do);
 *   4. finished projects sit in a collapsed Finished section; orphans and loops of parents still show;
 *   5. text is escaped, only http(s) links become links, nothing is pill shaped;
 *   6. empty data, a failed reload, a refused key, and phone width.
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

function P(id, name, extra) {
  return Object.assign({ id, name, status: 'in progress', owner: null, summary: null, notes: null, parent_id: null, importance: 'major', priority: 'high', waiting_on: 'Someone', due_date: ymd(dayOffset(-3)), done_at: null, link: null, details: {}, sort_order: 0, last_activity: ago(1), updates: [] }, extra || {});
}
function reply(over) {
  return Object.assign({
    ok: true,
    generated_at: new Date().toISOString(),
    projects: [
      P('b', 'Project <b>two</b>', { sort_order: 20, summary: 'Long summary two', notes: 'Line one\nLine two', link: 'https://example.test/doc', details: { 'Next step': 'Do it now', Zeta: 'last', Bad: 'javascript:alert(1)' }, updates: [{ id: 2, body: 'Newest update', kind: 'note', details: {}, created_at: ago(1) }] }),
      P('a', 'Project one', { sort_order: 10 }),
      P('a2', 'Sub project B', { sort_order: 20, parent_id: 'a' }),
      P('a1', 'Sub project A', { sort_order: 10, parent_id: 'a', status: 'blocked' }),
      P('a1x', 'Side thing', { sort_order: 10, parent_id: 'a1' }),
      P('a1x1', 'Detail node', { sort_order: 10, parent_id: 'a1x', details: { 'Brand new field': 'shows up' } }),
      P('o', 'Orphan under a missing parent', { sort_order: 30, parent_id: 'gone' }),
      P('l1', 'Loop one', { sort_order: 40, parent_id: 'l2' }),
      P('l2', 'Loop two', { sort_order: 50, parent_id: 'l1' }),
      P('d', 'Shipped one', { status: 'done', done_at: new Date().toISOString(), sort_order: 5 }),
      P('d1', 'Open child of a shipped one', { parent_id: 'd', sort_order: 60 }),
    ],
    tasks: [
      { id: 't1', project_id: 'b', title: 'Open task', status: 'todo', owner: 'Owner A', due_date: ymd(dayOffset(-3)), done: false, done_at: null, details: {} },
      { id: 't2', project_id: 'b', title: 'Finished task', status: 'done', owner: null, due_date: null, done: true, done_at: ago(2), details: {} },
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
  await h.page.goto(BASE + '/hub/#projects/projects');
  await h.page.waitForSelector('.ah-main h1, .ah-main .err, .ah-gate', { timeout: 5000 });
  return h;
}

(async () => {
  const hubServer = await serve(); BASE = hubServer.base;
  const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  try {
    {
      const { ctx, page, errors, state } = await open(browser, {});
      ok(/PROJECTS/i.test(await page.locator('.ah-main h1').innerText()), 'Projects is the first page');
      ok(/Read /.test(await page.locator('.stamp').innerText()), 'the Read stamp is shown');
      ok(errors.length === 0, 'no page errors: ' + errors.join('; '));
      const top = () => page.locator('.ph-cards > .ph-card > .ph-node > .ph-line .ph-name').allInnerTexts();
      ok(JSON.stringify(await top()) === JSON.stringify(['Project one', 'Project <b>two</b>', 'Orphan under a missing parent', 'Open child of a shipped one', 'Loop one']),
        'top level goes by sort order; an orphan, the child of a finished project and a loop of parents still show: ' + (await top()).join(' | '));
      ok(await page.locator('.ph-row, .tile, .chip, .pill').count() === 0, 'no tiles, filter chips or pills are drawn');
      ok(await page.locator('.ph-name', { hasText: 'Detail node' }).count() === 1 && await page.locator('.ph-more').count() === 0, 'everything is unfolded at first, with no details open');
      const text0 = await page.locator('.ah-main').innerText();
      ok(!/overdue|waiting on|blocked|in progress|high|medium|low priority|Someone|Minor|Big picture/i.test(text0), 'no status, overdue, waiting or priority words on the page');
      ok(await page.locator('.ph-row b, .ph-name b').count() === 0, 'a name with html in it is shown as text, not as markup');

      const kids = await page.locator('.ph-card', { hasText: 'Project one' }).first().locator('> .ph-node > .ph-kids > .ph-node > .ph-line .ph-name').allInnerTexts();
      ok(JSON.stringify(kids) === JSON.stringify(['Sub project A', 'Sub project B']), 'sub-projects hang under their project in sort order');
      ok(await page.locator('[role=treeitem][aria-level="4"]').count() === 1, 'it goes four levels deep');
      await page.locator('[data-act="none"]').click();
      ok(await page.locator('.ph-kids').count() === 0 && (await top()).length === 5, 'Projects only folds every card down to its title');
      await page.locator('[data-act="fold"][data-id="a"]').click();
      ok(await page.locator('.ph-name', { hasText: 'Sub project A' }).count() === 1 && await page.locator('.ph-name', { hasText: 'Side thing' }).count() === 0, 'the plus on a card unfolds one level');
      await page.locator('[data-act="all"]').click();
      ok(await page.locator('.ph-name', { hasText: 'Detail node' }).count() === 1, 'Show all unfolds everything');
      await page.locator('.ph-tog[data-id="a1x1"]').click();
      ok(await page.locator('.ph-more').count() === 1, 'the plus on a row with nothing under it opens its details');
      await page.locator('.ph-tog[data-id="a1x1"]').first().click();
      ok(await page.locator('.ph-more').count() === 0, 'the minus closes them again');

      await page.locator('.ph-name', { hasText: 'Project <b>two</b>' }).click();
      const d = page.locator('.ph-node', { hasText: 'Project <b>two</b>' }).first();
      const t = await d.innerText();
      ok(t.includes('Long summary two') && t.includes('Do it now') && t.includes('Line one') && t.includes('Open link') && t.includes('Open task') && t.includes('Newest update'), 'the name opens summary, next step, notes, link, to do and news');
      ok(!t.includes('Finished task'), 'finished tasks are not listed');
      ok(await d.locator('a[href="https://example.test/doc"]').count() >= 1, 'an https link is a link');
      ok(await d.locator('a[href^="javascript"]').count() === 0 && !(await d.locator('a').allInnerTexts()).some(x => /javascript/.test(x)), 'a javascript: value never becomes a link');
      ok((await d.locator('.ph-notes').innerText()).includes('Line two'), 'notes keep their line breaks');
      ok(!/\d{4}|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d/.test(t), 'no dates in the opened details');
      await page.locator('.ph-name', { hasText: 'Detail node' }).click();
      ok((await page.locator('.ph-node', { hasText: 'Detail node' }).last().innerText()).includes('shows up'), 'a brand new details field shows up with no code change');
      await page.locator('.ph-name', { hasText: 'Project <b>two</b>' }).click();
      ok(await page.locator('.ph-node', { hasText: 'Project <b>two</b>' }).first().locator('.ph-more').count() === 0, 'clicking the name again closes the details');

      ok(await page.locator('details.ph-minor[open]').count() === 0 && (await page.locator('.ph-cards').innerText()).indexOf('Shipped one') < 0, 'finished projects sit in a collapsed Finished section');
      await page.locator('summary[data-act="donesec"]').click();
      ok((await page.locator('details.ph-minor[open]').innerText()).includes('Shipped one'), 'the Finished section opens and lists the finished project');


      // nothing is pill shaped
      const radii = await page.evaluate(() => Array.from(document.querySelectorAll('.ah button, .ah .card, .ah .ph-card, .ah .ph-more')).map(e => parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0));
      ok(Math.max.apply(null, radii.filter(r => r < 500)) <= 4 && radii.every(r => r < 500), 'no button or card is pill shaped');
      ok(!/NaN|Infinity|undefined|null/.test(await page.locator('.ah').innerText()), 'no NaN, undefined or null anywhere');

      await page.locator('.ph-name').first().hover();
      ok(await contrast(page, '.ph-name:hover') >= 4.5, 'a hovered row keeps readable text');
      await page.locator('.ph-btn').first().hover();
      ok(await contrast(page, '.ph-btn:hover') >= 4.5, 'a hovered button keeps readable text');
      await page.locator('.ah-nav:not(.on)').first().hover().catch(() => {});

      state.fail = true; await page.locator('.ah-nav.on').click();
      await page.waitForSelector('.err', { timeout: 3000 });
      ok((await page.locator('.err').first().innerText()).includes('Could not refresh'), 'a failed reload keeps the old data and says so');
      ok(await page.locator('.ph-name').count() > 0, 'old data stays after a failed reload');
      await ctx.close();
    }
    {
      const e = await open(browser, { body: reply({ projects: [], tasks: [] }) });
      ok((await e.page.locator('.ah-main').innerText()).toLowerCase().includes('no projects yet'), 'no projects shows a plain note');
      await e.ctx.close();
      const r = await open(browser, { status: 403, body: { ok: false, error: 'forbidden' } });
      ok((await r.page.locator('.ah-main .err').innerText()).includes('admin keys only'), 'a non-admin key gets the admin only message');
      await r.ctx.close();
      const ph = await open(browser, { viewport: { width: 390, height: 800 } });
      await ph.page.locator('.ph-name', { hasText: 'Project <b>two</b>' }).click();
      const overflow = await ph.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      ok(overflow <= 1, 'phone width: no sideways page scroll (' + overflow + 'px)');
      ok(await ph.page.evaluate(() => Array.from(document.querySelectorAll('.ph-tog, .ph-name')).every(b => b.getBoundingClientRect().height >= 40)), 'phone width: arrows and names are at least 40px tall');
      if (process.env.PH_SHOTS) await ph.page.screenshot({ path: process.env.PH_SHOTS + '/phone.png', fullPage: true });
      await ph.ctx.close();
    }
  } finally {
    await browser.close();
    hubServer.server.close();
  }
  console.log('PASS projects-hub-page-browser: ' + checks + ' checks');
})().catch(e => { console.error('FAIL projects-hub-page-browser:', e && e.stack || e); process.exit(1); });

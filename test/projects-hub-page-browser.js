'use strict';
/*
 * Projects Hub page (Kasper tab, admin only), run in Chromium with made-up text.
 * The real fragment (src/index/347-kasper-projects-hub.js.part) is stripped of its import and export
 * lines the same way the build does it, loaded into a bare page with a stub for the staff headers and
 * a fake projects-hub-read reply. No hosted credentials, no live data. It checks:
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
const { splitModuleFragment } = require('../scripts/index-modules');

const FRAG = fs.readFileSync(path.join(__dirname, '..', 'src/index/347-kasper-projects-hub.js.part'));
const BODY = splitModuleFragment(FRAG).body.toString('utf8');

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
      { id: 'p1', name: 'Project <b>one</b>', status: 'active', owner: 'Owner A', summary: 'Summary one', details: { 'Next step': 'Do it', Link: 'https://example.test/doc', Bad: 'javascript:alert(1)', Extra: { a: 1 } }, sort_order: 1, last_activity: ago(1),
        updates: [{ id: 2, body: 'Newest update', kind: 'note', details: { Where: 'Here' }, created_at: ago(1) }, { id: 1, body: 'Older update', kind: null, details: {}, created_at: ago(5) }] },
      { id: 'p2', name: 'Project two', status: 'blocked', owner: null, summary: null, details: {}, sort_order: 2, last_activity: ago(20),
        updates: [{ id: 3, body: 'Stale news', kind: null, details: {}, created_at: ago(20) }] },
      { id: 'p3', name: 'Project three', status: 'Brand New Word', owner: null, summary: 'New status', details: { 'Brand new field': 'shows up' }, sort_order: 3, last_activity: ago(30), updates: [] },
      { id: 'p4', name: 'Project four', status: 'paused', owner: null, summary: null, details: {}, sort_order: 4, last_activity: ago(40), updates: [] },
    ],
    tasks: [
      { id: 't1', project_id: 'p1', title: 'Late task', status: 'todo', owner: 'Owner A', due_date: ymd(dayOffset(-3)), done: false, done_at: null, details: {} },
      { id: 't2', project_id: 'p1', title: 'This week task', status: 'todo', owner: null, due_date: inWeek, done: false, done_at: null, details: {} },
      { id: 't3', project_id: null, title: 'Undated task', status: 'todo', owner: null, due_date: null, done: false, done_at: null, details: {} },
      { id: 't4', project_id: 'p2', title: 'Finished task', status: 'done', owner: null, due_date: null, done: true, done_at: new Date().toISOString(), details: {} },
      { id: 't5', project_id: 'p2', title: 'Finished long ago', status: 'done', owner: null, due_date: null, done: true, done_at: ago(30), details: {} },
    ],
  }, over || {});
}

async function open(browser, opts) {
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.setContent('<!doctype html><html><body><div id="kasperContent"></div></body></html>');
  await page.addScriptTag({ content:
    'const CAL_SUPABASE_URL = "https://example.test";\n' +
    'const _syncviewEfHeaders = (h) => h;\n' +
    'window.fetch = async () => { if (window.__fail) return { ok: false, status: 500, json: async () => ({ ok: false, error: "read_failed" }) }; const r = ' + JSON.stringify(opts.status || 200) + '; return { ok: r < 300, status: r, json: async () => (' + JSON.stringify(opts.body || reply()) + ') }; };\n' +
    BODY + '\nwindow.__render = _kasperRenderProjectsHub;' });
  await page.addStyleTag({ content: fs.readFileSync(path.join(__dirname, '..', 'src/index/020-styles-surfaces.css.part'), 'utf8').replace(/^[\s\S]*?(\/\* Ads Hub \(admin only\))/, '$1') });
  await page.evaluate(() => window.__render());
  await page.waitForSelector('.ah-main h1, .ah-main .err', { timeout: 5000 });
  return { ctx, page, errors };
}

(async () => {
  const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  try {
    {
      const { ctx, page, errors } = await open(browser, {});
      if (process.env.PH_SHOTS) await page.screenshot({ path: process.env.PH_SHOTS + '/week.png', fullPage: true });
      ok(/THIS WEEK/i.test(await page.locator('.ah-main h1').innerText()), 'This week is the first page');
      const tiles = await page.locator('.tile').allInnerTexts();
      const tile = name => tiles.find(t => t.startsWith(name)) || '';
      ok(/\b3\b/.test(tile('Open tasks')), 'Open tasks counts the three not-done tasks');
      ok(/\b1\b/.test(tile('Done this week')), 'Done this week counts only the task finished this week');
      ok(/\b1\b/.test(tile('Overdue')), 'Overdue counts the one past its date');
      ok(/\b2\b/.test(tile('Quiet projects')), 'Quiet projects counts active-looking ones with no update in 7 days (blocked and the new word), not the paused one');
      const cards = await page.locator('.card').allInnerTexts();
      ok(cards.some(c => c.startsWith('OVERDUE (1)') && c.includes('Late task')), 'the late task is under Overdue');
      ok(cards.some(c => c.startsWith('DUE THIS WEEK (1)') && c.includes('This week task')), 'the dated task is under Due this week');
      ok(cards.some(c => c.startsWith('LATER OR NO DATE (1)') && c.includes('Undated task')), 'the undated task is under Later or no date');
      ok(cards.some(c => c.startsWith('DONE THIS WEEK (1)') && c.includes('Finished task') && !c.includes('long ago')), 'only the task finished this week is under Done');
      ok(await page.locator('.ah-main').innerText().then(t => t.includes('Newest update')), 'Latest updates shows the newest update');
      ok(/Read /.test(await page.locator('.stamp').innerText()), 'the Read stamp is shown');
      ok(errors.length === 0, 'no page errors: ' + errors.join('; '));

      await page.locator('.ah-nav', { hasText: 'Projects' }).click();
      ok(await page.locator('.ph-card').count() === 4, 'Projects shows all four projects');
      const chips = await page.locator('.chip').allInnerTexts();
      ok(chips.some(c => c.startsWith('Brand New Word')) && chips.some(c => c.startsWith('blocked')), 'status chips are built from the words in the data, including a new one');
      ok(await page.locator('.ph-card', { hasText: 'Project two' }).locator('.pill.warn').count() === 1, 'a project with no update in 20 days is marked quiet');
      ok(await page.locator('.ph-card', { hasText: 'Project four' }).locator('.pill.warn').count() === 0, 'a paused project is never marked quiet');
      ok(await page.locator('.ph-card', { hasText: 'Project <b>one</b>' }).count() === 1 && await page.locator('.ph-card b').count() === 0, 'a name with html in it is shown as text, not as markup');
      await page.locator('.ph-card', { hasText: 'Project <b>one</b>' }).locator('[data-act="toggle"]').click();
      const open1 = page.locator('.ph-card', { hasText: 'Project <b>one</b>' });
      const t = (await open1.innerText()).toLowerCase();
      ok(t.includes('next step') && t.includes('do it') && t.includes('older update') && t.includes('where') && t.includes('late task'), 'details, tasks and the update timeline open on click');
      ok(await open1.locator('a[href="https://example.test/doc"]').count() === 1, 'an https value becomes a link');
      ok(await open1.locator('a[href^="javascript"]').count() === 0, 'a javascript: value never becomes a link');
      await page.locator('.chip', { hasText: 'Brand New Word' }).click();
      ok(await page.locator('.ph-card').count() === 1, 'the status chip filters the list');
      await page.locator('.ph-card [data-act="toggle"]').click();
      ok((await page.locator('.ph-card').innerText()).toLowerCase().includes('brand new field'), 'a brand new details field shows up with no code change');
      ok(!/NaN|Infinity|undefined|null/.test(await page.locator('.ah').innerText()), 'no NaN, undefined or null anywhere');

      await page.evaluate(() => { window.__fail = true; window.__render(); });
      await page.waitForSelector('.err', { timeout: 3000 });
      ok((await page.locator('.err').first().innerText()).includes('Could not refresh'), 'a failed reload keeps the old data and says so');
      ok(await page.locator('.ph-card').count() > 0, 'old data stays after a failed reload');
      await ctx.close();
    }
    {
      const e = await open(browser, { body: reply({ projects: [], tasks: [] }) });
      ok((await e.page.locator('.ah-main').innerText()).toLowerCase().includes('nothing is overdue'), 'an empty week reads as empty, not broken');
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
  }
  console.log('PASS projects-hub-page-browser: ' + checks + ' checks');
})().catch(e => { console.error('FAIL projects-hub-page-browser:', e && e.stack || e); process.exit(1); });

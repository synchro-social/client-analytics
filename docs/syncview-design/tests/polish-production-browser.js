'use strict';
require('../../../test/helpers/closed-browser');

/*
 * POLISH AUDIT 18 NOV 2026, THE PRODUCTION TAB (docs/qa/polish-2026-11-18/REPORT.md).
 *
 * Fully mocked: invented names only, every network request is answered here or
 * refused. Each block names the audit finding it guards.
 *
 *  1. Renaming an issue: a background redraw must not remove the box being
 *     typed in, and must not save a half-typed name.
 *  2. Right-clicking a comment does not open the issue's menu.
 *  3. Escape on an issue goes back where the person came from.
 *  4. Phone: issue names do not break in the middle of a word, and the page
 *     controls sit on one row.
 *  5. Wording: the tab is called Production, no "Native comment" tag, and the
 *     feedback sentence is hidden when there is no feedback.
 *
 * Run: node docs/syncview-design/tests/polish-production-browser.js
 */

const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');
const { seedStaffGate } = require('../../../qa/staff-gate-seed.js');

const root = path.resolve(__dirname, '..', '..', '..');
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
function serve() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let file = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    file = path.normalize(file).replace(/^([.][\\/])+/, '');
    const full = path.join(root, file);
    if (!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(full).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

let failures = 0;
function expect(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures++; console.error('FAIL polish-production-browser: ' + message); }
}

const NOW = '2026-11-18T12:00:00.000Z';
const MEMBER = { id: 'admin', name: 'Browser Admin', role: 'admin', team: 'video', active: true };
const clients = [{ slug: 'polish-fixture', display_name: 'Polish Fixture', active: true, kind: 'video', linear_project_ids: [{ id: 'project-polish' }] }];
const members = [MEMBER, { id: 'editor', name: 'Browser Editor', role: 'editor', team: 'video', active: true }];
function fixtureRows() {
  return [
    { id: 'vid-1', identifier: 'VID-1', raw_project_id: 'project-polish', client_slug: 'polish-fixture', team: 'video', title: 'Video 1', status: 'in_progress', status_at: NOW, assignee_id: 'editor', due_date: null, created_at: NOW, updated_at: NOW },
    { id: 'gra-1', identifier: 'GRA-1', raw_project_id: 'project-polish', client_slug: 'polish-fixture', team: 'graphics', title: 'Thumbnail 1', status: 'in_progress', status_at: NOW, assignee_id: null, due_date: null, created_at: NOW, updated_at: NOW },
    { id: 'vid-2', identifier: 'VID-2', raw_project_id: 'project-polish', client_slug: 'polish-fixture', team: 'video', title: 'Video 2 — Morning routine walkthrough', status: 'in_progress', status_at: NOW, assignee_id: 'editor', due_date: null, created_at: NOW, updated_at: NOW },
  ];
}

async function openPage(browser, base, viewport, state, phone) {
  const context = await browser.newContext(phone ? { viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport });
  const page = await context.newPage();
  page.on('pageerror', error => state.pageErrors.push(error.message));
  await seedStaffGate(page);
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url.startsWith(base)) return route.continue();
    state.refused.push(url.split('?')[0]);
    return route.abort();
  });
  await page.route('**/functions/v1/key-verify', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, role: 'admin', member: MEMBER }) }));
  await page.route('**/rest/v1/**', route => {
    const url = new URL(route.request().url());
    const table = url.pathname.split('/').pop();
    let rows = [];
    if (table === 'clients') rows = clients;
    else if (table === 'team_members') rows = members;
    else if (table === 'syncview_runtime_flags') {
      const rawKey = String(url.searchParams.get('key') || '');
      const keys = /^in\.\(/.test(rawKey) ? rawKey.replace(/^in\.\(/, '').replace(/\)$/, '').split(',').map(k => k.trim()) : [rawKey.replace(/^eq\./, '')];
      rows = keys.filter(k => k !== 'client_comment_gateway_enabled').map(key => ({ key, value: /clients$/.test(key) ? { clients: ['polish-fixture'] } : { video: 'syncview', graphics: 'syncview' } }));
    } else if (table === 'deliverables' || table === 'production_deliverables_browser_v1') {
      const idFilter = String(url.searchParams.get('id') || '').replace(/^(eq\.|(gte|gt|lt)\..*)/, '');
      rows = idFilter ? state.rows.filter(row => row.id === idFilter) : state.rows;
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) });
  });
  await page.route('**/functions/v1/production-comments*', route => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) {}
    const list = state.comments[body.deliverable_id] || [];
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      ok: true, canonical_thread: true, audience_scope: 'all', total: list.length, has_more: false, next_cursor: null, conversations: [],
      comments: list, feedback: { version: 1, status: 'complete', complete: true, rows: [] },
    }) });
  });
  await page.route('**/functions/v1/production-write', async route => {
    const body = JSON.parse(route.request().postData() || '{}');
    const row = state.rows.find(item => item.id === body.id);
    if (body.action === 'description_read') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, row: row ? { id: row.id, client_slug: row.client_slug, team: row.team, brief: null, updated_at: row.updated_at } : null }) });
    }
    if (body.action) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, complete: true, authority: 'syncview', catalog: [], selected_label_ids: [], selected_labels: [], options: [], assets: [], rows: [] }) });
    state.writes.push(body);
    if (!row) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'not_found' }) });
    if (body.operation === 'title') row.title = String(row.title).split(' — ')[0] + (body.name ? ' — ' + body.name : '');
    row.updated_at = '2026-11-18T12:00:' + String(state.writes.length).padStart(2, '0') + '.000Z';
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, native_committed: true, row: { ...row } }) });
  });
  await page.goto(base + '/?prod=1', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-prod-row="vid-1"]', { timeout: 20000 });
  await page.evaluate(member => {
    _syncviewStaffIdentitySave({ key: 'browser-role-key', role: 'admin', member });
    _syncviewStaffIdentityVerified = true;
    _prodRender();
  }, MEMBER);
  return { context, page };
}

/* What a background read does to the page when it brings something new: the
   whole page is written again. Returns whether the title really is a new node,
   so every check below is known to have run against a real redraw. */
const backgroundRedraw = page => page.evaluate(() => {
  const root = document.getElementById('prodRoot');
  const before = root.querySelector('.prod-detail-title');
  root.__prodKey = '';
  _prodRender();
  return root.querySelector('.prod-detail-title') !== before;
});

(async () => {
  const server = await serve();
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  const state = { rows: fixtureRows(), writes: [], comments: {}, pageErrors: [], refused: [] };
  state.comments['vid-1'] = [{ id: 'c-1', deliverable_id: 'vid-1', author_name: 'Browser Admin', author_id: 'admin', body: 'A note on this video', audience: 'internal', feedback_origin: 'native', created_at: NOW, row_updated_at: NOW, version: 1, can_edit: true, can_delete: true, can_resolve: true }];
  try {
    const { context, page } = await openPage(browser, base, { width: 1280, height: 900 }, state);
    const titleWrites = () => state.writes.filter(w => w.operation === 'title');

    /* ---- 1. rename survives a background redraw ---- */
    console.log('--- rename ---');
    await page.evaluate(() => _prodOpenDeliverable('vid-1'));
    await page.waitForSelector('.prod-detail-title.prod-title-editable');
    await page.waitForTimeout(600);
    await page.click('.prod-detail-title');
    await page.waitForSelector('.prod-title-input');
    await page.keyboard.type('Slow');
    expect(await backgroundRedraw(page), 'the page really was redrawn under the box');
    await page.waitForTimeout(150);
    let box = await page.evaluate(() => { const i = document.querySelector('.prod-title-input'); return i ? { value: i.value, focused: document.activeElement === i, caret: i.selectionStart } : null; });
    expect(!!box, 'the rename box is still there after a background redraw');
    expect(box && box.value === 'Slow', 'what was typed is still in it (' + (box && box.value) + ')');
    expect(box && box.focused && box.caret === 4, 'the caret is still in the box, after the last letter');
    expect(titleWrites().length === 0, 'the redraw saved nothing (' + titleWrites().length + ' title saves)');
    await page.keyboard.type(' typed');
    await backgroundRedraw(page);
    await page.keyboard.type(' name');
    box = await page.evaluate(() => { const i = document.querySelector('.prod-title-input'); return i ? i.value : null; });
    expect(box === 'Slow typed name', 'typing carries on across redraws (' + box + ')');
    expect(titleWrites().length === 0, 'still nothing saved while typing');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('.prod-title-input') && /Slow typed name/.test((document.querySelector('.prod-detail-title') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
    expect(titleWrites().length === 1 && titleWrites()[0].name === 'Slow typed name', 'Enter saves the whole name, once (' + JSON.stringify(titleWrites().map(w => w.name)) + ')');
    expect(/Video 1 — Slow typed name/.test(await page.locator('.prod-detail-title').innerText()), 'the title shows the new name');

    // Escape cancels, saves nothing, and stays on the issue.
    await page.waitForTimeout(400);
    await page.click('.prod-detail-title');
    await page.waitForSelector('.prod-title-input');
    await page.keyboard.type('x');
    await backgroundRedraw(page);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    expect(titleWrites().length === 1, 'Escape in the box saves nothing');
    expect(await page.locator('.prod-detail-title').count() === 1 && !(await page.locator('.prod-title-input').count()), 'Escape closes the box and stays on the issue');
    expect(/Video 1 — Slow typed name/.test(await page.locator('.prod-detail-title').innerText()), 'and the old name is back');

    // The same with no redraw in between (the page skips a redraw whose markup has not changed).
    await page.click('.prod-detail-title');
    await page.waitForSelector('.prod-title-input');
    await page.keyboard.type('y');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    expect(!(await page.locator('.prod-title-input').count()) && (await page.locator('.prod-detail-title').innerText()).trim() === 'Video 1 — Slow typed name', 'Escape with no redraw in between also puts the whole title back');

    // Clicking out still saves (the person's own blur is a save).
    await page.click('.prod-detail-title');
    await page.waitForSelector('.prod-title-input');
    await page.keyboard.press('Control+A');
    await page.keyboard.type('Clicked out');
    await page.locator('.prod-detail-main, .prod-detail-inner').first().click({ position: { x: 5, y: 5 } });
    await page.waitForTimeout(600);
    expect(titleWrites().length === 2 && titleWrites()[1].name === 'Clicked out', 'clicking out of the box saves the name (' + JSON.stringify(titleWrites().map(w => w.name)) + ')');

    // Leaving the issue drops an unfinished name instead of saving it later.
    await page.waitForTimeout(400);
    await page.click('.prod-detail-title');
    await page.waitForSelector('.prod-title-input');
    await page.keyboard.type('abandoned');
    await page.evaluate(() => _prodOpenDeliverable('gra-1'));
    await page.waitForTimeout(400);
    await page.evaluate(() => _prodOpenDeliverable('vid-1'));
    await page.waitForTimeout(400);
    expect(!(await page.locator('.prod-title-input').count()) && titleWrites().length === 2, 'an unfinished name is dropped when another issue is opened');

    /* ---- 2. a right-click on a comment is not a right-click on the issue ---- */
    console.log('--- comment right-click ---');
    await page.waitForSelector('.prod-comment');
    const menuOpen = () => page.evaluate(() => !!document.querySelector('#prodLayer .prod-pop'));
    const commentClick = await page.evaluate(() => {
      const target = document.querySelector('.prod-comment .prod-comment-body') || document.querySelector('.prod-comment');
      const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 300 });
      target.dispatchEvent(ev);
      return { prevented: ev.defaultPrevented };
    });
    expect(!(await menuOpen()), 'right-clicking a comment does not open the issue menu');
    expect(!commentClick.prevented, 'and the browser keeps its own copy menu there');
    await page.locator('.prod-detail-id, .prod-detail-title').first().click({ button: 'right' });
    await page.waitForTimeout(200);
    expect(await menuOpen(), 'right-clicking the issue itself still opens its menu');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    expect(!(await menuOpen()) && await page.locator('.prod-detail-title').count() === 1, 'Escape closes that menu and stays on the issue');

    /* ---- 5. wording ---- */
    console.log('--- wording ---');
    expect((await page.locator('#navProd').innerText()).trim() === 'SyncLinear', 'the tab is called SyncLinear');
    const pills = await page.locator('.prod-comment .prod-comment-pill').allInnerTexts();
    expect(pills.length > 0 && !pills.some(t => /native/i.test(t)), 'a comment written here carries no "Native comment" tag (' + pills.join(', ') + ')');
    expect(await page.locator('.prod-feedback-status').count() === 1, 'an issue with feedback still says what was checked');
    await page.evaluate(() => _prodOpenDeliverable('gra-1'));
    await page.waitForSelector('[data-prod-comment-form="gra-1"], .prod-composer');
    await page.waitForTimeout(700);
    expect(await page.locator('.prod-feedback-status').count() === 0, 'an issue with no feedback shows no sentence about feedback');

    /* ---- 3. Escape and Back return to where the issue was opened from ---- */
    console.log('--- escape and back ---');
    const where = () => page.evaluate(() => document.querySelector('.prod-project-detail') ? 'project' : document.querySelector('.prod-detail') ? 'issue' : document.querySelector('.prod-listwrap, .prod-list') ? 'list' : 'other');
    await page.evaluate(() => _prodOpenProject('polish-fixture'));
    await page.waitForSelector('.prod-project-detail');
    await page.evaluate(() => _prodOpenDeliverable('vid-1'));
    await page.waitForSelector('.prod-detail-title');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    expect(await where() === 'project', 'Escape on an issue opened from a project goes back to the project (' + await where() + ')');
    await page.evaluate(() => _prodOpenDeliverable('vid-1'));
    await page.waitForSelector('.prod-detail-title');
    await page.evaluate(() => _prodOpenDeliverable('vid-2')); // another issue, from this one: one more step
    await page.waitForTimeout(200);
    const back = async () => { await page.locator('.prod-detail-top .prod-icon-btn[data-prod-tip="Back"]').click(); await page.waitForTimeout(300); };
    await back();
    expect(await where() === 'issue' && await page.evaluate(() => _prodOpenRowId()) === 'vid-1', 'the Back arrow goes to the issue that this one was opened from');
    await back();
    expect(await where() === 'project', 'and then back to the project (' + await where() + ')');
    await page.evaluate(() => _prodSetView('list'));
    await page.waitForSelector('[data-prod-row="vid-1"]');
    await page.evaluate(() => _prodOpenDeliverable('vid-1'));
    await page.waitForSelector('.prod-detail-title');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    expect(await where() === 'list', 'an issue opened from the list still goes back to the list (' + await where() + ')');

    /* ---- 4a. desktop: the name gets the free width ---- */
    console.log('--- list names ---');
    await page.evaluate(() => _prodOpenProject('polish-fixture'));
    await page.waitForSelector('.prod-project-issue-row');
    const cut = await page.evaluate(() => Array.from(document.querySelectorAll('.prod-project-issue-row .prod-title b')).filter(b => b.scrollWidth > b.clientWidth + 1).map(b => b.textContent));
    expect(cut.length === 0, 'no issue name is cut short on a wide screen (' + cut.join(', ') + ')');
    await context.close();

    /* ---- 4b. phone ---- */
    console.log('--- phone ---');
    const phone = await openPage(browser, base, { width: 390, height: 844 }, state, true);
    await phone.page.evaluate(() => _prodOpenProject('polish-fixture'));
    await phone.page.waitForSelector('.prod-project-issue-row');
    await phone.page.waitForTimeout(400);
    const ph = await phone.page.evaluate(() => {
      const names = Array.from(document.querySelectorAll('.prod-project-issue-row .prod-title b')).map(b => {
        // one box per line of text: a name broken inside a word has more lines than it has words
        const range = document.createRange(); range.selectNodeContents(b);
        const lines = new Set(Array.from(range.getClientRects()).map(r => Math.round(r.top))).size;
        return { text: b.textContent, lines, words: b.textContent.trim().split(/\s+/).length, wrap: getComputedStyle(b).overflowWrap, share: b.getBoundingClientRect().width / b.parentElement.getBoundingClientRect().width };
      });
      const bar = document.querySelector('.prod-subbar');
      return { on: document.documentElement.classList.contains('fph-on'), names, subbar: bar ? bar.getBoundingClientRect().height : 0, scroll: document.documentElement.scrollWidth - window.innerWidth };
    });
    expect(ph.on, 'the phone layout is on at 390px');
    expect(ph.names.length >= 2 && ph.names.every(n => n.wrap !== 'anywhere' && n.lines <= n.words), 'no issue name breaks in the middle of a word (' + ph.names.map(n => n.text + ':' + n.lines + ' line(s)').join(', ') + ')');
    expect(ph.names.every(n => n.share > 0.9), 'the name has the full width of its line');
    expect(ph.subbar > 0 && ph.subbar <= 70, 'the project page controls sit on one row (' + Math.round(ph.subbar) + 'px)');
    expect(ph.scroll <= 1, 'no sideways scroll');
    await phone.page.evaluate(() => _prodOpenDeliverable('vid-1'));
    await phone.page.waitForSelector('.prod-detail-title');
    await phone.page.waitForTimeout(400);
    const top = await phone.page.evaluate(() => {
      const bar = document.querySelector('.prod-topbar.prod-detail-top');
      const rows = new Set(Array.from(bar.children).filter(c => c.getBoundingClientRect().height > 8).map(c => Math.round((c.getBoundingClientRect().top + c.getBoundingClientRect().bottom) / 2 / 20)));
      return { height: bar.getBoundingClientRect().height, rows: rows.size, hasOpenCard: !!bar.querySelector('.prod-open-card') };
    });
    expect(top.rows <= (top.hasOpenCard ? 2 : 1), 'the issue page controls take ' + (top.hasOpenCard ? 'two rows at most' : 'one row') + ' (' + top.rows + ' rows, ' + Math.round(top.height) + 'px)');
    await phone.context.close();
  } finally {
    expect(state.pageErrors.length === 0, 'no page errors (' + state.pageErrors.slice(0, 2).join(' | ') + ')');
    await browser.close();
    server.close();
  }
  if (failures) { console.error('\npolish-production-browser: ' + failures + ' check(s) failed'); process.exit(1); }
  console.log('\npolish-production-browser: all checks passed');
})().catch(error => { console.error(error && error.stack || error); process.exit(1); });

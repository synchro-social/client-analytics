'use strict';
/*
 * SYNCLINEAR IS REDRAWN IN PLACE (src/index/257, owner, 21 Dec 2026: "everything seems as quick as possible").
 *
 * Every redraw used to write the whole page again: a click that a redraw landed in the middle of was lost, and one change
 * by anybody froze a long list. Now only what differs is written. On the real built page, with a long list and a mocked
 * backend:
 *
 *   1. one changed issue changes one row, and the others stay the very same elements;
 *   2. a press that a redraw lands in the middle of still counts;
 *   3. after many random changes the list on screen is letter by letter what a fresh page would show;
 *   4. a description being typed keeps its text and its caret;
 *   5. back from an issue the list is where it was left;
 *   6. and by hand: right click on a selection, assign, and every one of them is saved.
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');
const { seedStaffGate } = require('../qa/staff-gate-seed.js');

const ROOT = path.resolve(__dirname, '..');
const NOW = '2026-11-18T12:00:00.000000+00:00';
const ROWS = 700;
const MEMBER = { id: 'admin', name: 'Browser Admin', role: 'admin', team: 'video', active: true };
const members = [MEMBER, { id: 'editor', name: 'Browser Editor', role: 'editor', team: 'video', active: true }, { id: 'other', name: 'Browser Other', role: 'editor', team: 'video', active: true }];
const clients = [{ slug: 'paint-fixture', display_name: 'Paint Fixture', active: true, kind: 'video', linear_project_ids: [{ id: 'project-paint' }] }];
const rows = Array.from({ length: ROWS }, (_, i) => ({
  id: 'vid-' + (i + 1), identifier: 'VID-' + (i + 1), raw_project_id: 'project-paint', client_slug: 'paint-fixture', team: 'video', title: 'Video ' + (i + 1) + ' — Name ' + (i + 1),
  status: ['todo', 'in_progress', 'smm_approval'][i % 3], status_at: NOW, assignee_id: 'editor', due_date: '2026-12-' + String(1 + i % 28).padStart(2, '0'), created_at: NOW, updated_at: NOW
}));

let failures = 0;
function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures++; console.error('FAIL prod-page-paint-browser: ' + message); }
}
function serve() {
  const mime = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    const full = path.join(ROOT, path.normalize(name === '/' ? '/index.html' : name));
    if (!full.startsWith(ROOT) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(full)] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

(async () => {
  const server = await serve();
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  const writes = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await seedStaffGate(page);
    const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    await page.route('**/*', route => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
    await page.route('**/functions/v1/key-verify', route => json(route, { ok: true, role: 'admin', member: MEMBER }));
    await page.route('**/rest/v1/**', route => {
      const url = new URL(route.request().url());
      const table = url.pathname.split('/').pop();
      if (table === 'clients') return json(route, clients);
      if (table === 'team_members') return json(route, members);
      if (table === 'syncview_runtime_flags') return json(route, /prod_authority/.test(url.search) ? [{ key: 'prod_authority', value: { video: 'syncview', graphics: 'syncview' } }] : []);
      if (table !== 'deliverables' && table !== 'production_deliverables_browser_v1') return json(route, []);
      const id = String(url.searchParams.get('id') || '').replace(/^eq\./, '');
      const from = Number(url.searchParams.get('offset')) || 0;
      return json(route, id ? rows.filter(row => row.id === id) : rows.slice(from, from + (Number(url.searchParams.get('limit')) || ROWS)));
    });
    await page.route('**/functions/v1/production-comments*', route => json(route, {
      ok: true, canonical_thread: true, audience_scope: 'all', total: 0, has_more: false, next_cursor: null, conversations: [], comments: [],
      feedback: { version: 1, status: 'complete', complete: true, rows: [] }
    }));
    await page.route('**/functions/v1/production-write', route => {
      const body = JSON.parse(route.request().postData() || '{}');
      const row = rows.find(one => one.id === body.id);
      if (body.action === 'assignee_options') return json(route, { ok: true, complete: true, assignees: members.slice(1).map(({ id, name }) => ({ id, name })) });
      if (body.action) {
        return json(route, { ok: true, complete: true, authority: 'syncview', catalog: [], selected_label_ids: [], selected_labels: [], options: [], assets: [], rows: [],
          row: row ? { id: row.id, client_slug: row.client_slug, team: row.team, brief: 'The brief', updated_at: row.updated_at } : null });
      }
      writes.push(body);
      if (body.operation === 'assignee') row.assignee_id = body.assignee_id || null;
      row.updated_at = '2026-11-18T12:00:01.' + String(writes.length).padStart(6, '0') + '+00:00';
      return json(route, { ok: true, native_committed: true, row });
    });
    await page.goto(base + '/?prod=1', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-prod-row="vid-1"]', { timeout: 20000 });
    await page.evaluate(member => {
      _syncviewStaffIdentitySave({ key: 'browser-role-key', role: 'admin', member });
      _syncviewStaffIdentityVerified = true;
      _prodRender();
      // Somebody else's change, the way a live update puts it on the page.
      window.changed = (id, patch) => {
        const list = _prodState.deliverables;
        const at = list.findIndex(row => row.id === id);
        list[at] = Object.assign({}, list[at], patch);
        _prodListsFollow();
        _prodRender();
      };
      window.shown = () => [...document.querySelectorAll('#prodRoot .prod-row[data-prod-row]')];
      // Drawn to the end: the rows off the screen follow in small steps.
      window.drawn = async () => { for (let same = 0, n = -1; same < 4;) { await new Promise(done => setTimeout(done, 60)); const now = shown().length; same = now === n ? same + 1 : 0; n = now; } return shown().length; };
    }, MEMBER);
    ok(await page.evaluate(() => drawn()) === ROWS, 'the whole list is drawn (' + ROWS + ' rows)');

    console.log('1. One change');
    const one = await page.evaluate(async () => {
      const before = shown();
      const words = before.map(row => row.outerHTML);
      changed('vid-2', { title: 'Video 2 — Somebody renamed it' });
      await drawn();
      const after = shown();
      return { same: after.every((row, i) => row === before[i]), other: after.filter((row, i) => row.outerHTML !== words[i]).map(row => row.dataset.prodRow) };
    });
    ok(one.same && one.other.join() === 'vid-2', 'every row is the element it was, and only the changed one reads differently (' + one.other.join() + ')');

    console.log('2. A redraw in the middle of a press');
    const [pressed, beside] = await page.evaluate(() => shown().slice(3, 5).map(row => row.dataset.prodRow));
    const box = await page.locator('[data-prod-row-check="' + pressed + '"]').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.evaluate(id => changed(id, { due_date: '2026-12-31' }), beside);
    await page.mouse.up();
    ok(await page.evaluate(id => _prodState.selected.has(id), pressed), 'the box that was being pressed is ticked');
    await page.evaluate(() => { _prodState.selected.clear(); _prodRender(); });

    console.log('3. Many changes');
    const many = await page.evaluate(async () => {
      let seed = 7;
      const random = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
      for (let i = 0; i < 120; i++) {
        const id = 'vid-' + (1 + random(700));
        changed(id, [
          { status: ['todo', 'in_progress', 'smm_approval', 'approved', 'tweak'][random(5)] }, { due_date: '2026-12-' + String(1 + random(28)).padStart(2, '0') },
          { assignee_id: ['editor', 'other', null][random(3)] }, { title: 'Video ' + i + ' — Changed ' + i }
        ][random(4)]);
        if (i % 10 === 0) await new Promise(done => setTimeout(done, 0));   // some changes land while the rows are still being drawn
      }
      await drawn();
      const root = document.getElementById('prodRoot');
      const words = () => root.querySelector('[data-prod-rows]').outerHTML;
      const patched = words();
      root.innerHTML = '';
      root.__prodKey = '';
      _prodState.adapter = null;
      _prodRender();
      await drawn();
      return { same: patched === words(), rows: shown().length };
    });
    ok(many.same && many.rows > 500, 'the list equals the one a fresh page draws (' + many.rows + ' rows)');

    console.log('4. A description being typed');
    await page.evaluate(() => _prodOpenDeliverable('vid-1'));
    await page.click('[data-prod-desc-click-edit]');
    const rich = '[data-prod-description-control="rich"]';
    await page.waitForSelector(rich);
    await page.click(rich);
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' and half a sen');
    await page.evaluate(selector => { window.typed = document.querySelector(selector); changed('vid-1', { status: 'client_approval' }); }, rich);
    await page.keyboard.type('tence');
    ok(await page.evaluate(selector => document.querySelector(selector) === typed && /The brief and half a sentence$/.test(typed.innerText.trim()), rich),
      'somebody else\'s change of status leaves the text and the caret alone');
    await page.keyboard.press('Escape');

    console.log('5. Back to the list');
    await page.evaluate(() => { _prodSetView('list'); });
    await page.evaluate(() => drawn());
    await page.evaluate(() => { document.querySelector('.prod-listwrap').scrollTop = 6000; });
    await page.waitForTimeout(100);
    await page.evaluate(() => { const row = shown().find(one => one.getBoundingClientRect().top > 200); window.left = row.getBoundingClientRect().top; window.leftId = row.dataset.prodRow; _prodOpenDeliverable(leftId); });
    await page.waitForSelector('.prod-detail-title');
    await page.click('.prod-detail-top .prod-icon-btn[aria-label="Back"]');
    ok(await page.evaluate(() => Math.abs(shown().find(row => row.dataset.prodRow === leftId).getBoundingClientRect().top - left) < 2), 'the row that was opened is where it was');

    console.log('6. A selection, by hand');
    const ids = await page.evaluate(() => shown().filter(row => { const { top } = row.getBoundingClientRect(); return top > 150 && top < 700; }).slice(0, 8).map(row => row.dataset.prodRow));
    for (const id of ids) await page.click('[data-prod-row-check="' + id + '"]');
    await page.click('.prod-row[data-prod-row="' + ids[3] + '"]', { button: 'right' });
    await page.click('#prodLayer [data-prod-ctx="assign"]');
    await page.click('#prodLayer [data-prod-pick]:has-text("Browser Other")');
    ok(await page.evaluate(list => list.every(id => _prodIssue(id).assignee === 'other'), ids), 'eight issues show the new person at the click');
    await page.waitForFunction(() => /8 issues updated/.test((document.getElementById('prodToast') || {}).textContent || ''), null, { timeout: 10000 }).catch(() => {});
    const saved = writes.filter(body => body.operation === 'assignee');
    ok(saved.length === 8 && ids.every(id => rows.find(row => row.id === id).assignee_id === 'other'), 'and all eight are saved (' + saved.length + ')');
    ok(errors.length === 0, 'no errors on the page (' + errors.join(' | ') + ')');
  } finally {
    await browser.close();
    server.close();
  }
  console.log(failures ? '\nprod-page-paint-browser: ' + failures + ' FAILED' : '\nprod-page-paint-browser: all checks passed');
  process.exit(failures ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });

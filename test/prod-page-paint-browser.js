'use strict';
require('./helpers/closed-browser');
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
 *   5. it is saved when it is left (owner, 22 Dec 2026), except by Cancel, and somebody else's text is not written over;
 *   6. back from an issue the list is where it was left;
 *   7. and by hand: right click on a selection, assign, and every one of them is saved;
 *   8. the page opened on a dropped line keeps the saved list and catches up by itself, and an issue saved around a refresh
 *      is asked for by name when neither list read brought it.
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
  status: ['todo', 'in_progress', 'smm_approval'][i % 3], status_at: NOW, brief: 'The brief', assignee_id: 'editor', due_date: '2026-12-' + String(1 + i % 28).padStart(2, '0'), created_at: NOW, updated_at: NOW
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
  const line = { dead: false, between: '', finishedMs: 0 };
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
      if (line.dead && table === 'syncview_runtime_flags') return route.abort();
      if (table === 'syncview_runtime_flags') return json(route, /prod_authority/.test(url.search) ? [{ key: 'prod_authority', value: { video: 'syncview', graphics: 'syncview' } }] : []);
      if (table !== 'deliverables' && table !== 'production_deliverables_browser_v1') return json(route, []);
      if (line.dead) return route.abort();
      const asked = String(url.searchParams.get('id') || '').match(/[a-z]+-\d+/g);
      const from = Number(url.searchParams.get('offset')) || 0;
      if (line.finishedMs) {   // the unfinished issues at once, the finished ones later, as on the site
        const finished = /^in\./.test(url.searchParams.get('status') || '');
        if (asked) return json(route, rows.filter(row => asked.includes(row.id)));
        const part = rows.filter(row => (row.status === 'posted') === finished).slice(from, from + (Number(url.searchParams.get('limit')) || ROWS));
        setTimeout(() => json(route, part).catch(() => {}), finished ? line.finishedMs : 0);
        return undefined;
      }
      return json(route, asked ? rows.filter(row => asked.includes(row.id)) : rows.filter(row => row.id !== line.between).slice(from, from + (Number(url.searchParams.get('limit')) || ROWS)));
    });
    await page.route('**/functions/v1/production-comments*', route => json(route, {
      ok: true, canonical_thread: true, audience_scope: 'all', total: 0, has_more: false, next_cursor: null, conversations: [], comments: [],
      feedback: { version: 1, status: 'complete', complete: true, rows: [] }
    }));
    await page.route('**/functions/v1/production-write', async route => {
      const body = JSON.parse(route.request().postData() || '{}');
      while (line.hold && !body.action) await new Promise(done => setTimeout(done, 50));
      const row = rows.find(one => one.id === body.id);
      if (body.action === 'assignee_options') return json(route, { ok: true, complete: true, assignees: members.slice(1).map(({ id, name }) => ({ id, name })) });
      if (body.action) {
        return json(route, { ok: true, complete: true, authority: 'syncview', catalog: [], selected_label_ids: [], selected_labels: [], options: [], assets: [], rows: [],
          row: row ? { id: row.id, client_slug: row.client_slug, team: row.team, brief: row.brief, updated_at: row.updated_at } : null });
      }
      writes.push(body);
      if (line.strict && body.expected_updated_at !== row.updated_at) return json(route, { ok: false, error: 'write_conflict', conflict: true, row }, 409);
      if (body.operation === 'description') row.brief = body.description;
      if (body.operation === 'due') row.due_date = body.due_date;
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

    console.log('5. Leaving a description');
    const texts = () => writes.filter(body => body.operation === 'description');
    const landed = async count => { for (let i = 0; i < 50 && texts().length < count; i++) await page.waitForTimeout(100); return texts().length === count; };
    const write = async words => {
      if (!await page.locator(rich).count()) await page.click('[data-prod-desc-click-edit]');
      await page.waitForSelector(rich);
      await page.evaluate(selector => { const editor = document.querySelector(selector); if (!editor.contains(document.activeElement)) editor.focus(); }, rich);
      await page.keyboard.press('Control+End');
      await page.keyboard.type(words);
    };
    const elsewhere = () => page.click('.prod-detail-title', { position: { x: 2, y: 2 } });
    const brief = id => rows.find(row => row.id === id).brief;
    await page.keyboard.press('Escape');
    ok(await landed(1) && brief('vid-1') === 'The brief and half a sentence', 'Escape saves it');
    await write('.');
    await elsewhere();
    ok(await page.locator(rich).count() === 0 && await landed(2) && brief('vid-1') === 'The brief and half a sentence.', 'a click elsewhere saves it');
    await write(' No.');
    await page.click('[data-prod-description-control="cancel"]');
    await write('');
    await elsewhere();
    await page.waitForTimeout(400);
    ok(texts().length === 2 && !/No\./.test(await page.innerText('.prod-description-body')), 'Cancel throws it away, and an editor nothing was written in sends nothing');
    await write('');
    await page.keyboard.press('Control+a');
    await page.click('#prodDescBar [data-cmd="bold"]');
    await page.click('#prodDescBar [data-cmd="list"]');
    await page.evaluate(() => { _prodOpenDeliverable('vid-2'); });
    ok(await landed(3) && brief('vid-1') === '- **The brief and half a sentence.**' && brief('vid-2') === 'The brief', 'the bar over the marked words formats them twice in a row, and opening another issue saves them on the first');

    console.log('6. Back to the list');
    await page.evaluate(() => { _prodSetView('list'); });
    await page.evaluate(() => drawn());
    await page.evaluate(() => { document.querySelector('.prod-listwrap').scrollTop = 6000; });
    await page.waitForTimeout(100);
    await page.evaluate(() => { const row = shown().find(one => one.getBoundingClientRect().top > 200); window.left = row.getBoundingClientRect().top; window.leftId = row.dataset.prodRow; _prodOpenDeliverable(leftId); });
    await page.waitForSelector('.prod-detail-title');
    await page.click('.prod-detail-top .prod-icon-btn[aria-label="Back"]');
    ok(await page.evaluate(() => Math.abs(shown().find(row => row.dataset.prodRow === leftId).getBoundingClientRect().top - left) < 2), 'the row that was opened is where it was');

    console.log('7. A selection, by hand');
    const ids = await page.evaluate(() => shown().filter(row => { const { top } = row.getBoundingClientRect(); return top > 150 && top < 700; }).slice(0, 8).map(row => row.dataset.prodRow));
    for (const id of ids) await page.click('[data-prod-row-check="' + id + '"]');
    await page.click('.prod-row[data-prod-row="' + ids[3] + '"]', { button: 'right' });
    await page.click('#prodLayer [data-prod-ctx="assign"]');
    await page.click('#prodLayer [data-prod-pick]:has-text("Browser Other")');
    ok(await page.evaluate(list => list.every(id => _prodIssue(id).assignee === 'other'), ids), 'eight issues show the new person at the click');
    await page.waitForFunction(() => /8 issues updated/.test((document.getElementById('prodToast') || {}).textContent || ''), null, { timeout: 10000 }).catch(() => {});
    const saved = writes.filter(body => body.operation === 'assignee');
    ok(saved.length === 8 && ids.every(id => rows.find(row => row.id === id).assignee_id === 'other'), 'and all eight are saved (' + saved.length + ')');

    console.log('8. A dropped line, and a refresh around a save');
    const listed = () => page.evaluate(() => ({ rows: document.querySelectorAll('.prod-row').length, error: !!document.querySelector('.prod-error'), live: _prodState.loaded && !_prodState.fromCache }));
    const live = () => page.waitForFunction(() => window._prodState && _prodState.loaded && !_prodState.fromCache && !_prodState.terminalTailPending && document.querySelector('.prod-row'), null, { timeout: 15000 }).then(() => true, () => false);
    await page.waitForTimeout(3000);   // the saved copy is written in a quiet moment
    line.dead = true;
    await page.goto(base + '/?prod=1', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window._prodState && (_prodState.error || _prodState.lastSyncError), null, { timeout: 15000 }).catch(() => {});
    const kept = await listed();
    ok(kept.rows > 5 && !kept.error && !kept.live, 'the saved list stays on screen when the live read does not arrive ' + JSON.stringify(kept));
    line.dead = false;
    await page.evaluate(() => { window.dispatchEvent(new Event('online')); });
    ok(await live(), 'and it catches up by itself when the line is back');
    line.between = ids[0];
    await page.goto(base + '/?prod=1', { waitUntil: 'domcontentloaded' });
    ok(await live() && await page.waitForFunction(id => !!_prodIssue(id), ids[0], { timeout: 5000 }).then(() => true, () => false), 'an issue saved a moment ago is there although no list brought it');

    console.log('9. The Posted sub-issues of an open batch');
    Object.assign(rows[599], { linear_issue_uuid: 'lin-600' });
    rows.slice(600, 606).forEach((row, i) => Object.assign(row, { raw_issue_parent_id: 'lin-600', status: i < 2 ? 'posted' : 'todo' }));
    line.finishedMs = 900;
    await page.addInitScript(() => {
      window.seen = [];
      const look = () => {
        const n = document.querySelectorAll('#prodRoot .prod-subissue-row').length;
        if (n !== window.seen[window.seen.length - 1]) window.seen.push(n);
        if (n === 6 && window.fromSaved === undefined) window.fromSaved = _prodState.fromCache;
      };
      new MutationObserver(look).observe(document, { childList: true, subtree: true });
    });
    const whole = () => page.waitForFunction(() => window._prodState && _prodState.terminalTailLoadedAt && !_prodState.terminalTailPending && !_prodState.refreshing && document.querySelectorAll('#prodRoot .prod-subissue-row').length, null, { timeout: 15000 });
    await page.goto(base + '/?prod=1&d=VID-600', { waitUntil: 'domcontentloaded' });
    await whole();
    await page.waitForTimeout(3000);
    await page.goto(base + '/?prod=1&d=VID-600', { waitUntil: 'domcontentloaded' });
    await whole();
    const opened = await page.evaluate(() => [window.fromSaved, window.seen.filter(Boolean)]);
    ok(opened[0] === true && opened[1].pop() === 6, 'after a refresh they come from the saved copy, before anything is read, so no row moves down under the mouse ' + JSON.stringify(opened));
    rows[600].title = 'Video 601 — Renamed elsewhere';
    rows[601].id = 'gone';   // this one was deleted
    rows[601].raw_issue_parent_id = '';
    const refreshed = await page.evaluate(() => {
      window.seen = [];
      _prodState.terminalTailFullAt = 1;   // the hourly full read is due
      _prodState.terminalTailLoadedAt = 0;
      _prodManualRefresh();
      return _prodState.refreshing;
    });
    await whole();
    const after = await page.evaluate(() => ({ seen: window.seen.filter(Boolean), title: _prodIssue('vid-601').title, gone: !!_prodIssue('vid-602') }));
    ok(refreshed && after.seen.every(n => n >= 5) && after.seen[after.seen.length - 1] === 5, 'and they stay during a Refresh ' + JSON.stringify([refreshed, after.seen]));
    ok(/Renamed elsewhere/.test(after.title) && !after.gone, 'which still brings what changed, and drops what was deleted');

    console.log('10. Two people in one description');
    line.strict = true;
    let clock = 0;
    const third = rows.find(row => row.id === 'vid-3');
    const theirs = words => Object.assign(third, { brief: words, updated_at: '2026-11-18T13:00:0' + (++clock) + '.000001+00:00' });
    const notice = '[data-prod-description-write-error]';
    const warned = async () => await page.waitForFunction(selector => /changed elsewhere/.test((document.querySelector(selector) || {}).textContent || ''), notice, { timeout: 6000 }).then(() => true, () => false)
      && await page.locator(notice + ' button:has-text("Use theirs")').count() === 1;
    const inside = () => page.innerText(rich);
    const shelved = () => page.evaluate(() => Object.keys(localStorage).filter(key => key.includes('vid-3') && key.includes('description')).map(key => localStorage.getItem(key)).join());
    const sent = texts().length;
    const quiet = async () => { await page.waitForTimeout(500); return texts().length === sent && /^Theirs/.test(third.brief); };
    await page.evaluate(() => { _prodOpenDeliverable('vid-3'); });
    await page.waitForSelector('[data-prod-desc-click-edit]');
    await write(' and mine');
    theirs('Theirs');
    await page.evaluate(() => { _prodRefreshDescription('vid-3'); });
    ok(await warned(), 'the one who is still writing is told that the text changed');
    ok(/^Theirs$/.test((await page.locator('[data-prod-description-theirs]').innerText()).replace(/^The version saved now\s*/i, '').trim()), 'and sees the other text under their own, before choosing');
    await elsewhere();
    ok(await page.locator(rich).count() === 0 && await quiet() && /Theirs/.test(await page.innerText('.prod-description-body')), 'leaving sends nothing: theirs is on the page, mine is a draft');
    await page.click('[data-prod-description-control="edit"]');
    ok(await warned() && /and mine/.test(await inside()), 'Edit brings mine back, and the notice with it');
    await write(' more');
    ok(await warned(), 'typing does not take it away');
    await elsewhere();
    ok(await quiet() && /mine more/.test(await shelved()), 'and leaving again still sends nothing');
    await page.goto(base + '/?prod=1&d=VID-3', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(rich, { timeout: 15000 });
    ok(await warned() && /mine more/.test(await inside()), 'so it is after a refresh, or in a new tab');
    await write('!');
    await page.keyboard.press('Escape');
    ok(await quiet() && /mine more!/.test(await shelved()), 'where leaving sends nothing either');
    await page.click('[data-prod-description-control="edit"]');
    await warned();
    await page.click(notice + ' button');
    ok(await quiet() && !(await shelved()) && /^Theirs$/.test((await page.innerText('.prod-description-body')).trim()), 'Use theirs ends it');
    ok(await page.locator('[data-prod-description-theirs]').count() === 0, 'and the second copy goes with it');
    await write(' plus');
    theirs('Theirs again');   // this page has not heard of it
    await elsewhere();
    await page.waitForFunction(selector => /Somebody else just changed this description/.test((document.querySelector(selector) || {}).textContent || ''), notice, { timeout: 6000 }).catch(() => {});
    ok(third.brief === 'Theirs again' && /Theirs plus/.test(await inside()), 'a save on an older text is refused, and mine is back in the editor');
    await page.goto(base + '/?prod=1&d=VID-3', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(rich, { timeout: 15000 });
    ok(await warned(), 'that is remembered across a refresh too');
    await write('.');
    await elsewhere();
    await page.waitForTimeout(500);
    ok(third.brief === 'Theirs again', 'and leaving does not replace theirs');
    await page.click('[data-prod-description-control="edit"]');
    await warned();
    await page.click('[data-prod-description-control="save"]');
    for (let i = 0; i < 40 && third.brief === 'Theirs again'; i++) await page.waitForTimeout(100);
    ok(third.brief === 'Theirs plus.' && !(await shelved()), 'Save, pressed under the notice, does');
    await page.waitForFunction(() => !document.querySelector('[data-prod-freshness="unsaved"]'));
    await write(' One');
    await page.evaluate(() => { const key = Object.keys(localStorage).find(one => one.includes('vid-3') && one.includes('description')); localStorage.setItem(key, JSON.stringify(Object.assign(JSON.parse(localStorage.getItem(key)), { t: 'From the other tab' }))); });
    await elsewhere();
    for (let i = 0; i < 40 && !/One/.test(third.brief); i++) await page.waitForTimeout(100);
    ok(/One$/.test(third.brief) && /From the other tab/.test(await shelved()), 'what another tab is writing in the same description stays when this one saves');
    await page.evaluate(() => { Object.keys(localStorage).filter(key => key.includes('vid-3') && key.includes('description')).forEach(key => localStorage.removeItem(key)); });
    line.hold = true;
    await write(' Two');
    await elsewhere();
    await page.click('[data-prod-description-control="edit"]');
    await page.waitForSelector(rich);
    theirs('Theirs, third');
    line.hold = false;
    await page.waitForFunction(selector => /Somebody else just changed this description/.test((document.querySelector(selector) || {}).textContent || ''), notice, { timeout: 8000 }).catch(() => {});
    ok(third.brief === 'Theirs, third' && /One Two/.test(await inside()), 'an editor opened again during a save keeps the text when that save is refused');
    await page.click('[data-prod-description-control="cancel"]');
    line.strict = false;

    console.log('11. Writing: links, bold, and everything at once');
    const words = text => page.evaluate(text => {   // marks these words, as a mouse does
      const walker = document.createTreeWalker(document.querySelector('[data-prod-description-control="rich"]'), NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const at = walker.currentNode.nodeValue.indexOf(text);
        if (at >= 0) { getSelection().setBaseAndExtent(walker.currentNode, at, walker.currentNode, at + text.length); return; }
      }
      throw new Error('not in the editor: ' + text);
    }, text);
    const draft = () => page.evaluate(() => _prodState.descriptions.get(_prodOpenRowId()).draft);
    const editing = async (id, brief) => {
      rows.find(row => row.id === id).brief = brief;
      await page.evaluate(id => { _prodOpenDeliverable(id); }, id);
      await page.waitForSelector('[data-prod-desc-click-edit]');
      await page.click('[data-prod-description-control="edit"]');
      await page.waitForSelector(rich);
      await page.locator(rich).focus();
    };
    const cancel = () => page.click('[data-prod-description-control="cancel"]');
    await editing('vid-14', 'one two three four');
    await words('three ');   // a double click marks the space as well
    await page.waitForSelector('#prodDescBar:not([hidden])');
    await page.click('#prodDescBar [data-cmd="link"]');
    const linkBox = await page.evaluate(() => {
      const look = selector => { const style = getComputedStyle(document.querySelector('#prodDescLinkPop' + selector)); return [style.backgroundColor, style.color]; };
      return { card: look(''), apply: look(' .prod-linkpop-apply') };
    });
    const solid = colour => /^rgb\(/.test(colour);
    ok(solid(linkBox.card[0]) && solid(linkBox.apply[0]) && linkBox.apply[0] !== linkBox.card[0] && linkBox.apply[0] !== linkBox.apply[1], 'the link box is solid and its Apply button can be read (' + JSON.stringify(linkBox) + ')');
    await page.keyboard.type('example.com/a');
    await page.keyboard.press('Enter');
    ok(await draft() === 'one two [three](https://example.com/a) four', 'a link keeps the space after its word (' + await draft() + ')');
    await words('two');
    await page.waitForSelector('#prodDescBar:not([hidden])');
    await page.click('#prodDescBar [data-cmd="bold"]');
    await page.click('#prodDescBar [data-cmd="link"]');
    await page.keyboard.type('example.com/b');
    await page.keyboard.press('Enter');
    ok(await draft() === 'one **[two](https://example.com/b)** [three](https://example.com/a) four', 'and a bold word stays bold (' + await draft() + ')');
    await page.keyboard.press('End');
    await page.keyboard.type(' ');
    await page.keyboard.press('Control+b');
    await page.keyboard.type('abc');
    await page.keyboard.press('Control+b');
    await page.keyboard.type(' de');
    ok(/four \*\*abc\*\* de$/.test(await draft()), 'typing after Ctrl+B comes out in its order (' + await draft() + ')');
    await cancel();
    for (const [id, brief, typed] of [['vid-15', '- one bullet', '- new'], ['vid-16', '- one\n- two', '- new'], ['vid-17', 'text\n- two', 'new'], ['vid-18', '- [a](https://example.com/)', '- new']]) {
      await editing(id, brief);
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Delete');
      const empty = (await draft()).replace(/^- $/, '') === '';
      await page.keyboard.press('Control+z');
      const back = await draft() === brief;
      await page.keyboard.press('Control+a');
      await page.keyboard.type('new');
      ok(empty && back && await draft() === typed, 'select all, then Delete, undo or typing: ' + JSON.stringify(brief) + ' (' + [empty, back, JSON.stringify(await draft())].join(', ') + ')');
      if (id === 'vid-15') {
        await page.keyboard.press('Control+a');
        await page.keyboard.press('Delete');
        await elsewhere();
        for (let i = 0; i < 40 && rows.find(row => row.id === id).brief; i++) await page.waitForTimeout(100);
        ok(rows.find(row => row.id === id).brief === '', 'a bullet with nothing in it is saved as no description');
      } else await cancel();
    }

    console.log('12. A typed date, and no internet');
    await page.click('[data-prod-prop="due"]');
    await page.waitForSelector('.prod-pop [data-prod-search]:focus');
    await page.keyboard.type('Dec 24 2026');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    ok(await page.locator('.prod-pop').count() === 0, 'Enter on a typed date closes the box for good');
    for (let i = 0; i < 40 && rows.find(row => row.id === 'vid-18').due_date !== '2026-12-24'; i++) await page.waitForTimeout(100);
    line.dead = true;
    await page.evaluate(() => _prodRefreshAuthority({ silent: true }));
    ok(await page.evaluate(() => _prodWriteGateText(_prodIssue('vid-18'), 'status')) === '', 'half a minute without internet does not switch editing off');
    line.dead = false;
    ok(errors.length === 0, 'no errors on the page (' + errors.join(' | ') + ')');
  } finally {
    await browser.close();
    server.close();
  }
  console.log(failures ? '\nprod-page-paint-browser: ' + failures + ' FAILED' : '\nprod-page-paint-browser: all checks passed');
  process.exit(failures ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });

'use strict';
/*
 * SYNCLINEAR AFTER THE BIG CHECK (22 Dec 2026, OPEN_REPAIRS 921), on the real built page with a mocked backend:
 *   1. under a client the posts are quiet headings, newest first, and a post with nothing left to do is not on Active;
 *   2. X ticks the row the keyboard is on, also when others are ticked, and J goes on after a group is closed;
 *   3. undo takes back a heading, a list and letters one step at a time, and redo brings them back;
 *   4. words left unsaved in a description say so on the page;
 *   5. "too many threads" is said in one line, what is on screen stays, and the thread comes by itself;
 *   6. a double click on Delete under a comment only asks;
 *   7. on a phone, status, person and date stand under the title and work, and the labels are in the menu;
 *   8. J and K step through the sub-issues of a post (31 Dec 2026).
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffGate } = require('../qa/staff-gate-seed.js');

const NOW = '2026-11-18T12:00:00.000000+00:00';
const MEMBER = { id: 'admin', name: 'Browser Admin', role: 'admin', team: 'video', active: true };
const members = [MEMBER, { id: 'editor', name: 'Browser Editor', role: 'editor', team: 'video', active: true }];
const client = (slug, name) => ({ slug, display_name: name, active: true, kind: 'video', linear_project_ids: [{ id: 'project-' + slug }] });
const batch = (id, slug, name, at) => ({ id, client_slug: slug, team: 'video', name, status: 'active', created_at: at, updated_at: at });
const item = (n, slug, batch_id, status, title) => ({ id: 'vid-' + n, identifier: 'VID-' + n, raw_project_id: 'project-' + slug, client_slug: slug, batch_id, team: 'video', title, status, status_at: NOW, brief: 'The brief',
  assignee_id: 'editor', due_date: '2026-12-10', created_at: NOW, updated_at: NOW });
const fresh = () => ({
  clients: [client('fixture-one', 'Fixture One'), client('fixture-two', 'Fixture Two')],
  batches: [batch('bat-old', 'fixture-one', 'Fixture One 1 Oct 2026', '2026-10-01T10:00:00Z'), batch('bat-new', 'fixture-one', 'Fixture One 9 Nov 2026', '2026-11-09T10:00:00Z'),
    batch('bat-done', 'fixture-one', 'Fixture One 2 Sep 2026', '2026-09-02T10:00:00Z')],
  deliverables: [item(1, 'fixture-one', 'bat-old', 'todo', 'Old one'), item(2, 'fixture-one', 'bat-new', 'todo', 'New one'), item(3, 'fixture-one', 'bat-new', 'in_progress', 'New two'),
    item(4, 'fixture-one', 'bat-new', 'approved', 'New three, done'), item(5, 'fixture-one', 'bat-done', 'approved', 'Finished'), item(6, 'fixture-two', null, 'todo', 'On its own')],
});

let failures = 0;
const ok = (value, message) => { console.log((value ? '  ok  ' : 'FAIL  ') + message); if (!value) failures++; };
const sleep = ms => new Promise(done => setTimeout(done, ms));

(async () => {
  const server = await serveStatic(), base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const errors = [];
  async function open(address, phone, editor) {
    const data = fresh(), t = { writes: [], commentCalls: [], busy: 0, deletes: 0, comments: [{ id: 'c1', deliverable_id: 'vid-2', component: 'video', body: 'A note to delete', author_name: 'Browser Admin', author_id: 'admin', audience: 'internal', feedback_origin: 'native', native_comment_id: 'n_c1',
      created_at: NOW, updated_at: NOW, row_updated_at: NOW, source_created_at: NOW, source_updated_at: NOW, version: 1, can_edit: true, can_delete: true, can_resolve: true }] };
    const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 } });
    const page = t.page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await seedStaffGate(page);
    // An editor's own browser: their sign-in is already there when the page opens.
    if (editor) await page.addInitScript(identity => localStorage.setItem('syncview_staff_identity_v1', JSON.stringify(identity)), { key: 'browser-role-key', role: 'creative', member: members[1], verified_at: new Date().toISOString() });
    const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
    await page.route('**/*', route => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
    await page.route('**/functions/v1/key-verify', route => json(route, editor ? { ok: true, role: 'creative', member: members[1] } : { ok: true, role: 'admin', member: MEMBER }));
    await page.route('**/rest/v1/**', route => {
      const url = new URL(route.request().url()), table = url.pathname.split('/').pop(), from = Number(url.searchParams.get('offset')) || 0;
      if (table === 'team_members') return json(route, members);
      if (table === 'syncview_runtime_flags') return json(route, /prod_authority/.test(url.search) ? [{ key: 'prod_authority', value: { video: 'syncview', graphics: 'syncview' } }] : []);
      const rows = table === 'production_deliverables_browser_v1' ? data.deliverables : data[table];
      if (!rows || from) return json(route, []);
      const asked = String(url.searchParams.get('id') || '').match(/(?:vid|bat)-\w+/g);
      return json(route, asked ? rows.filter(row => asked.includes(row.id)) : rows);
    });
    await page.route('**/functions/v1/production-comments*', route => {
      t.commentCalls.push(Date.now());
      if (t.busy > 0) { t.busy--; return json(route, { ok: false, error: 'rate_limited' }, 429); }
      return json(route, { ok: true, canonical_thread: true, audience_scope: 'all', total: t.comments.length, has_more: false, next_cursor: null, conversations: [], comments: t.comments, feedback: { version: 1, status: 'complete', complete: true, rows: [] } });
    });
    await page.route('**/functions/v1/production-write', route => {
      const body = JSON.parse(route.request().postData() || '{}'), row = data.deliverables.find(one => one.id === body.id);
      if (body.action === 'assignee_options') return json(route, { ok: true, complete: true, assignees: members.slice(1).map(({ id, name }) => ({ id, name })) });
      if (body.action) return json(route, { ok: true, complete: true, authority: 'syncview', catalog: [{ id: 'l1', name: 'Rush', color: '#d33' }], selected_label_ids: [], selected_labels: [], options: [], assets: [], rows: [],
        row: row ? { id: row.id, client_slug: row.client_slug, team: row.team, brief: row.brief, updated_at: row.updated_at } : null });
      t.writes.push(body);
      if (body.operation === 'description') row.brief = body.description;
      if (body.operation === 'due') row.due_date = body.due_date;
      if (body.operation === 'status') row.status = body.status;
      if (row) row.updated_at = '2026-11-18T12:00:01.' + String(t.writes.length).padStart(6, '0') + '+00:00';
      return json(route, { ok: true, native_committed: true, row });
    });
    await page.goto(base + address, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof _prodRender === 'function' && document.querySelector('#prodRoot'), null, { timeout: 20000 });
    if (!editor) await page.evaluate(member => { _syncviewStaffIdentitySave({ key: 'browser-role-key', role: 'admin', member }); _syncviewStaffIdentityVerified = true; _prodRender(); }, MEMBER);
    t.close = () => ctx.close();
    return t;
  }
  const words = page => page.evaluate(() => [...document.querySelectorAll('#prodRoot [data-prod-post-head], #prodRoot .prod-row[data-prod-row]')].map(el => el.dataset.prodPostHead ? '#' + el.dataset.prodPostHead : el.dataset.prodRow));
  try {
    console.log('1. A calmer list');
    let t = await open('/?prod=1'), page = t.page;
    await page.waitForSelector('[data-prod-row="vid-1"]', { timeout: 20000 });
    await page.evaluate(() => { _prodState.groupBy = 'client'; _prodRender(); });
    await page.waitForSelector('[data-prod-post-head]', { timeout: 8000 }).catch(() => {});
    const list = await words(page);
    ok(list.join() === '#bat-new,vid-2,vid-3,#bat-old,vid-1,vid-6' || list.join() === '#bat-new,vid-3,vid-2,#bat-old,vid-1,vid-6', 'the newest post first, each with its own videos under it, and no finished post (' + list.join() + ')');
    const head = (await page.innerText('[data-prod-post-head="bat-new"]')).replace(/\s+/g, ' ');
    ok(/^9 Nov 2026/.test(head) && /1 of 3 done/.test(head), 'its heading says the day and how far it is, without the client\'s name again (' + head + ')');
    await page.evaluate(() => { _prodState.tab = 'all'; _prodRender(); }); await sleep(400);
    ok((await words(page)).includes('#bat-done'), 'the finished one is on All');
    await page.evaluate(() => { _prodState.tab = 'active'; _prodRender(); }); await sleep(400);

    console.log('2. The keyboard');
    const ticked = () => page.evaluate(() => [..._prodState.selected].sort().join());
    await page.mouse.move(5, 5);
    await page.keyboard.press('j'); await page.keyboard.press('x'); await page.keyboard.press('j'); await page.keyboard.press('x');
    ok((await ticked()).split(',').length === 2, 'X, J, X ticks two rows (' + await ticked() + ')');
    await page.keyboard.press('Escape');
    await page.locator('#prodRoot [data-prod-group]').first().click();
    await sleep(300);
    await page.keyboard.press('j');
    ok(!!await page.evaluate(() => _prodState.focusRow), 'J still walks the rows after a group is closed');
    await t.close();

    console.log('3. Undo in a description');
    t = await open('/?prod=1&d=vid-2'); page = t.page;
    await page.waitForFunction(() => typeof _prodOpenDeliverable === 'function');
    await page.evaluate(() => _prodOpenDeliverable('vid-2'));
    const rich = '[data-prod-description-control="rich"]';
    const edit = async () => { await page.waitForSelector('[data-prod-description="vid-2"]', { timeout: 15000 }); await sleep(600); await page.evaluate(() => _prodBeginDescriptionEdit('vid-2')); await page.waitForSelector(rich, { timeout: 8000 }); await page.click(rich); await page.keyboard.press('Control+End'); };
    const text = () => page.evaluate(sel => { const el = document.querySelector(sel); return _prodDescRichSerialize(el); }, rich);
    await edit();
    await page.keyboard.press('Enter');
    await page.keyboard.type('Two', { delay: 20 });
    await sleep(1100);
    const before = await text();
    await page.keyboard.press('Shift+Home');
    await page.locator('.cal-native-desc-bar button[data-cmd="heading"]:visible').click();
    const headed = await text();
    ok(headed !== before && /#+ Two/.test(headed), 'a line becomes a heading (' + JSON.stringify(headed) + ')');
    for (let i = 0; i < 4 && await text() !== before; i++) await page.keyboard.press('Control+z');
    ok(await text() === before, 'undo takes the heading back and leaves the words (' + JSON.stringify(await text()) + ')');
    await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
    ok(!/Two/.test(await text()), 'and then the words');
    for (let i = 0; i < 9 && await text() !== headed; i++) await page.keyboard.press('Control+Shift+z');
    ok(await text() === headed, 'redo brings both back (' + JSON.stringify(await text()) + ')');

    console.log('4. Words left unsaved');
    await sleep(1200);   // the draft is written a moment after the last letter
    await t.page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof _prodOpenDeliverable === 'function');
    await page.evaluate(() => _prodOpenDeliverable('vid-2'));
    const kept = await page.waitForSelector('[data-prod-description-kept]', { timeout: 10000 }).catch(() => null);
    if (kept) { ok(/is not saved yet/.test(await kept.innerText()), 'the description says a text is not saved yet'); await kept.$eval('button', b => b.click()); }
    await page.waitForSelector(rich, { timeout: 8000 });
    ok(await text() === headed, 'after a refresh the words are one press away, or open already (' + (kept ? 'one press' : 'open') + ')');
    await t.close();

    console.log('5. Too many threads');
    t = await open('/?prod=1'); page = t.page; t.busy = 1;
    await page.clock.install();
    await page.evaluate(() => _prodOpenDeliverable('vid-2'));
    await page.waitForSelector('[data-prod-comments-state="busy"]', { timeout: 8000 }).catch(() => {});
    ok(await page.locator('[data-prod-comments-state="busy"]').count() === 1 && !/HTTP|429/.test(await page.innerText('#prodRoot')), 'one plain line, no code');
    const asked = t.commentCalls.length;
    await page.clock.runFor(16000); await sleep(600);
    ok(t.commentCalls.length > asked && await page.locator('[data-prod-comments-state="busy"]').count() === 0 && /A note to delete/.test(await page.innerText('#prodRoot')), 'and the thread comes by itself');
    await t.close();

    console.log('6. Delete');
    t = await open('/?prod=1'); page = t.page;
    await page.evaluate(() => _prodOpenDeliverable('vid-2'));
    await page.waitForFunction(() => /A note to delete/.test(document.querySelector('#prodRoot').innerText), null, { timeout: 10000 });
    let deleted = 0;
    page.on('request', q => { if (q.method() === 'POST' && /delete/.test(q.postData() || '')) deleted++; });
    const del = page.locator('#prodRoot .prod-comment-action.is-danger').first(), at = await del.boundingBox();
    await page.mouse.dblclick(at.x + at.width - 3, at.y + at.height / 2); await sleep(500);
    ok(!deleted && await page.locator('.prod-comment-action.is-danger.is-armed').count() === 1, 'a double click only asks');
    await sleep(300);
    await page.locator('.prod-comment-action.is-danger.is-armed').click(); await sleep(500);
    ok(deleted === 1, 'and the next press deletes it');
    await t.close();

    console.log('7. On a phone');
    t = await open('/?prod=1', true); page = t.page;
    await page.evaluate(() => _prodOpenDeliverable('vid-2'));
    await page.waitForSelector('[data-prod-facts]', { timeout: 10000 });
    const facts = await page.evaluate(() => { const r = document.querySelector('[data-prod-facts]').getBoundingClientRect(); return { h: r.height, right: Math.max(...[...document.querySelectorAll('[data-prod-facts] button')].map(b => b.getBoundingClientRect().right)), top: r.top, n: document.querySelectorAll('[data-prod-facts] button').length, words: document.querySelector('[data-prod-facts]').innerText.replace(/\s+/g, ' ') }; });
    ok(facts.n === 3 && facts.h > 20 && facts.right <= 390 && facts.top < 500, 'status, person and date stand under the title (' + JSON.stringify(facts) + ')');
    await page.locator('[data-prod-fact="status"]').click();
    await page.locator('#prodLayer .prod-mi', { hasText: 'In Progress' }).first().click();
    await sleep(600);
    ok(t.writes.some(w => w.operation === 'status' && w.status === 'in_progress'), 'the status can be set there');
    await page.evaluate(() => _prodOpenContextMenu(new MouseEvent('contextmenu', { clientX: 200, clientY: 200 }), 'issue', 'vid-2'));
    ok(await page.locator('#prodLayer .prod-mi', { hasText: 'Labels' }).count() === 1, 'the labels are in the menu');
    await t.close();
    console.log('8. J and K inside a sub-issue');
    t = await open('/?prod=1'); page = t.page;
    await page.evaluate(() => _prodOpenDeliverable('vid-2'));
    await page.waitForSelector('[data-prod-sibling-nav]', { timeout: 10000 });
    const shown = () => page.evaluate(() => _prodState.openId);
    const way = await page.locator('[data-prod-sibling-nav="next"]').isEnabled() ? ['j', 'k'] : ['k', 'j'];
    await page.keyboard.press(way[0]); await sleep(400);
    const moved = await shown();
    ok(moved !== 'vid-2', 'one key steps to the neighbour (' + moved + ')');
    await page.keyboard.press(way[1]); await sleep(400);
    ok(await shown() === 'vid-2', 'the other comes back');
    await t.close();
    console.log('9. Enter around a heading in a description');
    t = await open('/?prod=1'); page = t.page;
    const box = '[data-prod-description-control="rich"]';
    await page.evaluate(() => _prodOpenDeliverable('vid-2'));
    await page.waitForSelector('[data-prod-description="vid-2"]', { timeout: 15000 });
    await sleep(600);
    await page.evaluate(() => _prodBeginDescriptionEdit('vid-2'));
    await page.click(box);
    await page.keyboard.press('Control+a'); await page.keyboard.press('Delete');
    await page.keyboard.type('# Title'); await page.keyboard.press('Enter'); await page.keyboard.type('under');
    const lines = () => page.$eval(box, el => [...el.children].map(b => b.getAttribute('data-md') + ':' + b.textContent));
    ok((await lines()).join('|') === 'h:Title|p:under', 'the next line goes under the heading (' + (await lines()).join('|') + ')');
    await page.keyboard.press('ArrowUp'); await page.keyboard.press('Home'); await page.keyboard.press('Enter'); await page.keyboard.type('above');
    ok((await lines()).join('|') === 'p:above|h:Title|p:under', 'Enter before the heading opens a line above it (' + (await lines()).join('|') + ')');
    const paste = text => page.evaluate(value => { const data = new DataTransfer(); data.setData('text/plain', value); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); }, text);
    await page.keyboard.press('Control+a'); await paste('one\ntwo');
    ok((await lines()).join('|') === 'p:one|p:two', 'pasting over everything keeps every line (' + (await lines()).join('|') + ')');
    await page.keyboard.press('Control+a'); await page.keyboard.press('Delete'); await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace');
    await paste('a\nb\nc');
    ok((await lines()).join('|') === 'p:a|p:b|p:c', 'pasting into an emptied box keeps every line (' + (await lines()).join('|') + ')');
    await t.close();
    console.log('10. A list in a comment');
    t = await open('/?prod=1'); page = t.page;
    await page.waitForSelector('#prodRoot', { timeout: 15000 });
    const tops = await page.evaluate(() => {
      const box = document.createElement('div'); box.className = 'prod-comment-body';
      box.innerHTML = _prodLinkify('- one\n- two\n# Three');
      document.getElementById('prodRoot').appendChild(box);
      const out = [...box.querySelectorAll('.prod-md-bullet, .prod-md-heading')].map(el => Math.round(el.getBoundingClientRect().top));
      box.remove(); return out;
    });
    ok(tops.length === 3 && tops[0] < tops[1] && tops[1] < tops[2], 'each item of a list has its own line (' + tops.join(',') + ')');
    await t.close();
    console.log('11. Back closes an open menu');
    t = await open('/?prod=1'); page = t.page;
    await page.locator('.prod-row').first().click();
    await page.waitForSelector('[data-prod-prop]', { timeout: 15000 });
    await page.keyboard.press('s');
    await page.waitForSelector('#prodLayer .prod-pop', { timeout: 5000 });
    await page.goBack();
    await page.waitForSelector('.prod-row', { timeout: 15000 });
    ok(!(await page.locator('#prodLayer .prod-pop').count()), 'the menu of the issue left behind is gone after Back');
    await t.close();
    console.log('12. An editor goes Back to My issues');
    t = await open('/?prod=1', false, true); page = t.page;
    await page.waitForFunction(() => /view=my/.test(location.search), null, { timeout: 15000 }).catch(() => {});
    ok(/view=my/.test(page.url()), 'the address of an editor\'s first view names My issues');
    await t.close();
    console.log('13. Two links in one box');
    t = await open('/?prod=1'); page = t.page;
    const trouble = await page.evaluate(() => { const issue = _prodIssue('vid-2'); return [_prodLinkTrouble(issue, 'attachment', 'https://f.io/x https://f.io/y'), _prodLinkTrouble(issue, 'attachment', 'https://f.io/x')]; });
    ok(/two links/.test(trouble[0]) && !trouble[1], 'two links pasted together are refused, one is taken (' + JSON.stringify(trouble) + ')');
    await t.close();
    console.log('14. Search by a few words, in any order');
    t = await open('/?prod=1'); page = t.page;
    const ranks = await page.evaluate(() => [
      _prodSearchRank('video 3 acme', 'Video 3', 'VID-1', '', () => 'Video 3 Acme Test Co'),
      _prodSearchRank('video 4 acme', 'Video 3', 'VID-1', '', () => 'Video 3 Acme Test Co'),
      _prodSearchRank('video 3', 'Video 3', 'VID-1', '', () => 'Video 3 Acme Test Co')]);
    ok(ranks[0] >= 0 && ranks[1] < 0 && ranks[2] === 0, 'words from the name and the client find it, a wrong word does not (' + ranks.join(',') + ')');
    await t.close();
    console.log('15. Enter on a search with no match in a menu');
    t = await open('/?prod=1'); page = t.page;
    await page.locator('.prod-row').first().hover();
    await page.keyboard.press('s');
    await page.waitForSelector('#prodLayer .prod-pop input', { timeout: 5000 });
    await page.keyboard.type('zzzq'); await page.keyboard.press('Enter');
    const said = await page.evaluate(() => { const el = document.getElementById('prodToast'); return el && el.classList.contains('show') ? el.textContent : ''; });
    ok(await page.locator('#prodLayer .prod-pop').count() === 1 && !said, 'the menu stays and nothing is claimed (' + said + ')');
    await t.close();
    console.log('16. Select all leaves a folded group alone');
    t = await open('/?prod=1'); page = t.page;
    await page.waitForSelector('.prod-group', { timeout: 15000 });
    await page.locator('.prod-group').first().click();
    await page.keyboard.press('Control+a');
    const [picked, onScreen, hidden] = await page.evaluate(() => {
      const on = new Set([...document.querySelectorAll('.prod-row')].map(r => r.dataset.prodRow || r.dataset.prodId || r.dataset.id));
      return [_prodState.selected.size, on.size, [..._prodState.selected].filter(id => !on.has(id)).length];
    });
    ok(hidden === 0 && picked === onScreen, 'only the rows on screen are selected (' + [picked, onScreen, hidden].join(',') + ')');
    await t.close();
    ok(!errors.length, 'no page errors (' + errors.slice(0, 3).join(' | ') + ')');
  } finally { await browser.close(); server.close(); }
  if (failures) { console.error('\n' + failures + ' failed'); process.exit(1); }
  console.log('\nsynclinear-big-check-browser: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });

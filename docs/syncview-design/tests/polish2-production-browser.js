'use strict';
require('../../../test/helpers/closed-browser');

/*
 * POLISH AUDIT 18 NOV 2026, SECOND PASS, THE PRODUCTION TAB (docs/qa/polish-2026-11-18/REPORT.md).
 *
 * Fully mocked: invented names only, every network request is answered here or
 * refused. Each block names the audit finding it guards.
 *
 *  8. Deleting a comment asks first: the first click arms the button
 *     ("Delete?"), a second click within 4 seconds deletes, and an armed
 *     button that is left alone goes back to "Delete". Nothing is sent before
 *     the second click.
 *  6. Words: a deleted comment carries no tags; a comment's audience reads
 *     "Team only" as on the Calendar and the review boards (it said
 *     "Internal"); the button above the assets says "Check links again" (it
 *     said "Refresh access"); a client's project is headed "Project", not
 *     "All teams project".
 *  7. "Open in Calendar" does not touch the breadcrumb.
 *
 * Chromium, and WebKit for the layout and the delete button.
 * Run: node docs/syncview-design/tests/polish2-production-browser.js
 */

const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium, webkit } = require('playwright');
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
  else { failures++; console.error('FAIL polish2-production-browser: ' + message); }
}

const NOW = '2026-11-18T12:00:00.000Z';
const MEMBER = { id: 'admin', name: 'Browser Admin', role: 'admin', team: 'video', active: true };
const clients = [{ slug: 'polish-fixture', display_name: 'Polish Fixture', active: true, kind: 'client', linear_project_ids: [{ id: 'project-polish' }] }];
const members = [MEMBER, { id: 'editor', name: 'Browser Editor', role: 'editor', team: 'video', active: true }];
function fixtureRows() {
  return [
    { id: 'vid-1', identifier: 'VID-1', raw_project_id: 'project-polish', client_slug: 'polish-fixture', team: 'video', title: 'Video 1', status: 'in_progress', status_at: NOW, assignee_id: 'editor', due_date: null, created_at: NOW, updated_at: NOW },
    { id: 'vid-9', identifier: 'VID-9', raw_project_id: 'project-polish', client_slug: 'polish-fixture', team: 'video', title: 'Video 9', status: 'in_progress', status_at: NOW, assignee_id: 'editor', due_date: null, created_at: NOW, updated_at: NOW, origin: 'calendar', card_id: 'card-9' },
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
    if (body.operation === 'comment' && body.comment && body.comment.action === 'delete') {
      const list = state.comments[body.id] || [];
      const hit = list.find(c => c.id === body.comment.id);
      if (hit) { hit.deleted_at = NOW; hit.body = ''; hit.version = (hit.version || 1) + 1; hit.can_edit = hit.can_delete = hit.can_resolve = false; }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, native_committed: true, row: { ...row }, comment: hit }) });
    }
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


const tap = locator => locator.click({ timeout: 3000 }).catch(() => {});
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const comment = (id, text, extra) => Object.assign({ id, deliverable_id: 'vid-1', author_name: 'Browser Admin', author_id: 'admin', body: text, audience: 'internal', feedback_origin: 'native', created_at: NOW, row_updated_at: NOW, version: 1, can_edit: true, can_delete: true, can_resolve: true }, extra || {});

async function run(engine, name) {
  const server = await serve();
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await engine.launch({ headless: true });
  const state = { rows: fixtureRows(), writes: [], comments: {}, pageErrors: [], refused: [] };
  state.comments['vid-1'] = [comment('c-1', 'A note to delete'), comment('c-2', 'A note that stays'), comment('c-gone', '', { deleted_at: NOW, can_edit: false, can_delete: false, can_resolve: false })];
  const deletes = () => state.writes.filter(w => w.operation === 'comment' && w.comment && w.comment.action === 'delete');
  try {
    const { context, page } = await openPage(browser, base, { width: 1280, height: 900 }, state);
    console.log('--- ' + name + ': deleting a comment asks first (finding 8) ---');
    await page.locator('[data-prod-row="vid-1"]').click();
    const del = id => page.locator('[data-prod-comment-id="' + id + '"] .prod-comment-action.is-danger');
    await del('c-1').waitFor({ timeout: 15000 });
    expect((await del('c-1').textContent()).trim() === 'Delete', 'the button reads Delete');
    await tap(del('c-1'));
    await sleep(500);
    expect(deletes().length === 0, 'the first click sends nothing (' + deletes().length + ' delete request(s))');
    expect(await page.locator('[data-prod-comment-id="c-1"] .prod-comment-body').textContent() === 'A note to delete', 'and the comment is still there');
    expect((await del('c-1').textContent().catch(() => '')).trim() === 'Delete?', 'the button now asks "Delete?"');
    expect((await del('c-2').textContent()).trim() === 'Delete', 'another comment\'s button is not armed');
    /* A background redraw must not lose or fire the question. */
    await page.evaluate(() => { document.getElementById('prodRoot').__prodKey = ''; _prodRender(); });
    expect((await del('c-1').textContent().catch(() => '')).trim() === 'Delete?' && deletes().length === 0, 'a redraw of the page keeps the question and sends nothing');
    await sleep(4400);
    expect((await del('c-1').textContent().catch(() => '')).trim() === 'Delete' && deletes().length === 0, 'left alone for 4 seconds it goes back to Delete, nothing sent');
    /* Arming one comment and clicking another's Delete never deletes. */
    await tap(del('c-1'));
    await tap(del('c-2'));
    await sleep(400);
    expect(deletes().length === 0 && (await del('c-2').textContent().catch(() => '')).trim() === 'Delete?', 'a click on another comment\'s Delete only arms that one');
    await sleep(4400);
    /* Keyboard: Enter arms, focus stays on the question, Enter again deletes. */
    await del('c-1').focus().catch(() => {});
    await page.keyboard.press('Enter');
    await sleep(700);   // a second press within 0.6 s is a double click, and is not an answer (OPEN_REPAIRS 921)
    const focusOn = await page.evaluate(() => { const a = document.activeElement; return a && a.closest('[data-prod-comment-id]') ? a.closest('[data-prod-comment-id]').getAttribute('data-prod-comment-id') + ':' + a.textContent.trim() : ''; });
    expect(focusOn === 'c-1:Delete?' && deletes().length === 0, 'by keyboard, Enter arms it and focus stays on the question (' + focusOn + ')');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => { const b = document.querySelector('[data-prod-comment-id="c-1"] .prod-comment-body'); return b && b.textContent.trim() === 'Comment deleted.'; }, null, { timeout: 10000 }).catch(() => {});
    // The page shows it at once and sends it behind (196): give the request a moment, then no second one may follow.
    for (let i = 0; i < 50 && !deletes().length; i++) await sleep(100);
    await sleep(300);
    expect(deletes().length === 1 && deletes()[0].comment.id === 'c-1', 'the second click deletes that comment, once (' + deletes().length + ')');
    expect((await page.locator('[data-prod-comment-id="c-1"] .prod-comment-body').textContent()).trim() === 'Comment deleted.', 'and it shows as deleted');
    expect(await page.locator('[data-prod-comment-id="c-2"] .prod-comment-body').textContent() === 'A note that stays', 'the other comment is untouched');

    console.log('--- ' + name + ': words (finding 6) ---');
    expect(await page.locator('[data-prod-comment-id="c-gone"] .prod-comment-pill').count() === 0, 'a deleted comment carries no tags');
    const pills = await page.locator('[data-prod-comment-id="c-2"] .prod-comment-pill').allTextContents();
    expect(pills.includes('Team only') && !pills.includes('Internal'), 'a team comment is tagged "Team only" (' + pills.join(', ') + ')');
    const composer = await page.locator('[data-prod-client-visible-disabled]').first().textContent().catch(() => '');
    expect(composer.trim() === 'Team only', 'the comment box says "Team only" too (' + composer.trim() + ')');
    const refresh = (await page.locator('.prod-assets-refresh').first().textContent().catch(() => '')).trim();
    expect(refresh === 'Check links again' || refresh === 'Checking…', 'the assets button says "Check links again" (' + refresh + ')');
    await page.keyboard.press('Escape');
    await page.evaluate(() => _prodOpenProject('polish-fixture'));
    await page.waitForSelector('.prod-detail-id', { timeout: 10000 });
    const eyebrow = (await page.locator('.prod-detail-id').first().textContent()).trim();
    expect(eyebrow === 'Project', 'a client\'s project is headed "Project" (' + eyebrow + ')');

    console.log('--- ' + name + ': Open in Calendar does not touch the breadcrumb (finding 7) ---');
    await page.evaluate(() => _prodOpenDeliverable('vid-9'));
    await page.waitForSelector('.prod-open-card', { timeout: 10000 });
    const gap = await page.evaluate(() => {
      const title = document.querySelector('.prod-detail-crumb .prod-crumb-title');
      const range = document.createRange(); range.selectNodeContents(title);
      const word = range.getBoundingClientRect(), btn = document.querySelector('.prod-open-card').getBoundingClientRect();
      return { gap: Math.round(btn.left - word.right), sameRow: Math.abs((btn.top + btn.bottom) / 2 - (word.top + word.bottom) / 2) < 4 };
    });
    expect(gap.sameRow && gap.gap >= 14, 'there is clear space between the last breadcrumb word and the button (' + gap.gap + 'px)');
    await page.evaluate(() => _prodOpenDeliverable('vid-2'));
    await sleep(300);
    expect(await page.locator('.prod-open-card').count() === 0, 'an issue with no Calendar card still has no such button');
    expect(state.pageErrors.length === 0, 'no page errors (' + state.pageErrors.slice(0, 2).join(' | ') + ')');
    await context.close();
  } finally {
    await browser.close();
    server.close();
  }
}

(async () => {
  await run(chromium, 'Chromium');
  await run(webkit, 'WebKit');
  if (failures) { console.error('\npolish2-production-browser: ' + failures + ' check(s) failed'); process.exit(1); }
  console.log('\npolish2-production-browser: all checks passed');
})().catch(error => { console.error(error && error.stack || error); process.exit(1); });

'use strict';
require('../../../test/helpers/closed-browser');
/*
 * rename-sync-browser.js — the browser side of release 1 of the card/sub-issue
 * rename (OPEN_REPAIRS 242), on the real built index.html, fully mocked.
 *
 *   1. Client view: the card name is read-only, and the input handlers refuse a
 *      rename even when called directly (Collab mode on). A blank card the
 *      client is creating can still be named.
 *   2. Staff: a saved rename nudges the background drain; a save that does not
 *      touch the name does not.
 *   3. Staff: the "name syncing" marker shows while the rename is pending, clears
 *      when it lands, and after a give-up shows "Name didn't sync · Retry",
 *      whose Retry re-queues exactly that rename and nudges the drain.
 *   4. The marker and the nudge never block or fail the save: with every
 *      rename endpoint failing, the save still succeeds.
 *
 * No network leaves the machine: every non-local request is answered here.
 */
const assert = require('assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');
const { seedStaffGate } = require('../../../qa/staff-gate-seed.js');

const root = path.resolve(__dirname, '..', '..', '..');
function serve() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const file = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    const full = path.join(root, path.normalize(file));
    if (!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': full.endsWith('.html') ? 'text/html' : 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function mockBackend(page, state) {
  return page.route(url => !/^http:\/\/127\.0\.0\.1/.test(url.href), async route => {
    const url = new URL(route.request().url());
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname.endsWith('/rpc/rename_propagation_poke')) {
      state.pokes++;
      return state.failAll ? json({ message: 'down' }, 503) : json({ done: 1 });
    }
    if (url.pathname.endsWith('/rpc/rename_propagation_retry')) {
      state.retries.push(JSON.parse(route.request().postData() || '{}'));
      return state.failAll ? json({ message: 'down' }, 503) : json(true);
    }
    if (url.pathname.endsWith('/rename_propagation_status_v1')) {
      state.statusReads++;
      if (state.failAll) return json({ message: 'down' }, 503);
      const next = state.statusQueue.length > 1 ? state.statusQueue.shift() : state.statusQueue[0];
      return json(next ? [next] : []);
    }
    if (/calendar-upsert/.test(url.pathname)) {
      const body = JSON.parse(route.request().postData() || '{}');
      state.saves.push(body);
      const post = body.post || {};
      return json({ ok: true, post: { id: post.id, updated_at: new Date().toISOString() } });
    }
    if (url.pathname.endsWith('/functions/v1/key-verify')) {
      return json({ ok: true, role: 'admin', member: { id: 'qa_staff', name: 'QA Staff', role: 'admin', team: null } });
    }
    // Since the n8n exit (#1858) every staff Calendar save reads this switch
    // fresh and holds when it lists no client; the live row lists every client.
    if (url.pathname.endsWith('/rest/v1/syncview_runtime_flags') && url.searchParams.get('key') === 'eq.calendar_upsert_ef_clients') {
      return json([{ value: { clients: ['qa-client'] } }]);
    }
    if (url.pathname.includes('/rest/v1/')) return json([]);
    if (url.hostname.includes('cdn') || url.hostname.includes('fonts')) return route.abort();
    return json({ ok: true });
  });
}

(async () => {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ headless: true });
  let n = 0;
  const ok = (cond, msg) => { assert.ok(cond, msg); n++; console.log('  ok  ' + msg); };
  try {
    // ── 1. Client view ─────────────────────────────────────────────────
    {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await mockBackend(page, { pokes: 0, retries: [], statusReads: 0, statusQueue: [], saves: [] });
      await page.goto(base + '?c=qa-client&t=qa-token&v=calendar', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => typeof _calTitleRowHtml === 'function' && typeof _calOnFieldInput === 'function');
      const r = await page.evaluate(() => {
        window._calIsCollabOn = () => true; // the mode that used to allow client renames
        // The existing card, its caption with the client: typing for a post that is not on the calendar is refused (OPEN_REPAIRS 851).
        calState.posts.push({ id: 'k1', name: 'Stored', caption_status: 'Client Approval' });
        const html = _calTitleRowHtml('k1', { id: 'k1', name: 'Stored' }, true, true);
        const blankHtml = _calTitleRowHtml('__blank__1', { id: '__blank__1', name: '' }, false, true);
        const input = { dataset: { pid: 'k1', fld: 'name' }, value: 'Client rename' };
        _calOnFieldInput(input);
        _calOnFieldBlur(input);
        // Owner, 2026-10-27: in Collaborative mode a client may type the caption on an existing card (the call to action
        // stays read only); with it off the caption is read only too (owner, 2026-10-18).
        window._calIsCollabOn = () => true;
        _calOnFieldInput({ dataset: { pid: 'k1', fld: 'caption' }, value: 'Client caption' });
        _calOnFieldInput({ dataset: { pid: 'k1', fld: 'cta' }, value: 'Client cta' });
        const collabCaptionQueued = !!(_calPendingEdits.k1 && _calPendingEdits.k1.caption === 'Client caption');
        const collabCtaQueued = !!(_calPendingEdits.k1 && 'cta' in _calPendingEdits.k1);
        delete _calPendingEdits.k1;
        window._calIsCollabOn = () => false;
        _calOnFieldInput({ dataset: { pid: 'k1', fld: 'caption' }, value: 'Client caption' });
        return {
          collabCaptionQueued, collabCtaQueued,
          isClient: _isClientLink,
          readonly: /data-fld="name"[^>]*readonly/.test(html),
          blankReadonly: /data-fld="name"[^>]*readonly/.test(blankHtml),
          marker: /data-name-sync=/.test(html),
          nameQueued: !!(_calPendingEdits.k1 && 'name' in _calPendingEdits.k1),
          captionQueued: !!(_calPendingEdits.k1 && _calPendingEdits.k1.caption === 'Client caption'),
        };
      });
      ok(r.isClient, 'client link detected');
      ok(r.readonly, 'client: card name is read-only');
      ok(!r.blankReadonly, 'client: a new blank card can still be named');
      ok(!r.marker, 'client: no name-syncing marker');
      ok(!r.nameQueued, 'client: a direct handler call cannot queue a rename');
      ok(r.collabCaptionQueued, 'client Collab on: a caption typed on an existing card is queued (owner, 2026-10-27)');
      ok(!r.collabCtaQueued, 'client Collab on: the call to action stays read only, so a direct handler call queues nothing');
      ok(!r.captionQueued, 'client Collab off: the caption is read only (owner, 2026-10-18), so a direct handler call queues nothing');
      await page.close();
    }

    // ── 2-4. Staff ──────────────────────────────────────────────────────
    const state = { pokes: 0, retries: [], statusReads: 0, statusQueue: [], saves: [], failAll: false };
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await seedStaffGate(page);
    await mockBackend(page, state);
    await page.goto(base + '#calendar', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof _calFlushCardSave === 'function' && typeof calState === 'object');
    await page.evaluate(() => {
      calState.client = calState.client || 'qa-client';
      const host = document.createElement('div');
      host.innerHTML = _calTitleRowHtml('k1', { id: 'k1', name: 'Old' }, false) + _calTitleRowHtml('k2', { id: 'k2', name: 'Old' }, false);
      document.body.appendChild(host);
      calState.posts.push({ id: 'k1', name: 'Old', video_deliverable_id: 'd1', graphic_deliverable_id: 'g1' });
      calState.posts.push({ id: 'k2', name: 'Old', video_deliverable_id: 'd2' });
    });
    const marker = (pid) => page.evaluate((p) => {
      const el = document.querySelector(`[data-name-sync="${p}"]`);
      return el ? { hidden: el.hidden, text: el.textContent, cls: el.className } : null;
    }, pid);
    const readonlyStaff = await page.evaluate(() => /data-fld="name"[^>]*readonly/.test(_calTitleRowHtml('k9', { id: 'k9', name: 'x' }, false)));
    ok(!readonlyStaff, 'staff: card name stays editable');

    // A render with no rename made by this page reads nothing (boot, BFCache
    // restore and forced-meta renders must stay free of this traffic).
    await page.evaluate(() => _calNameSyncScheduleRefresh());
    await page.waitForTimeout(700);
    ok(state.statusReads === 0, 'render without a rename from this page makes no status read');

    // 2. A rename save nudges the drain; the marker shows, then clears.
    // The rename stays pending until the test has seen the marker, then lands. A queue of [pending, done] let a
    // render's own status read (400 ms after the save) use up the pending answer, so on a busy runner the marker
    // could show and clear before the check below looked (main 339e19c, browser-guards (2), 4 Nov).
    state.statusQueue = [{ id: 11, source_id: 'k1', state: 'pending' }];
    const saved = await page.evaluate(async () => {
      _calPendingEdits.k1 = { name: 'New name' };
      await _calFlushCardSave('k1');
      return calState.posts.find(p => p.id === 'k1')._saveError || '';
    });
    ok(state.saves.length === 1 && state.saves[0].post && state.saves[0].post.name === 'New name', 'staff rename saved through calendar-upsert');
    ok(!saved, 'staff rename save reports no error');
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-name-sync="k1"]');
      return el && !el.hidden && /syncing/.test(el.textContent);
    }, null, { timeout: 5000 });
    ok(state.pokes >= 1, 'staff rename nudges the drain');
    ok(true, 'marker shows "Name syncing…" while pending');
    state.statusQueue = [{ id: 11, source_id: 'k1', state: 'done' }];
    await page.waitForFunction(() => document.querySelector('[data-name-sync="k1"]').hidden, null, { timeout: 10000 });
    ok(true, 'marker clears once the rename lands');
    const readsSettled = state.statusReads;
    await page.evaluate(() => _calNameSyncScheduleRefresh());
    await page.waitForTimeout(700);
    ok(state.statusReads === readsSettled, 'after the rename settles, later renders read nothing');

    // A save that does not touch the name does not nudge.
    const pokesBefore = state.pokes;
    await page.evaluate(async () => { _calPendingEdits.k2 = { caption: 'Only the caption' }; await _calFlushCardSave('k2'); });
    await page.waitForTimeout(600);
    ok(state.pokes === pokesBefore, 'a non-name save does not nudge the drain');

    // 3. Give-up shows Retry; Retry re-queues that rename and nudges.
    state.statusQueue = [{ id: 42, source_id: 'k2', state: 'failed' }];
    await page.evaluate(() => _calNameSyncRefresh(['k2']));
    const failed = await marker('k2');
    ok(failed && !failed.hidden && /didn.t sync/.test(failed.text) && /Retry/.test(failed.text), 'failed rename shows "Name didn’t sync · Retry"');
    const ring = await page.evaluate(() => (window.peekWriteUiQueueDiagnostics() || []).filter(r => r.outcome === 'rename_propagation_failed').length);
    ok(ring === 1, 'give-up is written to the local WR-101 ring once');
    await page.evaluate(() => _calNameSyncRefresh(['k2']));
    const ring2 = await page.evaluate(() => (window.peekWriteUiQueueDiagnostics() || []).filter(r => r.outcome === 'rename_propagation_failed').length);
    ok(ring2 === 1, 'repainting does not log it again');
    state.statusQueue = [{ id: 43, source_id: 'k2', state: 'pending' }, { id: 43, source_id: 'k2', state: 'done' }];
    const pokesBeforeRetry = state.pokes;
    await page.click('[data-name-sync="k2"] .cal-name-sync-retry');
    await page.waitForFunction(() => document.querySelector('[data-name-sync="k2"]').hidden, null, { timeout: 10000 });
    ok(state.retries.length === 1 && state.retries[0].p_id === 42, 'Retry re-queues exactly the failed rename');
    ok(state.pokes > pokesBeforeRetry, 'Retry nudges the drain');

    // 4. Every rename endpoint down: the save still succeeds, nothing throws.
    state.failAll = true;
    const outage = await page.evaluate(async () => {
      _calPendingEdits.k1 = { name: 'Rename during outage' };
      await _calFlushCardSave('k1');
      await new Promise(r => setTimeout(r, 800));
      return calState.posts.find(p => p.id === 'k1')._saveError || '';
    });
    ok(!outage && state.saves[state.saves.length - 1].post.name === 'Rename during outage', 'save succeeds with every rename endpoint failing');
    const hidden = await marker('k1');
    ok(hidden && hidden.hidden, 'unreadable status shows no marker rather than a wrong one');
    ok(!errors.some(e => /rename|NameSync|renameProp/i.test(e)), 'no page errors from the rename code');

    // ── 5. SyncLinear: rename a sub-issue (release 2) ─────────────────────
    {
      const NOW = '2026-09-23T12:00:00.000000+00:00';
      const row = { id: 'd4', identifier: 'VID-4', client_slug: 'qa-client', raw_project_id: 'qa-project', team: 'video', title: 'Video 4 — Old name',
        status: 'in_progress', status_at: NOW, assignee_id: null, due_date: null, created_at: NOW, updated_at: NOW };
      const member = { id: 'qa_staff', name: 'QA Staff', role: 'admin', team: 'video', active: true };
      const prodState = { pokes: 0, retries: [], statusReads: 0, statusQueue: [], saves: [], writes: [] };
      const prod = await browser.newPage({ viewport: { width: 1280, height: 900 } });
      const prodErrors = [];
      prod.on('pageerror', e => prodErrors.push(e.message));
      await seedStaffGate(prod);
      // Registered before the specific routes: Playwright tries the LAST route first.
      await mockBackend(prod, prodState);
      const answer = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      const tables = {
        clients: [{ slug: 'qa-client', display_name: 'QA Client', active: true, kind: 'video', linear_project_ids: [{ id: 'qa-project' }] }],
        team_members: [member],
      };
      await prod.route(/\/rest\/v1\/(clients|team_members|deliverables|production_deliverables_browser_v1)\?/, route => {
        const table = new URL(route.request().url()).pathname.split('/').pop();
        return answer(route, tables[table] || [row]);
      });
      await prod.route(/syncview_runtime_flags\?.*prod_authority/, route => answer(route, [{ key: 'prod_authority', value: { video: 'syncview', graphics: 'syncview' } }]));
      await prod.route('**/functions/v1/production-write', async route => {
        const body = JSON.parse(route.request().postData() || '{}');
        if (body.action) {
          return answer(route, { ok: true, complete: true, authority: 'syncview', catalog: [], selected_label_ids: [], selected_labels: [], options: [], assets: [], rows: [],
            row: { id: row.id, client_slug: row.client_slug, team: row.team, brief: null, updated_at: row.updated_at } });
        }
        prodState.writes.push(body);
        // A real save takes time; the page must not show a blank title meanwhile.
        await new Promise(r => setTimeout(r, prodState.delayMs || 0));
        if (prodState.refuse) return answer(route, { ok: false, error: prodState.refuse }, 403);
        row.title = body.name ? 'Video 4 — ' + body.name : 'Video 4';
        row.updated_at = '2026-09-23T12:00:' + String(prodState.writes.length).padStart(2, '0') + '.000000+00:00';
        return answer(route, { ok: true, native_committed: true, row: { ...row } });
      });
      await prod.goto(base + '?prod=1', { waitUntil: 'domcontentloaded' });
      await prod.waitForSelector('[data-prod-row="d4"]', { timeout: 20000 });

      // Role gate: the browser offers exactly what the gateway accepts.
      const roles = await prod.evaluate(() => {
        const issue = { id: 'd4', team: 'video' };
        const real = [window._syncviewStaffIdentityForHeaders, window._prodCreativeOwnsTarget];
        const as = (role, team, owns) => {
          window._syncviewStaffIdentityForHeaders = () => ({ role, member: { team } });
          window._prodCreativeOwnsTarget = () => owns;
          return _prodRoleCanWrite(issue, 'title');
        };
        const can = {
          admin: as('admin', '', false), smm: as('smm', '', false),
          editorOwn: as('creative', 'video', true), editorOther: as('creative', 'video', false),
          editorWrongTeam: as('creative', 'graphics', true),
        };
        [window._syncviewStaffIdentityForHeaders, window._prodCreativeOwnsTarget] = real;
        return can;
      });
      ok(roles.admin && roles.smm, 'SyncLinear: admins and SMMs can rename');
      ok(roles.editorOwn, 'SyncLinear: an editor can rename their own assigned sub-issue');
      ok(!roles.editorOther && !roles.editorWrongTeam, 'SyncLinear: an editor cannot rename others or another team');

      // The control: prefix fixed, name editable, Enter saves through `title`.
      const title = '.prod-title-editable[data-prod-title-edit="d4"]';
      const box = title + ' .prod-title-input';
      const said = (words) => prod.waitForFunction(re => new RegExp(re).test((document.getElementById('prodToast') || {}).textContent || ''), words, { timeout: 5000 });
      await prod.evaluate(identity => {
        _syncviewStaffIdentitySave({ key: 'browser-role-key', role: 'admin', member: identity });
        _syncviewStaffIdentityVerified = true;
        _prodOpenDeliverable('d4');
      }, member);
      await prod.waitForSelector(title);
      ok(true, 'SyncLinear: title is editable for a permitted user');
      await prod.click(title);
      const edit = await prod.evaluate(sel => {
        const el = document.querySelector(sel);
        const input = el.querySelector('input');
        return { prefix: (el.querySelector('.prod-title-prefix') || {}).textContent, value: input.value, focused: document.activeElement === input };
      }, title);
      ok(edit.prefix === 'Video 4 — ' && edit.value === 'Old name' && edit.focused, 'SyncLinear: the number is fixed and only the name is edited');
      await prod.click(title + ' .prod-title-prefix');
      ok(await prod.evaluate(sel => document.activeElement === document.querySelector(sel), box), 'SyncLinear: a click on the number leaves the box open');
      await prod.fill(box, '  New   name ');
      await prod.press(box, 'Enter');
      await said('Renamed');
      const w = prodState.writes[0] || {};
      ok(prodState.writes.length === 1 && w.operation === 'title' && w.surface === 'production' && w.entity === 'deliverable'
        && w.id === 'd4' && w.name === 'New name' && w.expected_updated_at === NOW,
        'SyncLinear: Enter saves {operation: title, name} with the row clock');
      await prod.waitForTimeout(300);
      ok(prodState.pokes >= 1, 'SyncLinear: a saved rename nudges the drain so the card follows');
      ok(await prod.textContent(title) === 'Video 4 — New name', 'SyncLinear: the open issue keeps the saved title');

      // What sends nothing: too long, Escape, unchanged.
      const before = prodState.writes.length;
      const type = async (value, key) => { await prod.click(title); await prod.fill(box, value); await prod.press(box, key); };
      await type('x'.repeat(161), 'Enter');
      await said('too long');
      ok(await prod.inputValue(box) === 'x'.repeat(161), 'SyncLinear: a refusal says why and the box keeps what was typed');
      await prod.press(box, 'Escape');
      await type('Another name', 'Escape');
      await type('New name', 'Enter');
      await prod.waitForTimeout(200);
      ok(prodState.writes.length === before && await prod.textContent(title) === 'Video 4 — New name', 'SyncLinear: too long, Escape and unchanged names send nothing');

      // ── The new title shows at the click and is never blank while saving; a refusal takes it back ──
      const clickOut = async (value) => {
        await prod.click(title);
        await prod.fill(box, value);
        // Click out, as the owner did, and sample the heading from that very
        // moment: synchronously right after the blur, then on every frame.
        await prod.evaluate(([sel, input]) => {
          const read = () => {
            const el = document.querySelector(sel);
            return el ? (el.querySelector('input') ? '<input:' + el.textContent + '>' : el.textContent) : '<missing>';
          };
          document.querySelector(input).blur();
          window.__frames = [read()];
          window.__sampling = true;
          const tick = () => { window.__frames.push(read()); if (window.__sampling) requestAnimationFrame(tick); };
          requestAnimationFrame(tick);
        }, [title, box]);
        // Meanwhile a background read of the list, which still has the old name.
        await prod.evaluate(() => { _prodDeltaRefresh({ full: true, force: true }); });
        await prod.waitForTimeout(prodState.delayMs + 400);
        return prod.evaluate(() => { window.__sampling = false; return window.__frames; });
      };
      prodState.delayMs = 900;
      const good = await clickOut('Fresh name');
      ok(good.length > 10 && good.every(t => t === 'Video 4 — Fresh name'),
        'the new title, prefix and all, shows the moment you click out, and no frame is blank or old while it is saved (' + good.length + ' frames)');

      prodState.refuse = 'operation_forbidden';
      const bad = await clickOut('Refused name');
      ok(bad[0] === 'Video 4 — Refused name' && !bad.some(t => !t || t === '<missing>'), 'refused: the new title shows while saving, never blank');
      ok(bad[bad.length - 1] === 'Video 4 — Fresh name' && await prod.textContent(title) === 'Video 4 — Fresh name', 'refused: the old title is back');
      ok(await prod.evaluate(() => { const text = document.getElementById('prodToast').textContent; return !!text && !/Renamed/.test(text); }), 'refused: and it is explained, not reported as success');

      ok(!prodErrors.some(e => /rename|Title|prodTitle/i.test(e)), 'SyncLinear: no page errors from the rename control');
      await prod.close();
    }

    console.log('rename-sync-browser: ' + n + ' checks passed ✅');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });

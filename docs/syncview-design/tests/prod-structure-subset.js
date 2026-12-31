'use strict';
require('../../../test/helpers/single-file-index.js'); // split switch on (plan step 4): reads of index.html get the single-file page
/*
 * Read-only structural subset adapted from the design-kit behav/sweep suites.
 *
 * Source of truth: docs/syncview-design/SyncView.html renderSidebar,
 * renderList/rowHTML, renderProjects, renderDetail, and statusSVG.
 * Mutation assertions from behav.js/sweep.js stay deferred to B3/B4; this lane
 * verifies the wired ?prod=1 tab has the same structure while remaining write-silent.
 */
const fs = require('fs');
const { seedStaffGate } = require('../../../qa/staff-gate-seed.js');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright');
const { installReadConsoleAudit, legacyPageUrl, pagesFallback, holdBackgroundRefresh, trialReelsReadAction } = require('./prod-test-utils');

const root = path.resolve(__dirname, '..', '..', '..');
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function serve() {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    let p = decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname);
    p = path.normalize(p).replace(/^([.][\\/])+/, '');
    const full = path.join(root, p);
    let serveFile = full, status = 200;
    if (!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      const hit = full.startsWith(root) ? pagesFallback(root, full, p) : null;
      if (!hit) {
        res.writeHead(404);
        res.end('not found');
        return;
      }
      [serveFile, status] = hit;
    }
    res.writeHead(status, { 'Content-Type': mime[path.extname(serveFile).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(serveFile).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function text(page, sel) {
  return (await page.locator(sel).first().textContent().catch(() => '') || '').trim();
}

async function expectCount(page, sel, min, label) {
  const n = await page.locator(sel).count();
  if (n < min) throw new Error(label + ' expected at least ' + min + ', saw ' + n);
  return n;
}

async function expectExactCount(page, sel, expected, label) {
  const n = await page.locator(sel).count();
  if (n !== expected) throw new Error(label + ' expected ' + expected + ', saw ' + n);
  return n;
}

async function expectToastContains(page, expected, label) {
  await page.waitForSelector('#prodToast.show', { timeout: 3000 });
  const actual = await text(page, '#prodToast');
  if (!actual.includes(expected)) throw new Error(label + ' expected toast containing "' + expected + '", saw "' + actual + '"');
}

async function assertNoWriteRequests(requests) {
  const isCommentRead = r => {
    if (r.method !== 'POST') return false;
    let pathname = '';
    try { pathname = new URL(r.url).pathname; } catch (e) {}
    if (pathname !== '/functions/v1/production-comments') return false;
    let body = null;
    try { body = JSON.parse(r.postData || 'null'); } catch (e) { return false; }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
    const keys = Object.keys(body).sort();
    const shape = keys.join(',');
    if (shape !== 'before,deliverable_id,limit'
      && !(shape === 'before,deliverable_id,include_feedback,limit' && body.include_feedback === true)) return false;
    return typeof body.deliverable_id === 'string'
      && body.deliverable_id.length > 0
      && body.limit === 50
      && (body.before === null || (body.before && typeof body.before === 'object'
        && typeof body.before.created_at === 'string' && typeof body.before.id === 'string'));
  };
  const isLabelsRead = r => {
    if (r.method !== 'POST') return false;
    let pathname = '';
    try { pathname = new URL(r.url).pathname; } catch (e) {}
    if (pathname !== '/functions/v1/production-write') return false;
    let body = null;
    try { body = JSON.parse(r.postData || 'null'); } catch (e) { return false; }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
    const keys = Object.keys(body).sort();
    return keys.join(',') === 'action,id,surface'
      && body.action === 'labels_read'
      && body.surface === 'production'
      && typeof body.id === 'string'
      && body.id.length > 0;
  };
  const isDescriptionRead = r => {
    if (r.method !== 'POST') return false;
    let pathname = '';
    try { pathname = new URL(r.url).pathname; } catch (e) {}
    if (pathname !== '/functions/v1/production-write') return false;
    let body = null;
    try { body = JSON.parse(r.postData || 'null'); } catch (e) { return false; }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
    const keys = Object.keys(body).sort();
    return keys.join(',') === 'action,client_slug,id,surface'
      && body.action === 'description_read'
      && body.surface === 'production'
      && typeof body.id === 'string'
      && body.id.length > 0
      && typeof body.client_slug === 'string'
      && body.client_slug.length > 0;
  };
  const isAssetAccessRead = r => {
    if (r.method !== 'POST') return false;
    let pathname = '';
    try { pathname = new URL(r.url).pathname; } catch (e) {}
    if (pathname !== '/functions/v1/production-write') return false;
    let body = null;
    try { body = JSON.parse(r.postData || 'null'); } catch (e) { return false; }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
    const keys = Object.keys(body).sort();
    // The links before they are checked: the same read, with links_first: true.
    return (keys.join(',') === 'action,client_slug,id,surface'
        || keys.join(',') === 'action,client_slug,id,links_first,surface' && body.links_first === true)
      && body.action === 'asset_access_read'
      && body.surface === 'production'
      && typeof body.id === 'string'
      && body.id.length > 0
      && typeof body.client_slug === 'string'
      && body.client_slug.length > 0;
  };
  /* The file links behind the sub-issue pills, added 2026-08-31. A POST for the
     same reason its three siblings are: the browser projection deliberately
     does not carry file_url, so the request has to name a scope. It carries no
     patch, no operation and no entity, and the gateway routes it by `action`
     before any write path. Keyed on the EXACT key set like the others — a
     shape-blind "it is a read" exemption would be a hole a real write could
     walk through, which is what this guard exists to stop. */
  const isBatchFilesRead = r => {
    if (r.method !== 'POST') return false;
    let pathname = '';
    try { pathname = new URL(r.url).pathname; } catch (e) {}
    if (pathname !== '/functions/v1/production-write') return false;
    let body = null;
    try { body = JSON.parse(r.postData || 'null'); } catch (e) { return false; }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
    return Object.keys(body).sort().join(',') === 'action,batch_id,client_slug,surface'
      && body.action === 'batch_files_read'
      && body.surface === 'production'
      && typeof body.batch_id === 'string'
      && body.batch_id.length > 0
      && typeof body.client_slug === 'string'
      && body.client_slug.length > 0;
  };
  // The staff entry gate verifies a role key on every boot with a POST that
  // writes nothing; it is authentication, not a mutation. Same exemption as
  // isWriteLikeRequest in prod-test-utils.js.
  const isEntryGateVerify = r => /\/functions\/v1\/key-verify(?:[/?#]|$)/i.test(r.url || '');
  // Trial reels answer their reads by POST: since #2486 a Production video sub-issue asks trial-reels
  // {action:'read'} before it shows a whole-video answer. The same exemption, and the same exact-action check, as
  // isWriteLikeRequest in prod-test-utils.js; every other trial-reels action still counts as a write.
  const isTrialReelsRead = r => /\/functions\/v1\/trial-reels(?:[/?#]|$)/i.test(r.url || '') && trialReelsReadAction(r);
  const writes = requests.filter(r => !['GET', 'HEAD', 'OPTIONS'].includes(r.method)
    && !isEntryGateVerify(r)
    && !isTrialReelsRead(r)
    && !/\/functions\/v1\/analytics-read(?:[/?#]|$)/i.test(r.url || '')
    && !isCommentRead(r)
    && !isLabelsRead(r)
    && !isAssetAccessRead(r)
    && !isBatchFilesRead(r)
    && !isDescriptionRead(r));
  if (writes.length) {
    const actionOf = r => {
      try { return JSON.parse(r.postData || 'null')?.action || '(no action)'; } catch (e) { return '(unparsed)'; }
    };
    throw new Error('Production structure subset made write-like browser requests: '
      + writes.slice(0, 5).map(r => `${r.method} ${r.url} action=${actionOf(r)}`).join(' | '));
  }
}

(async () => {
  const indexSource = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  if (!indexSource.includes("q.get('prod') === '1') target = 'production'")) {
    throw new Error('Production query route is not mapped to the Production boot skeleton');
  }
  if (!indexSource.includes('html[data-boot-nav="production"] .boot-skeleton-production')
    || !indexSource.includes('boot-skeleton-variant boot-skeleton-production')) {
    throw new Error('Production boot skeleton is missing from the pre-paint skeleton set');
  }

  const server = await serve();
  const port = server.address().port;
  const browser = await chromium.launch({ headless: true });
  const requests = [];
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  const readConsoleAudit = installReadConsoleAudit(page);
  page.on('request', req => requests.push({ method: req.method(), url: req.url(), postData: req.postData() || '' }));
  await seedStaffGate(page);
  await page.addInitScript(() => {
    try {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async text => { window.__prodCopied = text; } },
      });
    } catch (_) {}
  });
  await page.route('**/functions/v1/production-comments', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ comments: [], next_cursor: null, has_more: false }),
  }));
  // Since #2486 a Production video sub-issue reads its trial reels before it shows a whole-video answer. This
  // structure test signs in with a stub staff key the live function refuses (401), so its read is answered here,
  // as the comment and label reads above and below are: no trial on this card. Any other trial-reels action is
  // left to the network, so the write check below still catches it.
  await page.route('**/functions/v1/trial-reels', async route => {
    if (trialReelsReadAction(route.request()) && (() => { try { return JSON.parse(route.request().postData() || 'null').action === 'read'; } catch (e) { return false; } })()) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, enabled: false }) });
      return;
    }
    await route.continue();
  });
  await page.route('**/functions/v1/production-write', async route => {
    let body = null;
    try { body = JSON.parse(route.request().postData() || 'null'); } catch (e) {}
    if (body && body.action === 'labels_read' && body.surface === 'production' && typeof body.id === 'string') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          complete: true,
          authority: 'linear',
          catalog: [],
          selected_label_ids: [],
          selected_labels: [],
        }),
      });
      return;
    }
    if (body && body.action === 'description_read'
        && body.surface === 'production'
        && typeof body.id === 'string'
        && typeof body.client_slug === 'string') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          complete: true,
          row: { id: body.id, client_slug: body.client_slug, description: '' },
        }),
      });
      return;
    }
    if (body && body.action === 'asset_access_read'
        && body.surface === 'production'
        && typeof body.id === 'string'
        && typeof body.client_slug === 'string') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          complete: true,
          assets: [
            { slot: 'filming_plan', state: 'missing', url: null },
            { slot: 'raw_footage', state: 'missing', url: null },
            { slot: 'delivery_folder', state: 'missing', url: null },
            { slot: 'deliverable_file', state: 'missing', url: null },
          ],
        }),
      });
      return;
    }
    await route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({ ok: false, error: 'unexpected_production_write_request' }),
    });
  });

  try {
    await page.goto(`http://127.0.0.1:${port}/?prod=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.prod-row, .prod-empty, .prod-error', { timeout: 30000 });
    if (await page.locator('.prod-error').count()) throw new Error('Production preview rendered an error card');
    /* The first row is on screen long before the page has finished loading:
       the finished-cards half of the list merges in afterwards (which re-parents
       rows and adds sub-issues), and the write-authority answer lands on its own
       read. Every assertion below was written against the finished page, and on a
       slow connection they ran against the half-loaded one (a parent with no
       children yet, a status menu not yet locked). Wait for the app to say it
       has everything; a page that never gets there still fails, at the timeout. */
    await page.waitForFunction(() => _prodState.authorityLoaded || _prodState.error, null, { timeout: 30000 });
    await readConsoleAudit.quiesce();
    const adapterFixture = await page.evaluate(() => {
      const adapted = window._prodAdapter({
        clients: [{ slug: 'noemoji', display_name: 'No Emoji', active: true, board_status: 'in_progress', linear_project_ids: [{ id: 'project-noemoji' }] }],
        members: [{ id: 'm1', name: 'Maya Singh' }],
        batches: [
          { id: 'parent-batch', client_slug: 'noemoji', team: 'video', name: 'Real Parent Batch' },
          { id: 'creation-batch', client_slug: 'noemoji', team: 'video', name: 'Creation Batch' },
        ],
        deliverables: [
          { id: 'parent', linear_issue_uuid: 'linear-parent', raw_project_id: 'project-noemoji', identifier: 'VID-1', batch_id: 'parent-batch', client_slug: 'noemoji', team: 'video', title: 'Real Parent Issue', status: 'in_progress', assignee_id: 'm1' },
          { id: 'child-a', linear_issue_uuid: 'linear-child-a', raw_issue_parent_id: 'linear-parent', identifier: 'VID-2', batch_id: 'creation-batch', client_slug: 'noemoji', team: 'video', title: 'Creation Batch', status: 'smm_approval', assignee_id: 'm1' },
          { id: 'child-b', linear_issue_uuid: 'linear-child-b', raw_issue_parent_id: 'linear-parent', identifier: 'VID-3', batch_id: 'creation-batch', client_slug: 'noemoji', team: 'video', title: 'TEST 2', status: 'client_approval', assignee_id: 'm1' },
          { id: 'child-c', linear_issue_uuid: 'linear-child-c', raw_issue_parent_id: 'linear-parent', identifier: 'VID-4', batch_id: 'creation-batch', client_slug: 'noemoji', team: 'video', title: 'TEST 3', status: 'canceled', assignee_id: 'm1', raw_issue_canceled_at: '2026-07-08T20:26:05.371Z', due_date: '2025-06-04', status_at: '2026-07-08T20:26:06.986067+00:00' },
          { id: 'same-batch-root', linear_issue_uuid: 'linear-root', identifier: 'VID-5', batch_id: 'creation-batch', client_slug: 'noemoji', team: 'video', title: 'Unparented batch-mate', status: 'todo', assignee_id: 'm1' },
          { id: 'unresolved-parent', linear_issue_uuid: 'linear-orphan', raw_issue_parent_id: 'linear-missing', identifier: 'VID-6', batch_id: 'creation-batch', client_slug: 'noemoji', team: 'video', title: 'Visible orphan', status: 'todo', assignee_id: 'm1' },
          { id: 'self-parent', linear_issue_uuid: 'linear-self', raw_issue_parent_id: 'linear-self', identifier: 'VID-7', batch_id: 'creation-batch', client_slug: 'noemoji', team: 'video', title: 'Malformed self link', status: 'todo', assignee_id: 'm1' },
          { id: 'child-d', linear_issue_uuid: 'linear-child-d', raw_issue_parent_id: 'linear-parent', identifier: 'VID-8', batch_id: 'creation-batch', client_slug: 'noemoji', team: 'video', title: 'Archived child', status: 'approved', assignee_id: 'm1', raw_issue_archived_at: '2026-07-08T20:26:05.371Z' },
          { id: 'archived-target', linear_issue_uuid: 'linear-archived-target', identifier: 'VID-9', batch_id: 'parent-batch', client_slug: 'noemoji', team: 'video', title: 'Archived parent', status: 'approved', assignee_id: 'm1', raw_issue_archived_at: '2026-07-08T20:26:05.371Z' },
          { id: 'archived-target-child', linear_issue_uuid: 'linear-archived-child', raw_issue_parent_id: 'linear-archived-target', identifier: 'VID-10', batch_id: 'creation-batch', client_slug: 'noemoji', team: 'video', title: 'Child of archived target', status: 'todo', assignee_id: 'm1' },
        ],
      });
      return {
        parentChildren: adapted.ISSUES.filter(i => i.parent === 'parent').map(i => i.id).sort(),
        childAChildren: adapted.ISSUES.filter(i => i.parent === 'child-a').length,
        childAIsParent: (adapted.ISSUES.find(i => i.id === 'child-a') || {}).isHierarchyParent === true,
        trueParentMarked: (adapted.ISSUES.find(i => i.id === 'parent') || {}).isHierarchyParent === true,
        sameBatchRoot: (adapted.ISSUES.find(i => i.id === 'same-batch-root') || {}).parent,
        unresolvedParent: (adapted.ISSUES.find(i => i.id === 'unresolved-parent') || {}).parent,
        selfParent: (adapted.ISSUES.find(i => i.id === 'self-parent') || {}).parent,
        archivedTargetChildParent: (adapted.ISSUES.find(i => i.id === 'archived-target-child') || {}).parent,
        statusKeys: adapted.ISSUES.map(i => i.status),
        canceledIssue: adapted.ISSUES.some(i => i.id === 'child-c' && i.status === 'canceled'),
        archivedDropped: !adapted.ISSUES.some(i => i.id === 'child-d'),
        pastYearDue: (adapted.ISSUES.find(i => i.id === 'child-c') || {}).due,
        currentYearDue: window._prodFmtDate(new Date().toISOString().slice(0, 10)),
        pastYearFull: window._prodFmtDateFull('2025-06-04'),
        currentYearFull: window._prodFmtDateFull(new Date().toISOString().slice(0, 10)),
        overdueText: window._prodOverdueText('2020-01-01', 'todo'),
        overdueTextDone: window._prodOverdueText('2020-01-01', 'posted'),
        statusAtRaw: (adapted.ISSUES.find(i => i.id === 'child-c') || {}).statusAtRaw,
        durationDays: window._prodDurationText(8 * 86400000),
        durationHours: window._prodDurationText(3 * 3600000),
        breakdown: window._prodStatusBreakdown(
          [{ action: 'status_change', ts: '2026-07-09T00:00:00Z', from_status: 'posted', to_status: 'todo' }],
          '2026-07-01T00:00:00Z',
          Date.parse('2026-07-09T03:00:00Z')
        ),
        breakdownMirror: window._prodStatusBreakdown(
          [
            { action: 'mirror_in_status_change', ts: '2026-07-16T00:00:00Z', from_status: 'canceled', to_status: 'canceled' },
            { action: 'mirror_in_status_change', ts: '2026-07-08T00:00:00Z', from_status: 'todo', to_status: 'canceled' },
            { action: 'create', ts: '2026-07-06T00:00:00Z', from_status: null, to_status: 'todo' },
          ],
          null,
          Date.parse('2026-07-17T00:00:00Z')
        ),
        projectEmoji: adapted.PROJECTS.noemoji.emoji,
        boardStatus: adapted.CLIENTS[0].status,
        editorInit: adapted.EDITORS.m1.init,
        editorColor: adapted.EDITORS.m1.color,
      };
    });
    const attributionFixture = await page.evaluate(() => {
      const adapted = window._prodAdapter({
        clients: [
          { slug: 'client-a', display_name: 'Client A', active: true, kind: 'client', linear_project_ids: [{ id: 'project-a' }] },
          { slug: 'client-b', display_name: 'Client B', active: true, kind: 'client', linear_project_ids: [{ id: 'project-b' }] },
          { slug: 'test-owner', display_name: 'TEST Owner', active: true, kind: 'test', linear_project_ids: [{ id: 'project-test' }] },
          { slug: 'inactive-stale', display_name: 'Inactive stale', active: false, kind: 'client', linear_project_ids: [{ id: 'project-inactive' }] },
        ],
        members: [],
        batches: [],
        deliverables: [
          { id: 'resolved', linear_issue_uuid: 'linear-resolved', raw_project_id: 'project-a', client_slug: 'client-b', team: 'graphics', title: 'Resolved direct', status: 'todo' },
          { id: 'provisional-parent', linear_issue_uuid: 'linear-provisional-parent', client_slug: 'unattributed', team: 'graphics', title: 'Provisional parent', status: 'todo' },
          { id: 'provisional-child', linear_issue_uuid: 'linear-provisional-child', raw_issue_parent_id: 'linear-provisional-parent', raw_project_id: 'project-test', client_slug: 'test-owner', team: 'graphics', title: 'Provisional child', status: 'todo' },
          { id: 'needs', linear_issue_uuid: 'linear-needs', raw_project_id: 'unknown-project', client_slug: 'client-b', raw_attribution_state: 'needs_attribution', raw_attribution_reason: 'direct_project_unmapped', team: 'graphics', title: 'Needs repair', status: 'todo' },
          { id: 'conflict', linear_issue_uuid: 'linear-conflict', raw_project_id: 'project-a', client_slug: 'client-a', raw_attribution_state: 'conflict', raw_attribution_client_slug: 'client-a', raw_attribution_reason: 'parent_child_client_conflict', team: 'graphics', title: 'Conflict repair', status: 'todo' },
          { id: 'explicit', linear_issue_uuid: 'linear-explicit', client_slug: 'client-b', raw_attribution_schema: 'syncview_attribution_v1', raw_attribution_state: 'resolved', raw_attribution_client_slug: 'client-b', raw_attribution_owner_kind: 'client', raw_attribution_source: 'explicit_roster_classification', raw_attribution_mapping_revision: 'fixture-revision', raw_attribution_explicit_owner_approved: true, raw_attribution_explicit_decision_ref: 'owner-approved-fixture', raw_attribution_explicit_manifest_sha256: 'a'.repeat(64), team: 'graphics', title: 'Explicit resolution', status: 'todo' },
          { id: 'explicit-invalid', linear_issue_uuid: 'linear-explicit-invalid', client_slug: 'client-b', raw_attribution_schema: 'syncview_attribution_v1', raw_attribution_state: 'resolved', raw_attribution_client_slug: 'client-b', raw_attribution_owner_kind: 'client', raw_attribution_source: 'explicit_roster_classification', raw_attribution_mapping_revision: 'fixture-revision', raw_attribution_explicit_owner_approved: false, raw_attribution_explicit_decision_ref: '', raw_attribution_explicit_manifest_sha256: 'not-a-proof', team: 'graphics', title: 'Invalid explicit resolution', status: 'todo' },
        ],
      });
      const byId = Object.fromEntries(adapted.ISSUES.map(issue => [issue.id, issue]));
      const previous = _prodState.adapter;
      _prodState.adapter = adapted;
      const provisionalChip = _prodIssueProjectChipHTML(byId['provisional-parent']);
      const needsChip = _prodIssueProjectChipHTML(byId.needs);
      const conflictChip = _prodIssueProjectChipHTML(byId.conflict);
      // Succeeds `_prodTestWriteOverride`, removed 2026-08-06. The property
      // under test is unchanged: unresolved attribution must reach no write
      // path at all, so assert the gate itself rather than one former bypass.
      const provisionalCanWrite = _prodCanWrite(byId['provisional-parent'], 'status');
      _prodState.adapter = previous;
      return {
        projects: Object.keys(adapted.PROJECTS).sort(),
        resolved: byId.resolved.attribution,
        resolvedProject: byId.resolved.project,
        provisional: byId['provisional-parent'].attribution,
        provisionalProject: byId['provisional-parent'].project,
        needs: byId.needs.attribution,
        needsProject: byId.needs.project,
        conflict: byId.conflict.attribution,
        conflictProject: byId.conflict.project,
        explicit: byId.explicit.attribution,
        explicitInvalid: byId['explicit-invalid'].attribution,
        provisionalWritable: _prodAttributionResolved(byId['provisional-parent']),
        needsWritable: _prodAttributionResolved(byId.needs),
        conflictWritable: _prodAttributionResolved(byId.conflict),
        provisionalCanWrite,
        provisionalChip,
        needsChip,
        conflictChip,
      };
    });
    if (attributionFixture.projects.includes('inactive-stale')) throw new Error('Inactive roster client entered the Production project catalog');
    if (attributionFixture.resolved.state !== 'resolved' || attributionFixture.resolvedProject !== 'client-a') {
      throw new Error('Direct active-roster project mapping did not beat a stale persisted client_slug');
    }
    if (attributionFixture.provisional.state !== 'provisional_child_family'
      || attributionFixture.provisionalProject !== 'test-owner'
      || attributionFixture.provisionalWritable
      || attributionFixture.provisionalCanWrite) {
      throw new Error('Unanimous child-family parent was not visibly provisional and fail-closed for writes');
    }
    if (attributionFixture.needs.state !== 'needs_attribution'
      || attributionFixture.needsProject !== '__needs_attribution__'
      || attributionFixture.needsWritable) {
      throw new Error('needs_attribution let the old persisted client_slug silently win or remain writable');
    }
    if (attributionFixture.conflict.state !== 'conflict'
      || attributionFixture.conflictProject !== '__attribution_conflict__'
      || attributionFixture.conflictWritable) {
      throw new Error('conflict attribution let the old persisted client_slug silently win or remain writable');
    }
    if (attributionFixture.explicit.state !== 'resolved' || attributionFixture.explicit.clientSlug !== 'client-b') {
      throw new Error('Persisted explicit active-roster resolution was not accepted after mapped project/ancestor resolution');
    }
    if (attributionFixture.explicitInvalid.state !== 'needs_attribution'
      || attributionFixture.explicitInvalid.reason !== 'persisted_explicit_owner_proof_invalid') {
      throw new Error('Persisted explicit resolution without durable owner proof did not fail closed into repair');
    }
    if (/onclick=/.test(attributionFixture.provisionalChip)
      || /onclick=/.test(attributionFixture.needsChip)
      || /onclick=/.test(attributionFixture.conflictChip)) {
      throw new Error('A provisional/repair/conflict attribution chip remained navigable');
    }
    if (adapterFixture.parentChildren.join(',') !== 'child-a,child-b,child-c') throw new Error('Adapter did not put exact siblings under their real Linear parent');
    if (adapterFixture.childAChildren !== 0 || adapterFixture.childAIsParent) throw new Error('Adapter let the title-matched creation-batch sibling become a parent');
    if (!adapterFixture.trueParentMarked) throw new Error('Adapter did not mark the real cross-batch Linear parent');
    if (adapterFixture.sameBatchRoot || adapterFixture.unresolvedParent || adapterFixture.selfParent || adapterFixture.archivedTargetChildParent) throw new Error('Adapter invented a parent for an unparented, unresolved, self-linked, or archived-target row');
    if (!adapterFixture.statusKeys.includes('prog') || !adapterFixture.statusKeys.includes('smm') || !adapterFixture.statusKeys.includes('client')) throw new Error('Adapter did not map B1 status slugs to artifact keys');
    if (!adapterFixture.canceledIssue) throw new Error('Adapter dropped a canceled deliverable; canceled is a visible status (Canceled group), not a deleted row');
    if (!adapterFixture.archivedDropped) throw new Error('Adapter kept a deliverable with an archived marker; archive/delete markers must hide rows');
    if (adapterFixture.pastYearDue !== 'Jun 4') throw new Error('Displayed dates must stay compact ("Jun 4") for every year (owner decision 2026-07-18), got: ' + adapterFixture.pastYearDue);
    if (!/^[A-Z][a-z]{2} \d{1,2}$/.test(adapterFixture.currentYearDue)) throw new Error('Current-year dates must render "Mon D" without a year, got: ' + adapterFixture.currentYearDue);
    if (adapterFixture.pastYearFull !== 'Jun 4, 2025') throw new Error('Full date form must carry the year for non-current years ("Jun 4, 2025"), got: ' + adapterFixture.pastYearFull);
    if (!/^[A-Z][a-z]{2} \d{1,2}$/.test(adapterFixture.currentYearFull)) throw new Error('Full date form must omit the year for the current year, got: ' + adapterFixture.currentYearFull);
    /* MIXED BATCH: born on Linear, then added to natively after the outbound
       cutoff. `mixed-linear-child` resolves through its own raw_issue_parent_id
       against the batch's Linear-backed parent (no deliverable row carries
       that parent uuid itself, same as a real batch's linear_parent_ids-only
       parent). `mixed-native-child` has neither a raw_issue_parent_id nor a
       linear_issue_uuid -- genuinely native-born -- and used to have nowhere
       to attach: the native-parent-minting branch correctly refuses to mint a
       second node for a batch that already has one (ONE PARENT PER CARD), but
       the fallback that should have pointed native children at that EXISTING
       node only knew about nodes it had just minted itself, which is empty
       for a batch the Linear-backed pass already claimed. Both children must
       land under the SAME node, and only one node may exist for the batch. */
    const mixedBatchFixture = await page.evaluate(() => {
      const adapted = window._prodAdapter({
        clients: [{ slug: 'noemoji', display_name: 'No Emoji', active: true, board_status: 'in_progress', linear_project_ids: [{ id: 'project-noemoji' }] }],
        members: [],
        batches: [{
          id: 'mixed-batch', client_slug: 'noemoji', team: 'video', name: 'Mixed batch',
          linear_parent_ids: {
            video: { uuid: 'linear-mixed-parent', identifier: 'VID-9001', owner_team: 'video' },
            graphics: { uuid: 'linear-mixed-parent', identifier: 'VID-9001', owner_team: 'video' },
          },
        }],
        deliverables: [
          { id: 'mixed-linear-child', linear_issue_uuid: 'linear-mixed-child', raw_issue_parent_id: 'linear-mixed-parent', identifier: 'VID-9002', batch_id: 'mixed-batch', client_slug: 'noemoji', team: 'video', title: 'Video 1', status: 'todo' },
          { id: 'mixed-native-child', batch_id: 'mixed-batch', client_slug: 'noemoji', team: 'video', title: 'Video 9', status: 'todo' },
        ],
      });
      const byId = Object.fromEntries(adapted.ISSUES.map(issue => [issue.id, issue]));
      const mixedBatchNodes = adapted.ISSUES.filter(i => i.batchId === 'mixed-batch' && i.syntheticBatchParent);
      return {
        nodeCount: mixedBatchNodes.length,
        nodeDisplayId: mixedBatchNodes.length === 1 ? mixedBatchNodes[0].displayId : '',
        linearChildParent: byId['mixed-linear-child'] && byId['mixed-linear-child'].parent,
        nativeChildParent: byId['mixed-native-child'] && byId['mixed-native-child'].parent,
      };
    });
    if (mixedBatchFixture.nodeCount !== 1) throw new Error('A mixed batch (Linear-born plus native-born children) must mint exactly one parent node, saw ' + mixedBatchFixture.nodeCount);
    if (mixedBatchFixture.nodeDisplayId !== 'VID-9001') throw new Error('A mixed batch must keep reusing its existing Linear-backed node, not a synthetic fallback, got displayId: ' + mixedBatchFixture.nodeDisplayId);
    if (!mixedBatchFixture.linearChildParent || !mixedBatchFixture.nativeChildParent
      || mixedBatchFixture.linearChildParent !== mixedBatchFixture.nativeChildParent) {
      throw new Error('The native-born child of a mixed batch did not attach to the same node as its Linear-born batch-mate (linear=' + mixedBatchFixture.linearChildParent + ' native=' + mixedBatchFixture.nativeChildParent + ')');
    }
    const activeTabExcludesApproved = await page.evaluate(() => {
      const savedTab = _prodState.tab;
      _prodState.tab = 'active';
      const excluded = !_prodTabAllows('approved') && _prodTabAllows('todo') && _prodTabAllows('scheduled');
      _prodState.tab = savedTab;
      return excluded;
    });
    if (!activeTabExcludesApproved) throw new Error('Active tab must hide approved items but keep todo/scheduled (owner decision 2026-07-18)');
    if (!/^ · overdue by \d+ days$/.test(adapterFixture.overdueText)) throw new Error('Overdue tip text must read " · overdue by N days", got: ' + adapterFixture.overdueText);
    if (adapterFixture.overdueTextDone !== '') throw new Error('Done statuses must never produce overdue tip text');
    const dueTipSample = await page.locator('.prod-row .prod-due[data-prod-tip^="Due "]').count();
    const statusTipSample = await page.locator('.prod-row .prod-status[data-prod-tip]').first().getAttribute('data-prod-tip').catch(() => '');
    if (!dueTipSample) throw new Error('No list due pill carries an informational "Due ..." tooltip');
    if (!statusTipSample || statusTipSample.indexOf('|') < 1 || /^Sign in|^Your staff|^Write controls/.test(statusTipSample)) throw new Error('Row status tooltip must lead with the status name before the action/gate hint, got: ' + statusTipSample);
    if (adapterFixture.statusAtRaw !== '2026-07-08T20:26:06.986067+00:00') throw new Error('Adapter must expose status_at as statusAtRaw for time-in-status hovers');
    if (adapterFixture.durationDays !== '8 days' || adapterFixture.durationHours !== '3 hours') throw new Error('Duration text must humanize to "8 days"/"3 hours", got: ' + adapterFixture.durationDays + '/' + adapterFixture.durationHours);
    if (adapterFixture.breakdown !== 'Posted 8 days, Todo 3 hours') throw new Error('Status breakdown must compose Linear\'s time-in-status text, got: ' + adapterFixture.breakdown);
    if (adapterFixture.breakdownMirror !== 'Todo 2 days, Canceled 9 days') throw new Error('Status breakdown must read mirror_in_status_change + create events and skip no-op changes, got: ' + adapterFixture.breakdownMirror);
    const agedStatusTip = await page.locator('.prod-row .prod-status[data-prod-tip*=" day"], .prod-row .prod-status[data-prod-tip*=" hour"], .prod-row .prod-status[data-prod-tip*=" minute"]').count();
    if (!agedStatusTip) throw new Error('No row status tooltip carries a time-in-status duration');
    if (adapterFixture.projectEmoji !== '') throw new Error('Adapter should preserve missing emoji as empty so the project glyph fallback renders');
    if (adapterFixture.boardStatus !== 'prog') throw new Error('Adapter did not map board in_progress to artifact prog');
    if (adapterFixture.editorInit !== 'MS' || !/^#[0-9a-f]{6}$/i.test(adapterFixture.editorColor)) throw new Error('Adapter did not produce artifact editor initials/color');

    // Owner, 2026-09-26: no SyncView wordmark and no authority badge in the sidebar; only search.
    await expectExactCount(page, '.prod-side .prod-brand', 0, 'sidebar SyncView wordmark removed');
    await expectExactCount(page, '.prod-side .prod-preview-chip', 0, 'sidebar authority badge removed');
    await expectExactCount(page, '.prod-topbar [data-prod-create-trigger]', 0, 'no New issue button in the topbar');
    if (!(await page.locator('.prod-search-btn[data-prod-tip*="Search"]').count())) throw new Error('Search command button missing');
    await expectExactCount(page, '.prod-topbar [data-prod-disabled="favorite-view"], .prod-topbar [data-prod-disabled="favorite-issue"], .prod-topbar [data-prod-disabled="favorite-project"], .prod-topbar [data-prod-disabled="notifications"]', 0, 'fake topbar favorite/notification controls');
    await page.keyboard.press('Slash');
    await expectCount(page, '.prod-cmd .prod-cmd-input', 1, 'Slash opens command palette');
    await page.keyboard.press('Escape');
    if (!(await page.locator('.prod-nav-btn', { hasText: 'My issues' }).count())) throw new Error('My issues nav missing');
    if (!(await page.locator('.prod-nav-section', { hasText: 'Workspace' }).count())) throw new Error('Workspace section missing');
    if (!(await page.locator('.prod-nav-btn', { hasText: 'Projects' }).count())) throw new Error('Projects nav missing');
    if (!(await page.locator('.prod-nav-section', { hasText: 'Your teams' }).count())) throw new Error('Your teams section missing');
    if (!(await page.locator('.prod-team-hd', { hasText: 'Video' }).count())) throw new Error('Video team missing');
    if (!(await page.locator('.prod-team-hd', { hasText: 'Graphics' }).count())) throw new Error('Graphics team missing');
    const teamIssueCountBadges = await page.locator('.prod-team-hd', { hasText: /Video|Graphics/ }).evaluateAll(heads => heads.reduce((total, head) => {
      const nav = head.closest('.prod-nav');
      const issues = nav ? [...nav.querySelectorAll('.prod-nav-btn')].find(btn => (btn.textContent || '').includes('Issues')) : null;
      return total + (issues && issues.querySelector('.prod-nav-count') ? 1 : 0);
    }, 0));
    if (teamIssueCountBadges) throw new Error('Team issue nav should not show numeric sidebar badges');
    const removedNav = await page.locator('.prod-side').evaluate(el => /Inbox|Triage|Views|Invite/.test(el.textContent || ''));
    if (removedNav) throw new Error('Removed prototype navigation item leaked into sidebar');

    await expectCount(page, '.prod-group .prod-status svg', 1, 'status-group glyphs');
    await expectExactCount(page, '.prod-listwrap .prod-group [data-prod-disabled="add-deliverable"]', 0, 'issue-list group add controls');
    const groupContextPrevented = await page.locator('.prod-group').first().evaluate(el => {
      const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window });
      el.dispatchEvent(ev);
      return ev.defaultPrevented;
    });
    if (!groupContextPrevented) throw new Error('Production group header did not suppress the browser context menu');
    const beforeCollapse = await page.locator('.prod-row').count();
    await page.locator('.prod-group').first().click();
    const afterCollapse = await page.locator('.prod-row').count();
    if (!(afterCollapse < beforeCollapse) || !(await page.locator('.prod-group.collapsed .prod-group-chev').count())) throw new Error('Group header did not collapse with chevron state');
    await page.locator('.prod-group').first().click();
    await page.locator('.prod-group-check').first().click();
    await page.waitForSelector('#prodToast.show', { timeout: 3000 });
    /* Sweep item 87.10, 2026-08-31. "Preview - read-only" was wrong twice
       over here -- selection is not a write anywhere in this view, and the
       tab is not read-only under the live flag -- so it no longer says that;
       it names the real reason (this control is not wired to select) and
       the two shortcuts that already do the job. */
    const groupCheckToast = await text(page, '#prodToast');
    if (!groupCheckToast.includes('can’t select the whole group yet')) throw new Error('Group checkbox did not explain why it refused: ' + groupCheckToast);
    if (groupCheckToast.includes('View only for now')) throw new Error('Group checkbox still blames the read-only preview, which this surface no longer is under the live flag');
    await page.keyboard.press('Escape');
    await page.locator('#prodFilterBtn').click();
    await expectCount(page, '.prod-pop [data-prod-ffield="status"]', 1, 'Filter menu status condition');
    await page.locator('.prod-pop').first().evaluate(pop => {
      pop.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      pop.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      pop.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    await expectCount(page, '#prodLayer .prod-pop [data-prod-search]', 1, 'Filter keyboard ArrowRight opens value picker');
    await page.keyboard.press('Escape');
    await page.evaluate(() => window._prodClearLayer && window._prodClearLayer());
    await page.locator('#prodFilterBtn').click();
    await expectCount(page, '.prod-pop [data-prod-ffield="status"]', 1, 'Filter menu status condition after keyboard submenu check');
    await expectCount(page, '.prod-pop [data-prod-ffield="assignee"] .mic svg', 1, 'Filter menu assignee uses person icon');
    await page.locator('.prod-pop [data-prod-ffield="status"]').hover();
    await expectCount(page, '#prodLayer .prod-pop [data-prod-search]', 1, 'Filter value picker is searchable');
    await page.fill('#prodLayer .prod-pop [data-prod-search]', 'zzzznomatch');
    await expectCount(page, '#prodLayer .prod-pop-empty', 1, 'Filter value picker no-results row');
    await page.fill('#prodLayer .prod-pop [data-prod-search]', '');
    await page.locator('#prodLayer .prod-pop [data-prod-fv]').first().click();
    await expectCount(page, '.prod-filter-pill.interactive', 1, 'Filter pill after applying condition');
    await page.locator('.prod-filter-pill .fx').first().click();
    await expectExactCount(page, '.prod-filter-pill.interactive', 0, 'Remove filter clears pill');
    await page.locator('#prodGroupBtn').click();
    await expectCount(page, '.prod-pop [data-prod-grp="status"]', 1, 'Display menu status grouping');
    await expectCount(page, '.prod-pop [data-prod-show-subissues]', 1, 'Display menu Show sub-issues toggle');
    await expectCount(page, '.prod-pop [data-prod-order="due"]', 1, 'Display menu due ordering');
    await expectCount(page, '.prod-pop [data-prod-order="updated"]', 1, 'Display menu updated ordering');
    await expectCount(page, '.prod-pop [data-prod-order="created"]', 1, 'Display menu created ordering');
    await page.locator('.prod-pop [data-prod-grp="assignee"]').click();
    if (!(await page.evaluate(() => _prodState.groupBy === 'assignee'))) throw new Error('Display menu did not switch to assignee grouping');
    await page.locator('#prodGroupBtn').click();
    await page.locator('.prod-pop [data-prod-grp="client"]').click();
    if (!(await page.evaluate(() => _prodState.groupBy === 'client'))) throw new Error('Display menu did not switch to client grouping');
    await expectCount(page, '.prod-group-title.navp[data-prod-project]', 1, 'Client-group header opens project/client view');
    await page.evaluate(() => { _prodState.groupBy = 'status'; _prodRender(); });
    await page.locator('.prod-search-btn').click();
    await expectCount(page, '.prod-cmd .prod-cmd-input', 1, 'Command palette input');
    await page.fill('.prod-cmd-input', await page.locator('.prod-row .prod-id').first().textContent());
    await expectCount(page, '.prod-cmd-item', 1, 'Command palette results');
    await page.keyboard.press('Escape');
    await page.evaluate(() => { _prodState.filters = [{ field: 'status', values: ['__none__'] }]; _prodRender(); });
    await expectCount(page, '[data-prod-empty-state] .es-clear', 1, 'Filtered empty state with Clear filters');
    await page.locator('.es-clear').click();
    await expectExactCount(page, '[data-prod-empty-state]', 0, 'Clear filters exits empty state');
    if (!(await page.locator('.prod-row').count())) throw new Error('No migrated rows rendered');
    /* WHAT THIS FIXTURE IS FOR: the Linear-authority lock is the LAST refusal
     * _prodWriteGateText can reach — the sign-in, identity-repair, attribution
     * and role gates all outrank it (index.html _prodWriteGateText). So this
     * block needs a row whose ONLY remaining blocker is authority: a real
     * deliverable (not a synthesized batch parent), no identity repair,
     * attribution RESOLVED, a real write team, and writable by the seeded admin
     * role. Everything below — the locked status picker, the locked bulk menu,
     * the row-part inventory, and the detail/crumb walk that reuses this id —
     * depends on those properties, not on sort position.
     *
     * It used to take `.prod-row` first. That made the fixture a hostage of
     * live data: on 2026-08-29 the B1 stray-catcher import (standing mode since
     * F1(video)) inserted a 2023 issue that sorts to the top of Active and is
     * needs_attribution, so the attribution refusal outranked the authority
     * text asserted here and the suite went red without any code changing.
     */
    /* The app re-reads the real authority flag every 30 seconds, and its refresh
       tick can reload the lists (which re-reads it again); each writes the answer
       over `_prodState.authority`. The block below forces that value to measure
       the Linear lock, so the forced value has to be the one that stays: stop the
       ticks and the live channel, then let any read already on its way land
       BEFORE forcing, not after. */
    await holdBackgroundRefresh(page);
    await readConsoleAudit.quiesce();
    const writeFixture = await page.evaluate(() => {
      _syncviewStaffIdentityMem = {
        key: 'structure-fixture-key',
        role: 'admin',
        member: { id: 'structure-admin', name: 'Structure Admin', role: 'admin', team: 'video' },
      };
      _syncviewStaffIdentityLoaded = true;
      _syncviewStaffIdentityVerified = true;
      /* This identity is FORGED -- 'structure-fixture-key' is not a key any
         server accepts -- and it exists only to reach the authority refusal
         below. Any feature that reacts to a staff identity by CALLING a server
         would therefore issue a request that 401s, and this suite's console
         audit counts a 401 read as a persistent read failure. Marking the
         manager roster as already answered keeps the forgery from enlisting a
         network read it was never meant to make. Nothing asserted below reads
         this roster. */
      _srpState.managersLoaded = true;
      _prodState.authority = { video: 'linear', graphics: 'linear' };
      _prodState.authorityLoaded = true;
      _prodRender();
      const id = Array.from(document.querySelectorAll('.prod-row'))
        .map(el => el.getAttribute('data-prod-row'))
        .filter(Boolean)
        .find(candidate => {
          const issue = _prodIssue(candidate);
          return !!issue
            && issue.syntheticBatchParent !== true
            && !_prodIdentityRepairGateText(issue)
            && _prodAttributionResolved(issue)
            && !!_prodWriteTeam(issue.team)
            && _prodRoleCanWrite(issue, 'status');
        }) || '';
      const issue = id ? _prodIssue(id) : null;
      return {
        id,
        team: _prodWriteTeam(issue && issue.team),
        canStatus: _prodCanWrite(issue, 'status'),
        statusGate: _prodWriteGateText(issue, 'status'),
        commentGate: _prodWriteGateText(issue, 'comment'),
        dueGate: _prodWriteGateText(issue, 'due'),
      };
    });
    if (!writeFixture.id) {
      throw new Error('No attribution-resolved, role-writable row exists to exercise the Linear-authority lock');
    }
    const writeFixtureRowId = writeFixture.id;
    const row = page.locator(`.prod-row[data-prod-row="${writeFixtureRowId}"]`).first();
    if (!(await row.count())) throw new Error('Write-gate fixture row left the list before it could be exercised');
    const lockedWriteState = writeFixture;
    if (!['video', 'graphics'].includes(lockedWriteState.team)
      || lockedWriteState.canStatus
      || !lockedWriteState.statusGate.includes('is view only for now. Linear is still the source.')) {
      throw new Error('Linear-authoritative fixture did not fail closed: ' + JSON.stringify(lockedWriteState));
    }
    await expectExactCount(row, '[data-prod-write="on"]', 0, 'Linear-authoritative fixture row exposes no writable controls');
    for (const sel of ['.prod-check', '.prod-id', '.prod-status svg', '.prod-title b', '.prod-chip', '.prod-due', '.prod-avatar', '.prod-created']) {
      if (!(await row.locator(sel).count())) throw new Error('List row missing artifact part: ' + sel);
    }
    await expectCount(page, '.prod-row .prod-chip-client[data-prod-crumbclient]', 1, 'row client chip navigation control');
    await expectCount(page, '.prod-row [data-prod-assign]', 1, 'row assignee picker control');
    await page.keyboard.press('x');
    await expectCount(page, '[data-prod-actionbar] [data-prod-select-count]', 1, 'x toggles focused/hovered row selection');
    await page.evaluate(() => { _prodState.selected.clear(); _prodRender(); });
    await page.keyboard.press('Control+a');
    await expectCount(page, '[data-prod-actionbar] [data-prod-select-count]', 1, 'read-only multi-select actionbar');
    /* Ctrl+A selects EVERY visible row and the bulk gate reports the first
     * blocking reason across the whole selection, so one unattributed row
     * anywhere in the list makes the bulk toast below report attribution
     * instead of authority — and the stray-catcher import added ~390 of them.
     * Narrow the selection to rows whose only remaining blocker is authority,
     * for exactly the same reason the single-row fixture above is chosen that
     * way. Ctrl+A's own behaviour stays asserted immediately above; this only
     * decides WHICH rows the authority lock is then measured on. */
    const bulkSelected = await page.evaluate(() => {
      const keep = new Set(Array.from(_prodState.selected).filter(id => {
        const issue = _prodIssue(id);
        return !!issue
          && issue.syntheticBatchParent !== true
          && !_prodIdentityRepairGateText(issue)
          && _prodAttributionResolved(issue)
          && !!_prodWriteTeam(issue.team)
          && _prodRoleCanWrite(issue, 'status');
      }).slice(0, 5));
      Array.from(_prodState.selected).forEach(id => { if (!keep.has(id)) _prodState.selected.delete(id); });
      _prodRender();
      return _prodState.selected.size;
    });
    if (bulkSelected < 2) throw new Error('Fewer than two authority-only-blocked rows to exercise the bulk status lock');
    if (await page.locator('#prodBulkStatus, #prodBulkAssign, #prodBulkDue').count()) throw new Error('Compact actionbar should not expose direct bulk status/assignee/due buttons');
    await page.locator('#prodBulkActions').click();
    await expectCount(page, '#prodLayer .prod-pop[data-prod-bulkcmd] [data-prod-search]', 1, 'bulk command menu search');
    /* `Move to project...` left the ACTIVE set on 2026-08-31, and `Delete
       issues` followed it on the same day. Both stay in the menu, disabled, each
       with its own reason. Project built a searchable list of every client and
       answered the pick with the preview sentence, while nothing anywhere writes
       client_slug; Delete was styled as a live command and wired to a toast,
       while the identical Delete one menu away was greyed and explained.

       LIVE is selected by :not([data-prod-disabled]), NOT by the presence of
       data-prod-ctx. A refused row keeps data-prod-ctx on purpose — the palette's
       search and arrow-key navigation both iterate it, and a row outside that
       index stays on screen while a query hides everything around it. Asserting
       through the disabled marker is what lets the row be indexed and refused at
       the same time.

       Three halves are asserted: the live commands are exactly these four, both
       refused rows are still THERE in their original positions (so a later
       change cannot quietly delete a row instead of explaining it), and each
       refusal names its own distinct reason. */
    const bulkLabels = await page.locator('#prodLayer .prod-pop[data-prod-bulkcmd] [data-prod-ctx]:not([data-prod-disabled]) .mlbl').evaluateAll(els => els.map(el => el.textContent.trim()).join('|'));
    if (bulkLabels !== 'Assign to...|Change status...|Copy issue IDs|Change due date...') throw new Error('Unexpected live bulk commands: ' + bulkLabels);
    const bulkAllLabels = await page.locator('#prodLayer .prod-pop[data-prod-bulkcmd] .mlbl').evaluateAll(els => els.map(el => el.textContent.trim()).join('|'));
    if (bulkAllLabels !== 'Assign to...|Change status...|Move to project...|Copy issue IDs|Change due date...|Delete issues') throw new Error('Unexpected bulk command menu order: ' + bulkAllLabels);
    const bulkProjectReason = await page.locator('#prodLayer .prod-pop[data-prod-bulkcmd] [data-prod-disabled="bulk-proj"]').getAttribute('data-prod-tip');
    if (!bulkProjectReason || !/move this to another client/i.test(bulkProjectReason)) {
      throw new Error('Bulk Move to project did not explain why it cannot act: ' + bulkProjectReason);
    }
    const bulkDeleteReason = await page.locator('#prodLayer .prod-pop[data-prod-bulkcmd] [data-prod-disabled="bulk-delete"]').getAttribute('data-prod-tip');
    if (!bulkDeleteReason || !/not available here, for anyone/i.test(bulkDeleteReason)) {
      throw new Error('Bulk Delete did not explain why it cannot act: ' + bulkDeleteReason);
    }
    if (bulkDeleteReason === bulkProjectReason) {
      throw new Error('Both refused bulk rows gave the same reason; they refuse for different reasons and must say so');
    }
    await page.evaluate(() => document.querySelector('#prodLayer [data-prod-ctx="status"]')?.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true })));
    await expectExactCount(page, '#prodLayer .prod-pop [data-prod-pick]', 0, 'bulk command hover does not open a blocking picker');
    await page.locator('#prodLayer [data-prod-ctx="status"]').click();
    await expectExactCount(page, '#prodLayer .prod-pop [data-prod-pick]', 0, 'Linear-authoritative bulk status stays locked');
    await expectToastContains(page, lockedWriteState.statusGate, 'Linear-authoritative bulk status lock');
    await page.evaluate(() => window._prodClearLayer && window._prodClearLayer());
    await page.evaluate(() => { _prodState.selected.clear(); _prodRender(); });
    await row.locator('.prod-status').click();
    await expectExactCount(page, '.prod-pop [data-prod-pick]', 0, 'Linear-authoritative row status stays locked');
    const statusPickerUrl = (await legacyPageUrl(page));
    if (statusPickerUrl.searchParams.get('d')) throw new Error('Clicking row status icon navigated the row instead of opening the picker');
    await expectToastContains(page, lockedWriteState.statusGate, 'Linear-authoritative row status lock');
    await page.keyboard.press('Escape');
    await row.click({ button: 'right' });
    await expectCount(page, '.prod-pop [data-prod-ctx="copy"]', 1, 'row context Copy link item');
    await page.locator('.prod-pop').first().evaluate(pop => {
      pop.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      pop.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    await expectExactCount(page, '#prodLayer .prod-pop [data-prod-pick]', 0, 'Linear-authoritative context keyboard status stays locked');
    await expectToastContains(page, lockedWriteState.statusGate, 'Linear-authoritative context keyboard lock');
    await page.keyboard.press('Escape');
    await page.evaluate(() => window._prodClearLayer && window._prodClearLayer());
    const lockedContextState = await page.evaluate(() => ({
      view: _prodState.view,
      openId: _prodState.openId,
      rows: document.querySelectorAll('.prod-row').length,
      selected: _prodState.selected ? _prodState.selected.size : -1,
    }));
    if (lockedContextState.view !== 'list' || lockedContextState.openId || lockedContextState.rows < 1) {
      throw new Error('Linear-authoritative context lock changed list navigation: ' + JSON.stringify(lockedContextState));
    }
    await row.click({ button: 'right' });
    const contextText = await text(page, '.prod-pop');
    if (!contextText.includes('⇧D') || !contextText.includes('Ctrl ⌫')) throw new Error('Context menu keyboard hints do not match artifact glyphs');
    const popBg = await page.locator('.prod-pop').first().evaluate(el => getComputedStyle(el).backgroundColor);
    if (!popBg || popBg === 'rgba(0, 0, 0, 0)' || popBg === 'transparent') throw new Error('Production context menu background is transparent');
    await page.locator('.prod-pop [data-prod-ctx="status"]').hover();
    await expectExactCount(page, '#prodLayer .prod-pop [data-prod-pick]', 0, 'Linear-authoritative context hover status stays locked');
    await expectToastContains(page, lockedWriteState.statusGate, 'Linear-authoritative context hover lock');
    /* Every disabled context entry carries its OWN reason as of 2026-08-31.
       The retired assertion demanded at least one with
       `title="Preview - read-only"` — it was pinning the exact falsehood sweep
       item 87.17 is about. The tab is not a read-only preview under the live
       flag, and none of these three refuse for that reason anyway: Project
       because nothing writes client_slug, Move because nothing moves an issue
       between teams, Delete because nothing deletes. Three refusals, three
       causes, so the check is that each says which — and that none of them
       borrows the preview sentence. */
    const contextReasons = await page.locator('.prod-pop [data-prod-disabled^="context-"]')
      .evaluateAll(els => els.map(el => el.getAttribute('data-prod-tip') || ''));
    if (contextReasons.length < 3) {
      throw new Error('row context disabled mutation items expected at least 3, saw ' + contextReasons.length);
    }
    if (contextReasons.some(t => !t)) {
      throw new Error('A disabled context entry carries no reason at all');
    }
    if (contextReasons.some(t => t === 'View only for now')) {
      throw new Error('A disabled context entry still blames the read-only preview: ' + contextReasons.join(' | '));
    }
    if (new Set(contextReasons).size !== contextReasons.length) {
      throw new Error('Two disabled context entries give the same reason, but they refuse for different ones: '
        + contextReasons.join(' | '));
    }
    await page.locator('.prod-pop [data-prod-ctx="copy"]').click();
    await page.waitForSelector('#prodToast.show', { timeout: 3000 });
    const copiedIssueLink = await page.evaluate(() => window.__prodCopied || window.__prodLastCopied || '');
    // Copy links are clean addresses: /synclinear/<id> (the old ?prod=1&d=<id> form forwards to it).
    if (!/\/synclinear\/[^/?#]+/.test(copiedIssueLink)) throw new Error('Row Copy link did not create a /synclinear/<id> deep link');
    await expectExactCount(page, '.prod-pop', 0, 'context menu closed after Copy link');

    for (const tab of ['Active', 'Backlog', 'All issues']) {
      if (!(await page.locator('.prod-tab', { hasText: tab }).count())) throw new Error('Issue tab missing: ' + tab);
    }
    await expectExactCount(page, '.prod-topbar [data-prod-disabled="favorite-view"], .prod-topbar [data-prod-disabled="favorite-issue"], .prod-topbar [data-prod-disabled="favorite-project"], .prod-topbar [data-prod-disabled="notifications"]', 0, 'fake topbar favorite/notification controls');

    const subIssueOrder = await page.evaluate(() => {
      const child = window._prodIssues().find(i => i.parent);
      if (!child) return 'no-sub-issue';
      window._prodOpenDeliverable(child.id);
      const ctx = document.querySelector('.prod-detail-context');
      const title = document.querySelector('.prod-detail-title');
      if (!ctx || !title) return 'missing:' + (!ctx ? 'context ' : '') + (!title ? 'title' : '');
      return ctx.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING ? 'above' : 'below';
    });
    if (subIssueOrder !== 'above' && subIssueOrder !== 'no-sub-issue') throw new Error('Sub-issue parent breadcrumb must render above the detail title (Linear placement), got: ' + subIssueOrder);
    const projectParentInline = await page.evaluate(() => {
      const child = window._prodIssues().find(i => i.parent);
      if (!child) return 'no-sub-issue';
      window._prodOpenProject(child.project);
      const row = [...document.querySelectorAll('.prod-project-issue-row')].find(r => r.querySelector('.prod-parent-title'));
      if (!row) return 'no-parent-row';
      const b = row.querySelector('.prod-title b').getBoundingClientRect();
      const p = row.querySelector('.prod-parent-title').getBoundingClientRect();
      return Math.abs(b.top - p.top) < 4 ? 'inline' : 'stacked';
    });
    if (projectParentInline === 'stacked') throw new Error('Project-view sub-issue rows must render the parent breadcrumb inline on the same row as the title (Linear), not stacked below it');
    await page.evaluate(id => window._prodOpenDeliverable(id), writeFixtureRowId);
    await page.waitForSelector('.prod-detail-title', { timeout: 10000 });
    const linkified = await page.evaluate(() => _prodLinkify('Ship **bold** and `code` and [docs](https://ex.com) plus https://y.com\n---\n## Client Resources\n**Instagram: [theopenposturedoc](<https://www.instagram.com/theopenposturedoc/#>)**\n**Brand Guidelines:** **[Document](<https://docs.google.com/document/d/abc/edit>)\n****Personal Pictures:** [**Folder**](<https://drive.google.com/drive/folders/abc>)'));
    if (!linkified.includes('<strong>bold</strong>') || !linkified.includes('<code>code</code>') || !linkified.includes('<a href="https://ex.com"') || !linkified.includes('prod-md-heading') || !linkified.includes('prod-md-rule') || !linkified.includes('<strong>Instagram: <a href="https://www.instagram.com/theopenposturedoc/#"') || !linkified.includes('<strong>Brand Guidelines:</strong> <a href="https://docs.google.com/document/d/abc/edit"') || !linkified.includes('<strong>Personal Pictures:</strong> <a href="https://drive.google.com/drive/folders/abc"') || linkified.includes('****')) {
      throw new Error('Production markdown/link renderer does not match artifact shape');
    }
    await expectCount(page, '[data-prod-crumb-client]', 1, 'clickable client crumb');
    await page.locator('[data-prod-crumb-client]').first().click();
    await page.waitForSelector('[data-prod-project-detail]', { timeout: 10000 });
    const clientUrl = (await legacyPageUrl(page));
    if (clientUrl.searchParams.get('prod') !== '1' || !clientUrl.searchParams.get('client')) {
      throw new Error('Client breadcrumb did not navigate to ?prod=1 project view');
    }
    await page.evaluate(id => window._prodOpenDeliverable(id), writeFixtureRowId);
    await page.waitForSelector('.prod-detail-title', { timeout: 10000 });
    await page.locator('.prod-detail').click({ button: 'right', position: { x: 18, y: 18 } });
    await expectCount(page, '.prod-pop [data-prod-ctx="copy"]', 1, 'detail context Copy link item');
    await page.keyboard.press('Escape');
    await expectExactCount(page, '.prod-pop', 0, 'Escape closes detail context menu');
    await page.evaluate(id => {
      if (_prodState.view !== 'detail' || _prodState.openId !== id) window._prodOpenDeliverable(id);
    }, writeFixtureRowId);
    await page.waitForSelector('.prod-detail-title', { timeout: 10000 });
    if (await page.locator('[data-prod-crumb-batch]').count()) {
      await page.locator('[data-prod-crumb-batch]').first().click();
      await page.waitForSelector('.prod-detail-title', { timeout: 10000 });
      const parentUrl = (await legacyPageUrl(page));
      if (parentUrl.searchParams.get('prod') !== '1' || !parentUrl.searchParams.get('d')) {
        throw new Error('Parent breadcrumb did not navigate to a ?prod=1 parent issue detail');
      }
      await page.evaluate(id => window._prodOpenDeliverable(id), writeFixtureRowId);
      await page.waitForSelector('.prod-detail-title', { timeout: 10000 });
    }
    await expectCount(page, '[data-prod-detail-card="properties"]', 1, 'Properties detail card');
    await expectCount(page, '[data-prod-detail-card="project"]', 1, 'Project detail card');
    if (!(await text(page, '.prod-activity')).includes('Feedback & tweaks')) throw new Error('Feedback section missing');
    // An empty canonical feed precedes the visible incomplete-feedback notice.
    // Require a visible state, rather than stopping at that hidden empty feed.
    await page.waitForSelector('.prod-activity [data-prod-comments-state]:visible, .prod-activity [data-prod-feedback-state]:visible, .prod-activity .prod-comment-loading:visible', { timeout: 10000 });
    const commentRowsAreBodyFirst = await page.evaluate(() => {
      const row = document.querySelector('.prod-comment');
      return !row || (!!row.querySelector('.prod-comment-author') && !!row.querySelector('.prod-comment-body'));
    });
    if (!commentRowsAreBodyFirst) throw new Error('Comment rows should render author and body');
    const composer = page.locator('[data-prod-disabled="composer"]');
    if (!(await composer.count()) || (await composer.first().getAttribute('data-prod-tip')) !== lockedWriteState.commentGate) {
      throw new Error('Linear-authoritative composer did not expose its lock reason');
    }
    await page.locator('[data-prod-disabled="composer"]').click();
    await expectToastContains(page, lockedWriteState.commentGate, 'Linear-authoritative composer lock');
    await expectExactCount(page, '[data-prod-disabled="detail-controls"], .prod-disabled-pill', 0, 'detail disabled scaffold controls');
    for (const operation of ['status', 'assignee', 'due']) {
      const control = page.locator('[data-prod-prop="' + operation + '"]').first();
      if ((await control.getAttribute('data-prod-write')) !== 'off'
        || (await control.getAttribute('aria-disabled')) !== 'true') {
        throw new Error('Linear-authoritative detail ' + operation + ' control was not marked locked');
      }
    }
    await page.locator('[data-prod-prop="due"]').first().dispatchEvent('click');
    await expectExactCount(page, '.prod-duepop', 0, 'Linear-authoritative detail due stays locked');
    await expectToastContains(page, lockedWriteState.dueGate, 'Linear-authoritative detail due lock');
    if (await page.locator('.prod-parent-link').count()) {
      await expectCount(page, '[data-prod-detail-card="parent"]', 1, 'Parent issue detail card');
    }
    const parentWithChild = await page.evaluate(() => {
      const rows = _prodIssues();
      const parent = rows.find(d => !d.parent && rows.some(k => k.parent === d.id));
      return parent ? parent.id : '';
    });
    if (parentWithChild) {
      await page.evaluate(id => window._prodOpenDeliverable(id), parentWithChild);
      await page.waitForSelector('[data-prod-section="subissues"] .prod-subrow', { timeout: 10000 });
      // Sub-issue creation is not reachable from Production at all
      // (CLAUDE.md standing rule) -- only the content calendar creates.
      // _prodAddSubIssueButtonHTML was removed outright, not just gated,
      // so no [data-prod-add-subissue] affordance renders here anymore.
      await expectExactCount(page, '[data-prod-section="subissues"] [data-prod-add-subissue]', 0, 'no add sub-issue affordance on a parent with children');
      const parentSubIssueShape = await page.evaluate(() => {
        const row = document.querySelector('[data-prod-section="subissues"] .prod-subrow');
        const id = row ? row.getAttribute('data-prod-subrow') : '';
        const issue = id ? _prodIssue(id) : null;
        const label = issue ? _prodIssueLabel(issue) : '';
        const text = row ? row.textContent.replace(/\s+/g, ' ').trim() : '';
        return !!row && !!row.querySelector('.prod-title') && !!row.querySelector('.prod-due') && (!!row.querySelector('.prod-chip-client') === (issue.project !== _prodIssue(issue.parent).project)) && (!label || !text.includes(label));
      });
      if (!parentSubIssueShape) throw new Error('Parent sub-issue rows should show title and date, the client only when it is not the parent\'s, and no child issue IDs');
      await page.locator('[data-prod-section="subissues"] .prod-subrow').first().click();
      await page.waitForSelector('[data-prod-subissue-of]', { timeout: 10000 });
      if (!(await text(page, '[data-prod-subissue-of]')).includes('Sub-issue of')) throw new Error('Child issue missing Sub-issue of body context');
      await expectCount(page, '.prod-detail-context .prod-context-project', 1, 'child issue project context chip');
    }
    await page.evaluate(() => window._prodSetView('list'));
    await page.waitForSelector('.prod-row, .prod-empty', { timeout: 10000 });
    const zeroChildRoot = await page.evaluate(() => {
      const rows = _prodIssues();
      const issue = rows.find(row => !row.parent && !rows.some(child => child.parent === row.id));
      return issue ? { id: issue.id } : null;
    });
    if (zeroChildRoot) {
      await page.evaluate(id => window._prodOpenDeliverable(id), zeroChildRoot.id);
      await page.waitForSelector('.prod-detail-title', { timeout: 10000 });
      // The empty Sub-issues section used to render just to hold the Add
      // sub-issue affordance; with that affordance removed outright, an
      // empty parent renders neither the populated nor the former
      // "subissues-empty" section at all.
      if (await page.locator('[data-prod-section="subissues"], [data-prod-section="subissues-empty"]').count()) {
        throw new Error('Empty Sub-issues section should be hidden');
      }
      await expectExactCount(page, '[data-prod-add-subissue]', 0, 'no add sub-issue affordance on a childless root issue');
    }
    await page.evaluate(() => window._prodSetView('list'));
    await page.waitForSelector('.prod-row, .prod-empty', { timeout: 10000 });
    const topLevelParentId = await page.evaluate(() => {
      const issue = _prodIssues().find(i => i.isHierarchyParent && !i.parent);
      return issue ? issue.id : '';
    });
    if (topLevelParentId) {
      await page.evaluate(id => _prodOpenDeliverable(id), topLevelParentId);
      await page.waitForSelector('.prod-detail[data-prod-hierarchy-parent="1"]', { timeout: 10000 });
      if (await page.locator('[data-prod-crumb-batch], [data-prod-detail-card="parent"]').count()) {
        throw new Error('A top-level hierarchy parent should not invent a parent crumb/card');
      }
    }
    const nestedParentId = await page.evaluate(() => {
      const issue = _prodIssues().find(i => i.isHierarchyParent && i.parent);
      return issue ? issue.id : '';
    });
    if (nestedParentId) {
      await page.evaluate(id => _prodOpenDeliverable(id), nestedParentId);
      await page.waitForSelector('.prod-detail[data-prod-hierarchy-parent="1"]', { timeout: 10000 });
      if (!(await page.locator('[data-prod-subissue-of], [data-prod-detail-card="parent"]').count())) {
        throw new Error('A nested hierarchy parent should retain its own parent context');
      }
    }

    await page.locator('.prod-nav-btn', { hasText: 'Projects' }).first().click();
    await page.waitForSelector('.prod-board', { timeout: 10000 });
    const columns = await page.locator('.prod-col').evaluateAll(nodes => nodes.map(n => n.getAttribute('data-prod-col')));
    for (const col of ['backlog', 'planned', 'prog', 'paused', 'completed', 'canceled']) {
      if (!columns.includes(col)) throw new Error('Projects board missing column: ' + col);
    }
    await page.locator('[data-prod-pcolcollapse]').first().click();
    await expectCount(page, '.prod-col.collapsed .prod-col-rail', 1, 'collapsed board column rail');
    await page.locator('[data-prod-pcolcollapse]').first().click();
    await expectCount(page, '.prod-col-head [data-prod-disabled="add-client-board-card"], .prod-col-head [data-prod-disabled="board-column-options"]', 0, 'fake board column add/options controls');
    const emptyColumnsStatic = await page.evaluate(() => {
      const emptyCols = [...document.querySelectorAll('.prod-col.is-empty')];
      const cardCols = [...document.querySelectorAll('.prod-col.has-cards')];
      return emptyCols.length > 0
        && cardCols.length > 0
        && emptyCols.every(col => !col.querySelector('[data-prod-disabled="add-client-board-card"], [data-prod-disabled="board-column-options"]'))
        && cardCols.every(col => !col.querySelector('[data-prod-disabled="add-client-board-card"], [data-prod-disabled="board-column-options"]'));
    });
    if (!emptyColumnsStatic) throw new Error('Project-board columns should not show fake header add/options controls');
    await expectCount(page, '[data-prod-client-card]', 1, 'project cards');
    const card = page.locator('[data-prod-client-card]').first();
    for (const sel of ['.prod-card-check', '.prod-card-ico', '.prod-card-title', '.prod-card-status svg', '.prod-avatar']) {
      if (!(await card.locator(sel).count())) throw new Error('Project card missing artifact part: ' + sel);
    }
    await expectCount(page, '[data-prod-client-card] [data-prod-pstatus]', 1, 'project card status picker control');
    await expectCount(page, '[data-prod-client-card] [data-prod-plead]', 1, 'project card lead picker control');
    await expectCount(page, '[data-prod-client-card] [data-prod-ptarget]', 1, 'project card target picker control');
    await card.click({ modifiers: ['Control'] });
    await expectCount(page, '[data-prod-card-actionbar] [data-prod-card-select-count]', 1, 'read-only project card selection actionbar');
    await page.locator('#cb-status').click();
    await expectCount(page, '#prodLayer .prod-pop [data-prod-ppick]', 1, 'project card bulk guarded status picker');
    await page.keyboard.press('Escape');
    await page.evaluate(() => { _prodState.cardSel.clear(); _prodRender(); });
    await page.locator('[data-prod-client-card] [data-prod-pstatus]').first().click();
    await expectCount(page, '#prodLayer .prod-pop [data-prod-ppick]', 1, 'project card guarded status picker');
    await page.keyboard.press('Escape');
    await card.click();
    await page.waitForSelector('[data-prod-project-detail]', { timeout: 10000 });
    await expectCount(page, '[data-prod-project-subbar]', 1, 'project detail issue-list toolbar');
    await expectExactCount(page, '[data-prod-project-tab]', 0, 'project detail status tabs removed');
    await expectCount(page, '[data-prod-project-details-toggle]', 1, 'project details visibility toggle');
    await expectCount(page, '#prodFilterBtn', 1, 'project detail filter control');
    await expectCount(page, '#prodGroupBtn', 1, 'project detail display control');
    const projectToolbarOrderOk = await page.evaluate(() => {
      const subbar = document.querySelector('[data-prod-project-subbar]');
      const buttons = subbar ? [...subbar.querySelectorAll('button')].map(el => el.id || (el.hasAttribute('data-prod-project-details-toggle') ? 'details' : '')) : [];
      return buttons.indexOf('details') === buttons.indexOf('prodFilterBtn') + 1;
    });
    if (!projectToolbarOrderOk) throw new Error('Project details control should sit next to the Filter button');
    await page.locator('#prodGroupBtn').click();
    await page.locator('#prodLayer [data-prod-grp="assignee"]').click();
    await page.waitForSelector('[data-prod-project-groups="assignee"]', { timeout: 5000 });
    if (!(await page.evaluate(() => _prodState.groupBy === 'assignee' && document.querySelectorAll('[data-prod-project-group]').length > 0))) {
      throw new Error('Project Display group-by option did not regroup project rows');
    }
    const childRowsBeforeToggle = await page.locator('[data-prod-project-parent]:not([data-prod-project-parent=""])').count();
    await page.locator('#prodGroupBtn').click();
    await page.locator('#prodLayer [data-prod-show-subissues]').click();
    await page.waitForTimeout(120);
    const childRowsAfterToggle = await page.locator('[data-prod-project-parent]:not([data-prod-project-parent=""])').count();
    if (childRowsBeforeToggle && childRowsAfterToggle) {
      throw new Error('Project Display Show sub-issues toggle did not hide project child rows');
    }
    const projectSideCountTracksVisible = await page.evaluate(() => {
      const visible = document.querySelectorAll('[data-prod-project-issue]').length;
      const sideText = (document.querySelector('[data-prod-detail-card="project-issues"] .prod-side-row')?.textContent || '').trim();
      return sideText === String(visible) + ' issue' + (visible === 1 ? '' : 's');
    });
    if (!projectSideCountTracksVisible) throw new Error('Project side issue count should track visible project rows');
    const projectRowShapeOk = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('[data-prod-project-issue]')];
      const emptyDuePills = [...document.querySelectorAll('[data-prod-project-issue] .prod-due.optional')];
      const emptyDueLabel = pill => (pill.querySelector(':scope > span:last-child')?.textContent || '').trim();
      return (rows.length === 0 || rows.every(row => row.querySelector('.prod-status[data-st]') && row.querySelector('.prod-id') && row.querySelector('.prod-title') && row.querySelector('.prod-due') && row.querySelector('[data-prod-assign]')))
        && emptyDuePills.every(pill => emptyDueLabel(pill) === 'Add date');
    });
    if (!projectRowShapeOk) throw new Error('Project issue rows are missing issue-list metadata controls or readable empty due labels');
    await expectExactCount(page, '.prod-project-groups .prod-project-group [data-prod-disabled="add-project-issue"]', 0, 'project-detail group add controls');
    await expectCount(page, '[data-prod-pstatus]', 1, 'project detail status property');
    await expectCount(page, '[data-prod-plead]', 1, 'project detail lead property');
    await expectCount(page, '[data-prod-ptarget]', 1, 'project detail target property');
    await expectExactCount(page, '[data-prod-disabled="project-controls"], .prod-disabled-pill', 0, 'project detail disabled scaffold controls');
    await page.locator('[data-prod-pstatus]').first().click();
    await expectCount(page, '#prodLayer .prod-pop [data-prod-ppick]', 1, 'project detail guarded status picker');
    await page.keyboard.press('Escape');
    await page.evaluate(() => window._prodSetView('board'));
    const cardIconBadFallback = await page.locator('[data-prod-client-card] .prod-card-ico').evaluateAll(nodes => nodes.some(n => (n.textContent || '').trim() === 'S' && !n.querySelector('svg')));
    if (cardIconBadFallback) throw new Error('Project card icon fell back to the letter S instead of the artifact project glyph');
    await card.click({ button: 'right' });
    await expectCount(page, '.prod-pop [data-prod-ctx="copy"]', 1, 'project card context Copy link item');
    await expectCount(page, '.prod-pop [data-prod-pctx="pstatus"]', 1, 'project card context status action');
    await expectCount(page, '.prod-pop [data-prod-pctx="plead"]', 1, 'project card context lead action');
    await expectCount(page, '.prod-pop [data-prod-pctx="ptarget"]', 1, 'project card context target action');
    await expectExactCount(page, '.prod-pop [data-prod-disabled^="context-change-status"], .prod-pop [data-prod-disabled^="context-set-lead"], .prod-pop [data-prod-disabled^="context-set-target"]', 0, 'project card context disabled mutation items');
    await page.locator('.prod-pop [data-prod-pctx="pstatus"]').click();
    await expectCount(page, '#prodLayer .prod-pop [data-prod-ppick]', 1, 'project context guarded status picker');
    await page.keyboard.press('Escape');
    await card.click({ button: 'right' });
    await page.locator('.prod-pop [data-prod-ctx="copy"]').click();
    await page.waitForSelector('#prodToast.show', { timeout: 3000 });
    const copiedProjectLink = await page.evaluate(() => window.__prodCopied || window.__prodLastCopied || '');
    if (!/\/synclinear(\?|$)/.test(copiedProjectLink) || !copiedProjectLink.includes('client=')) throw new Error('Project Copy link did not create a /synclinear?client= deep link');

    await page.locator('.prod-nav').filter({ hasText: 'Video' }).locator('.prod-nav-btn', { hasText: 'Projects' }).first().click();
    await page.waitForSelector('.prod-board', { timeout: 10000 });
    const teamUrl = (await legacyPageUrl(page));
    if (teamUrl.searchParams.get('prod') !== '1' || teamUrl.searchParams.get('team') !== 'video' || teamUrl.searchParams.get('view') !== 'board') {
      throw new Error('Team-scoped Projects board did not preserve ?prod=1&team=video&view=board');
    }

    await page.evaluate(() => localStorage.setItem('syncview_theme', 'dark'));
    /* Let the app finish its own reads before the reload. A reload cancels
       whatever the old document still has in flight (finished-cards pages, a
       delta or authority tick), and a cancelled read is reported as a failed
       read. So stop the page's own repeating ticks (the 30-second refresh and
       the authority re-read start reads on their own), let what is already on
       its way land, and only then reload. The audit still sees every read and
       every outcome; the suite just does not cut its own reads off. */
    await page.evaluate(() => { clearInterval(_prodOperationalTimer); clearInterval(_prodAuthorityTimer); });
    await readConsoleAudit.quiesce();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.prod-row, .prod-empty, .prod-error', { timeout: 30000 });
    if (await page.locator('.prod-error').count()) throw new Error('Dark Production preview rendered an error card');
    const darkSmoke = await page.evaluate(() => document.documentElement.getAttribute('data-theme') === 'dark' && !!document.querySelector('.prod-view'));
    if (!darkSmoke) throw new Error('Production preview did not follow syncview_theme=dark');

    // Last, so a tick of the reloaded page cannot open one more read right after the
    // audit's wait for the app's own reads has ended.
    await holdBackgroundRefresh(page);
    const readConsole = await readConsoleAudit.settle();
    await assertNoWriteRequests(requests);
    if (!readConsole.ok) throw new Error('Browser errors: ' + readConsole.error);
    console.log(`prod-structure-subset: artifact sidebar, list rows, status glyphs, detail cards, projects board, read-only controls, ${readConsole.recoveredReadAttempts} recovered read retries, and ${readConsole.navigationAborts} navigation-aborted reads passed`);
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }
})().catch(err => {
  console.error(err && err.stack ? err.stack : String(err));
  process.exit(1);
});

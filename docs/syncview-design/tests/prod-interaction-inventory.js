'use strict';
/*
 * Finished-read-only interaction inventory for the wired ?prod=1 tab.
 *
 * This is intentionally broader than the parity spot checks: it walks the main
 * Production states and proves that visible controls either change local state,
 * navigate, open guarded chrome, show the read-only guard, or are intentionally
 * disabled/active no-ops. It also checks right-click menus, hover tips, browser
 * errors, and the no-write request invariant.
 */
const { seedStaffGate } = require('../../../qa/staff-gate-seed.js');
const { chromium } = require('playwright');
const { serveStatic, isNonReadRequest, waitForProductionIdle } = require('./prod-test-utils');

const selectionOnly = process.argv.includes('--selection-only');


const candidateSelector = [
  '#prodRoot button',
  '#prodRoot [onclick]',
  '#prodRoot [oncontextmenu]',
  '#prodRoot .prod-row',
  '#prodRoot .prod-card[data-prod-client-card]',
  '#prodRoot .prod-subrow',
  '#prodRoot .prod-group',
  '#prodRoot .prod-status[data-st]',
  '#prodRoot .prod-due',
  '#prodRoot .prod-assign-hot',
  '#prodRoot [data-prod-pstatus]',
  '#prodRoot [data-prod-plead]',
  '#prodRoot [data-prod-ptarget]',
].join(',');

/* Read-only POSTs the opened detail makes, recognised by their EXACT body shape
   rather than their verb (the same allowlist prod-structure-subset,
   prod-comments-browser and prod-readonly-smoke keep). The comment thread, the
   label list, the description and the asset links are POSTs only because those
   columns are not browser-readable and the request has to carry a scope. None
   carries a patch, an operation or an entity. A shape-blind "reads are fine"
   exemption would be wide enough for a real write to walk through, so every key
   set is exact and anything else still counts as a write. */
function isProtectedReadPost(req) {
  if (req.method() !== 'POST') return false;
  let pathname = '';
  try { pathname = new URL(req.url()).pathname; } catch (_) { return false; }
  let body = null;
  try { body = JSON.parse(req.postData() || 'null'); } catch (_) { return false; }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
  const shape = Object.keys(body).sort().join(',');
  if (pathname === '/functions/v1/production-comments') {
    return (shape === 'before,deliverable_id,limit'
      || (shape === 'before,deliverable_id,include_feedback,limit' && body.include_feedback === true))
      && typeof body.deliverable_id === 'string' && body.deliverable_id.length > 0 && body.limit === 50;
  }
  if (pathname !== '/functions/v1/production-write' || body.surface !== 'production' || typeof body.id !== 'string') return false;
  if (body.action === 'labels_read') return shape === 'action,id,surface';
  if (body.action === 'asset_access_read' || body.action === 'description_read') {
    return (shape === 'action,client_slug,id,surface'
      || body.action === 'asset_access_read' && shape === 'action,client_slug,id,links_first,surface' && body.links_first === true) && typeof body.client_slug === 'string';
  }
  return false;
}

async function reset(page, stateName) {
  await page.keyboard.press('Escape').catch(() => {});
  await page.evaluate(name => {
    window._prodClearLayer && window._prodClearLayer();
    document.querySelectorAll('.prod-cmd-bd').forEach(el => el.remove());
    const toast = document.getElementById('prodToast');
    if (toast) { toast.classList.remove('show'); toast.textContent = ''; }
    _prodState.paletteOpen = false;
    _prodState.view = 'list';
    _prodState.team = 'all';
    _prodState.clientSlug = '';
    _prodState.openId = '';
    _prodState.openBatchId = '';
    _prodState.openProjectId = '';
    _prodState.tab = 'active';
    _prodState.projectDetailsOpen = true;
    _prodState.groupBy = 'status';
    _prodState.orderBy = 'due';
    _prodState.showSubIssues = true;
    _prodState.filters = [];
    _prodState.collapsed = new Set();
    _prodState.colCollapsed = new Set();
    _prodState.selected = new Set();
    _prodState.selAnchor = '';
    _prodState.cardSel = new Set();
    _prodState.cardAnchor = '';
    _prodState.focusRow = '';
    _prodState.hoverRow = '';
    _prodState.focusCard = '';
    _prodState.hoverCard = '';
    if (name === 'detail') {
      const first = _prodIssueRows()[0] || _prodIssues()[0];
      if (first) _prodOpenDeliverable(first.id);
      return;
    }
    if (name === 'board' || name === 'boardSelected') {
      _prodOpenTeamView('video', 'board');
      if (name === 'boardSelected') {
        const first = _prodBoardFlat()[0];
        if (first) _prodState.cardSel = new Set([first]);
      }
      _prodRender();
      return;
    }
    if (name === 'project') {
      const projectId = Object.keys(_prodProjects()).find(k => _prodIssues().some(i => i.project === k && !i.parent));
      if (projectId) _prodOpenProject(projectId);
      return;
    }
    if (name === 'filteredEmpty') {
      _prodState.filters = [{ field: 'status', values: ['__none__'] }];
      _prodRender();
      return;
    }
    if (name === 'listSelected') {
      _prodRender();
      const first = _prodIssueRows()[0];
      if (first) _prodState.selected = new Set([first.id]);
      _prodRender();
      return;
    }
    _prodRender();
  }, stateName);
  await page.waitForTimeout(80);
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
}

async function snapshot(page) {
  return await page.evaluate(() => {
    const layer = document.getElementById('prodLayer');
    const toast = document.getElementById('prodToast');
    const root = document.getElementById('prodRoot');
    const text = root ? root.textContent : '';
    return {
      url: location.href,
      view: _prodState.view,
      team: _prodState.team,
      clientSlug: _prodState.clientSlug,
      openId: _prodState.openId,
      openBatchId: _prodState.openBatchId,
      openProjectId: _prodState.openProjectId,
      tab: _prodState.tab,
      secOpen: JSON.stringify(_prodState.secOpen || {}),
      filters: JSON.stringify(_prodState.filters || []),
      groupBy: _prodState.groupBy,
      orderBy: _prodState.orderBy,
      collapsed: JSON.stringify([...(_prodState.collapsed || [])].sort()),
      selected: _prodState.selected ? _prodState.selected.size : 0,
      cardSel: _prodState.cardSel ? _prodState.cardSel.size : 0,
      layerOpen: !!(layer && layer.innerHTML),
      cmdOpen: !!document.querySelector('.prod-cmd-bd'),
      staffIdentityOpen: !!document.getElementById('staffIdentityOverlay'),
      // The reaction footprint is the toast TEXT, not its visibility at
      // sampling time: the toast auto-dismisses after 1.6s, and on a slow
      // backend the after-snapshot can run later than that, reading a
      // legitimate acknowledgement as a silent no-op. reset() clears the
      // text, so any new text is a detected reaction regardless of timing.
      toast: toast ? toast.textContent.trim() : '',
      textLen: text.length,
    };
  });
}

/* How many times #prodRoot has been rebuilt (a _prodRender swaps its children
   wholesale). Counted by a childList observer on the root alone, installed once
   the first load has settled; a hover that sees this move was measuring a page
   that changed under it. */
async function rootSwaps(page) {
  return await page.evaluate(() => window.__prodRootSwaps || 0).catch(() => 0);
}
function repaintNote(swaps) {
  return swaps > 0 ? ' (repainted under the probe)' : '';
}

function changed(a, b) {
  return Object.keys(a).some(k => a[k] !== b[k]);
}

async function candidates(page) {
  return await page.evaluate(sel => {
    const seen = new Set();
    const all = Array.from(document.querySelectorAll(sel)).filter(el => {
      if (!el || seen.has(el)) return false;
      seen.add(el);
      if (el.classList && el.classList.contains('prod-row')) return false;
      if (el.classList && el.classList.contains('prod-check')) return false;
      if (el.classList && el.classList.contains('prod-status') && el.hasAttribute('onclick')) return false;
      if (el.classList && el.classList.contains('prod-due')) return false;
      if (el.classList && el.classList.contains('prod-assign-hot')) return false;
      if (el.classList && el.classList.contains('prod-chip-client')) return false;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden' && cs.display !== 'none';
    }).map((el, i) => {
      const attrs = {};
      for (const a of el.attributes) {
        if (/^(id|class|onclick|oncontextmenu|data-prod|data-|title|disabled|aria-disabled)$/i.test(a.name)) attrs[a.name] = a.value;
      }
      return {
        el,
        i,
        tag: el.tagName,
        text: (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 90),
        cls: el.className || '',
        disabled: !!el.disabled || el.getAttribute('aria-disabled') === 'true',
        attrs,
      };
    });
    const bucketCounts = new Map();
    const sampled = [];
    for (const item of all) {
      const attrs = item.attrs || {};
      const prodKeys = Object.keys(attrs)
        .filter(k => (k.startsWith('data-prod') && !k.startsWith('data-prod-probe')) || k === 'onclick' || k === 'oncontextmenu' || k === 'id')
        .sort()
        .map(k => `${k}=${attrs[k]}`)
        .join(',');
      const textShape = item.text.replace(/\d+/g, '#').replace(/[A-Z]{2,}-#/g, 'ID-#').slice(0, 36);
      const key = [item.tag, item.cls, prodKeys, textShape].join('|');
      const n = bucketCounts.get(key) || 0;
      if (n >= 2) continue;
      bucketCounts.set(key, n + 1);
      item.key = key;
      item.occ = n;
      sampled.push(item);
      if (sampled.length >= 70) break;
    }
    sampled.forEach((item, i) => {
      item.i = i;
      item.el.setAttribute('data-prod-probe-idx', String(i));
      delete item.el;
    });
    return sampled;
  }, candidateSelector);
}

function allowedNoop(c) {
  const cls = String(c.cls || '');
  const attrs = c.attrs || {};
  const text = c.text || '';
  return c.disabled
    || attrs['data-prod-disabled']
    || /\bactive\b/.test(cls)
    || /\bprod-readonly-control\b/.test(cls)
    || /\bprod-preview-chip\b/.test(cls)
    || /\bprod-created\b/.test(cls)
    || (c.attrs && c.attrs.oncontextmenu && !c.attrs.onclick)
    || (c.tag === 'BUTTON' && !attrs.onclick && /^Open$|^Active$/.test(text));
}


/* Closed list of assertion ids for the CI summary, in the style of
   prod-layout-polish.js. Each rule maps a failure message SHAPE to a literal id;
   the message body (control text, selectors, URLs, error text) is never printed.
   A failure that matches no rule is simply not named. */
const INTERACTION_ASSERTIONS = [
  ['ipi_js_error_after_click', /JS error after click/],
  ['ipi_silent_noop', /silent no-op/],
  ['ipi_list_contextmenu', /list group right-click/],
  ['ipi_context_menu_missing', /right-click did not open a Production context menu/],
  ['ipi_project_menu_actions', /board project right-click menu/],
  ['ipi_hover_tip', /hover tip did not render/],
  ['ipi_row_open', /row click did not open/],
  ['ipi_row_checkbox', /row checkbox did not select/],
  ['ipi_locked_fixture', /Linear-authoritative fixture/],
  ['ipi_locked_row_controls', /did not stay locked with the authority guard/],
  ['ipi_client_chip', /row client chip did not open/],
  ['ipi_subissue_rows', /sub-issue|parent detail|parent sub-issue/],
  ['ipi_card_cursor', /project card cursor/],
  ['ipi_fake_controls', /fake favorite|fake add\/options/],
  ['ipi_write_like_requests', /write-like requests observed/],
  ['ipi_browser_errors', /^browser errors:/],
  ['ipi_probe_errors', /^page probe errors:/],
  ['ipi_error_card', /Production preview rendered an error card/],
  // Not a failure of its own: rides along with ipi_hover_tip when #prodRoot was
  // rebuilt during that hover (hovering itself never renders the root; a click
  // legitimately does, so the click sweep does not carry it).
  ['ipi_repaint_under_probe', /\(repainted under the probe\)/],
];
/* Ids for a stage that stops the whole run before any assertion can fire. */
const INTERACTION_STAGE_IDS = { firstPaint: 'ipi_first_paint_timeout', loadSettle: 'ipi_load_settle_timeout', errorCard: 'ipi_error_card' };
const INTERACTION_STATES = ['list', 'listSelected', 'filteredEmpty', 'detail', 'board', 'boardSelected', 'project'];

function reportFailedAssertions(failures) {
  const ids = [];
  for (const [id, re] of INTERACTION_ASSERTIONS) {
    if (!failures.some(f => re.test(String(f)))) continue;
    ids.push(id);
  }
  /* Which click state, by closed list only. */
  for (const st of INTERACTION_STATES) {
    if (failures.some(f => String(f).startsWith(st + ' '))) ids.push('ipi_state_' + st);
  }
  if (ids.length) console.log('INTERACTION_FAILED_ASSERTIONS ' + ids.join(' '));
}

function sameCandidate(a, b) {
  return a && b && a.key === b.key && a.occ === b.occ;
}

async function clickInventory(page, stateName) {
  await reset(page, stateName);
  const list = await candidates(page);
  const failures = [];
  for (const c of list) {
    if (c.disabled) continue;
    await reset(page, stateName);
    const fresh = await candidates(page);
    const target = fresh.find(x => sameCandidate(x, c)) || fresh.find(x => x.key === c.key);
    if (!target) continue;
    // Disabledness is judged on the FRESH target, not the state-start capture:
    // the manual-refresh button disables itself while a refresh is in flight,
    // so a control captured enabled can be legitimately disabled by its turn.
    // Clicking a disabled button fires no handler -- a no-op by design, not a
    // silent one.
    if (target.disabled) continue;
    await page.evaluate(() => {
      window._prodClearLayer && window._prodClearLayer();
      document.querySelectorAll('.prod-cmd-bd').forEach(el => el.remove());
    });
    const before = await snapshot(page);
    const beforeErrors = await page.evaluate(() => window.__prodProbeErrors.length);
    // Disabledness must be judged at DISPATCH time, in the same evaluate as
    // the click: the manual-refresh button disables itself whenever a refresh
    // is in flight, and a background tick can start one in the gap between
    // the candidate capture and this dispatch. A disabled button fires no
    // handler -- a no-op by design, not a silent one.
    const dispatched = await page.evaluate(i => {
      const el = document.querySelector(`#prodRoot [data-prod-probe-idx="${i}"]`);
      if (!el || el.disabled) return { clicked: false };
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
      return { clicked: true };
    }, target.i);
    if (!dispatched.clicked) continue;
    await page.waitForTimeout(220);
    const after = await snapshot(page);
    const afterErrors = await page.evaluate(() => window.__prodProbeErrors.length);
    if (afterErrors > beforeErrors) failures.push(`${stateName} JS error after click: ${c.tag}.${c.cls} "${c.text}"`);
    if (!changed(before, after) && !allowedNoop(c)) {
      failures.push(`${stateName} silent no-op: ${c.tag}.${c.cls} "${c.text}" matched=${target.tag}.${target.cls} "${target.text}" attrs=${JSON.stringify(c.attrs)}`);
    }
  }
  return { stateName, checked: list.length, failures };
}

async function rightClickChecks(page) {
  const failures = [];
  await reset(page, 'list');
  const group = page.locator('.prod-group').first();
  if (await group.count()) {
    const prevented = await group.evaluate(el => {
      const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window });
      el.dispatchEvent(ev);
      return ev.defaultPrevented;
    });
    if (!prevented) failures.push('list group right-click did not suppress the browser context menu');
    await page.evaluate(() => window._prodClearLayer && window._prodClearLayer());
  }

  const checks = [
    ['list', '.prod-row'],
    ['board', '.prod-card[data-prod-client-card]'],
    ['detail', '.prod-detail'],
    ['detail', '.prod-subrow'],
    ['project', '[data-prod-project-issue]'],
  ];
  for (const [stateName, sel] of checks) {
    await reset(page, stateName);
    const loc = page.locator(sel).first();
    if (!(await loc.count())) continue;
    await loc.click({ button: 'right', timeout: 2500, force: true });
    await page.waitForTimeout(150);
    const ok = await page.locator('#prodLayer .prod-pop [data-prod-ctx="copy"], #prodLayer .prod-pop [data-prod-ctx="status"]').count();
    if (!ok) failures.push(`${stateName} right-click did not open a Production context menu for ${sel}`);
    if (stateName === 'board') {
      const activeProjectActions = await page.locator('#prodLayer .prod-pop [data-prod-pctx="pstatus"], #prodLayer .prod-pop [data-prod-pctx="plead"], #prodLayer .prod-pop [data-prod-pctx="ptarget"]').count();
      const fakeProjectActions = await page.locator('#prodLayer .prod-pop [data-prod-disabled^="context-change-status"], #prodLayer .prod-pop [data-prod-disabled^="context-set-lead"], #prodLayer .prod-pop [data-prod-disabled^="context-set-target"]').count();
      if (activeProjectActions !== 3 || fakeProjectActions) failures.push('board project right-click menu did not expose active status/lead/target pickers');
    }
    await page.evaluate(() => window._prodClearLayer && window._prodClearLayer());
  }
  return failures;
}

async function hoverChecks(page) {
  await reset(page, 'list');
  const tips = await page.locator('#prodRoot [data-prod-tip]').count();
  const limit = Math.min(tips, 16);
  const failures = [];
  for (let i = 0; i < limit; i++) {
    const loc = page.locator('#prodRoot [data-prod-tip]').nth(i);
    const raw = await loc.getAttribute('data-prod-tip');
    if (!raw) continue;
    const swapsBefore = await rootSwaps(page);
    await loc.hover({ timeout: 2500, force: true });
    await page.waitForTimeout(460);
    const shown = await page.locator('#prodTip').evaluate(el => (el.textContent || '').trim()).catch(() => '');
    if (!shown) failures.push(`hover tip did not render for "${raw}"` + repaintNote((await rootSwaps(page)) - swapsBefore));
    await page.mouse.move(1, 1);
    await page.waitForTimeout(30);
  }
  return { checked: limit, failures };
}

async function selectionChecks(page) {
  const failures = [];
  await reset(page, 'list');
  const firstRowId = await page.locator('#prodRoot .prod-row').first().getAttribute('data-prod-row');
  await page.locator('#prodRoot .prod-row').first().click({ timeout: 2500, force: true });
  await page.waitForTimeout(120);
  const openedRow = await page.evaluate(expected => _prodState.openId === expected && _prodState.view === 'detail', firstRowId);
  if (!openedRow) failures.push('row click did not open the deliverable detail path');
  await reset(page, 'list');
  const before = await page.evaluate(() => _prodState.selected.size);
  await page.locator('#prodRoot .prod-check').first().click({ timeout: 2500, force: true });
  await page.waitForTimeout(120);
  const after = await page.evaluate(() => ({
    selected: _prodState.selected.size,
    actionbar: !!document.querySelector('[data-prod-actionbar]'),
    view: _prodState.view,
  }));
  if (!(before === 0 && after.selected === 1 && after.actionbar && after.view === 'list')) {
    failures.push('row checkbox did not select locally without navigating');
  }
  await reset(page, 'list');
  const lockedWriteState = await page.evaluate(() => {
    window.__prodInteractionIdentityState = {
      mem: _syncviewStaffIdentityMem,
      loaded: _syncviewStaffIdentityLoaded,
      verified: _syncviewStaffIdentityVerified,
      authority: _prodState.authority,
      authorityLoaded: _prodState.authorityLoaded,
    };
    _syncviewStaffIdentityMem = {
      key: 'interaction-fixture-key',
      role: 'admin',
      member: { id: 'interaction-admin', name: 'Interaction Admin', role: 'admin', team: 'video' },
    };
    _syncviewStaffIdentityLoaded = true;
    _syncviewStaffIdentityVerified = true;
    /* Pinned, not just set: the page's own load or 30 s poll assigns
       _prodState.authority when its answer lands, and a real answer here would
       unlock the row for the invented admin (the avatar click then opens the
       assignee picker and asks the live backend for options). The pin makes
       those assignments no-ops until the fixture is torn down below. */
    const fixtureAuthority = { video: 'linear', graphics: 'linear' };
    Object.defineProperty(_prodState, 'authority', {
      configurable: true, enumerable: true,
      get: () => fixtureAuthority,
      set: () => {},
    });
    _prodState.authorityLoaded = true;
    // The browser TEST write bypass was removed 2026-08-06 (it could never
    // succeed at the gateway), so every row on a Linear-authoritative team is
    // locked now — this proof no longer has to steer around an exception.
    const issue = _prodIssues().find(row => row
      && row.id
      && !row.parent
      && (row.team === 'video' || row.team === 'graphics'))
      || _prodIssues().find(row => row
        && row.id
        && (row.team === 'video' || row.team === 'graphics'));
    if (issue) {
      _prodState.view = 'list';
      _prodState.team = issue.team;
      _prodState.tab = 'all';
      _prodState.filters = [];
      _prodState.clientSlug = '';
      _prodState.openId = '';
      _prodState.openBatchId = '';
      _prodState.openProjectId = '';
      _prodRender();
    }
    return {
      id: issue ? issue.id : '',
      linearHeld: !!(issue
        && _prodWriteTeam(issue.team)
        && _prodState.authority[_prodWriteTeam(issue.team)] === 'linear'),
      status: _prodWriteGateText(issue, 'status'),
      due: _prodWriteGateText(issue, 'due'),
      assignee: _prodWriteGateText(issue, 'assignee'),
    };
  });
  if (!lockedWriteState.id || !lockedWriteState.linearHeld
    || ![lockedWriteState.status, lockedWriteState.due, lockedWriteState.assignee]
    .every(text => text.includes('is view only for now. Linear is still the source.'))) {
    failures.push('Linear-authoritative fixture did not expose a locked row-control behavior');
  }
  const escapedLockedRowId = await page.evaluate(id => CSS.escape(String(id || '')), lockedWriteState.id);
  const lockedRowSelector = `#prodRoot [data-prod-row=${escapedLockedRowId}]`;
  const restoreLockedRow = async () => {
    const visible = await page.evaluate(id => {
      const issue = _prodIssue(id);
      if (!issue) return false;
      _prodState.view = 'list';
      _prodState.team = issue.team;
      _prodState.tab = 'all';
      _prodState.filters = [];
      _prodState.clientSlug = '';
      _prodState.openId = '';
      _prodState.openBatchId = '';
      _prodState.openProjectId = '';
      _prodRender();
      return !!document.querySelector('[data-prod-row="' + CSS.escape(id) + '"]');
    }, lockedWriteState.id);
    if (!visible) throw new Error('non-TEST Linear-authoritative fixture row was not visible');
  };
  await restoreLockedRow();
  await page.locator(`${lockedRowSelector} .prod-status[onclick]`).dispatchEvent('click');
  await page.waitForTimeout(120);
  const statusLayer = await page.locator('#prodLayer .prod-pop [data-prod-pick]').count();
  const statusToast = await page.locator('#prodToast.show').textContent().catch(() => '');
  if (statusLayer || !statusToast.includes(lockedWriteState.status)) failures.push('row status icon did not stay locked with the authority guard');
  await reset(page, 'list');
  await restoreLockedRow();
  await page.locator(`${lockedRowSelector} .prod-due`).dispatchEvent('click');
  await page.waitForTimeout(120);
  const dueLayer = await page.locator('#prodLayer .prod-duepop').count();
  const dueToast = await page.locator('#prodToast.show').textContent().catch(() => '');
  if (dueLayer || !dueToast.includes(lockedWriteState.due)) failures.push('row due pill did not stay locked with the authority guard');
  await reset(page, 'list');
  await restoreLockedRow();
  await page.locator(`${lockedRowSelector} .prod-assign-hot`).dispatchEvent('click');
  await page.waitForTimeout(120);
  const assignLayer = await page.locator('#prodLayer .prod-pop [data-prod-pick]').count();
  const assignToast = await page.locator('#prodToast.show').textContent().catch(() => '');
  if (assignLayer || !assignToast.includes(lockedWriteState.assignee)) failures.push('row assignee avatar did not stay locked with the authority guard');
  await page.evaluate(() => {
    const original = window.__prodInteractionIdentityState || {};
    _syncviewStaffIdentityMem = original.mem || null;
    _syncviewStaffIdentityLoaded = !!original.loaded;
    _syncviewStaffIdentityVerified = !!original.verified;
    delete _prodState.authority;
    _prodState.authority = original.authority || null;
    _prodState.authorityLoaded = !!original.authorityLoaded;
    delete window.__prodInteractionIdentityState;
    _prodRender();
  });
  await reset(page, 'list');
  const slug = await page.locator('#prodRoot .prod-chip-client').first().getAttribute('data-prod-crumbclient');
  if (slug) {
    await page.locator('#prodRoot .prod-chip-client').first().click({ timeout: 2500, force: true });
    await page.waitForTimeout(120);
    const opened = await page.evaluate(expected => _prodState.openProjectId === expected || _prodState.clientSlug === expected, slug);
    if (!opened) failures.push('row client chip did not open the project/client path');
  }
  await reset(page, 'list');
  const parentWithChild = await page.evaluate(() => {
    const rows = _prodIssues();
    const row = rows.find(d => rows.some(k => k.parent === d.id));
    return row ? row.id : '';
  });
  if (parentWithChild) {
    await page.evaluate(id => _prodOpenDeliverable(id), parentWithChild);
    await page.waitForSelector('#prodRoot .prod-subrow', { timeout: 5000 });
    const parentSubrow = await page.evaluate(() => {
      const row = document.querySelector('#prodRoot .prod-subrow');
      const id = row ? row.getAttribute('data-prod-subrow') : '';
      const issue = id ? _prodIssue(id) : null;
      return {
        id,
        label: issue ? _prodIssueLabel(issue) : '',
        text: row ? row.textContent.replace(/\s+/g, ' ').trim() : '',
        hasProjectChip: !!(row && row.querySelector('.prod-chip-client')),
        // Sub-issue creation is not reachable from Production at all
        // (CLAUDE.md standing rule); the affordance was removed outright.
        hasAddButton: !!document.querySelector('#prodRoot [data-prod-add-subissue]'),
      };
    });
    if (parentSubrow.hasAddButton) failures.push('parent detail still exposes an add-sub-issue affordance -- sub-issue creation must only be possible from the content calendar');
    if (!parentSubrow.hasProjectChip) failures.push('parent sub-issue row did not expose project metadata');
    if (parentSubrow.label && parentSubrow.text.includes(parentSubrow.label)) {
      failures.push('parent sub-issue row still shows the child issue id instead of title-first Linear styling');
    }
    await page.evaluate(() => {
      const main = document.querySelector('#prodRoot .prod-detail-main');
      if (main) main.scrollTop = main.scrollHeight;
      window.scrollTo(0, document.body.scrollHeight);
    });
    const clickedSubrow = await page.evaluate(() => {
      const row = document.querySelector('#prodRoot .prod-subrow');
      if (!row) return false;
      row.scrollIntoView({ block: 'center', inline: 'nearest' });
      row.click();
      return true;
    });
    if (!clickedSubrow) failures.push('parent detail lost its sub-issue row before navigation');
    await page.waitForTimeout(180);
    const subDetail = await page.evaluate(() => {
      const main = document.querySelector('#prodRoot .prod-detail-main');
      const crumb = document.querySelector('#prodRoot .prod-detail-crumb');
      return {
        scrollTop: main ? main.scrollTop : -1,
        bodyTop: window.scrollY,
        crumbText: crumb ? crumb.textContent.replace(/\s+/g, ' ').trim() : '',
        contextText: (document.querySelector('#prodRoot [data-prod-subissue-of]') || {}).textContent || '',
        hasContextProject: !!document.querySelector('#prodRoot .prod-detail-context .prod-context-project'),
      };
    });
    if (subDetail.scrollTop > 2) failures.push('sub-issue detail did not reset its internal scroll to the top');
    if (!/Issue/.test(subDetail.crumbText) || !/Sub-issue/.test(subDetail.crumbText)) {
      failures.push('sub-issue breadcrumb did not expose Issue/Sub-issue context');
    }
    if (!/Sub-issue of/.test(subDetail.contextText)) failures.push('sub-issue detail did not expose the body-level Sub-issue of context');
    if (!subDetail.hasContextProject) failures.push('sub-issue detail did not expose the project context chip');
  }
  await reset(page, 'board');
  const cardCursor = await page.locator('#prodRoot .prod-card[data-prod-client-card]').first().evaluate(el => getComputedStyle(el).cursor).catch(() => '');
  if (cardCursor !== 'pointer') failures.push(`project card cursor should be pointer, got ${cardCursor || 'empty'}`);
  const topbarFakeControls = await page.locator('#prodRoot .prod-topbar [data-prod-disabled="favorite-view"], #prodRoot .prod-topbar [data-prod-disabled="favorite-issue"], #prodRoot .prod-topbar [data-prod-disabled="favorite-project"], #prodRoot .prod-topbar [data-prod-disabled="notifications"]').count();
  if (topbarFakeControls) failures.push(`Production topbars exposed ${topbarFakeControls} fake favorite/notification control(s)`);
  const emptyColumnActions = await page.evaluate(() => {
    const cols = [...document.querySelectorAll('#prodRoot .prod-col')];
    return cols.filter(col => col.querySelector('[data-prod-disabled="add-client-board-card"], [data-prod-disabled="board-column-options"]')).length;
  });
  if (emptyColumnActions) failures.push(`project board column headers exposed ${emptyColumnActions} fake add/options control set(s)`);
  return failures;
}

(async () => {
  const server = await serveStatic();
  const port = server.address().port;
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const requests = [];
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('request', req => requests.push(req));
  await seedStaffGate(page, { dropVerificationAfterBoot: true });
  /* The locked-row check below installs an invented admin identity, so opening a
     card makes the four read-only POSTs a verified staff page makes. Answer them
     here, with the same shapes prod-structure-subset answers with, so a key that
     is not real never reaches the live backend (a 401 there is a console error
     and a row in the write-refusal log). Every other call falls through. */
  await page.route('**/functions/v1/production-comments', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ comments: [], next_cursor: null, has_more: false }),
  }));
  await page.route('**/functions/v1/production-write', async route => {
    let body = null;
    try { body = JSON.parse(route.request().postData() || 'null'); } catch (_) {}
    const answer = payload => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
    if (body && body.surface === 'production' && typeof body.id === 'string') {
      if (body.action === 'labels_read') {
        return answer({ ok: true, complete: true, authority: 'linear', catalog: [], selected_label_ids: [], selected_labels: [] });
      }
      if (body.action === 'description_read' && typeof body.client_slug === 'string') {
        return answer({ ok: true, complete: true, row: { id: body.id, client_slug: body.client_slug, description: '' } });
      }
      if (body.action === 'asset_access_read' && typeof body.client_slug === 'string') {
        return answer({ ok: true, complete: true, assets: ['filming_plan', 'raw_footage', 'delivery_folder', 'deliverable_file']
          .map(slot => ({ slot, state: 'missing', url: null })) });
      }
    }
    return route.fallback();
  });
  await page.addInitScript(() => {
    window.__prodProbeErrors = [];
    window.addEventListener('error', e => window.__prodProbeErrors.push(e.message || String(e.error || e)));
    window.addEventListener('unhandledrejection', e => window.__prodProbeErrors.push(String(e.reason || e)));
    try {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async text => { window.__prodCopied = text; } },
      });
    } catch (_) {}
  });

  try {
    await page.goto(`http://127.0.0.1:${port}/?prod=1`, { waitUntil: 'domcontentloaded' });
    try {
      await page.waitForSelector('.prod-row, .prod-empty-state, .prod-error', { timeout: 30000 });
    } catch (e) { console.log('INTERACTION_FAILED_ASSERTIONS ' + INTERACTION_STAGE_IDS.firstPaint); throw e; }
    if (await page.locator('.prod-error').count()) { console.log('INTERACTION_FAILED_ASSERTIONS ' + INTERACTION_STAGE_IDS.errorCard); throw new Error('Production preview rendered an error card'); }
    /* The first rows can paint from the saved copy or the early reads while the
       full load (and the authority answer that comes with it) is still in
       flight. Everything below changes page state and re-renders, so a load that
       lands halfway through would replace what a check just set up. Wait for the
       load to settle first; the 30 s poll is handled where a check fakes state. */
    try {
      await page.waitForFunction(() => typeof _prodState !== 'undefined'
        && _prodState.loaded && !_prodState.loading && !_prodState.refreshing
        && !_prodState.fromCache && !_prodState.cachePartial && _prodState.authorityLoaded, null, { timeout: 60000 });
    } catch (e) { console.log('INTERACTION_FAILED_ASSERTIONS ' + INTERACTION_STAGE_IDS.loadSettle); throw e; }
    /* AND THEN HOLD THE PAGE STILL. The flags above say the first projection
       and the authority answer are in, but the finished-cards tail can still be
       landing, and after it the 30-second tick, the authority re-read and the
       realtime channel all repaint #prodRoot whenever live data has moved. This
       sweep runs about three minutes, so it met several of them: a hover whose
       node was swapped mid-hover ("element was detached from the DOM", then no
       tip -- the 27e6d15 ipi_hover_tip red, reproduced 2 of 3 here on
       2026-11-02) and, by the same route, a click compared across a rebuild
       (the 3ea2693 ipi_silent_noop red). Refresh has its own suites; this one
       is about what a click does, so wait for every load flag to stay down and
       stop the ticks and the channel, as the a11y and layout suites do
       (OPEN_REPAIRS 641). The Refresh button still works when clicked: it
       passes force. */
    try {
      await waitForProductionIdle(page, { timeout: 60000 });
    } catch (e) { console.log('INTERACTION_FAILED_ASSERTIONS ' + INTERACTION_STAGE_IDS.loadSettle); throw e; }
    await page.evaluate(() => {
      const root = document.getElementById('prodRoot');
      window.__prodRootSwaps = 0;
      if (root) new MutationObserver(() => { window.__prodRootSwaps++; }).observe(root, { childList: true });
    });

    const results = [];
    const failures = [];
    let hoverChecked = 0;
    if (selectionOnly) {
      failures.push(...await selectionChecks(page));
      results.push('selection-only');
    } else {
      const states = ['list', 'listSelected', 'filteredEmpty', 'detail', 'board', 'boardSelected', 'project'];
      for (const state of states) {
        const r = await clickInventory(page, state);
        results.push(`${state}:${r.checked}`);
        failures.push(...r.failures);
      }
      failures.push(...await rightClickChecks(page));
      const hover = await hoverChecks(page);
      hoverChecked = hover.checked;
      failures.push(...hover.failures);
      failures.push(...await selectionChecks(page));
    }

    const writes = requests.filter(r => isNonReadRequest(r) && !isProtectedReadPost(r));
    if (writes.length) failures.push('write-like requests observed: ' + writes.slice(0, 5).map(r => `${r.method()} ${r.url()}`).join(' | '));
    if (errors.length) failures.push('browser errors: ' + errors.slice(0, 5).join(' | '));
    const probeErrors = await page.evaluate(() => window.__prodProbeErrors || []);
    if (probeErrors.length) failures.push('page probe errors: ' + probeErrors.slice(0, 5).join(' | '));

    if (failures.length) { reportFailedAssertions(failures); throw new Error(failures.join('\n')); }
    if (selectionOnly) console.log('prod-interaction-inventory: locked non-TEST selection path and no writes/errors passed');
    else console.log(`prod-interaction-inventory: click states ${results.join(', ')}, right-click menus, ${hoverChecked} hover tips, no writes/errors passed`);
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }
})().catch(err => {
  console.error(err && err.stack ? err.stack : String(err));
  process.exit(1);
});

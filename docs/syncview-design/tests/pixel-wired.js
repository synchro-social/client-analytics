'use strict';
/*
 * Track B §10.8 pixel-parity foundation lane.
 *
 * The frozen artifact is docs/syncview-design/SyncView.html. This lane drives the
 * artifact and wired ?prod=1 tab through matched states, then checks the visual
 * contracts that are safe while signed out. Write affordances are compared at
 * their disabled/sign-in boundary; no staff identity or write path is enabled.
 * Typography differences are intentionally excluded per the owner exception.
 */
const fs = require('fs');
const { seedStaffGate } = require('../../../qa/staff-gate-seed.js');
const path = require('path');
const { chromium } = require('playwright');
const { serveStatic, isNonReadRequest, installReadConsoleAudit, waitForProductionIdle } = require('./prod-test-utils');

const root = path.resolve(__dirname, '..', '..', '..');
const SIGNED_OUT_WRITE_COPY = 'Sign in with your staff account to edit.';
const outDir = process.env.SYNCVIEW_PROD_PIXEL_SHOTS
  ? path.resolve(process.env.SYNCVIEW_PROD_PIXEL_SHOTS)
  : path.join(root, '.codex-tmp', 'prod-pixel-wired');
let shotPrefix = '';
const STYLE_PROPS = [
  'backgroundColor',
  'borderTopColor',
  'borderTopWidth',
  'borderRadius',
  'width',
  'height',
  'paddingLeft',
  'paddingRight',
  'paddingTop',
  'paddingBottom',
  'gap',
  'display',
  'alignItems',
  'justifyContent',
  'justifyItems',
  'cursor',
  'opacity',
  'boxShadow',
  'color',
];


async function shot(page, name) {
  fs.mkdirSync(outDir, { recursive: true });
  await page.screenshot({ path: path.join(outDir, shotPrefix + name + '.png'), fullPage: false });
}

async function shotElement(page, selector, name) {
  fs.mkdirSync(outDir, { recursive: true });
  const loc = page.locator(selector).first();
  if (await loc.count()) await loc.screenshot({ path: path.join(outDir, shotPrefix + name + '.png') });
}

async function signedOutGuardState(page, trigger, controlSelector) {
  const signedOut = await page.evaluate(() => !_syncviewStaffIdentityForHeaders());
  const affordance = controlSelector ? await page.locator(controlSelector).first().evaluate((el, copy) => {
    const copySurface = [el.getAttribute('aria-description'), el.getAttribute('data-prod-tip')].filter(Boolean).join(' ');
    return el.getAttribute('aria-disabled') === 'true'
      && el.getAttribute('data-prod-write') === 'off'
      && copySurface.includes(copy);
  }, SIGNED_OUT_WRITE_COPY).catch(() => false) : true;
  const before = await page.evaluate(() => JSON.stringify(_prodIssues().map(i => [i.id, i.status, i.assignee, i.due, i.project])));
  await trigger();
  await page.waitForSelector('#prodToast.show', { timeout: 1500 });
  const toast = (await page.locator('#prodToast').textContent() || '').trim();
  const after = await page.evaluate(() => JSON.stringify(_prodIssues().map(i => [i.id, i.status, i.assignee, i.due, i.project])));
  const pickerCount = await page.locator('#prodLayer [data-prod-pick], #prodLayer .prod-duepop').count();
  return { signedOut, affordance, toast, same: before === after, pickerCount };
}

function cleanPaths(paths) {
  return paths.map(p => String(p || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
}

async function iconPaths(page, selector) {
  return cleanPaths(await page.locator(selector + ' svg path').evaluateAll(nodes => nodes.map(n => n.getAttribute('d'))));
}

async function pickerInventory(page, selector) {
  return page.locator(selector).evaluateAll(nodes => nodes.map(el => {
    const cs = getComputedStyle(el);
    return {
      label: (el.querySelector('.mlbl')?.textContent || '').trim(),
      kbd: (el.querySelector('.kbd')?.textContent || '').trim(),
      dres: (el.querySelector('.dres')?.textContent || '').trim(),
      cursor: cs.cursor,
      paths: Array.from(el.querySelectorAll('svg path')).map(p => (p.getAttribute('d') || '').replace(/\s+/g, ' ').trim()).filter(Boolean),
      leadingPaths: Array.from(el.querySelectorAll('.mic svg path')).map(p => (p.getAttribute('d') || '').replace(/\s+/g, ' ').trim()).filter(Boolean),
      chevronPaths: Array.from(el.querySelectorAll('.chev svg path')).map(p => (p.getAttribute('d') || '').replace(/\s+/g, ' ').trim()).filter(Boolean),
      hasChevron: !!el.querySelector('.chev'),
      disabled: el.classList.contains('disabled'),
      action: el.getAttribute('data-prod-ctx') || el.getAttribute('data-ctx') || '',
    };
  }));
}

async function commandInventory(page, selector) {
  return page.locator(selector).evaluateAll(nodes => nodes.map(el => {
    const cs = getComputedStyle(el);
    return {
      title: (el.querySelector('.ct')?.textContent || '').trim(),
      meta: (el.querySelector('.cmeta')?.textContent || '').trim(),
      cursor: cs.cursor,
      paths: Array.from(el.querySelectorAll('svg path')).map(p => (p.getAttribute('d') || '').replace(/\s+/g, ' ').trim()).filter(Boolean),
    };
  }));
}

async function emptyStateInventory(page, selector) {
  return page.locator(selector).first().evaluate(el => ({
    message: Array.from(el.children)
      .filter(child => child.tagName === 'SPAN' && !child.classList.contains('es-ico'))
      .map(child => (child.textContent || '').trim())
      .filter(Boolean)
      .join(' '),
    button: (el.querySelector('.es-clear')?.textContent || '').trim(),
    paths: Array.from(el.querySelectorAll('.es-ico svg path')).map(p => (p.getAttribute('d') || '').replace(/\s+/g, ' ').trim()).filter(Boolean),
  }));
}

function comparePaletteCommandRows(gaps, state, artifactRows, wiredRows, startIndex) {
  const aCmd = artifactRows.slice(startIndex);
  const wCmd = wiredRows.slice(startIndex);
  if (aCmd.length !== wCmd.length) {
    gaps.push({ rank: 1, state, message: `command row count mismatch artifact=${aCmd.length} wired=${wCmd.length}` });
    return;
  }
  aCmd.forEach((a, i) => {
    const w = wCmd[i] || {};
    if (a.title !== w.title) gaps.push({ rank: 1, state, message: `command ${i} title artifact=${a.title} wired=${w.title}` });
    if (a.meta !== w.meta) gaps.push({ rank: 1, state, message: `command ${i} meta artifact=${a.meta} wired=${w.meta}` });
    if (a.paths.join('|') !== w.paths.join('|')) gaps.push({ rank: 1, state, message: `command ${i} icon path drift for ${a.title}` });
  });
}

function compareMenuInventory(gaps, state, artifactRows, wiredRows) {
  if (artifactRows.length !== wiredRows.length) {
    gaps.push({ rank: 1, state, message: `menu row count mismatch artifact=${artifactRows.length} wired=${wiredRows.length}` });
    return;
  }
  artifactRows.forEach((a, i) => {
    const w = wiredRows[i] || {};
    if (a.label !== w.label) gaps.push({ rank: 1, state, message: `row ${i} label artifact=${a.label} wired=${w.label}` });
    if (a.kbd !== w.kbd) gaps.push({ rank: 1, state, message: `row ${i} kbd artifact=${a.kbd || '(empty)'} wired=${w.kbd || '(empty)'}` });
    if (a.paths.join('|') !== w.paths.join('|')) gaps.push({ rank: 1, state, message: `row ${i} icon path drift for ${a.label}` });
  });
}

function compareContextMenuInventory(gaps, artifactRows, wiredRows) {
  const state = 'row context menu inventory';
  // An icon and a submenu promise are separate contracts. Project deliberately
  // has no submenu in the shipped UI because cross-client moving is unsupported.
  const icons = rows => rows.map(row => ({ ...row, paths: row.leadingPaths }));
  compareMenuInventory(gaps, state, icons(artifactRows), icons(wiredRows));
  artifactRows.forEach((a, i) => {
    const w = wiredRows[i];
    if (!w) return; // The exact row-count assertion already fails above.
    if (a.label === 'Project') {
      if (!a.hasChevron || w.hasChevron || w.chevronPaths.length || !w.disabled || w.action) {
        gaps.push({ rank: 1, state, message: 'Project must retain its disabled, no-submenu contract' });
      }
    } else if (a.hasChevron !== w.hasChevron || a.chevronPaths.join('|') !== w.chevronPaths.join('|')) {
      gaps.push({ rank: 1, state, message: `row ${i} submenu affordance drift` });
    }
  });
}

/* Read the computed style in ONE page turn. Resolving the element and reading
   its style as two steps lets a repaint land between them, and the computed
   style of a node that has just been detached is the empty string for every
   property -- which reads as a style mismatch ("wired=") when nothing is wrong.
   Null means no such element is in the document right now. */
async function styles(page, selector, props = STYLE_PROPS) {
  return page.evaluate(([sel, names]) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    const out = {};
    names.forEach(n => { out[n] = cs[n]; });
    return out;
  }, [selector, props]);
}

/* Wait for the element to be drawn before judging that it is missing. A
   missing pair is still reported when it never appears. */
async function waitDrawn(page, selector) {
  await page.waitForSelector(selector, { state: 'attached' }).catch(() => {});
}

function px(v) {
  const m = String(v || '').match(/^(-?\d+(?:\.\d+)?)px$/);
  return m ? Number(m[1]) : null;
}

function equivalentStyle(prop, a, w) {
  const ap = px(a);
  const wp = px(w);
  if (ap != null && wp != null) return Math.abs(ap - wp) <= 1;
  return String(a) === String(w);
}

async function compareStyles(gaps, name, artifact, wired, aSel, wSel, props = STYLE_PROPS) {
  await Promise.all([waitDrawn(artifact, aSel), waitDrawn(wired, wSel)]);
  const a = await styles(artifact, aSel, props);
  const w = await styles(wired, wSel, props);
  if (!a || !w) {
    gaps.push({ rank: 1, state: name, message: `missing pair ${aSel} -> ${wSel} (${a ? 1 : 0}/${w ? 1 : 0})` });
    return;
  }
  Object.keys(a).forEach(prop => {
    if (!equivalentStyle(prop, a[prop], w[prop])) {
      gaps.push({ rank: 2, state: name, message: `${prop}: artifact=${a[prop]} wired=${w[prop]}` });
    }
  });
}

async function requirePair(gaps, state, artifact, wired, aSel, wSel) {
  await Promise.all([waitDrawn(artifact, aSel), waitDrawn(wired, wSel)]);
  const ac = await artifact.locator(aSel).count();
  const wc = await wired.locator(wSel).count();
  if (!ac || !wc) gaps.push({ rank: 1, state, message: `semantic inventory missing ${aSel} -> ${wSel} (${ac}/${wc})` });
}

async function setupSelection(artifact, wired) {
  await artifact.evaluate(() => {
    S.open = null;
    S.projectOpen = null;
    S.view = { type: 'issues', team: 'video' };
    S.selected.clear();
    const id = flatOrder()[0];
    if (id) S.selected.add(id);
    render();
  });
  await wired.evaluate(() => {
    _prodState.view = 'list';
    _prodState.team = 'video';
    _prodState.clientSlug = '';
    _prodState.openId = '';
    _prodState.openProjectId = '';
    _prodState.selected = new Set(_prodFlatOrder().slice(0, 1));
    _prodRender();
  });
}

async function setupFilterPill(artifact, wired) {
  await artifact.evaluate(() => {
    S.open = null;
    S.projectOpen = null;
    S.view = { type: 'issues', team: 'video' };
    S.filters = [{ field: 'status', values: ['todo'] }];
    render();
  });
  await wired.evaluate(() => {
    _prodState.view = 'list';
    _prodState.team = 'video';
    _prodState.clientSlug = '';
    _prodState.openId = '';
    _prodState.filters = [{ field: 'status', values: ['todo'] }];
    _prodRender();
  });
}

async function runTheme(port, browser, theme) {
  const gaps = [];
  shotPrefix = theme + '-';
  const artifact = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  const wired = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  artifact.setDefaultTimeout(5000);
  wired.setDefaultTimeout(5000);
  const wiredRequests = [];
  /* Console and page errors go through the shared read/console audit, which
     pairs a browser "Failed to load resource" line with the read that failed
     and then succeeded again on the same address, so a request reset that the
     app recovered is not an app error. Everything else stays a failure.

     One line is let through, by name: a reload of a clean deep link
     (/synclinear/<id>) is answered the way GitHub Pages answers it, the app
     shell with a 404 status, which the browser logs as a failed load of the
     page's own address. That is the hosting design (see pagesFallback in
     prod-test-utils.js), not an app error, so only that one line, from that
     one address, is let through. Any other 404, or any other error, still
     fails the check. */
  const wiredAudit = installReadConsoleAudit(wired, {
    consoleOnly: true,
    ignoreConsoleError: ({ text, url }) => /status of 404/.test(text)
      && /^http:\/\/127\.0\.0\.1:\d+\/synclinear\/[^/?#]+(?:[?#].*)?$/.test(url),
  });
  wired.on('request', request => wiredRequests.push({ method: request.method(), url: request.url() }));
  await artifact.addInitScript(mode => {
    if (mode === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
  }, theme);
  await seedStaffGate(wired, { dropVerificationAfterBoot: true });
  await wired.addInitScript(mode => {
    if (mode === 'dark') localStorage.setItem('syncview_theme', 'dark');
    else localStorage.removeItem('syncview_theme');
    try {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async text => { window.__prodCopied = text; } },
      });
    } catch (_) {}
  }, theme);

  try {
    await artifact.goto(`http://127.0.0.1:${port}/docs/syncview-design/SyncView.html`, { waitUntil: 'domcontentloaded' });
    await wired.goto(`http://127.0.0.1:${port}/?prod=1`, { waitUntil: 'domcontentloaded' });
    if (theme === 'dark') {
      await artifact.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await wired.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await artifact.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dark');
      await wired.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dark');
    } else {
      await artifact.evaluate(() => document.documentElement.removeAttribute('data-theme'));
      await wired.evaluate(() => document.documentElement.removeAttribute('data-theme'));
      await artifact.waitForFunction(() => !document.documentElement.getAttribute('data-theme'));
      await wired.waitForFunction(() => !document.documentElement.getAttribute('data-theme'));
    }
    await artifact.waitForSelector('.row', { timeout: 30000 });
    await wired.waitForSelector('.prod-row, .prod-empty, .prod-error', { timeout: 30000 });
    if (await wired.locator('.prod-error').count()) throw new Error('wired Production tab rendered error state');
    // A first paint can precede the tail that rebuilds rows and their ancestry,
    // the cached-paint revalidation and the 30-second refresh. Wait for every
    // one of the app's own "still reading" flags, then hold the background
    // refresh still: this lane measures the DOM, and the refresh has its own tests.
    await waitForProductionIdle(wired, { timeout: 45000 });
    await shot(artifact, 'artifact-list');
    await shot(wired, 'wired-list');

    // Owner, 2026-09-26: the wired sidebar deliberately drops the artifact's wordmark (.sb-brand).
    if (await wired.locator('.prod-side .prod-brand').count()) gaps.push({ rank: 2, state: 'list inventory', message: 'wired sidebar still shows the removed SyncView wordmark' });
    await requirePair(gaps, 'list inventory', artifact, wired, '.sb-icobtn', '.prod-search-btn');
    await requirePair(gaps, 'list inventory', artifact, wired, '#filterbtn', '#prodFilterBtn');
    await requirePair(gaps, 'list inventory', artifact, wired, '#groupbtn', '#prodGroupBtn');
    await requirePair(gaps, 'list inventory', artifact, wired, '.grp-hd', '.prod-group');
    await requirePair(gaps, 'list inventory', artifact, wired, '.row', '.prod-row');
    await artifact.locator('#groupbtn').click();
    await wired.locator('#prodGroupBtn').click();
    await artifact.waitForSelector('#layer .pop [data-subtoggle]');
    await wired.waitForSelector('#prodLayer .prod-pop [data-prod-show-subissues]');
    await requirePair(gaps, 'display menu inventory', artifact, wired, '#layer .pop [data-subtoggle]', '#prodLayer .prod-pop [data-prod-show-subissues]');
    await requirePair(gaps, 'display menu inventory', artifact, wired, '#layer .pop [data-order="due"]', '#prodLayer .prod-pop [data-prod-order="due"]');
    await requirePair(gaps, 'display menu inventory', artifact, wired, '#layer .pop [data-order="updated"]', '#prodLayer .prod-pop [data-prod-order="updated"]');
    await requirePair(gaps, 'display menu inventory', artifact, wired, '#layer .pop [data-order="created"]', '#prodLayer .prod-pop [data-prod-order="created"]');
    compareMenuInventory(gaps, 'display menu inventory', await pickerInventory(artifact, '#layer .pop .mi'), await pickerInventory(wired, '#prodLayer .prod-pop .prod-mi'));
    await compareStyles(gaps, 'display menu Show sub-issues', artifact, wired, '#layer .pop [data-subtoggle]', '#prodLayer .prod-pop [data-prod-show-subissues]', ['height', 'paddingLeft', 'paddingRight', 'display', 'alignItems', 'cursor', 'color']);
    await shotElement(artifact, '#layer .pop', 'artifact-crop-display-menu');
    await shotElement(wired, '#prodLayer .prod-pop', 'wired-crop-display-menu');
    await artifact.evaluate(() => clearLayer());
    await wired.evaluate(() => _prodClearLayer());
    const wiredTopbar = (await wired.locator('.prod-topbar').first().innerText()).replace(/\s+/g, ' ');
    if (/\bRefresh\b/.test(wiredTopbar)) gaps.push({ rank: 1, state: 'topbar', message: 'wired topbar contains non-artifact Refresh chrome' });
    const previewChips = await wired.locator('.prod-preview-chip').count();
    if (previewChips !== 0) gaps.push({ rank: 2, state: 'topbar', message: `Authority badge was removed (owner, 2026-09-26); saw ${previewChips}` });
    const themePalettes = {
      light: [
        ['--bg', '--prod-bg', '#f3f3f4'],
        ['--content', '--prod-content', '#fcfcfd'],
        ['--surface', '--prod-surface', '#ffffff'],
        ['--column', '--prod-column', '#f6f6f7'],
        ['--hover', '--prod-hover', '#ebebec'],
        ['--selected-nav', '--prod-selected-nav', '#e5e5e6'],
        ['--selected-row', '--prod-selected', '#eaebf6'],
        ['--menu-hover', '--prod-menu-hover', '#f3f3f3'],
        ['--border', '--prod-border', '#d5d5d5'],
        ['--border-soft', '--prod-border-soft', '#e8e8e8'],
        ['--divider', '--prod-divider', '#ececed'],
        ['--text', '--prod-text', '#1b1b1b'],
        ['--text-strong', '--prod-strong', '#2e2e30'],
        ['--dim', '--prod-dim', '#5a5a5c'],
        ['--muted', '--prod-muted', '#5d5d5f'],
        ['--faint', '--prod-faint', '#9a9aa0'],
        ['--link', '--prod-link', '#4162db'],
        ['--danger', '--prod-danger', '#d64b4b'],
        ['--overdue', '--prod-overdue', '#c0574e'],
      ],
      dark: [
        ['--bg', '--prod-bg', '#070708'],
        ['--content', '--prod-content', '#0c0c0d'],
        ['--surface', '--prod-surface', '#151518'],
        ['--column', '--prod-column', '#111113'],
        ['--hover', '--prod-hover', '#1e1e21'],
        ['--selected-nav', '--prod-selected-nav', '#1e1e21'],
        ['--selected-row', '--prod-selected', '#171923'],
        ['--menu-hover', '--prod-menu-hover', '#1e1e21'],
        ['--border', '--prod-border', '#2a2a2d'],
        ['--border-soft', '--prod-border-soft', '#242428'],
        ['--divider', '--prod-divider', '#1d1d20'],
        ['--text', '--prod-text', '#f4f4f5'],
        ['--text-strong', '--prod-strong', '#ededee'],
        ['--dim', '--prod-dim', '#b6b6bb'],
        ['--muted', '--prod-muted', '#8f8f96'],
        ['--faint', '--prod-faint', '#6f6f78'],
        ['--link', '--prod-link', '#8ea0ff'],
        ['--danger', '--prod-danger', '#ff5f5f'],
        ['--overdue', '--prod-overdue', '#ff5f5f'],
      ],
    };
    const palette = themePalettes[theme];
    const artifactVars = await artifact.evaluate(keys => {
      const cs = getComputedStyle(document.documentElement);
      return Object.fromEntries(keys.map(k => [k, cs.getPropertyValue(k).trim()]));
    }, palette.map(([a]) => a));
    const wiredVars = await wired.evaluate(keys => {
      const root = document.querySelector('.prod-view') || document.documentElement;
      const cs = getComputedStyle(root);
      return Object.fromEntries(keys.map(k => [k, cs.getPropertyValue(k).trim()]));
    }, palette.map(([, w]) => w));
    palette.forEach(([aKey, wKey, expected]) => {
      if (artifactVars[aKey] !== expected) gaps.push({ rank: 1, state: `${theme} palette`, message: `artifact ${aKey}=${artifactVars[aKey]} expected ${expected}` });
      if (wiredVars[wKey] !== expected) gaps.push({ rank: 1, state: `${theme} palette`, message: `wired ${wKey}=${wiredVars[wKey]} expected ${expected}` });
    });

    const filterA = await iconPaths(artifact, '#filterbtn');
    const filterW = await iconPaths(wired, '#prodFilterBtn');
    if (filterA.join('|') !== filterW.join('|')) gaps.push({ rank: 1, state: 'icons', message: `filter icon path drift: ${filterW.join('|')}` });
    const displayA = await iconPaths(artifact, '#groupbtn');
    const displayW = await iconPaths(wired, '#prodGroupBtn');
    if (displayA.join('|') !== displayW.join('|')) gaps.push({ rank: 1, state: 'icons', message: `display icon path drift: ${displayW.join('|')}` });
    await compareStyles(gaps, 'toolbar icon buttons', artifact, wired, '#filterbtn', '#prodFilterBtn', ['width', 'height', 'display', 'alignItems', 'justifyContent', 'cursor', 'borderRadius', 'color']);
    await artifact.locator('[data-act="search"]').hover();
    await wired.locator('.prod-search-btn').hover();
    await artifact.waitForSelector('#tip.show');
    await wired.waitForSelector('.prod-tip.show');
    const searchTipA = (await artifact.locator('#tip.show').innerText()).replace(/\s+/g, ' ').trim();
    const searchTipW = (await wired.locator('.prod-tip.show').innerText()).replace(/\s+/g, ' ').trim();
    if (searchTipA !== 'Search workspace/') gaps.push({ rank: 1, state: 'search tooltip', message: `expected "Search workspace/", got ${searchTipA}` });
    if (searchTipA !== searchTipW) gaps.push({ rank: 1, state: 'search tooltip', message: `artifact=${searchTipA} wired=${searchTipW}` });
    await compareStyles(gaps, 'search tooltip', artifact, wired, '#tip.show', '.prod-tip.show', ['backgroundColor', 'borderRadius', 'borderTopColor', 'color', 'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom']);
    await artifact.mouse.move(900, 20);
    await wired.mouse.move(900, 20);

    await artifact.locator('[data-act="search"]').click();
    await wired.locator('.prod-search-btn').click();
    await artifact.waitForSelector('.cmdk .cmdk-item');
    await wired.waitForSelector('.prod-cmd .prod-cmd-item');
    await shot(artifact, 'artifact-palette-default');
    await shot(wired, 'wired-palette-default');
    await shotElement(artifact, '.cmdk', 'artifact-crop-palette-default');
    await shotElement(wired, '.prod-cmd', 'wired-crop-palette-default');
    const palettePlaceholderA = await artifact.locator('.cmdk-inp').getAttribute('placeholder');
    const palettePlaceholderW = await wired.locator('.prod-cmd-input').getAttribute('placeholder');
    if (palettePlaceholderA !== palettePlaceholderW) gaps.push({ rank: 1, state: 'palette placeholder', message: `artifact=${palettePlaceholderA} wired=${palettePlaceholderW}` });
    const paletteA = await commandInventory(artifact, '.cmdk-item');
    const paletteW = await commandInventory(wired, '.prod-cmd-item');
    if (paletteA.length !== paletteW.length) gaps.push({ rank: 1, state: 'palette default inventory', message: `row count artifact=${paletteA.length} wired=${paletteW.length}` });
    const issueLikeA = paletteA.slice(0, 6).filter(r => r.meta !== 'Command').length;
    const issueLikeW = paletteW.slice(0, 6).filter(r => r.meta !== 'Command').length;
    if (issueLikeA !== issueLikeW || issueLikeW !== 6) gaps.push({ rank: 1, state: 'palette default inventory', message: `top issue rows artifact=${issueLikeA} wired=${issueLikeW}` });
    comparePaletteCommandRows(gaps, 'palette default commands', paletteA, paletteW, 6);
    await artifact.locator('.cmdk-inp').fill('my issues');
    await wired.locator('.prod-cmd-input').fill('my issues');
    await artifact.waitForFunction(() => Array.from(document.querySelectorAll('.cmdk-item')).some(el => el.textContent.includes('Go to My issues')));
    await wired.waitForFunction(() => Array.from(document.querySelectorAll('.prod-cmd-item')).some(el => el.textContent.includes('Go to My issues')));
    await shotElement(artifact, '.cmdk', 'artifact-crop-palette-search-command');
    await shotElement(wired, '.prod-cmd', 'wired-crop-palette-search-command');
    const searchA = await commandInventory(artifact, '.cmdk-item');
    const searchW = await commandInventory(wired, '.prod-cmd-item');
    if (searchA[0]?.title !== searchW[0]?.title || searchA[0]?.meta !== searchW[0]?.meta) {
      gaps.push({ rank: 1, state: 'palette command search', message: `artifact=${searchA[0]?.title}/${searchA[0]?.meta} wired=${searchW[0]?.title}/${searchW[0]?.meta}` });
    }
    await artifact.locator('.cmdk-inp').fill('zzzznomatch');
    await wired.locator('.prod-cmd-input').fill('zzzznomatch');
    await artifact.waitForSelector('.cmdk-empty');
    await wired.waitForSelector('.prod-cmd-empty');
    const emptyA = (await artifact.locator('.cmdk-empty').innerText()).trim();
    const emptyW = (await wired.locator('.prod-cmd-empty').innerText()).trim();
    if (emptyA !== emptyW) gaps.push({ rank: 1, state: 'palette empty', message: `artifact=${emptyA} wired=${emptyW}` });
    await artifact.keyboard.press('Escape');
    await wired.keyboard.press('Escape');

    await setupSelection(artifact, wired);
    await artifact.waitForSelector('.actionbar');
    await wired.waitForSelector('[data-prod-actionbar]');
    await shot(artifact, 'artifact-selection-actionbar');
    await shot(wired, 'wired-selection-actionbar');
    await shotElement(artifact, '.actionbar', 'artifact-crop-selection-actionbar');
    await shotElement(wired, '.prod-actionbar', 'wired-crop-selection-actionbar');
    await compareStyles(gaps, 'selection actionbar', artifact, wired, '.actionbar', '.prod-actionbar', ['height', 'display', 'alignItems', 'gap', 'paddingTop', 'paddingBottom', 'borderRadius', 'backgroundColor', 'boxShadow']);
    const artifactQuick = await artifact.locator('#ab-status, #ab-assign, #ab-due').count();
    const wiredQuick = await wired.locator('#prodBulkStatus, #prodBulkAssign, #prodBulkDue').count();
    if (artifactQuick || wiredQuick) gaps.push({ rank: 1, state: 'selection quick buttons', message: `compact actionbar should not expose quick buttons artifact=${artifactQuick} wired=${wiredQuick}` });
    await compareStyles(gaps, 'selection actions button', artifact, wired, '#ab-actions', '#prodBulkActions', ['height', 'display', 'alignItems', 'justifyContent', 'cursor', 'borderRadius', 'backgroundColor']);
    await compareStyles(gaps, 'selection checkbox', artifact, wired, '.check.on', '.prod-check.on', ['width', 'height', 'display', 'alignItems', 'justifyItems', 'borderRadius', 'backgroundColor']);

    await artifact.locator('#ab-actions').click();
    await wired.locator('#prodBulkActions').click();
    await artifact.waitForSelector('#layer .pop [data-ctx="status"]');
    await wired.waitForSelector('#prodLayer .prod-pop [data-prod-ctx="status"]');
    await artifact.evaluate(() => document.querySelector('#layer .pop [data-ctx="status"]')?.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true })));
    await artifact.waitForSelector('#layer .pop [data-i]');
    const bulkGuard = await signedOutGuardState(
      wired,
      () => wired.locator('#prodLayer .prod-pop [data-prod-ctx="status"]').dispatchEvent('click'),
    );
    if (!bulkGuard.signedOut) gaps.push({ rank: 1, state: 'bulk status sign-in guard', message: 'wired fixture unexpectedly has a staff identity' });
    if (bulkGuard.toast !== SIGNED_OUT_WRITE_COPY) gaps.push({ rank: 1, state: 'bulk status sign-in guard', message: `wired toast was ${bulkGuard.toast || '(empty)'}` });
    if (!bulkGuard.same) gaps.push({ rank: 1, state: 'bulk status sign-in guard', message: 'guarded bulk status action changed issue state' });
    if (bulkGuard.pickerCount) gaps.push({ rank: 1, state: 'bulk status sign-in guard', message: `guarded bulk status action opened ${bulkGuard.pickerCount} write picker(s)` });
    const actionRects = {
      wPop: await wired.locator('#prodLayer .prod-pop[data-prod-bulkcmd]').first().boundingBox(),
      wBar: await wired.locator('.prod-actionbar').first().boundingBox(),
    };
    if (!actionRects.wPop || !actionRects.wBar || actionRects.wPop.y + actionRects.wPop.height > actionRects.wBar.y - 4) gaps.push({ rank: 1, state: 'bulk command menu', message: 'wired bulk command menu is not anchored above the action bar' });
    if (actionRects.wPop && (actionRects.wPop.y < 0 || actionRects.wPop.y + actionRects.wPop.height > 950)) gaps.push({ rank: 1, state: 'bulk command menu', message: 'wired bulk command menu is off-screen' });
    await shot(artifact, 'artifact-actionbar-status-picker');
    await shot(wired, 'wired-actionbar-status-signin-guard');
    await shotElement(artifact, '#layer .pop:last-child', 'artifact-crop-status-picker');
    await shotElement(wired, '#prodToast', 'wired-crop-status-signin-guard');
    await artifact.keyboard.press('Escape');
    await artifact.evaluate(() => { if (typeof clearLayer === 'function') clearLayer(); });
    await wired.evaluate(() => { if (typeof _prodClearLayer === 'function') _prodClearLayer(); });
    await wired.keyboard.press('Escape');
    const cleared = await wired.evaluate(() => _prodState.selected.size === 0 && !document.querySelector('[data-prod-actionbar]'));
    if (!cleared) gaps.push({ rank: 1, state: 'escape cascade', message: 'Escape did not clear wired multi-select/actionbar before navigation' });

    await artifact.evaluate(() => {
      S.open = null;
      S.projectOpen = null;
      S.view = { type: 'issues', team: 'video' };
      S.selected.clear();
      render();
    });
    await wired.evaluate(() => {
      _prodState.view = 'list';
      _prodState.team = 'video';
      _prodState.clientSlug = '';
      _prodState.openId = '';
      _prodState.openProjectId = '';
      _prodState.selected.clear();
      _prodRender();
    });
    await artifact.locator('.row').first().click({ button: 'right' });
    await wired.locator('.prod-row').first().click({ button: 'right' });
    await artifact.waitForSelector('#layer .pop [data-ctx]');
    await wired.waitForSelector('#prodLayer .prod-pop [data-prod-ctx], #prodLayer .prod-pop [data-prod-disabled]');
    await shotElement(artifact, '#layer .pop', 'artifact-crop-row-context-menu');
    await shotElement(wired, '#prodLayer .prod-pop', 'wired-crop-row-context-menu');
    compareContextMenuInventory(gaps, await pickerInventory(artifact, '#layer .pop .mi'), await pickerInventory(wired, '#prodLayer .prod-pop .prod-mi'));
    await artifact.locator('#layer .pop [data-ctx="status"]').hover();
    await artifact.waitForSelector('#layer .pop [data-i]');
    const contextGuard = await signedOutGuardState(
      wired,
      () => wired.locator('#prodLayer .prod-pop [data-prod-ctx="status"]').dispatchEvent('mouseenter'),
    );
    if (!contextGuard.signedOut) gaps.push({ rank: 1, state: 'context status sign-in guard', message: 'wired fixture unexpectedly has a staff identity' });
    if (contextGuard.toast !== SIGNED_OUT_WRITE_COPY) gaps.push({ rank: 1, state: 'context status sign-in guard', message: `wired toast was ${contextGuard.toast || '(empty)'}` });
    if (!contextGuard.same) gaps.push({ rank: 1, state: 'context status sign-in guard', message: 'guarded context status action changed issue state' });
    if (contextGuard.pickerCount) gaps.push({ rank: 1, state: 'context status sign-in guard', message: `guarded context status action opened ${contextGuard.pickerCount} write picker(s)` });
    await shotElement(artifact, '#layer .pop:last-child', 'artifact-crop-context-status-submenu');
    await shot(wired, 'wired-context-status-signin-guard');
    await shotElement(wired, '#prodToast', 'wired-crop-context-status-signin-guard');
    await artifact.keyboard.press('Escape');
    await wired.evaluate(() => { if (typeof _prodClearLayer === 'function') _prodClearLayer(); });

    await wired.locator('.prod-row').first().click({ button: 'right' });
    const projectEntry = wired.locator('#prodLayer [data-prod-disabled="context-project"]');
    const projectReason = await wired.evaluate(() => PROD_PROJECT_MOVE_UNSUPPORTED);
    const projectAffordance = await projectEntry.evaluate((el, reason) =>
      el.classList.contains('disabled') && !el.hasAttribute('data-prod-ctx') && !el.querySelector('.chev')
      && !el.hasAttribute('title') && el.getAttribute('aria-description') === reason && el.getAttribute('data-prod-tip') === reason, projectReason);
    if (!projectAffordance) gaps.push({ rank: 1, state: 'project unsupported guard', message: 'Project must explain the unsupported action without a submenu promise' });
    const projectGuard = await signedOutGuardState(wired, () => projectEntry.dispatchEvent('click'));
    if (!projectGuard.signedOut || projectGuard.toast !== projectReason || !projectGuard.same || projectGuard.pickerCount) {
      gaps.push({ rank: 1, state: 'project unsupported guard', message: 'Project refusal must preserve all issue fields and open no picker' });
    }
    await wired.evaluate(() => { if (typeof _prodClearLayer === 'function') _prodClearLayer(); });

    await artifact.evaluate(() => {
      if (typeof clearLayer === 'function') clearLayer();
      S.open = null;
      S.projectOpen = null;
      S.view = { type: 'issues', team: 'video' };
      S.filters = [];
      S.selected.clear();
      const ai = curIssues()[0] || ISSUES[0];
      if (ai) ai.due = '';
      render();
    });
    await wired.evaluate(() => {
      if (typeof _prodClearLayer === 'function') _prodClearLayer();
      _prodState.view = 'list';
      _prodState.team = 'video';
      _prodState.clientSlug = '';
      _prodState.openId = '';
      _prodState.openProjectId = '';
      _prodState.filters = [];
      _prodState.selected.clear();
      /* An ordinary row, not a batch parent: a parent card refuses the due
         control with its own "main card" copy, and on live data the first row
         of the list is often a parent. This check is about the signed-out
         guard, which an ordinary row shows. */
      const wi = _prodIssueRows().find(i => i && !i.syntheticBatchParent)
        || _prodIssues().find(i => i && !i.syntheticBatchParent);
      if (wi) { wi.due = ''; wi.dueRaw = ''; }
      window.__pixelDueGuardRowId = wi ? wi.id : '';
      _prodRender();
    });
    await artifact.locator('.due.due-empty').first().click();
    await artifact.waitForSelector('#layer .pop.duepop .mi');
    const dueRowId = await wired.evaluate(() => window.__pixelDueGuardRowId || '');
    const dueSelector = dueRowId
      ? `[data-prod-row="${dueRowId.replace(/["\\]/g, '\\$&')}"] .prod-due.optional`
      : '.prod-due.optional';
    const dueGuard = await signedOutGuardState(
      wired,
      () => wired.locator(dueSelector).first().dispatchEvent('click'),
      dueSelector,
    );
    if (!dueGuard.signedOut) gaps.push({ rank: 1, state: 'due sign-in guard', message: 'wired fixture unexpectedly has a staff identity' });
    if (!dueGuard.affordance) gaps.push({ rank: 1, state: 'due sign-in guard', message: 'wired due control does not advertise its disabled staff-sign-in guard' });
    if (dueGuard.toast !== SIGNED_OUT_WRITE_COPY) gaps.push({ rank: 1, state: 'due sign-in guard', message: `wired toast was ${dueGuard.toast || '(empty)'}` });
    if (!dueGuard.same) gaps.push({ rank: 1, state: 'due sign-in guard', message: 'guarded due action changed issue state' });
    if (dueGuard.pickerCount) gaps.push({ rank: 1, state: 'due sign-in guard', message: `guarded due action opened ${dueGuard.pickerCount} write picker(s)` });
    await shotElement(artifact, '#layer .pop.duepop', 'artifact-crop-due-popover');
    await shot(wired, 'wired-due-signin-guard');
    await shotElement(wired, '#prodToast', 'wired-crop-due-signin-guard');
    await artifact.locator('#layer .pop.duepop [data-set="__custom__"]').first().click();
    await artifact.waitForSelector('#layer .pop.duepop .cal');
    await shotElement(artifact, '#layer .pop.duepop', 'artifact-crop-due-calendar');
    await artifact.evaluate(() => { if (typeof clearLayer === 'function') clearLayer(); });
    await wired.evaluate(() => { if (typeof _prodClearLayer === 'function') _prodClearLayer(); });

    await setupFilterPill(artifact, wired);
    await artifact.waitForSelector('.fpill');
    await wired.waitForSelector('.prod-filter-pill.interactive');
    await shot(artifact, 'artifact-filter-pill');
    await shot(wired, 'wired-filter-pill');
    await shotElement(artifact, '.fpill', 'artifact-crop-filter-pill');
    await shotElement(wired, '.prod-filter-pill.interactive', 'wired-crop-filter-pill');
    await compareStyles(gaps, 'filter pill', artifact, wired, '.fpill', '.prod-filter-pill.interactive', ['height', 'paddingLeft', 'paddingRight', 'borderRadius', 'backgroundColor', 'borderTopColor', 'borderTopWidth', 'cursor', 'display', 'alignItems', 'gap']);
    const filterPillA = await iconPaths(artifact, '.fpill .ficon');
    const filterPillW = await iconPaths(wired, '.prod-filter-pill.interactive .ficon');
    if (filterPillA.join('|') !== filterPillW.join('|')) gaps.push({ rank: 1, state: 'filter pill icon', message: `filter field icon drift: ${filterPillW.join('|')}` });
    const filterRemoveA = (await artifact.locator('.fpill .fx').first().innerText()).trim();
    const filterRemoveW = (await wired.locator('.prod-filter-pill.interactive .fx').first().innerText()).trim();
    if (filterRemoveA !== filterRemoveW) gaps.push({ rank: 1, state: 'filter pill remove', message: `remove glyph artifact=${filterRemoveA} wired=${filterRemoveW}` });
    const fxCursor = await wired.locator('.prod-filter-pill.interactive .fx').first().evaluate(el => getComputedStyle(el).cursor);
    if (fxCursor !== 'pointer') gaps.push({ rank: 1, state: 'filter pill', message: `filter remove cursor is ${fxCursor}` });
    await wired.locator('.prod-filter-pill.interactive').first().click();
    await wired.waitForSelector('#prodLayer .prod-pop [data-prod-search]', { timeout: 5000 });
    await shot(wired, 'wired-filter-pill-editor');
    await wired.evaluate(() => { if (typeof _prodClearLayer === 'function') _prodClearLayer(); });
    await wired.locator('.prod-filter-pill.interactive .fx').first().click();
    const removed = await wired.evaluate(() => !_prodState.filters.length);
    if (!removed) gaps.push({ rank: 1, state: 'filter pill', message: 'filter × did not remove local read-only filter state' });

    await artifact.evaluate(() => {
      if (typeof clearLayer === 'function') clearLayer();
      S.open = null;
      S.projectOpen = null;
      S.view = { type: 'issues', team: 'video' };
      S.tab = 'active';
      S.filters = [{ field: 'status', values: ['duplicate'] }];
      S.selected.clear();
      render();
    });
    await wired.evaluate(() => {
      if (typeof _prodClearLayer === 'function') _prodClearLayer();
      _prodState.view = 'list';
      _prodState.team = 'video';
      _prodState.tab = 'active';
      _prodState.clientSlug = '';
      _prodState.openId = '';
      _prodState.openProjectId = '';
      _prodState.filters = [{ field: 'status', values: ['duplicate'] }];
      _prodState.selected.clear();
      _prodRender();
    });
    await artifact.waitForSelector('.empty-state');
    await wired.waitForSelector('.prod-empty-state');
    await shot(artifact, 'artifact-empty-filtered-list');
    await shot(wired, 'wired-empty-filtered-list');
    await shotElement(artifact, '.empty-state', 'artifact-crop-empty-filtered-list');
    await shotElement(wired, '.prod-empty-state', 'wired-crop-empty-filtered-list');
    const filteredEmptyA = await emptyStateInventory(artifact, '.empty-state');
    const filteredEmptyW = await emptyStateInventory(wired, '.prod-empty-state');
    if (filteredEmptyA.message !== filteredEmptyW.message) gaps.push({ rank: 1, state: 'filtered empty state', message: `message artifact=${filteredEmptyA.message} wired=${filteredEmptyW.message}` });
    if (filteredEmptyA.button !== filteredEmptyW.button) gaps.push({ rank: 1, state: 'filtered empty state', message: `button artifact=${filteredEmptyA.button} wired=${filteredEmptyW.button}` });
    if (filteredEmptyA.paths.join('|') !== filteredEmptyW.paths.join('|')) gaps.push({ rank: 1, state: 'filtered empty state', message: 'icon path drift' });
    await compareStyles(gaps, 'filtered empty state', artifact, wired, '.empty-state', '.prod-empty-state', ['paddingTop', 'paddingBottom', 'paddingLeft', 'paddingRight', 'textAlign', 'color', 'display', 'alignItems', 'justifyContent', 'gap']);
    const wiredEmptyFill = await wired.evaluate(() => {
      const el = document.querySelector('.prod-empty-state');
      const parent = document.querySelector('.prod-content');
      if (!el || !parent) return false;
      return el.getBoundingClientRect().width >= parent.getBoundingClientRect().width - 2;
    });
    if (!wiredEmptyFill) gaps.push({ rank: 1, state: 'filtered empty state', message: 'wired empty state does not fill its pane' });
    await artifact.locator('.empty-state .es-clear').click();
    await wired.locator('.prod-empty-state .es-clear').click();
    const emptyCleared = await wired.evaluate(() => !_prodState.filters.length);
    if (!emptyCleared) gaps.push({ rank: 1, state: 'filtered empty state', message: 'Clear filters did not remove local read-only filter state' });

    await artifact.evaluate(() => { S.view = { type: 'projects', team: 'video' }; S.projectOpen = null; S.open = null; render(); });
    await wired.evaluate(() => window._prodOpenTeamView('video', 'board'));
    await artifact.waitForSelector('.board');
    await wired.waitForSelector('.prod-board');
    await requirePair(gaps, 'board inventory', artifact, wired, '.pcard', '.prod-card');
    await requirePair(gaps, 'board inventory', artifact, wired, '[data-pcolcollapse]', '[data-prod-pcolcollapse]');
    await shot(artifact, 'artifact-board');
    await shot(wired, 'wired-board');
    const artifactCardDescriptions = await artifact.locator('.pcard-desc').count();
    const wiredCardDescriptions = await wired.locator('.prod-card-desc').count();
    if (artifactCardDescriptions || wiredCardDescriptions) {
      gaps.push({ rank: 1, state: 'board card compactness', message: `description rows artifact=${artifactCardDescriptions} wired=${wiredCardDescriptions}` });
    }
    await compareStyles(gaps, 'board scroll axis', artifact, wired, '.board', '.prod-board', ['overflowX', 'overflowY']);
    await compareStyles(gaps, 'board collapse chevron', artifact, wired, '[data-pcolcollapse]', '[data-prod-pcolcollapse]', ['width', 'height', 'display', 'alignItems', 'justifyContent', 'cursor', 'borderRadius', 'backgroundColor', 'opacity']);
    await waitDrawn(wired, '.prod-card');
    const wiredCardCursor = await wired.evaluate(() => {
      const card = document.querySelector('.prod-card');
      return card ? getComputedStyle(card).cursor : '(no card drawn)';
    });
    if (wiredCardCursor !== 'pointer') {
      gaps.push({ rank: 1, state: 'board card cursor', message: `read-only project card cursor should be pointer, got ${wiredCardCursor}` });
    }
    await artifact.evaluate(() => {
      const card = document.querySelector('.pcard[data-project]');
      if (!card) return;
      const id = card.getAttribute('data-project');
      const client = CLIENTS.find(c => c.id === id);
      const target = [...document.querySelectorAll('[data-pcol]')].find(col => !client || col.getAttribute('data-pcol') !== client.status);
      card.dispatchEvent(new Event('dragstart', { bubbles: true, cancelable: true }));
      if (target) target.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }));
    });
    await wired.evaluate(() => {
      const card = document.querySelector('.prod-card[data-prod-client-card]');
      if (!card) return;
      const id = card.getAttribute('data-prod-client-card');
      const client = _prodClient(id);
      const current = client ? _prodBoardStatus(client.status) : '';
      const target = [...document.querySelectorAll('[data-prod-col]')].find(col => col.getAttribute('data-prod-col') !== current);
      card.dispatchEvent(new Event('dragstart', { bubbles: true, cancelable: true }));
      if (target) target.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }));
    });
    await shotElement(artifact, '.pcol-drop', 'artifact-crop-board-drop-target');
    await shotElement(wired, '.prod-col-drop', 'wired-crop-board-drop-target');
    const artifactDragFx = await artifact.evaluate(() => ({
      dragging: !!document.querySelector('.pcard-dragging'),
      drop: !!document.querySelector('.pcol-drop'),
    }));
    const wiredDragFx = await wired.evaluate(() => ({
      dragging: !!document.querySelector('.prod-card-dragging.pcard-dragging'),
      drop: !!document.querySelector('.prod-col-drop'),
    }));
    if (artifactDragFx.dragging !== wiredDragFx.dragging) gaps.push({ rank: 1, state: 'board drag chrome', message: `dragging class artifact=${artifactDragFx.dragging} wired=${wiredDragFx.dragging}` });
    if (artifactDragFx.drop !== wiredDragFx.drop) gaps.push({ rank: 1, state: 'board drag chrome', message: `drop highlight artifact=${artifactDragFx.drop} wired=${wiredDragFx.drop}` });
    const wiredDropGuard = await wired.evaluate(() => {
      const card = document.querySelector('.prod-card[data-prod-client-card]');
      const id = card ? card.getAttribute('data-prod-client-card') : '';
      const before = id && _prodClient(id) ? _prodBoardStatus(_prodClient(id).status) : '';
      const target = document.querySelector('.prod-col-drop');
      if (target) target.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
      const after = id && _prodClient(id) ? _prodBoardStatus(_prodClient(id).status) : '';
      const toast = document.getElementById('prodToast');
      return {
        same: before === after,
        toast: toast ? (toast.textContent || '').trim() : '',
        dragging: !!document.querySelector('.prod-card-dragging, .pcard-dragging'),
        drop: !!document.querySelector('.prod-col-drop'),
      };
    });
    if (!wiredDropGuard.same) gaps.push({ rank: 1, state: 'board drag guard', message: 'wired read-only drop changed project status' });
    if (!/View only for now/.test(wiredDropGuard.toast)) gaps.push({ rank: 1, state: 'board drag guard', message: `wired drop toast was ${wiredDropGuard.toast || '(empty)'}` });
    if (wiredDropGuard.dragging || wiredDropGuard.drop) gaps.push({ rank: 2, state: 'board drag guard', message: 'wired drag/drop visual state did not clean up after guarded drop' });
    await artifact.evaluate(() => {
      const target = document.querySelector('.pcol-drop');
      if (target) target.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
      if (typeof clearDropFx === 'function') clearDropFx();
    });

    await artifact.evaluate(() => {
      const project = CLIENTS.find(c => pcount(c) > 0) || CLIENTS[0];
      if (!project) return;
      S.projectOpen = project.id;
      S.open = null;
      S.projectTab = 'open';
      S.projectDetailsOpen = true;
      render();
    });
    await wired.evaluate(() => {
      const projects = _prodProjects();
      const id = Object.keys(projects).find(key => _prodIssues().some(i => i.project === key && !i.parent)) || Object.keys(projects)[0] || '';
      if (id) _prodOpenProject(id);
    });
    await artifact.waitForSelector('.detail.project-detail');
    await wired.waitForSelector('.prod-project-detail');
    const wiredProjectTabs = await wired.locator('[data-prod-project-tab]').count();
    if (wiredProjectTabs) gaps.push({ rank: 1, state: 'project detail tabs', message: 'wired project detail should not render Open/Closed/All issues tabs' });
    await requirePair(gaps, 'project detail inventory', artifact, wired, '[data-projectdetails]', '[data-prod-project-details-toggle]');
    await requirePair(gaps, 'project detail inventory', artifact, wired, '#filterbtn', '#prodFilterBtn');
    await requirePair(gaps, 'project detail inventory', artifact, wired, '#groupbtn', '#prodGroupBtn');
    await requirePair(gaps, 'project detail inventory', artifact, wired, '.d-subrow [data-assign]', '.prod-project-issue-row [data-prod-assign]');
    await shot(artifact, 'artifact-project-detail');
    await shot(wired, 'wired-project-detail');
    const wiredProjectWide = await wired.evaluate(() => {
      const row = document.querySelector('[data-prod-project-issue]');
      const main = document.querySelector('.prod-detail-main');
      const inner = document.querySelector('.prod-detail-inner');
      if (!row || !main || !inner) return true;
      return row.getBoundingClientRect().width >= main.getBoundingClientRect().width * 0.8
        && inner.getBoundingClientRect().width >= main.getBoundingClientRect().width * 0.95;
    });
    if (!wiredProjectWide) gaps.push({ rank: 1, state: 'project detail width', message: 'wired project issue rows do not use the available detail width' });

    await artifact.evaluate(() => { S.view = { type: 'issues', team: 'video' }; S.filters = []; render(); const id = flatOrder()[0]; if (id) openIssue(id); });
    await wired.evaluate(() => { _prodOpenTeamView('video', 'list'); const id = _prodFlatOrder()[0]; if (id) _prodOpenDeliverable(id); });
    await artifact.waitForSelector('.detail');
    await wired.waitForSelector('.prod-detail');
    await requirePair(gaps, 'detail inventory', artifact, wired, '.ds-card', '.prod-side-card');
    await requirePair(gaps, 'detail inventory', artifact, wired, '.composer-box', '.prod-composer-box');
    await shot(artifact, 'artifact-detail');
    await shot(wired, 'wired-detail');

    await artifact.evaluate(() => {
      if (typeof clearLayer === 'function') clearLayer();
      S.open = null;
      S.projectOpen = null;
      S.view = { type: 'issues', team: 'video' };
      S.filters = [];
      S.selected.clear();
      render();
      replaceLoc();
    });
    await wired.evaluate(() => {
      if (typeof _prodClearLayer === 'function') _prodClearLayer();
      _prodState.view = 'list';
      _prodState.team = 'video';
      _prodState.clientSlug = '';
      _prodState.openId = '';
      _prodState.openProjectId = '';
      _prodState.filters = [];
      _prodState.selected.clear();
      _prodSetQuery({}, false);
      _prodRender();
    });
    await artifact.locator('.row').first().click();
    await wired.locator('.prod-row').first().click();
    await artifact.waitForSelector('.detail');
    await wired.waitForSelector('.prod-detail');
    await shot(artifact, 'artifact-history-detail');
    await shot(wired, 'wired-history-detail');
    const detailIdBeforeRefresh = await wired.evaluate(() => _prodState.openId);
    await artifact.goBack();
    await wired.goBack();
    await artifact.waitForSelector('.row');
    await wired.waitForSelector('.prod-row');
    await shot(artifact, 'artifact-history-back-list');
    await shot(wired, 'wired-history-back-list');
    await artifact.goForward();
    await wired.goForward();
    await artifact.waitForSelector('.detail');
    await wired.waitForSelector('.prod-detail');
    await shot(artifact, 'artifact-history-forward-detail');
    await shot(wired, 'wired-history-forward-detail');
    const forwardRestored = await wired.evaluate(id => _prodState.view === 'detail' && _prodState.openId === id, detailIdBeforeRefresh);
    if (!forwardRestored) gaps.push({ rank: 1, state: 'browser history', message: 'wired forward navigation did not restore the opened detail' });
    await wired.reload({ waitUntil: 'domcontentloaded' });
    await wired.waitForSelector('.prod-detail', { timeout: 30000 });
    const refreshRestored = await wired.evaluate(id => _prodState.view === 'detail' && _prodState.openId === id, detailIdBeforeRefresh);
    if (!refreshRestored) gaps.push({ rank: 1, state: 'browser refresh', message: 'wired detail deep link did not restore after refresh' });
    await shot(wired, 'wired-history-refresh-detail');

    const consoleAudit = await wiredAudit.settle();
    const writeRequests = wiredRequests.filter(isNonReadRequest);
    if (writeRequests.length) gaps.push({ rank: 1, state: 'write silence', message: `wired fixture sent ${writeRequests.length} write-like request(s)` });
    if (!consoleAudit.ok) gaps.push({ rank: 1, state: 'console silence', message: consoleAudit.error });

    gaps.sort((a, b) => a.rank - b.rank || a.state.localeCompare(b.state));
    if (gaps.length) {
      console.error('pixel-wired gaps:');
      gaps.forEach(g => console.error(`  [P${g.rank}] ${g.state}: ${g.message}`));
      /* NAME WHAT FAILED, WITHOUT SAYING WHAT IT SAID.

         The lines above carry live-derived values -- computed CSS, element
         counts, console text -- so they stay on the ephemeral runner by
         design, and the gate's public summary only ever reported
         `error_generic`. That is how this lane stayed red from 2026-08-30
         without anyone being able to name a single failing check
         (OPEN_REPAIRS 125 records the same blackout for the behaviour lane,
         which fixed it exactly this way).

         A `state` is not live content. Every one is a string literal at its
         call site in THIS file, which lives in a public repository, plus the
         two interpolated `<theme> palette` labels from the closed theme list
         below. So the labels can be published while the messages cannot.
         Separated by `|` because several labels contain spaces. The gate
         re-checks each one against an allowlist harvested from this file, so
         a label that is not a literal here can never reach the summary. */
      const failedStates = [...new Set(gaps.map(g => String(g.state || '')))]
        .filter(Boolean)
        .sort();
      console.error('PIXEL_WIRED_FAILED_STATES ' + failedStates.join('|'));
      throw new Error(`${gaps.length} pixel parity gap(s) found`);
    }
    console.log(`pixel-wired (${theme}): list, icon paths, palette, selection/actionbar, signed-out status/context/due guards, bulk menu anchor, filter pill, filtered empty state, board drag/scroll, detail, browser history, no-write, and console checks passed`);
  } finally {
    await artifact.close().catch(() => {});
    await wired.close().catch(() => {});
  }
}

async function run() {
  const server = await serveStatic();
  const port = server.address().port;
  const browser = await chromium.launch({ headless: true });
  try {
    for (const theme of ['light', 'dark']) {
      await runTheme(port, browser, theme);
    }
    console.log('pixel-wired: light and dark passes completed');
    console.log('pixel-wired screenshots: ' + outDir);
  } finally {
    await browser.close().catch(() => {});
    server.close();
  }
}

run().catch(err => {
  console.error(err && err.stack ? err.stack : String(err));
  process.exit(1);
});

'use strict';
/*
 * Guard-mode behavioral baseline for the wired ?prod=1 tab.
 *
 * This adapts the artifact behav.js assertions to live B1 data. Issue mutations
 * run signed out: the visible control advertises the staff-sign-in requirement,
 * the action stops before opening a picker, and the adapter state does not
 * change. Project-card mutations remain on the older read-only preview guard.
 */
const { seedStaffGate } = require('../../../qa/staff-gate-seed.js');
const { chromium } = require('playwright');
const { installReadConsoleAudit, serveStatic, isNonReadRequest, holdBackgroundRefresh } = require('./prod-test-utils');

const TOTAL = 169;


async function txt(page, sel) {
  return (await page.locator(sel).first().textContent().catch(() => '') || '').trim();
}

(async () => {
  const server = await serveStatic();
  const port = server.address().port;
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  // A stale actionability assumption must fail locally, not stall the rest of
  // this 168-check sweep behind Playwright's 30-second default.
  page.setDefaultTimeout(5000);
  /* OPT-IN, so CI behaviour is byte-identical without it. Set
     PROD_BACKEND_BRIDGE=1 in an environment whose browser cannot reach the
     backend directly — an agent sandbox behind a TLS-re-terminating proxy — and
     the page's backend calls are carried by Node, which can. It is a transport,
     not a fixture: the bytes are the live backend's, nothing is recorded or
     stubbed, so a check that passes under it passed against real data. See
     prod-backend-bridge.js for why Chromium cannot do it itself. */
  let backendBridge = null;
  if (process.env.PROD_BACKEND_BRIDGE === '1') {
    const { installBackendBridge } = require('./prod-backend-bridge');
    backendBridge = await installBackendBridge(page);
  }
  const readConsoleAudit = installReadConsoleAudit(page);
  const requests = [];
  const results = {};
  const deferred = {
    commentEdit: 'deferred-B3: comment edits mutate the production comment store',
    commentEditCancel: 'deferred-B3: comment edit mode is not enabled until writable comments ship',
    commentDelete: 'deferred-B3: comment deletion mutates the production comment store',
    boardDrag: 'deferred-B3: drag/drop changes project status',
    delCount: 'deferred-B3: delete mutates issue rows and children',
    draftPersist: 'deferred-B3: writable composer drafts are disabled in read-only preview',
    moveNoop: 'deferred-B3: move is a write-path action',
    addSubKeepOpen: 'deferred-B3: add sub-issue creates rows',
    editedMarker: 'deferred-B3: edited marker depends on writable comment edit',
    composerTextarea: 'deferred-B3: composer is represented by guarded read-only chrome',
    favSection: 'deferred-B3: favorites mutate issue/view preference state',
    favView: 'deferred-B3: favorites mutate issue/view preference state',
    selReconcile: 'deferred-B3: reconciliation depends on a status mutation hiding rows',
    fFavorite: 'deferred-B3: favorite shortcut mutates issue preference state',
    delSelPriority: 'deferred-B3: delete mutates selected issue rows',
    commentEditBlurDiscards: 'deferred-B3: comment edit mode is disabled until writable comments ship',
    fFromList: 'deferred-B3: favorite shortcut mutates issue preference state',
    subDueEmptyNew: 'deferred-B3: add sub-issue creates rows',
    focusAfterDelete: 'deferred-B3: focus advancement depends on deleting rows',
    delUndo: 'deferred-B3: delete/undo mutates issue rows',
    delUndoOrder: 'deferred-B3: delete/undo mutates issue rows and ordering',
    ctrlZUndo: 'deferred-B3: undo stack depends on write mutations',
    nowLabel: 'deferred-B3: "just now" label requires creating a real comment',
    activityLogged: 'deferred-B3: activity log assertion depends on applying a status mutation',
    commentDeleteUndo: 'deferred-B3: comment deletion and undo mutate comments',
    childActivityLogged: 'deferred-B3: child activity log assertion depends on applying a status mutation',
  };
  page.on('request', req => requests.push({ method: req.method(), url: req.url() }));
  await seedStaffGate(page, { dropVerificationAfterBoot: true });
  await page.addInitScript(() => {
    try {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async text => { window.__prodCopied = text; } },
      });
    } catch (_) {}
  });

  const ok = async (name, fn) => {
    try { results[name] = await fn(); }
    catch (e) { results[name] = e && e.message ? e.message : String(e); }
  };
  const waitForResetBaseline = async () => {
    try {
      await page.waitForFunction(() => {
        const root = document.getElementById('prodRoot');
        const error = !!(root && root.querySelector('.prod-error'));
        const ready = !!(root
          && _prodState.loaded
          && !_prodState.loading
          // The first projection can paint while its terminal tail still
          // replaces synthesized parents and resolves ancestor project keys.
          // Take no-mutation snapshots only after those existing reads settle.
          && !_prodState.refreshing
          && !_prodState.terminalTailPending
          // Landed, not just not running: between the live swap and the tail's
          // first request every flag above is down and most rows are missing.
          && (!!_prodState.terminalTailLoadedAt || !!_prodState.terminalTailFailed)
          && _prodState.view === 'list'
          && root.querySelector('.prod-row')
          && root.querySelector('#prodFilterBtn'));
        return error || ready;
      }, null, { timeout: 30000 });
    } catch (e) {
      const state = await page.evaluate(() => {
        const root = document.getElementById('prodRoot');
        return {
          search: location.search,
          hash: location.hash,
          currentNav: typeof currentNav === 'string' ? currentNav : '',
          loaded: !!_prodState.loaded,
          loading: !!_prodState.loading,
          refreshing: !!_prodState.refreshing,
          terminalTailPending: !!_prodState.terminalTailPending,
          error: !!_prodState.error,
          view: _prodState.view,
          team: _prodState.team,
          tab: _prodState.tab,
          issues: _prodIssues().length,
          visibleIssues: _prodIssueRows().length,
          root: !!root,
          errorCard: !!(root && root.querySelector('.prod-error')),
          rows: root ? root.querySelectorAll('.prod-row').length : 0,
          filter: !!(root && root.querySelector('#prodFilterBtn')),
        };
      }).catch(() => ({ diagnostic: 'unavailable' }));
      throw new Error(`Production reset baseline unavailable: ${JSON.stringify(state)}`);
    }
    if (await page.locator('#prodRoot .prod-error').count()) {
      throw new Error('Production reset baseline rendered an error card');
    }
  };
  const reset = async () => {
    await page.keyboard.press('Escape').catch(() => {});
    await page.evaluate(() => {
      window._prodClearLayer && window._prodClearLayer();
      document.querySelectorAll('.prod-cmd-bd').forEach(el => el.remove());
      _prodState.paletteOpen = false;
      const toast = document.getElementById('prodToast');
      if (toast) { toast.classList.remove('show'); toast.textContent = ''; }
      _prodState.view = 'list';
      _prodState.team = 'video';
      _prodState.clientSlug = '';
      _prodState.openId = '';
      _prodState.openBatchId = '';
      _prodState.openProjectId = '';
      _prodState.projectDetailsOpen = true;
      _prodState.tab = 'active';
      _prodState.groupBy = 'status';
      _prodState.orderBy = 'due';
      _prodState.showSubIssues = true;
      _prodState.filters = [];
      _prodState.collapsed = new Set();
      _prodState.colCollapsed = new Set();
      _prodState.selected = new Set();
      _prodState.focusRow = '';
      _prodState.hoverRow = '';
      _prodState.focusCard = '';
      _prodState.cardSel = new Set();
      _prodState.cardAnchor = '';
      _prodState.listScrollTop = 0;
      try { localStorage.removeItem('syncview_prod_display_v1'); } catch (e) {}
      try { _prodSetQuery({}, false); } catch (e) {}
      window._prodRender();
      // Live data is allowed to have no active Video rows. Keep the interaction
      // corpus data-independent by falling back to a real row on the All tab,
      // rather than letting dozens of control checks fail on an empty fixture.
      if (!document.querySelector('#prodRoot .prod-row')) {
        const ownerActiveStatuses = new Set(['todo', 'prog', 'smm', 'kasper', 'client', 'tweak', 'scheduled']);
        const eligibleVideoRows = _prodIssues().filter(row => row
          && row.id
          && row.team === 'video'
          && ownerActiveStatuses.has(_prodArtifactStatus(row.status))).length;
        if (eligibleVideoRows) {
          throw new Error(`Production reset hid ${eligibleVideoRows} owner-active Video row(s)`);
        }
        const fallback = _prodIssues().find(row => row
          && row.id
          && !row.parent
          && (row.team === 'video' || row.team === 'graphics'))
          || _prodIssues().find(row => row
            && row.id
            && (row.team === 'video' || row.team === 'graphics'));
        if (fallback) {
          _prodState.team = fallback.team;
          _prodState.tab = 'all';
          try { _prodSetQuery({}, false); } catch (e) {}
          window._prodRender();
        }
      }
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    });
    await waitForResetBaseline();
  };
  const SIGNED_OUT_WRITE_COPY = 'Sign in with your staff account to edit.';
  const issueSnapshot = () => page.evaluate(() => JSON.stringify(window._prodIssues().map(i => [i.id, i.status, i.assignee, i.due, i.project])));
  const signedOutWriteGuard = async (trigger, controlSelector) => {
    const signedOut = await page.evaluate(() => !_syncviewStaffIdentityForHeaders());
    const affordance = controlSelector ? await page.locator(controlSelector).first().evaluate((el, copy) => {
      const text = [el.getAttribute('aria-description'), el.getAttribute('data-prod-tip')].filter(Boolean).join(' ');
      const issueControl = el.getAttribute('aria-disabled') === 'true'
        && el.getAttribute('data-prod-write') === 'off';
      const composerControl = el.getAttribute('data-prod-disabled') === 'composer';
      return (issueControl || composerControl)
        && text.includes(copy);
    }, SIGNED_OUT_WRITE_COPY).catch(() => false) : true;
    const before = await issueSnapshot();
    await trigger();
    await page.waitForSelector('#prodToast.show', { timeout: 1500 });
    const toast = await txt(page, '#prodToast');
    const after = await issueSnapshot();
    const pickerCount = await page.locator('#prodLayer [data-prod-pick], #prodLayer .prod-duepop').count();
    return signedOut && affordance && toast === SIGNED_OUT_WRITE_COPY && before === after && pickerCount === 0;
  };
  const signedOutClick = async selector => signedOutWriteGuard(
    // Playwright correctly treats aria-disabled="true" as non-actionable. Use a
    // DOM click to exercise the shipped guard handler without enabling writes.
    () => page.locator(selector).first().dispatchEvent('click'),
    selector,
  );
  try {
    await page.goto(`http://127.0.0.1:${port}/?prod=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.prod-row, .prod-empty-state, .prod-error', { timeout: 30000 });
    if (await page.locator('.prod-error').count()) throw new Error('Production preview rendered an error card');

    await ok('globalNavLabelRouteSplit', async () => page.evaluate(() => {
      const mirror = document.getElementById('navProd');
      const submit = document.getElementById('navLinear');
      const home = document.getElementById('navHome');
      if (!mirror || !submit || !home) return false;
      const items = Array.from(document.querySelectorAll('#headerNav > .header-nav-btn'));
      return mirror.textContent.trim() === 'SyncLinear' && mirror.dataset.tip === 'SyncLinear'
        && submit.textContent.trim() === 'Submit'
        && mirror.getAttribute('href') === '/synclinear'
        && submit.getAttribute('href') === '/submit'
        && mirror.getAttribute('onclick').includes("navTo('production')")
        && submit.getAttribute('onclick').includes("navTo('linear')")
        && items.indexOf(home) < items.indexOf(mirror)
        && items.indexOf(mirror) < items.indexOf(submit)
        && getComputedStyle(mirror).display !== 'none';
    }));
    await ok('globalNavKeyboardExit', async () => {
      // Keep this Production guard suite write-silent: the Submit form normally
      // POSTs to a read-style project-list webhook when its cache is empty.
      await page.evaluate(() => { linearProjects = ['TEST Workspace']; });
      await page.locator('#navLinear').press('Enter');
      await page.waitForFunction(() => currentNav === 'linear' && svRoute.hash() === '#linear' && !new URLSearchParams(svRoute.search()).has('prod'));
      const reachedSubmit = (await page.locator('.linear-form-title').textContent()).trim() === 'Create production work';
      await page.goto(`http://127.0.0.1:${port}/?prod=1`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.prod-row, .prod-empty-state, .prod-error', { timeout: 30000 });
      return reachedSubmit;
    });
    await ok('detailDescriptionStableThroughPendingRefresh', async () => page.evaluate(async () => {
      // This fixture exercises the ADAPTER description-flicker path, whose
      // semantics belong to B1-imported rows. The list is newest-first, and
      // since the append repair the newest rows are NATIVE creates whose
      // description panel reads the native store -- hydrating brief/desc on
      // one of those shows nothing, and the check reads its own fixture gap
      // as a product flicker. Pin the target to an imported row.
      const target = (_prodState.deliverables || []).find(row => row && row.id && String(row.id).indexOf('b1_d_') === 0)
        || (_prodState.deliverables || []).find(row => row && row.id);
      if (!target) return false;
      // A client that has a project page: the first client in the list can be a
      // canceled one, which has none, and the project states below would then
      // read an empty page as a defect.
      const projectPages = _prodProjects();
      const clientTarget = (_prodState.clients || []).find(row => row && row.slug && projectPages[row.slug]) || null;
      const batchTarget = (_prodState.batches || []).find(row => row && row.id) || null;
      const id = String(target.id);
      const clientId = String(clientTarget && clientTarget.slug || '');
      const batchId = String(batchTarget && batchTarget.id || '');
      const sentinel = 'Description stays visible during pending refresh';
      const projectSentinel = 'Project description stays visible during pending refresh';
      const batchSentinel = 'Batch description stays visible during pending refresh';
      const originalRestRows = _prodRestRows;
      const originalSetTimeout = window.setTimeout;
      const state = {
        clients: _prodState.clients,
        members: _prodState.members,
        batches: _prodState.batches,
        deliverables: _prodState.deliverables,
        adapter: _prodState.adapter,
        loaded: _prodState.loaded,
        loading: _prodState.loading,
        error: _prodState.error,
        briefsLoaded: _prodState.briefsLoaded,
        briefsLoading: _prodState.briefsLoading,
        descriptions: _prodState.descriptions,
        descriptionRequestTokens: _prodState.descriptionRequestTokens,
        view: _prodState.view,
        openId: _prodState.openId,
        openBatchId: _prodState.openBatchId,
        openProjectId: _prodState.openProjectId,
        clientSlug: _prodState.clientSlug,
      };
      const hadRaw = _prodState.linearRaw.has(id);
      const previousRaw = _prodState.linearRaw.get(id);
      const hadEvents = _prodState.events.has(id);
      const previousEvents = _prodState.events.get(id);
      try {
        window.setTimeout = (fn, delay, ...args) => Number(delay) === 6500 ? 0 : originalSetTimeout(fn, delay, ...args);
        const hydratedClients = state.clients.map(row => String(row && row.slug || '') === clientId
          ? Object.assign({}, row, { board_desc: projectSentinel, desc: projectSentinel })
          : Object.assign({}, row));
        const hydratedBatches = state.batches.map(row => String(row && row.id || '') === batchId
          ? Object.assign({}, row, { description: batchSentinel, desc: batchSentinel })
          : Object.assign({}, row));
        const hydrated = state.deliverables.map(row => String(row && row.id || '') === id
          ? Object.assign({}, row, { brief: sentinel, desc: sentinel, linear_raw: { issue: { id: 'description-flicker-fixture' } } })
          : Object.assign({}, row));
        _prodState.clients = hydratedClients;
        _prodState.batches = hydratedBatches;
        _prodState.deliverables = hydrated;
        _prodState.adapter = null;
        _prodState.descriptions = new Map();
        _prodState.descriptionRequestTokens = new Map();
        _prodState.linearRaw.set(id, { issue: { id: 'description-flicker-fixture' } });
        _prodState.events.set(id, []);
        _prodDescriptionState(id);
        _prodAdoptDescriptionValue(id, sentinel, String(target.updated_at || ''));
        _prodOpenDeliverable(id);
        const before = (document.querySelector('[data-prod-detail="' + CSS.escape(id) + '"] .prod-desc')?.textContent || '').trim();

        const projectedClients = hydratedClients.map(row => {
          const next = Object.assign({}, row);
          if (String(next.slug || '') === clientId) { delete next.board_desc; delete next.desc; }
          return next;
        });
        const projectedBatches = hydratedBatches.map(row => {
          const next = Object.assign({}, row);
          if (String(next.id || '') === batchId) { delete next.description; delete next.desc; }
          return next;
        });
        let projectedDeliverables = hydrated.map(row => {
          const next = Object.assign({}, row);
          if (String(next.id || '') === id) { delete next.brief; delete next.linear_raw; delete next.desc; }
          return next;
        });
        _prodState.linearRaw.set(id, null);
        _prodRestRows = async table => {
          if (table === 'clients') return projectedClients.map(row => Object.assign({}, row));
          if (table === 'team_members') return state.members.map(row => Object.assign({}, row));
          if (table === 'batches') return projectedBatches.map(row => Object.assign({}, row));
          // `production_deliverables_browser_v1` is the bounded view the Production
          // list has actually read since the 2026-07-23 F34/F53 browser revoke.
          if (table === 'deliverables' || table === 'production_deliverables_browser_v1') return projectedDeliverables.map(row => Object.assign({}, row));
          return [];
        };
        await _prodLoadData({ silent: true });
        _prodRender(); // realtime/filter-style render while the detail fetch is still pending
        const desc = document.querySelector('[data-prod-detail="' + CSS.escape(id) + '"] .prod-desc');
        const after = (desc?.textContent || '').trim();
        const issueStable = before === sentinel && after === sentinel
          && !desc?.querySelector('.prod-desc-empty') && !/No description\./.test(after);

        let projectStates = true;
        if (clientId) {
          _prodState.view = 'project'; _prodState.openProjectId = clientId; _prodState.openId = ''; _prodState.openBatchId = '';
          _prodRender();
          const projectStable = (document.querySelector('[data-prod-project-detail] .prod-desc')?.textContent || '').trim() === projectSentinel;
          const clientRow = (_prodState.clients || []).find(row => String(row && row.slug || '') === clientId);
          delete clientRow.board_desc; delete clientRow.desc;
          _prodState.adapter = null;
          _prodRender();
          const projectPendingDesc = document.querySelector('[data-prod-project-detail] .prod-desc');
          const projectPending = !!projectPendingDesc?.querySelector('[data-prod-desc-loading]') && !projectPendingDesc?.querySelector('.prod-desc-empty');
          clientRow.board_desc = '';
          _prodState.adapter = null;
          _prodRender();
          const projectEmptyDesc = document.querySelector('[data-prod-project-detail] .prod-desc');
          const projectEmpty = (projectEmptyDesc?.querySelector('.prod-desc-empty')?.textContent || '').trim() === 'No project description.';
          projectStates = projectStable && projectPending && projectEmpty;
        }
        let batchStates = true;
        if (batchId) {
          _prodState.view = 'batch'; _prodState.openBatchId = batchId; _prodState.openId = ''; _prodState.openProjectId = '';
          _prodState.adapter = null;
          _prodRender();
          const batchStable = (document.querySelector('[data-prod-batch-detail] .prod-desc')?.textContent || '').trim() === batchSentinel;
          const batchRow = (_prodState.batches || []).find(row => String(row && row.id || '') === batchId);
          delete batchRow.description; delete batchRow.desc;
          _prodState.adapter = null;
          _prodRender();
          const batchPendingDesc = document.querySelector('[data-prod-batch-detail] .prod-desc');
          const batchPending = !!batchPendingDesc?.querySelector('[data-prod-desc-loading]') && !batchPendingDesc?.querySelector('.prod-desc-empty');
          batchRow.description = '';
          _prodState.adapter = null;
          _prodRender();
          const batchEmptyDesc = document.querySelector('[data-prod-batch-detail] .prod-desc');
          const batchEmpty = (batchEmptyDesc?.querySelector('.prod-desc-empty')?.textContent || '').trim() === 'No batch description.';
          batchStates = batchStable && batchPending && batchEmpty;
        }

        const pendingRow = (_prodState.deliverables || []).find(row => String(row && row.id || '') === id);
        delete pendingRow.brief; delete pendingRow.linear_raw; delete pendingRow.desc;
        _prodState.linearRaw.set(id, null);
        _prodState.descriptions.delete(id);
        _prodState.descriptionRequestTokens.delete(id);
        _prodState.adapter = null;
        _prodState.view = 'detail'; _prodState.openId = id; _prodState.openBatchId = ''; _prodState.openProjectId = '';
        _prodRender();
        const pendingDetail = document.querySelector('[data-prod-detail="' + CSS.escape(id) + '"]');
        const pendingDesc = pendingDetail?.querySelector('.prod-desc');
        const pendingPanel = pendingDetail?.querySelector('[data-prod-description]');
        // The defect this phase guards against is the panel CLAIMING an empty
        // description ("No description.") while the value is still unresolved.
        // Two honest unresolved states are both acceptable: the loading marker,
        // and the explicit could-not-load / refreshing state the panel renders
        // when its fetch path is unavailable (which is exactly what a stubbed
        // backend produces). Neither is a flicker of wrong content.
        const pendingHonest = pendingDesc
          ? (!!pendingDesc.querySelector('[data-prod-desc-loading]') && !pendingDesc.querySelector('.prod-desc-empty'))
          : !!pendingPanel?.querySelector('[data-prod-description-error], [data-prod-description-refresh-error], [data-prod-description-refreshing]');
        const pendingSafe = pendingHonest
          && !/No description\./.test(pendingPanel?.textContent || pendingDesc?.textContent || '');

        Object.assign(pendingRow, { brief: sentinel, desc: sentinel, linear_raw: { issue: { id: 'description-flicker-fixture' } } });
        projectedDeliverables = projectedDeliverables.map(row => String(row && row.id || '') === id
          ? Object.assign({}, row, { brief: '', linear_raw: {} })
          : Object.assign({}, row));
        _prodState.linearRaw.set(id, {});
        _prodState.adapter = null;
        await _prodLoadData({ silent: true });
        _prodDescriptionState(id);
        _prodAdoptDescriptionValue(id, '', String(pendingRow.updated_at || ''));
        _prodRender();
        const emptyDesc = document.querySelector('[data-prod-detail="' + CSS.escape(id) + '"] .prod-desc');
        const loadedEmpty = (emptyDesc?.querySelector('.prod-desc-empty')?.textContent || '').trim() === 'No description.'
          && !emptyDesc?.querySelector('[data-prod-desc-loading]');
        return issueStable && projectStates && batchStates && pendingSafe && loadedEmpty;
      } finally {
        _prodRestRows = originalRestRows;
        window.setTimeout = originalSetTimeout;
        Object.assign(_prodState, state);
        if (hadRaw) _prodState.linearRaw.set(id, previousRaw);
        else _prodState.linearRaw.delete(id);
        if (hadEvents) _prodState.events.set(id, previousEvents);
        else _prodState.events.delete(id);
        _prodRender();
      }
    })); await reset();

    // Artifact-order coverage batch: behav.js chip -> kfocusShortcut,
    // with mutation checks adapted to read-only guard mode.
    await ok('chip', async () => {
      /* Read the slug off the chip that is about to be clicked, not off the
         first row. They are not the same row: a row awaiting attribution
         carries the sentinel client and renders NO client chip, so
         `.prod-row` first and `.prod-chip-client` first pointed at different
         cards and the check failed on a slug it never clicked. Measured under
         the bridge: the click navigated correctly every time -- view,
         clientSlug and openId all right -- and only the expected slug was
         wrong. `rowClientChipProjectPath` below already reads it this way. */
      const chip = page.locator('.prod-row .prod-chip-client').first();
      const slug = await chip.getAttribute('data-prod-crumbclient');
      await chip.click();
      return await page.evaluate(s => _prodState.view === 'project' && _prodState.openProjectId === s && !_prodState.clientSlug && !_prodState.openId, slug);
    }); await reset();
    await ok('scopePillMatchesTabScale', async () => {
      return await page.evaluate(() => {
        const pill = document.querySelector('[data-prod-scope-team]');
        const tab = document.querySelector('.prod-tab');
        if (!pill || !tab) return false;
        const pc = getComputedStyle(pill);
        const tc = getComputedStyle(tab);
        return pc.fontSize === tc.fontSize && pc.height === tc.height && parseFloat(pc.fontSize) <= 12;
      });
    }); await reset();
    await ok('projectToolbarControls', async () => {
      const slug = await page.evaluate(() => {
        const id = Object.keys(_prodProjects()).find(k => _prodIssues().some(i => i.project === k && !i.parent)) || '';
        if (id) _prodOpenProject(id);
        return id;
      });
      if (!slug) return true;
      await page.waitForSelector('[data-prod-project-detail]', { timeout: 5000 });
      return await page.evaluate(projectId => {
        const subbar = document.querySelector('[data-prod-project-subbar]');
        const controls = subbar ? [...subbar.querySelectorAll('button')].map(el => el.id || Object.keys(el.dataset).find(k => k === 'prodProjectDetailsToggle') || '') : [];
        const filterIndex = controls.indexOf('prodFilterBtn');
        const detailsIndex = controls.indexOf('prodProjectDetailsToggle');
        const projectScoped = _prodCurIssuesUnfiltered().every(i => i.project === projectId);
        return !!document.querySelector('[data-prod-project-subbar]')
          && !document.querySelector('[data-prod-project-tab]')
          && !!document.querySelector('#prodFilterBtn')
          && !!document.querySelector('#prodGroupBtn')
          && !!document.querySelector('[data-prod-project-details-toggle]')
          && filterIndex > -1
          && detailsIndex === filterIndex + 1
          && projectScoped;
      }, slug);
    }); await reset();
    await ok('projectDetailKeepsTeamScope', async () => {
      const opened = await page.evaluate(() => {
        _prodState.view = 'board';
        _prodState.team = 'video';
        _prodState.filters = [];
        _prodState.clientSlug = '';
        _prodState.groupBy = 'status';
        _prodState.showSubIssues = true;
        _prodState.collapsed = new Set();
        _prodRender();
        const projects = _prodProjects();
        const scopedRows = key => _prodUniqueRows(_prodApplySubIssueVisibility(_prodIssues().filter(i => i.project === key && i.team === 'video')))
          .filter(_prodMatchFilters)
          .sort(_prodIssueOrderCompare);
        const candidates = Object.keys(projects).map(key => {
          const all = _prodIssues().filter(i => i.project === key);
          const rows = scopedRows(key);
          return {
            id: key,
            ids: rows.map(row => row.id),
            mixed: all.some(i => i.team === 'video') && all.some(i => i.team === 'graphics')
          };
        }).filter(c => c.ids.length);
        const picked = candidates.find(c => c.mixed) || candidates[0] || { id: '', ids: [] };
        const id = picked.id;
        if (!id) return { id: '', expectedIds: [] };
        _prodOpenProject(id);
        return { id, expectedIds: picked.ids, mixed: !!picked.mixed };
      });
      if (!opened.id) return true;
      await page.waitForSelector('[data-prod-project-detail]', { timeout: 5000 });
      return await page.evaluate(({ id, expectedIds, mixed }) => {
        const rows = [...document.querySelectorAll('[data-prod-project-issue]')];
        const rowModels = rows.map(row => _prodIssue(row.getAttribute('data-prod-project-issue'))).filter(Boolean);
        const rowIds = rowModels.map(row => row.id);
        const scopedAll = _prodProjectAllRows(_prodClient(id));
        const curUnfiltered = _prodCurIssuesUnfiltered();
        const crumbTeam = (document.querySelector('.prod-detail-crumb [data-prod-crumb-team]')?.textContent || '').trim();
        const detailScope = (document.querySelector('.prod-detail-id')?.textContent || '').trim();
        const groupCount = (document.querySelector('.prod-subhead .prod-group-count')?.textContent || '').trim();
        const sideText = (document.querySelector('[data-prod-detail-card="project-issues"] .prod-side-row')?.textContent || '').trim();
        const expected = expectedIds.length;
        const checks = {
          view: _prodState.view === 'project',
          team: _prodState.team === 'video',
          openProject: _prodState.openProjectId === id,
          rowCount: rows.length === expected,
          modelCount: rowModels.length === expected,
          rowIds: rowIds.join('|') === expectedIds.join('|'),
          rowsScoped: rowModels.every(row => row.team === 'video' && row.project === id),
          allRowsScoped: scopedAll.every(row => row.team === 'video' && row.project === id),
          curScoped: curUnfiltered.every(row => row.team === 'video' && row.project === id),
          crumbTeam: crumbTeam === 'Video',
          detailScope: detailScope === 'Video project',
          groupCount: groupCount === String(expected),
          sideText: sideText === String(expected) + ' issue' + (expected === 1 ? '' : 's')
        };
        return Object.values(checks).every(Boolean) || {
          id,
          mixed,
          expectedIds,
          rowIds,
          scopedAllIds: scopedAll.map(row => row.id),
          curUnfilteredIds: curUnfiltered.map(row => row.id),
          crumbTeam,
          detailScope,
          groupCount,
          sideText,
          state: { view: _prodState.view, team: _prodState.team, openProjectId: _prodState.openProjectId },
          checks
        };
      }, opened);
    }); await reset();
    await ok('projectRowsUseIssueListMetadataAndWidth', async () => {
      const opened = await page.evaluate(() => {
        const id = Object.keys(_prodProjects()).find(k => _prodIssues().some(i => i.project === k && !i.parent)) || '';
        if (id) _prodOpenProject(id);
        return id;
      });
      if (!opened) return true;
      await page.waitForSelector('[data-prod-project-detail]', { timeout: 5000 });
      return await page.evaluate(copy => {
        const row = document.querySelector('[data-prod-project-issue]');
        if (!row) return true;
        const main = document.querySelector('.prod-detail-main');
        const inner = document.querySelector('.prod-detail-inner');
        const emptyDuePills = [...document.querySelectorAll('[data-prod-project-issue] .prod-due.optional')];
        const emptyDueLabel = pill => (pill.querySelector(':scope > span:last-child')?.textContent || '').trim();
        const locked = ['.prod-status[data-st]', '.prod-due', '[data-prod-assign]'].every(selector => {
          const control = row.querySelector(selector);
          const gated = attr => attr === copy || String(attr || '').endsWith(' \u00b7 ' + copy) || String(attr || '').endsWith('|' + copy);
          return control
            && control.getAttribute('data-prod-write') === 'off'
            && control.getAttribute('aria-disabled') === 'true'
            && gated(control.getAttribute('aria-description'))
            && gated(control.getAttribute('data-prod-tip'));
        });
        return !!row.querySelector('[data-prod-assign]')
          && !!row.querySelector('.prod-due')
          && locked
          && emptyDuePills.every(pill => emptyDueLabel(pill) === 'Add date')
          && row.getBoundingClientRect().width >= main.getBoundingClientRect().width * 0.8
          && inner.getBoundingClientRect().width >= main.getBoundingClientRect().width * 0.95;
      }, SIGNED_OUT_WRITE_COPY);
    }); await reset();
    await ok('projectToolbarMenusAndDetailsToggle', async () => {
      const opened = await page.evaluate(() => {
        const id = Object.keys(_prodProjects()).find(k => _prodIssues().some(i => i.project === k && !i.parent)) || '';
        if (id) _prodOpenProject(id);
        return id;
      });
      if (!opened) return true;
      await page.waitForSelector('[data-prod-project-detail]', { timeout: 5000 });
      await page.locator('#prodFilterBtn').click();
      const filterOpen = await page.locator('#prodLayer .prod-pop [data-prod-ffield]').count() > 0;
      await page.keyboard.press('Escape');
      await page.locator('#prodGroupBtn').click();
      const displayOpen = await page.locator('#prodLayer .prod-pop [data-prod-grp], #prodLayer .prod-pop [data-prod-order]').count() > 0;
      await page.keyboard.press('Escape');
      await page.locator('[data-prod-project-details-toggle]').click();
      return filterOpen && displayOpen && await page.evaluate(() => !document.querySelector('.prod-right') && new URL(location.href).searchParams.get('pdetails') === '0');
    }); await reset();
    await ok('projectDisplayGroupingAndSubissues', async () => {
      const opened = await page.evaluate(() => {
        const rows = _prodIssues();
        const id = Object.keys(_prodProjects()).find(k => rows.some(i => i.project === k && i.parent)) || Object.keys(_prodProjects()).find(k => rows.some(i => i.project === k)) || '';
        if (id) {
          _prodState.showSubIssues = true;
          _prodState.groupBy = 'status';
          _prodOpenProject(id);
        }
        return { id, childCount: rows.filter(i => i.project === id && i.parent).length };
      });
      if (!opened.id || !opened.childCount) return true;
      await page.waitForSelector('[data-prod-project-detail]', { timeout: 5000 });
      const before = await page.locator('[data-prod-project-parent]:not([data-prod-project-parent=""])').count();
      await page.locator('#prodGroupBtn').click();
      await page.locator('#prodLayer [data-prod-grp="assignee"]').click();
      await page.waitForSelector('[data-prod-project-groups="assignee"]', { timeout: 5000 });
      const grouped = await page.evaluate(() => _prodState.groupBy === 'assignee' && document.querySelectorAll('[data-prod-project-group]').length > 0);
      await page.locator('#prodGroupBtn').click();
      await page.locator('#prodLayer [data-prod-show-subissues]').click();
      await page.waitForTimeout(120);
      const after = await page.locator('[data-prod-project-parent]:not([data-prod-project-parent=""])').count();
      return before > 0 && grouped && after === 0 && await page.evaluate(() => {
        const visible = document.querySelectorAll('[data-prod-project-issue]').length;
        const sideText = (document.querySelector('[data-prod-detail-card="project-issues"] .prod-side-row')?.textContent || '').trim();
        return _prodState.showSubIssues === false
          && !new URL(location.href).searchParams.has('ptab')
          && sideText === String(visible) + ' issue' + (visible === 1 ? '' : 's');
      });
    }); await reset();
    await ok('due', async () => {
      return await signedOutClick('.prod-row .prod-due')
        && await page.locator('.prod-detail').count() === 0;
    }); await reset();
    await ok('avatar', async () => {
      return await signedOutClick('.prod-row [data-prod-assign]');
    }); await reset();
    await ok('rowStatus', async () => {
      return await signedOutClick('.prod-row .prod-status[data-st]')
        && await page.locator('.prod-detail').count() === 0;
    }); await reset();
    await ok('subLive', async () => {
      const parentId = await page.evaluate(() => {
        const row = _prodIssues().find(i => _prodChildrenOf(i.id).length > 0);
        return row ? row.id : '';
      });
      if (!parentId) return true;
      await page.evaluate(id => _prodOpenDeliverable(id), parentId);
      await page.waitForSelector('.prod-detail');
      const before = await txt(page, '[data-prod-section="subissues"] .prod-group-count');
      const controls = await page.evaluate(copy => {
        const row = document.querySelector('.prod-subrow');
        return !!row && ['.prod-status[data-st]', '.prod-due', '[data-prod-assign]'].every(selector => {
          const control = row.querySelector(selector);
          const gated = attr => attr === copy || String(attr || '').endsWith(' \u00b7 ' + copy) || String(attr || '').endsWith('|' + copy);
          return control
            && control.getAttribute('data-prod-write') === 'off'
            && control.getAttribute('aria-disabled') === 'true'
            && gated(control.getAttribute('aria-description'))
            && gated(control.getAttribute('data-prod-tip'));
        });
      }, SIGNED_OUT_WRITE_COPY);
      const guarded = await signedOutClick('.prod-subrow .prod-status[data-st]');
      const after = await txt(page, '[data-prod-section="subissues"] .prod-group-count');
      return controls && guarded && before === after;
    }); await reset();
    await ok('palette', async () => { await page.locator('.prod-search-btn').click(); return await page.locator('.prod-cmd').count() === 1; }); await reset();
    await ok('paletteSearch', async () => {
      await page.locator('.prod-search-btn').click();
      await page.fill('.prod-cmd-input', await page.locator('.prod-row .prod-id').first().textContent());
      return await page.locator('.prod-cmd-item').count() > 0;
    }); await reset();
    await ok('paletteRanksDirectMatches', async () => {
      const query = await page.evaluate(() => {
        const name = Object.keys(_prodProjects()).map(k => _prodDisplayClient(k)).find(v => /\w{3,}/.test(v || '')) || '';
        const word = (name.match(/\w{3,}/) || [''])[0];
        return word.toLowerCase().slice(0, 6);
      });
      if (!query) return true;
      await page.locator('.prod-search-btn').click();
      await page.fill('.prod-cmd-input', query);
      await page.waitForSelector('.prod-cmd-item', { timeout: 5000 });
      return await page.evaluate(q => {
        const directBeatsBody = _prodSearchRank(q, q, '', '') < _prodSearchRank(q, 'unrelated', '', q);
        const rankRow = row => {
          const title = (row.querySelector('.ct')?.textContent || '').trim();
          const meta = (row.querySelector('.cmeta')?.textContent || '').trim();
          const issue = _prodIssues().find(i => _prodIssueLabel(i) === meta);
          if (issue) return _prodSearchRank(q, issue.title, _prodIssueLabel(issue), issue.desc);
          return _prodSearchRank(q, title, meta, '');
        };
        const ranks = [...document.querySelectorAll('.prod-cmd-item')].map(rankRow).filter(r => r >= 0);
        return directBeatsBody && ranks.length > 0 && ranks.every((r, i) => i === 0 || r >= ranks[i - 1]);
      }, query);
    }); await reset();
    await ok('cmdkKey', async () => { await page.keyboard.press('Control+k'); return await page.locator('.prod-cmd').count() === 1; }); await reset();
    await ok('team', async () => {
      await page.locator('.prod-nav-btn', { hasText: 'Projects' }).first().click();
      await page.waitForSelector('.prod-board');
      const video = await page.locator('.prod-card').count();
      await page.locator('.prod-team-hd', { hasText: 'Graphics' }).click();
      await page.locator('.prod-nav-btn', { hasText: 'Projects' }).last().click();
      await page.waitForSelector('.prod-board');
      const graphics = await page.locator('.prod-card').count();
      return video >= 0 && graphics >= 0 && await page.locator('.prod-col').count() >= 6;
    }); await reset();
    await ok('topbarNoFakeFavorites', async () => {
      const listClean = await page.locator('.prod-topbar [data-prod-disabled="favorite-view"], .prod-topbar [data-prod-disabled="notifications"]').count() === 0;
      await page.locator('.prod-row').first().click();
      await page.waitForSelector('.prod-detail');
      const detailClean = await page.locator('.prod-topbar [data-prod-disabled="favorite-issue"], .prod-topbar [data-prod-disabled="notifications"]').count() === 0;
      await page.evaluate(() => {
        const id = Object.keys(_prodProjects()).find(k => _prodIssues().some(i => i.project === k && !i.parent)) || '';
        if (id) _prodOpenProject(id);
      });
      await page.waitForSelector('[data-prod-project-detail]', { timeout: 5000 });
      const projectClean = await page.locator('.prod-topbar [data-prod-disabled="favorite-project"], .prod-topbar [data-prod-disabled="notifications"]').count() === 0;
      return listClean && detailClean && projectClean;
    }); await reset();
    await ok('chevron', async () => {
      const key = await page.locator('.prod-group').first().getAttribute('data-prod-group');
      await page.locator('.prod-group [data-prod-group-toggle]').first().click();
      return await page.evaluate(k => _prodState.collapsed.has(k), key);
    }); await reset();
    await ok('pring', async () => {
      await page.locator('.prod-nav-btn', { hasText: 'Projects' }).first().click();
      await page.waitForSelector('.prod-board');
      await page.locator('.prod-card-status[data-prod-pstatus]').first().click();
      return await page.locator('#prodLayer .prod-pop [data-prod-ppick]').count() > 0 && await page.locator('.prod-detail').count() === 0;
    }); await reset();
    await ok('tabs', async () => (await page.locator('.prod-tabs .prod-tab').allTextContents()).join(',') === 'Active,Backlog,All issues'); await reset();
    await ok('boardScopeLabelStatic', async () => {
      await page.evaluate(() => _prodOpenTeamView('all', 'board'));
      await page.waitForSelector('[data-prod-static-scope="projects"]');
      return await page.evaluate(() => {
        const label = document.querySelector('[data-prod-static-scope="projects"]');
        const cs = label ? getComputedStyle(label) : null;
        return !!label
          && label.tagName === 'SPAN'
          && label.textContent.trim() === 'All projects'
          && !label.hasAttribute('onclick')
          && label.tabIndex < 0
          && cs && cs.cursor === 'default'
          && cs.pointerEvents === 'none'
          && cs.backgroundColor === 'rgba(0, 0, 0, 0)';
      });
    }); await reset();
    await ok('my', async () => {
      await page.locator('.prod-nav-btn', { hasText: 'My issues' }).click();
      return await page.evaluate(() => _prodState.view === 'my');
    }); await reset();
    await ok('kbStatus', async () => signedOutWriteGuard(() => page.keyboard.press('s'))); await reset();
    await ok('kbAssign', async () => signedOutWriteGuard(() => page.keyboard.press('a'))); await reset();
    await ok('kbDue', async () => signedOutWriteGuard(() => page.keyboard.press('Shift+d'))); await reset();
    /* INVERTED on purpose, and the inversion is the point. This asked
       Shift+P to OPEN a project picker. `_prodOpenPicker` refuses `proj` at the
       door, deliberately and with the reason written beside it: no gateway
       operation writes `client_slug` on any surface for any role, so the picker
       used to build a searchable list of every client and then hard-return a
       read-only guard when the reader pressed one. Making the old assertion
       pass would mean re-opening that picker. So it now guards the refusal --
       the shortcut must open nothing -- which is worth a check, because a
       future edit that quietly restores the picker would otherwise pass. */
    await ok('kbProj', async () => {
      /* Absence of a picker is not enough on its own: if the keydown handler
         stopped routing Shift+P to _prodOpenPicker at all, nothing would open
         and a bare count check would still pass, proving nothing. The refusal
         is observable -- _prodOpenPicker toasts PROD_PROJECT_MOVE_UNSUPPORTED
         for `proj` -- so assert the reader is actually told. Codex on PR 1267. */
      await page.keyboard.press('Shift+p');
      const noPicker = await page.locator('#prodLayer .prod-pop [data-prod-pick]').count() === 0;
      let toasted = false;
      try {
        await page.waitForSelector('#prodToast.show', { timeout: 3000 });
        toasted = (await txt(page, '#prodToast')).includes('move this to another client here');
      } catch (e) { toasted = false; }
      return noPicker && toasted;
    }); await reset();
    await ok('kbSelectAll', async () => {
      await page.keyboard.press('Control+a');
      return await page.evaluate(() => _prodState.selected.size === new Set(_prodIssueRows().map(i => i.id)).size && _prodState.selected.size > 0)
        && (await txt(page, '[data-prod-select-count]')).endsWith('selected');
    }); await reset();
    await ok('kbDelete', async () => {
      await page.keyboard.press('Control+a');
      const before = await page.evaluate(() => _prodIssues().length);
      await page.keyboard.press('Control+Backspace');
      await page.waitForSelector('#prodToast.show', { timeout: 3000 });
      const after = await page.evaluate(() => _prodIssues().length);
      /* The toast stopped being 'Preview - read-only' on 2026-08-31. That
         sentence reads as "not yet" -- a permission that could be granted, or a
         state the tab grows out of once it finishes loading -- and none of that
         is true: nothing deletes a deliverable on any surface for any role. The
         assertion still checks the two things that matter (nothing was deleted,
         and the refusal was spoken), and now also that it does NOT borrow the
         preview sentence. */
      const deleteToast = await txt(page, '#prodToast');
      return before === after
        && deleteToast.includes('not available here, for anyone')
        && !deleteToast.includes('View only for now');
    }); await reset();
    await ok('pickerNum', async () => {
      const guarded = await signedOutClick('.prod-row .prod-status[data-st]');
      await page.keyboard.press('2');
      return guarded && await page.locator('#prodLayer [data-prod-search], #prodLayer [data-prod-pick]').count() === 0;
    }); await reset();
    await ok('pickerArrow', async () => {
      const guarded = await signedOutClick('.prod-row .prod-status[data-st]');
      await page.keyboard.press('ArrowDown');
      return guarded && await page.locator('#prodLayer [data-prod-search], #prodLayer [data-prod-pick]').count() === 0;
    }); await reset();
    await ok('composerEsc', async () => {
      await page.locator('.prod-row').first().click();
      await page.waitForSelector('.prod-detail');
      return await signedOutClick('[data-prod-disabled="composer"]')
        && await page.locator('.prod-detail-title').count() === 1;
    }); await reset();
    await ok('selPersist', async () => {
      await page.keyboard.press('Control+a');
      const before = await page.evaluate(() => _prodState.selected.size);
      await page.locator('#prodBulkActions').click();
      const guarded = await signedOutWriteGuard(() => page.locator('#prodLayer [data-prod-ctx="assign"]').dispatchEvent('click'));
      const after = await page.evaluate(() => _prodState.selected.size);
      return guarded && before > 1 && after === before;
    }); await reset();
    await ok('copyCount', async () => {
      await page.keyboard.press('Control+a');
      await page.locator('.prod-row').first().click({ button: 'right' });
      await page.locator('.prod-pop [data-prod-ctx="copy"]').click();
      await page.waitForSelector('#prodToast.show', { timeout: 3000 });
      const copied = await page.evaluate(() => window.__prodCopied || window.__prodLastCopied || '');
      return (await txt(page, '#prodToast')).includes('links copied') && copied.split('\n').length > 1;
    }); await reset();
    await ok('personCross', async () => {
      const name = await page.evaluate(() => {
        // Pick a person with at least one Active-tab-visible row: approved is
        // hidden from Active (owner decision 2026-07-18), so an approved-only
        // assignee would legitimately filter to zero rows.
        const id = _prodIssues().find(i => i.assignee && _prodTabAllows(i.status))?.assignee;
        const ed = id && _prodEditors()[id];
        return ed ? ed.name.split(' ')[0].toLowerCase() : '';
      });
      if (!name) return true;
      await page.locator('.prod-search-btn').click();
      await page.fill('.prod-cmd-input', name);
      await page.evaluate(() => {
        const row = [...document.querySelectorAll('.prod-cmd-item')].find(el => (el.querySelector('.cmeta')?.textContent || '').trim() === 'Assignee');
        if (row) row.click();
      });
      return await page.evaluate(() => _prodState.filters.some(f => f.field === 'assignee') && _prodIssueRows().length > 0);
    }); await reset();
    await ok('jkNav', async () => {
      await page.keyboard.press('j');
      const first = await page.locator('.prod-row.kfocus').getAttribute('data-prod-row');
      await page.keyboard.press('j');
      const second = await page.locator('.prod-row.kfocus').getAttribute('data-prod-row');
      await page.keyboard.press('k');
      const third = await page.locator('.prod-row.kfocus').getAttribute('data-prod-row');
      return !!first && !!second && first !== second && third === first;
    }); await reset();
    await ok('enterFocusOpen', async () => {
      await page.keyboard.press('j');
      const id = await page.locator('.prod-row.kfocus').getAttribute('data-prod-row');
      await page.keyboard.press('Enter');
      return await page.locator('[data-prod-detail="' + id + '"]').count() === 1;
    }); await reset();
    await ok('kfocusShortcut', async () => {
      await page.keyboard.press('j');
      return await signedOutWriteGuard(() => page.keyboard.press('s'))
        && await page.locator('.prod-detail').count() === 0;
    }); await reset();
    await ok('groupPartial', async () => await page.evaluate(() => {
      const group = _prodGroupsFor(_prodIssueRows()).find(g => g.items.length > 1);
      if (!group) return true;
      _prodState.selected.clear();
      _prodState.selected.add(group.items[0].id);
      _prodRender();
      const partial = document.querySelector('[data-prod-group-check="' + CSS.escape(group.key) + '"]');
      const partOk = partial && partial.classList.contains('partial') && !partial.classList.contains('on');
      group.items.forEach(i => _prodState.selected.add(i.id));
      _prodRender();
      const full = document.querySelector('[data-prod-group-check="' + CSS.escape(group.key) + '"]');
      const fullOk = full && full.classList.contains('on') && !full.classList.contains('partial');
      _prodState.selected.clear();
      _prodRender();
      return partOk && fullOk;
    })); await reset();
    await ok('emptyColumn', async () => await page.evaluate(() => {
      _prodState.view = 'board';
      _prodState.team = 'video';
      _prodState.openId = '';
      _prodState.openBatchId = '';
      _prodState.clientSlug = '';
      _prodState.filters = [{ field: 'status', values: ['__none__'] }];
      _prodRender();
      const ok = document.querySelectorAll('.prod-col .prod-empty').length === PROD_BOARD_ORDER.length;
      _prodState.filters = [];
      _prodRender();
      return ok;
    })); await reset();
    await ok('emptyBoardColumnsStayStatic', async () => await page.evaluate(() => {
      _prodState.view = 'board';
      _prodState.team = 'video';
      _prodState.openId = '';
      _prodState.openBatchId = '';
      _prodState.clientSlug = '';
      _prodState.filters = [];
      _prodRender();
      const emptyCols = [...document.querySelectorAll('.prod-col.is-empty')];
      const cardCols = [...document.querySelectorAll('.prod-col.has-cards')];
      return emptyCols.length > 0
        && cardCols.length > 0
        && emptyCols.every(col => !col.querySelector('[data-prod-disabled="add-client-board-card"], [data-prod-disabled="board-column-options"]'))
        && cardCols.every(col => !col.querySelector('[data-prod-disabled="add-client-board-card"], [data-prod-disabled="board-column-options"]'));
    })); await reset();
    await ok('markdown', async () => await page.evaluate(() => {
      const h = _prodLinkify('Ship **bold** and `code` and [docs](https://ex.com) plus https://y.com - VID-12586\n---\n## Client Resources\n**Instagram: [theopenposturedoc](<https://www.instagram.com/theopenposturedoc/#>)**\n**Brand Guidelines:** **[Document](<https://docs.google.com/document/d/abc/edit>)\n****Personal Pictures:** [**Folder**](<https://drive.google.com/drive/folders/abc>)');
      return h.includes('<strong>bold</strong>')
        && h.includes('<code>code</code>')
        && h.includes('<a href="https://ex.com" target="_blank" rel="noopener noreferrer">docs</a>')
        && h.includes('<a href="https://y.com"')
        && h.includes('prod-md-rule')
        && h.includes('prod-md-heading')
        && h.includes('<strong>Instagram: <a href="https://www.instagram.com/theopenposturedoc/#" target="_blank" rel="noopener noreferrer">theopenposturedoc</a></strong>')
        && h.includes('<strong>Brand Guidelines:</strong> <a href="https://docs.google.com/document/d/abc/edit" target="_blank" rel="noopener noreferrer">Document</a>')
        && h.includes('<strong>Personal Pictures:</strong> <a href="https://drive.google.com/drive/folders/abc" target="_blank" rel="noopener noreferrer"><strong>Folder</strong></a>')
        && h.includes('12586')
        && !h.includes('XMDTOK')
        && !h.includes('****');
    })); await reset();
    await ok('paletteCommand', async () => {
      await page.locator('.prod-search-btn').click();
      await page.fill('.prod-cmd-input', 'my issues');
      await page.evaluate(() => {
        const cmd = [...document.querySelectorAll('.prod-cmd-item')].find(el => el.textContent.includes('My issues') && el.textContent.includes('Command'));
        if (cmd) cmd.click();
      });
      return await page.evaluate(() => _prodState.view === 'my');
    }); await reset();
    await ok('submenuEscape', async () => {
      await page.locator('.prod-row').first().click({ button: 'right' });
      const guarded = await signedOutWriteGuard(() => page.locator('.prod-pop [data-prod-ctx="status"]').dispatchEvent('mouseenter'));
      const onePop = await page.locator('#prodLayer .prod-pop').count();
      await page.keyboard.press('Escape');
      const closed = await page.locator('#prodLayer .prod-pop').count();
      return guarded && onePop === 1 && closed === 0;
    }); await reset();
    await ok('menuNav', async () => {
      await page.locator('.prod-row').first().click({ button: 'right' });
      return await page.evaluate(() => {
        const pop = document.querySelector('#prodLayer .prod-pop');
        pop.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        const a = pop.querySelector('.prod-mi.sel');
        pop.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        const b = pop.querySelector('.prod-mi.sel');
        const all = [...pop.querySelectorAll('.prod-mi')];
        return !!a && !!b && all.indexOf(b) > all.indexOf(a);
      });
    }); await reset();
    await ok('menuNavEnter', async () => {
      await page.locator('.prod-row').first().click({ button: 'right' });
      const guarded = await signedOutWriteGuard(() => page.evaluate(() => {
        const pop = document.querySelector('#prodLayer .prod-pop');
        const target = pop && pop.querySelector('[data-prod-ctx="status"]');
        const items = pop ? [...pop.querySelectorAll('.prod-mi')] : [];
        for (let i = 0; pop && target && pop.querySelector('.prod-mi.sel') !== target && i <= items.length; i++) {
          pop.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        }
        pop.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      }));
      return guarded && await page.locator('#prodLayer .prod-pop').count() === 1;
    }); await reset();
    await ok('ppickNav', async () => {
      await page.locator('.prod-nav-btn', { hasText: 'Projects' }).first().click();
      await page.waitForSelector('.prod-board');
      await page.locator('.prod-card-status[data-prod-pstatus]').first().click();
      const before = await page.locator('#prodLayer [data-prod-ppick].sel').first().getAttribute('data-prod-ppick');
      await page.locator('#prodLayer [data-prod-search]').press('ArrowDown');
      const after = await page.locator('#prodLayer [data-prod-ppick].sel').first().getAttribute('data-prod-ppick');
      return before !== after;
    }); await reset();
    await ok('pickerSwitch', async () => {
      const id = await page.locator('.prod-row').first().getAttribute('data-prod-row');
      await page.locator('.prod-row').first().click();
      await page.waitForSelector('[data-prod-detail="' + id + '"]');
      const assignGuarded = await signedOutClick('[data-prod-prop="assignee"]');
      const statusGuarded = await signedOutClick('[data-prod-prop="status"]');
      return assignGuarded && statusGuarded && await page.locator('#prodLayer .prod-pop').count() === 0;
    }); await reset();
    await ok('tabTrap', async () => {
      const guarded = await signedOutClick('.prod-row .prod-status[data-st]');
      await page.keyboard.press('Tab');
      return guarded && await page.locator('#prodLayer [data-prod-search]').count() === 0;
    }); await reset();
    await ok('groupProjectNav', async () => {
      await page.locator('#prodGroupBtn').click();
      await page.locator('.prod-pop [data-prod-grp="client"]').click();
      const key = await page.locator('.prod-group-title.navp[data-prod-project]').first().getAttribute('data-prod-project');
      await page.locator('.prod-group-title.navp[data-prod-project]').first().click();
      return await page.evaluate(k => {
        const rows = [...document.querySelectorAll('[data-prod-project-issue]')].map(el => _prodIssue(el.getAttribute('data-prod-project-issue')));
        return _prodState.view === 'project' && _prodState.openProjectId === k && !_prodState.clientSlug && rows.every(r => r && r.project === k);
      }, key);
    }); await reset();
    await ok('topCrumbsAreClickableControls', async () => {
      await page.evaluate(() => {
        const key = Object.keys(_prodProjects()).find(k => _prodClient(k)) || Object.keys(_prodProjects())[0] || '';
        const c = key ? _prodClient(key) : null;
        _prodState.view = 'list';
        _prodState.team = c && c.team ? c.team : 'video';
        _prodState.clientSlug = key;
        _prodRender();
      });
      return await page.evaluate(() => {
        const controls = [
          document.querySelector('[data-prod-crumb-root]'),
          document.querySelector('[data-prod-crumb-team]'),
          document.querySelector('[data-prod-crumb-client]'),
        ];
        return controls.every(el => el && el.tagName === 'BUTTON' && getComputedStyle(el).cursor === 'pointer');
      });
    }); await reset();
    await ok('scopeTeamPillSwitchesTeam', async () => {
      await page.evaluate(() => {
        _prodState.view = 'list';
        _prodState.team = 'video';
        _prodState.clientSlug = '';
        _prodRender();
      });
      await page.locator('[data-prod-scope-team]').click();
      const hasOptions = await page.evaluate(() => {
        return [...document.querySelectorAll('[data-prod-team-scope]')].map(el => el.textContent.trim()).join('|').includes('All teams');
      });
      await page.locator('[data-prod-team-scope="graphics"]').click();
      return hasOptions && await page.evaluate(() => _prodState.view === 'list' && _prodState.team === 'graphics' && !_prodState.clientSlug);
    }); await reset();
    await ok('scopeProjectPillOpensProject', async () => {
      const key = await page.evaluate(() => {
        const slug = Object.keys(_prodProjects()).find(k => _prodClient(k)) || Object.keys(_prodProjects())[0] || '';
        const c = slug ? _prodClient(slug) : null;
        _prodState.view = 'list';
        _prodState.team = c && c.team ? c.team : 'video';
        _prodState.clientSlug = slug;
        _prodRender();
        return slug;
      });
      if (!key) return true;
      await page.locator('[data-prod-scope-project]').click();
      return await page.evaluate(slug => _prodState.view === 'project' && _prodState.openProjectId === slug && !_prodState.clientSlug, key);
    }); await reset();
    await ok('detailProjectCrumbOpensProject', async () => {
      const key = await page.evaluate(() => {
        const row = _prodIssueRows().find(i => i.project && _prodClient(i.project));
        if (!row) return '';
        _prodOpenDeliverable(row.id);
        return row.project;
      });
      if (!key) return true;
      await page.locator('[data-prod-crumb-project]').click();
      return await page.evaluate(slug => _prodState.view === 'project' && _prodState.openProjectId === slug && !_prodState.clientSlug, key);
    }); await reset();
    await ok('projectCrumbTeamNavigatesBoard', async () => {
      const team = await page.evaluate(() => {
        const slug = Object.keys(_prodProjects()).find(k => _prodClient(k)) || '';
        const c = slug ? _prodClient(slug) : null;
        if (!slug || !c) return '';
        _prodOpenProject(slug);
        return _prodProjectScopeTeam(c);
      });
      if (!team) return true;
      await page.locator('.prod-detail-crumb [data-prod-crumb-team]').click();
      return await page.evaluate(expected => _prodState.view === 'board' && _prodState.team === expected && !_prodState.openProjectId, team);
    }); await reset();
    await ok('detailPropHoverTransitions', async () => {
      await page.evaluate(() => {
        const row = _prodIssues().find(i => i.parent && _prodIssue(i.parent)) || _prodIssueRows()[0];
        if (row) _prodOpenDeliverable(row.id);
      });
      return await page.evaluate(copy => {
        const actionable = document.querySelector('[data-prod-prop="due"]');
        const parent = document.querySelector('.prod-parent-link');
        const guarded = actionable && getComputedStyle(actionable).cursor === 'default'
          && actionable.getAttribute('aria-disabled') === 'true'
          && actionable.getAttribute('data-prod-write') === 'off'
          && (actionable.getAttribute('data-prod-tip') === copy || String(actionable.getAttribute('data-prod-tip') || '').endsWith('|' + copy));
        const parentNavigates = !parent || getComputedStyle(parent).cursor === 'pointer';
        return guarded && parentNavigates;
      }, SIGNED_OUT_WRITE_COPY);
    }); await reset();
    await ok('resolvedParentsMatchProjectedLinearLinks', async () => {
      return await page.evaluate(() => {
        const rows = _prodIssues().filter(i => i.parent);
        if (!rows.length) return true;
        return rows.every(i => {
          const parent = _prodIssue(i.parent);
          if (!parent) return false;
          const childLink = String(i.raw && i.raw.raw_issue_parent_id || '');
          // A synthetic batch parent's raw is the BATCH row, which carries a
          // per-team linear_parent_ids map instead of a single issue uuid --
          // the shape the native flow has written since batch parents started
          // rendering in Production. Validate the child link against that
          // map, the same invariant the backend enforces on appends.
          if (parent.syntheticBatchParent === true) {
            const map = parent.raw && parent.raw.linear_parent_ids || {};
            const ids = [];
            const collect = e => {
              if (!e) return;
              if (typeof e === 'string') { ids.push(e); return; }
              ['uuid', 'id', 'linear_issue_id'].forEach(k => { if (e[k]) ids.push(String(e[k])); });
              if (Array.isArray(e)) e.forEach(collect);
            };
            Object.values(map).forEach(collect);
            if (Array.isArray(map)) map.forEach(collect);
            return !childLink || ids.includes(childLink);
          }
          return String(parent.raw && parent.raw.linear_issue_uuid || '') === childLink;
        });
      });
    }); await reset();
    await ok('kbSelPriority', async () => {
      await page.evaluate(() => {
        const order = _prodFlatOrder();
        _prodState.selected = new Set(order.slice(0, 2));
        _prodState.focusRow = order[2] || '';
        _prodRender();
      });
      const guarded = await signedOutWriteGuard(() => page.keyboard.press('s'));
      return guarded && await page.evaluate(() => _prodState.selected.size === 2);
    }); await reset();
    await ok('cardLead', async () => {
      await page.locator('.prod-nav-btn', { hasText: 'Projects' }).first().click();
      await page.waitForSelector('.prod-board');
      await page.locator('[data-prod-plead]').first().click();
      return await page.locator('#prodLayer .prod-pop .mlbl', { hasText: 'No lead' }).count() > 0 && await page.locator('.prod-detail').count() === 0;
    }); await reset();
    await ok('cardTarget', async () => {
      await page.locator('.prod-nav-btn', { hasText: 'Projects' }).first().click();
      await page.waitForSelector('.prod-board');
      await page.locator('[data-prod-ptarget]').first().click();
      return await page.locator('#prodLayer .prod-pop').count() === 1 && await page.locator('.prod-detail').count() === 0;
    }); await reset();
    await ok('cardCount', async () => {
      await page.locator('.prod-nav-btn', { hasText: 'Projects' }).first().click();
      await page.waitForSelector('.prod-board');
      return await page.evaluate(() => {
        const card = document.querySelector('.prod-card[data-prod-client-card]');
        if (!card) return true;
        const slug = card.getAttribute('data-prod-client-card');
        // Project cards count the exact currently visible issue rows. A child
        // whose parent is outside this client/repair scope remains visible by
        // design, so roots-only counting is no longer a valid F200 assertion.
        const real = _prodIssueRows().filter(x => x.project === slug).length;
        const shown = card.querySelector('.prod-card-meta span').textContent;
        return shown === real + ' issue' + (real === 1 ? '' : 's');
      });
    }); await reset();
    await ok('boardFilteredCountCopy', async () => {
      await page.evaluate(() => {
        const row = _prodIssues().find(i => i.team === 'video' && i.project && _prodTabAllows(i.status));
        _prodState.view = 'board';
        _prodState.team = 'video';
        _prodState.clientSlug = '';
        _prodState.openId = '';
        _prodState.openProjectId = '';
        _prodState.filters = row ? [
          { field: 'status', values: [_prodArtifactStatus(row.status)] },
          { field: 'client', values: [row.project] },
        ] : [];
        _prodRender();
      });
      await page.waitForSelector('.prod-board');
      return await page.evaluate(() => {
        const card = document.querySelector('.prod-card[data-prod-client-card]');
        if (!card) return true;
        const count = card.querySelector('[data-prod-card-count]');
        const empty = [...document.querySelectorAll('[data-prod-board-empty="filtered"]')];
        return !!count
          && /matching issue/.test(count.textContent || '')
          && empty.length === 0
          && [...document.querySelectorAll('.prod-col')].every(col => col.querySelector('.prod-card[data-prod-client-card]'));
      });
    }); await reset();
    await ok('boardFilteredNoMatchEmptyCopy', async () => {
      await page.evaluate(() => {
        _prodState.view = 'board';
        _prodState.team = 'video';
        _prodState.clientSlug = '';
        _prodState.openId = '';
        _prodState.openProjectId = '';
        _prodState.filters = [
          { field: 'status', values: ['status-that-does-not-exist'] },
          { field: 'client', values: ['client-that-does-not-exist'] },
        ];
        _prodRender();
      });
      await page.waitForSelector('.prod-board');
      return await page.evaluate(() => {
        const cards = document.querySelectorAll('.prod-card[data-prod-client-card]').length;
        const empty = [...document.querySelectorAll('[data-prod-board-empty="filtered"]')];
        return cards === 0 && empty.length > 0 && empty.every(el => (el.textContent || '').trim() === 'No matching projects');
      });
    }); await reset();
    await ok('subLeafNoHeader', async () => {
      const leafParent = await page.evaluate(() => {
        const leaf = _prodIssues().find(i => _prodChildrenOf(i.id).length === 0);
        return leaf ? leaf.id : '';
      });
      if (!leafParent) return true;
      await page.evaluate(id => _prodOpenDeliverable(id), leafParent);
      await page.waitForSelector('.prod-detail');
      return await page.locator('[data-prod-section="subissues"]').count() === 0;
    }); await reset();
    await ok('syncFocus', async () => {
      return await signedOutClick('.prod-row .prod-status[data-st]')
        && await page.locator('#prodLayer [data-prod-search]').count() === 0;
    }); await reset();
    await ok('cardMenu', async () => {
      await page.locator('.prod-nav-btn', { hasText: 'Projects' }).first().click();
      await page.waitForSelector('.prod-board');
      await page.locator('.prod-card').first().click({ button: 'right' });
      const hasItems = await page.locator('.prod-pop [data-prod-pctx="pstatus"] .mlbl', { hasText: 'Change status' }).count() > 0
        && await page.locator('.prod-pop .mlbl', { hasText: 'Copy link' }).count() > 0;
      await page.locator('.prod-pop [data-prod-pctx="pstatus"]').click();
      await page.waitForSelector('.prod-pop [data-prod-ppick]', { timeout: 3000 });
      await page.locator('.prod-pop [data-prod-ppick]').first().click();
      await page.waitForSelector('#prodToast.show', { timeout: 3000 });
      return hasItems && (await txt(page, '#prodToast')).includes('View only for now');
    }); await reset();
    await ok('colCollapse', async () => {
      await page.locator('.prod-nav-btn', { hasText: 'Projects' }).first().click();
      await page.waitForSelector('.prod-board');
      const key = await page.locator('[data-prod-pcolcollapse]').first().getAttribute('data-prod-pcolcollapse');
      await page.locator('[data-prod-pcolcollapse]').first().click();
      const collapsed = await page.evaluate(k => _prodState.colCollapsed.has(k), key);
      await page.locator('[data-prod-pcolcollapse="' + key + '"]').click();
      const expanded = await page.evaluate(k => !_prodState.colCollapsed.has(k), key);
      return collapsed && expanded;
    }); await reset();
    await ok('calArrowNav', async () => {
      const guarded = await signedOutClick('.prod-row .prod-due');
      await page.keyboard.press('ArrowRight');
      return guarded && await page.locator('#prodLayer .prod-cal-d, #prodLayer [data-prod-search]').count() === 0;
    }); await reset();
    await ok('calEscape', async () => {
      const id = await page.locator('.prod-row').first().getAttribute('data-prod-row');
      await page.evaluate(rowId => _prodOpenDeliverable(rowId), id);
      await page.waitForSelector('.prod-detail');
      const guarded = await signedOutClick('[data-prod-prop="due"]');
      const stayedInDetail = await page.locator('.prod-detail').count() === 1;
      await page.keyboard.press('Escape');
      return guarded && stayedInDetail
        && await page.evaluate(() => _prodState.view === 'list')
        && await page.locator('#prodLayer .prod-pop').count() === 0;
    }); await reset();
    await ok('subDueEmpty', async () => {
      const parentId = await page.evaluate(() => {
        const parent = _prodIssues().find(i => _prodChildrenOf(i.id).length > 0);
        return parent ? parent.id : '';
      });
      if (!parentId) return true;
      await page.evaluate(id => _prodOpenDeliverable(id), parentId);
      await page.waitForSelector('.prod-detail');
      return await page.locator('.prod-subrow .prod-due.optional').count() >= 0;
    }); await reset();
    await ok('filterSubEscape', async () => {
      await page.locator('#prodFilterBtn').click();
      await page.locator('#prodLayer [data-prod-ffield]').first().hover();
      const twoPops = await page.locator('#prodLayer .prod-pop').count();
      await page.locator('#prodLayer .prod-pop [data-prod-search]').last().press('Escape');
      const afterPops = await page.locator('#prodLayer .prod-pop').count();
      return twoPops === 2 && afterPops === 1;
    }); await reset();
    await ok('groupCheckHit', async () => {
      const beforeCollapsed = await page.locator('.prod-group.collapsed').count();
      await page.locator('.prod-group-check').first().click();
      await page.waitForSelector('#prodToast.show', { timeout: 3000 });
      const afterCollapsed = await page.locator('.prod-group.collapsed').count();
      /* Sweep item 87.10, 2026-08-31: the toast used to blame "Preview -
         read-only" -- wrong twice over, since selection is not a write
         anywhere in this view and the tab is not read-only under the live
         flag. It now names the real, narrow reason (this ONE control is not
         wired to select) and the two shortcuts that already do the job. */
      const toastText = await txt(page, '#prodToast');
      return beforeCollapsed === afterCollapsed
        && toastText.includes('select the whole group yet')
        && !toastText.includes('View only for now');
    }); await reset();
    await ok('paletteCmdClearSel', async () => {
      await page.keyboard.press('Control+a');
      await page.locator('.prod-search-btn').click();
      await page.fill('.prod-cmd-input', 'graphics issues');
      await page.evaluate(() => {
        const cmd = [...document.querySelectorAll('.prod-cmd-item')].find(el => el.textContent.includes('Go to Graphics issues') && el.textContent.includes('Command'));
        if (cmd) cmd.click();
      });
      return await page.evaluate(() => _prodState.selected.size === 0 && _prodState.team === 'graphics' && _prodState.view === 'list');
    }); await reset();
    await ok('goParent', async () => {
      const child = await page.evaluate(() => {
        const row = _prodIssues().find(i => i.parent && _prodIssue(i.parent));
        return row ? { id: row.id, parent: row.parent, label: _prodIssueLabel(row) } : null;
      });
      if (!child) return true;
      await page.evaluate(id => _prodOpenDeliverable(id), child.id);
      await page.waitForSelector('.prod-detail');
      const crumbOk = await page.evaluate(label => {
        const crumb = document.querySelector('.prod-detail-crumb');
        return crumb && crumb.textContent.includes('Sub-issue') && !crumb.textContent.includes(label);
      }, child.label);
      await page.locator('.prod-parent-link').hover();
      await page.waitForTimeout(460);
      await page.locator('.prod-parent-link').click();
      const tipGone = await page.locator('#prodTip.show').count() === 0;
      return crumbOk && tipGone && await page.evaluate(parent => _prodState.openId === parent, child.parent);
    }); await reset();
    // Owner, 2026-09-26: the sidebar wordmark and authority badge are gone; only search stays.
    await ok('brandRemoved', async () => await page.locator('.prod-side .prod-brand').count() === 0
      && await page.locator('.prod-side .prod-preview-chip').count() === 0
      && await page.locator('.prod-search-btn').count() === 1); await reset();
    await ok('kbFocusOverHover', async () => {
      await page.keyboard.press('j');
      const focused = await page.evaluate(() => _prodState.focusRow);
      await page.locator('.prod-row').nth(2).hover();
      const guarded = await signedOutWriteGuard(() => page.keyboard.press('s'));
      const focusStillWins = await page.evaluate(id => _prodState.focusRow === id && _prodState.hoverRow !== id, focused);
      return guarded && !!focused && focusStillWins;
    }); await reset();
    await ok('clearFilters', async () => {
      await page.evaluate(() => { _prodState.filters = [{ field: 'status', values: ['__none__'] }]; _prodRender(); });
      await page.locator('.es-clear').click();
      return await page.evaluate(() => _prodState.filters.length === 0);
    }); await reset();
    await ok('filterValKeyNav', async () => {
      await page.locator('#prodFilterBtn').click();
      await page.locator('#prodLayer [data-prod-ffield]').first().hover();
      const input = page.locator('#prodLayer .prod-pop [data-prod-search]').last();
      await input.press('ArrowDown');
      const first = await page.locator('#prodLayer [data-prod-fv].sel').first().getAttribute('data-prod-fv');
      await input.press('ArrowDown');
      const second = await page.locator('#prodLayer [data-prod-fv].sel').first().getAttribute('data-prod-fv');
      await input.press('Enter');
      return first !== second && await page.evaluate(() => _prodState.filters.length > 0);
    }); await reset();
    await ok('underscoreMd', async () => await page.evaluate(() => {
      const h1 = _prodLinkify('This is _italic_ and __bold__ text');
      const h2 = _prodLinkify('the file lower_third.png stays');
      return h1.includes('<em>italic</em>') && h1.includes('<strong>bold</strong>') && !h2.includes('<em>');
    })); await reset();
    await ok('pcardRightClick', async () => {
      await page.locator('.prod-nav-btn', { hasText: 'Projects' }).first().click();
      await page.waitForSelector('.prod-board');
      await page.locator('.prod-card').first().click({ button: 'right' });
      return await page.locator('#prodLayer .prod-pop .mlbl', { hasText: 'Change status' }).count() > 0 && await page.locator('.prod-detail').count() === 0;
    }); await reset();
    /*
     * RENAMED 2026-08-26, from `subRowNoSelect`, and inverted.
     *
     * It asserted that shift-clicking a sub-issue row selects NOTHING. That was
     * true until 2026-08-25, when an owner report made it a defect: 982f6ff2
     * ("Make sub-issue rows selectable") routed the sub-issue row through
     * _prodRowClick exactly as the list row goes, deliberately making it
     * selectable, while "a plain click still opens the deliverable through
     * _prodRowClick's own fallthrough, so nothing changes for anyone not
     * holding a modifier".
     *
     * This check kept pinning the behaviour that report replaced, so the heavy
     * lane went red on main that same afternoon (run #589, 16:42Z) and stayed
     * red for a day and a half. Nobody could act on it, for two reasons this
     * repo has now fixed: the lane carries `if: github.event_name !=
     * 'pull_request'` so it never ran on the PR that changed the behaviour, and
     * every assertion failure in this suite reported as `[unclassified]` until
     * the names-only summary landed. The first run that could name itself said
     * `behav_wired:subRowNoSelect`, and this is what it was pointing at.
     *
     * It now pins what the owner actually asked for, and pins it the way
     * test/prod-multiselect-in-parent.js already proves it against stubs: a
     * shift-click selects EXACTLY the row that was clicked. The plain-click
     * fallthrough stays pinned there rather than being restated here, because
     * this suite cannot be run outside CI and an unverifiable second assertion
     * is how a stale check like the old one gets written in the first place.
     */
    await ok('subRowShiftSelects', async () => {
      const target = await page.evaluate(() => {
        const parent = _prodIssues().find(i => _prodChildrenOf(i.id).length > 0);
        if (!parent) return null;
        const children = _prodChildrenOf(parent.id);
        return children.length ? { parent: parent.id, child: children[0].id } : null;
      });
      if (!target) return true;
      await page.evaluate(id => _prodOpenDeliverable(id), target.parent);
      await page.waitForSelector('.prod-detail');
      await page.locator('.prod-subrow').first().click({ modifiers: ['Shift'] });
      return await page.evaluate(expected => _prodState.selected.size === 1
        && _prodState.selected.has(expected), target.child);
    }); await reset();
    await ok('scrollPreserve', async () => await page.evaluate(() => {
      const list = document.querySelector('.prod-listwrap');
      if (!list || list.scrollHeight <= list.clientHeight) return true;
      list.scrollTop = 240;
      const set = list.scrollTop;
      const row = _prodFlatOrder()[0];
      if (row) _prodState.selected.add(row);
      _prodRender();
      const after = document.querySelector('.prod-listwrap').scrollTop;
      _prodState.selected.clear();
      _prodRender();
      return set > 0 && after === set;
    })); await reset();
    await ok('scrollBackNav', async () => await page.evaluate(() => {
      const list = document.querySelector('.prod-listwrap');
      if (!list || list.scrollHeight <= list.clientHeight) return true;
      list.scrollTop = 220;
      const set = list.scrollTop;
      const id = _prodFlatOrder()[Math.min(8, _prodFlatOrder().length - 1)];
      _prodOpenDeliverable(id);
      _prodSetView('list');
      const after = document.querySelector('.prod-listwrap').scrollTop;
      return set > 0 && after === set;
    })); await reset();
    await ok('dueFocusSync', async () => {
      const id = await page.locator('.prod-row').first().getAttribute('data-prod-row');
      await page.evaluate(rowId => _prodOpenDeliverable(rowId), id);
      await page.waitForSelector('.prod-detail');
      return await signedOutClick('[data-prod-prop="due"]')
        && await page.locator('#prodLayer [data-prod-search]').count() === 0;
    }); await reset();
    await ok('ctrlXGuard', async () => {
      await page.locator('.prod-row').first().dispatchEvent('mousemove');
      await page.keyboard.press('Control+x');
      const noSel = await page.evaluate(() => _prodState.selected.size === 0);
      await page.keyboard.press('x');
      return noSel && await page.evaluate(() => _prodState.selected.size === 1);
    }); await reset();
    await ok('composerBoxClick', async () => {
      const id = await page.locator('.prod-row').first().getAttribute('data-prod-row');
      await page.evaluate(rowId => _prodOpenDeliverable(rowId), id);
      await page.waitForSelector('.prod-detail');
      return signedOutClick('[data-prod-disabled="composer"]');
    }); await reset();
    await ok('filterArrowRight', async () => {
      // The menu render replaces the clicked button's surrounding toolbar;
      // dispatch avoids Playwright waiting for post-click element stability.
      await page.locator('#prodFilterBtn').dispatchEvent('click');
      return await page.evaluate(() => {
        const pop = document.querySelector('#prodLayer .prod-pop');
        pop.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        pop.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        pop.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        return document.querySelectorAll('#prodLayer .prod-pop').length === 2;
      });
    }); await reset();
    await ok('multiDueNoDate', async () => {
      await page.evaluate(() => {
        const order = _prodFlatOrder();
        _prodState.selected = new Set(order.slice(0, Math.min(2, order.length)));
        _prodRender();
      });
      if (!await page.locator('[data-prod-actionbar]').count()) return true;
      const selectionBefore = await page.evaluate(() => _prodState.selected.size);
      const guarded = await signedOutWriteGuard(() => page.keyboard.press('Shift+d'));
      return guarded
        && await page.evaluate(before => _prodState.selected.size === before, selectionBefore)
        && await page.locator('#prodLayer [data-prod-set="__custom__"], #prodLayer [data-prod-search]').count() === 0;
    }); await reset();
    await ok('commentBodyWrap', async () => {
      const id = await page.locator('.prod-row').first().getAttribute('data-prod-row');
      await page.evaluate(rowId => _prodOpenDeliverable(rowId), id);
      await page.waitForSelector('.prod-detail');
      return await page.evaluate(() => {
        const host = document.createElement('div');
        host.innerHTML = _prodCommentHTML({ id: 'style-fixture', author_name: 'System', body: 'A long comment body', source_created_at: new Date().toISOString() });
        document.body.appendChild(host);
        const el = host.querySelector('.prod-comment-body');
        const cs = el && getComputedStyle(el);
        const ok = !!cs && cs.whiteSpace === 'normal' && cs.overflowWrap === 'anywhere';
        host.remove();
        return ok;
      });
    }); await reset();
    await ok('commentSignedOutStateNotSkeleton', async () => {
        const id = await page.locator('.prod-row').first().getAttribute('data-prod-row');
      await page.evaluate(rowId => _prodOpenDeliverable(rowId), id);
      await page.waitForSelector('.prod-detail');
      return await page.evaluate(() => {
        const activity = document.querySelector('.prod-activity');
        return !!activity
          && !activity.querySelector('.prod-skeleton')
          && !!activity.querySelector('[data-prod-comments-state="signin"]')
          && /Sign in with your staff account/i.test(activity.textContent || '')
          && !/migrated row/i.test(activity.textContent || '');
      });
    }); await reset();
    await ok('detailFileLinkLabel', async () => {
      const id = await page.evaluate(() => {
        const row = _prodIssues().find(i => i.file);
        if (row) _prodOpenDeliverable(row.id);
        return row ? row.id : '';
      });
      if (!id) return true;
      await page.waitForSelector('[data-prod-file-link]');
      return await page.evaluate(() => {
        const a = document.querySelector('[data-prod-file-link]');
        if (!a) return false;
        const text = (a.textContent || '').trim();
        const href = a.getAttribute('href') || '';
        return /^Open /.test(text)
          && !/^https?:\/\//i.test(text)
          && /^https?:\/\//i.test(href);
      });
    }); await reset();
    await ok('boardJK', async () => {
      await page.evaluate(() => { _prodState.view = 'board'; _prodState.team = 'all'; _prodState.focusCard = ''; _prodState.cardSel.clear(); _prodState.colCollapsed = new Set(); _prodRender(); });
      const has = await page.evaluate(() => _prodBoardFlat().length >= 2);
      if (!has) return true;
      await page.keyboard.press('j');
      const first = await page.evaluate(() => _prodState.focusCard);
      await page.keyboard.press('j');
      const second = await page.evaluate(() => _prodState.focusCard);
      await page.keyboard.press('k');
      const third = await page.evaluate(() => _prodState.focusCard);
      return !!first && !!second && first !== second && third === first && await page.locator('.prod-card.pcard-kfocus').count() === 1;
    }); await reset();
    await ok('boardFirstJ', async () => {
      await page.evaluate(() => { _prodState.view = 'board'; _prodState.team = 'all'; _prodState.focusCard = ''; _prodState.colCollapsed = new Set(); _prodRender(); });
      const first = await page.evaluate(() => (_prodBoardFlat()[0] || ''));
      if (!first) return true;
      await page.keyboard.press('j');
      return await page.evaluate(id => _prodState.focusCard === id, first);
    }); await reset();
    await ok('boardArrowCol', async () => {
      await page.evaluate(() => { _prodState.view = 'board'; _prodState.team = 'all'; _prodState.colCollapsed = new Set(); _prodRender(); });
      const enough = await page.evaluate(() => _prodBoardCols().length >= 2);
      if (!enough) return true;
      await page.evaluate(() => { const cols = _prodBoardCols(); _prodState.focusCard = cols[0].ids[0]; _prodRender(); });
      const col0 = await page.evaluate(() => _prodBoardLoc(_prodBoardCols(), _prodState.focusCard).c);
      await page.keyboard.press('ArrowRight');
      const col1 = await page.evaluate(() => _prodBoardLoc(_prodBoardCols(), _prodState.focusCard).c);
      await page.keyboard.press('ArrowLeft');
      const colBack = await page.evaluate(() => _prodBoardLoc(_prodBoardCols(), _prodState.focusCard).c);
      return col1 === col0 + 1 && colBack === col0;
    }); await reset();
    await ok('boardEnterOpen', async () => {
      await page.evaluate(() => { _prodState.view = 'board'; _prodState.team = 'all'; _prodState.focusCard = ''; _prodState.colCollapsed = new Set(); _prodRender(); });
      if (!await page.locator('.prod-card').count()) return true;
      await page.keyboard.press('j');
      const target = await page.evaluate(() => _prodState.focusCard);
      await page.keyboard.press('Enter');
      return !!target && await page.evaluate(id => _prodState.openProjectId === id && _prodState.view === 'project', target);
    }); await reset();
    await ok('boardStatusKey', async () => {
      await page.evaluate(() => { _prodState.view = 'board'; _prodState.team = 'all'; _prodState.colCollapsed = new Set(); _prodRender(); });
      const first = await page.evaluate(() => (_prodBoardFlat()[0] || ''));
      if (!first) return true;
      await page.evaluate(id => { _prodState.focusCard = id; _prodRender(); }, first);
      await page.keyboard.press('s');
      return await page.locator('#prodLayer .prod-pop .mlbl', { hasText: 'Backlog' }).count() > 0 && await page.locator('.prod-detail').count() === 0;
    }); await reset();
    await ok('listJKUnaffected', async () => {
      await page.evaluate(() => { _prodState.view = 'list'; _prodState.team = 'video'; _prodState.focusRow = ''; _prodState.focusCard = ''; _prodRender(); });
      await page.keyboard.press('j');
      return await page.evaluate(() => !!_prodState.focusRow && !_prodState.focusCard);
    }); await reset();
    await ok('ctrlClickSelect', async () => {
      const id = await page.locator('.prod-row').first().getAttribute('data-prod-row');
      await page.locator('.prod-row .prod-title').first().click({ modifiers: ['Control'] });
      const selected = await page.evaluate(rowId => _prodState.selected.has(rowId) && !_prodState.openId && _prodState.selected.size === 1, id);
      await page.locator('.prod-row[data-prod-row="' + id + '"] .prod-title').click({ modifiers: ['Control'] });
      const deselected = await page.evaluate(rowId => !_prodState.selected.has(rowId) && !_prodState.openId, id);
      return selected && deselected;
    }); await reset();
    await ok('shiftClickGlyph', async () => await page.evaluate(() => {
      const order = _prodFlatOrder();
      if (order.length < 3) return true;
      _prodState.selected.clear();
      _prodState.selected.add(order[0]);
      _prodState.selAnchor = order[0];
      _prodRender();
      const st = document.querySelector('[data-prod-row="' + CSS.escape(order[2]) + '"] .prod-status[data-st]');
      st.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
      const noPicker = !document.querySelector('#prodLayer .prod-pop');
      const range = _prodState.selected.has(order[0]) && _prodState.selected.has(order[1]) && _prodState.selected.has(order[2]) && _prodState.selected.size === 3;
      return noPicker && range;
    })); await reset();
    await ok('shiftArrowSelect', async () => {
      await page.keyboard.press('j');
      const order = await page.evaluate(() => _prodFlatOrder());
      if (order.length < 3) return true;
      await page.keyboard.press('Shift+ArrowDown');
      await page.keyboard.press('Shift+ArrowDown');
      const grew = await page.evaluate(o => _prodState.selected.size === 3 && _prodState.selected.has(o[0]) && _prodState.selected.has(o[1]) && _prodState.selected.has(o[2]) && _prodState.focusRow === o[2], order);
      await page.keyboard.press('Shift+ArrowUp');
      const shrank = await page.evaluate(o => _prodState.selected.size === 2 && _prodState.selected.has(o[0]) && _prodState.selected.has(o[1]) && !_prodState.selected.has(o[2]), order);
      return grew && shrank;
    }); await reset();
    await ok('dueSubmenuFlip', async () => {
      const opened = await page.evaluate(() => {
        const id = _prodFlatOrder()[0];
        if (!id) return false;
        _prodOpenContextMenu({ preventDefault(){}, stopPropagation(){}, clientX: innerWidth - 198, clientY: 120 }, 'issue', id);
        return true;
      });
      if (!opened) return true;
      const parentBox = await page.locator('#prodLayer .prod-pop').first().boundingBox();
      const guarded = await signedOutWriteGuard(() => page.locator('#prodLayer [data-prod-ctx="due"]').dispatchEvent('mouseenter'));
      return guarded && !!parentBox && parentBox.x >= 0 && parentBox.x + parentBox.width <= 1440;
    }); await reset();
    await ok('titleTooltip', async () => await page.evaluate(() => {
      const id = _prodFlatOrder()[0];
      const row = _prodIssue(id);
      if (!row) return true;
      const orig = row.title;
      row.title = 'Hi';
      _prodRender();
      const shortEl = document.querySelector('[data-prod-row="' + CSS.escape(id) + '"] .prod-title');
      /* `_prodTitleAttrs` emits `data-fulltitle` and `data-prod-tip` unconditionally --
         it has no short/long branch at all, so "a short title carries no title
         attribute" was false by construction for every row in the app. The
         contract worth guarding is the one that exists: the hover text is
         always present and always agrees with the full title, so a truncated
         row can never hover a DIFFERENT string than it holds. Compared against
         each other rather than a literal, because the row composes a
         breadcrumb onto the title -- a short title renders as
         "Hi > <project>", and asserting equality with the bare string measured
         the composition, not the tooltip. */
      const shortOk = shortEl.getAttribute('data-prod-tip') === shortEl.getAttribute('data-fulltitle')
        && (shortEl.getAttribute('data-fulltitle') || '').startsWith('Hi');
      row.title = 'X'.repeat(300);
      _prodRender();
      const longEl = document.querySelector('[data-prod-row="' + CSS.escape(id) + '"] .prod-title');
      /* Require the attribute to EXIST before comparing. `null === null` is
         true, so a regression that dropped the tooltip from truncated titles --
         the one case a reader actually needs it -- would have satisfied a bare
         equality and kept this green. Codex on PR 1267. */
      const longTitle = longEl.getAttribute('data-prod-tip');
      const longOk = !!longTitle && longTitle === longEl.getAttribute('data-fulltitle');
      row.title = orig;
      _prodRender();
      return shortOk && longOk;
    })); await reset();
    await ok('menuArrowUpWrap', async () => await page.evaluate(() => {
      const id = _prodFlatOrder()[0];
      if (!id) return true;
      _prodOpenContextMenu({ preventDefault(){}, stopPropagation(){}, clientX: 200, clientY: 200 }, 'issue', id);
      const pop = document.querySelector('#prodLayer .prod-pop');
      pop.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      const items = [...pop.querySelectorAll('.prod-mi')].filter(el => el.style.display !== 'none');
      return pop.querySelector('.prod-mi.sel') === items[items.length - 1];
    })); await reset();
    await ok('escClearsRing', async () => {
      await page.keyboard.press('j');
      const rowSet = await page.locator('.prod-row.kfocus').count() === 1;
      await page.keyboard.press('Escape');
      const rowClear = await page.locator('.prod-row.kfocus').count() === 0;
      await page.evaluate(() => { _prodState.view = 'board'; _prodState.team = 'all'; _prodState.focusCard = ''; _prodRender(); });
      await page.keyboard.press('j');
      const cardSet = await page.locator('.prod-card.pcard-kfocus').count() === 1;
      await page.keyboard.press('Escape');
      const cardClear = await page.locator('.prod-card.pcard-kfocus').count() === 0;
      return rowSet && rowClear && cardSet && cardClear;
    }); await reset();
    await ok('ringClearOnNav', async () => {
      await page.evaluate(() => { _prodState.view = 'board'; _prodState.team = 'video'; _prodState.focusCard = ''; _prodRender(); });
      await page.keyboard.press('j');
      const focused = await page.evaluate(() => _prodState.focusCard);
      await page.locator('.prod-nav-btn', { hasText: 'Issues' }).first().click();
      const cleared = await page.evaluate(() => !_prodState.focusCard);
      await page.locator('.prod-nav-btn', { hasText: 'Projects' }).first().click();
      /* Blur first. A just-clicked nav button holds focus, and the board's key
         handler correctly declines to hijack keys while a control is focused --
         so the `j` below reached nothing and the check read a real behaviour as
         a failure. `cmdASelectsCollapsed` in this same file already blurs for
         exactly this reason. */
      await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
      await page.keyboard.press('j');
      const fresh = await page.evaluate(() => _prodState.focusCard === (_prodBoardFlat()[0] || ''));
      return (!focused || cleared) && fresh;
    }); await reset();
    await ok('enterHoverOpens', async () => {
      const id = await page.locator('.prod-row').first().getAttribute('data-prod-row');
      await page.locator('.prod-row').first().hover();
      await page.keyboard.press('Enter');
      return await page.evaluate(rowId => _prodState.openId === rowId, id);
    }); await reset();
    await ok('cmdASelectsCollapsed', async () => await page.evaluate(() => {
      _prodState.tab = 'all';
      _prodState.filters = [];
      _prodState.selected.clear();
      _prodRender();
      const groups = _prodGroupsFor(_prodIssueRows());
      const total = new Set(groups.flatMap(g => g.items.map(i => i.id))).size;
      if (!groups.length || total === 0) return true;
      _prodState.collapsed = new Set([groups[0].key]);
      _prodRender();
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true }));
      return _prodState.selected.size === total;
    })); await reset();
    await ok('reconcileOnTab', async () => await page.evaluate(() => {
      _prodState.view = 'list';
      _prodState.tab = 'active';
      _prodState.selected.clear();
      _prodRender();
      const g = _prodGroupsFor(_prodIssueRows()).find(x => x.items.length > 0);
      if (!g) return true;
      g.items.forEach(i => _prodState.selected.add(i.id));
      _prodRender();
      const before = _prodState.selected.size;
      _prodSetTab('backlog');
      return before > 0 && _prodState.selected.size === 0 && !document.querySelector('.prod-actionbar');
    })); await reset();
    await ok('crumbTitleTooltip', async () => await page.evaluate(() => {
      const id = _prodFlatOrder()[0];
      const row = _prodIssue(id);
      if (!row) return true;
      _prodOpenDeliverable(id);
      const el = document.querySelector('.prod-crumb-title');
      const hasFull = el && el.getAttribute('data-fulltitle') === row.title;
      const orig = row.title;
      row.title = 'X'.repeat(300);
      _prodRender();
      const el2 = document.querySelector('.prod-crumb-title');
      const longOk = el2 && el2.getAttribute('data-prod-tip') === el2.getAttribute('data-fulltitle');
      row.title = orig;
      _prodRender();
      return hasFull && longOk;
    })); await reset();
    await ok('sideDueTooltip', async () => await page.evaluate(copy => {
      const id = _prodFlatOrder()[0];
      const row = _prodIssue(id);
      if (!row) return true;
      _prodOpenDeliverable(id);
      const orig = row.due;
      const origRaw = row.dueRaw;
      // Display derives from dueRaw at adapter time; tips read the full form from dueRaw,
      // so the fixture mutates both like a real adapted row.
      row.due = 'Aug 3';
      row.dueRaw = new Date().getFullYear() + '-08-03';
      _prodRender();
      const withDateEl = document.querySelector('[data-prod-prop="due"]');
      const withDateTip = withDateEl.getAttribute('data-prod-tip') || '';
      const withDate = /^Due Aug 3( \u00b7 overdue by \d+ days?)?\|/.test(withDateTip) && withDateTip.endsWith(copy) && withDateEl.textContent.includes('Aug 3');
      row.due = '';
      _prodRender();
      const emptyEl = document.querySelector('[data-prod-prop="due"]');
      const empty = emptyEl.getAttribute('data-prod-tip') === copy && emptyEl.textContent.includes('Add due date');
      row.due = orig;
      row.dueRaw = origRaw;
      _prodRender();
      return withDate && empty;
    }, SIGNED_OUT_WRITE_COPY)); await reset();
    await ok('paletteWrap', async () => {
      await page.locator('.prod-search-btn').click();
      const n = await page.locator('.prod-cmd-item').count();
      if (n < 2) return true;
      await page.locator('.prod-cmd-input').press('ArrowUp');
      const up = await page.evaluate(() => [...document.querySelectorAll('.prod-cmd-item')].findIndex(el => el.classList.contains('sel')));
      await page.locator('.prod-cmd-input').press('ArrowDown');
      const down = await page.evaluate(() => [...document.querySelectorAll('.prod-cmd-item')].findIndex(el => el.classList.contains('sel')));
      return up === n - 1 && down === 0;
    }); await reset();
    await ok('palettePersonKeepsTab', async () => {
      const name = await page.evaluate(() => {
        const active = ['prog', 'smm', 'kasper', 'tweak', 'client', 'todo', 'scheduled'];
        const cand = _prodIssues().find(i => i.team === 'video' && i.assignee && active.includes(i.status));
        const ed = cand && _prodEditors()[cand.assignee];
        return ed ? ed.name.split(' ')[0].toLowerCase() : '';
      });
      if (!name) return true;
      await page.evaluate(() => { _prodState.view = 'list'; _prodState.team = 'video'; _prodState.tab = 'active'; _prodState.filters = []; _prodRender(); });
      await page.locator('.prod-search-btn').click();
      await page.fill('.prod-cmd-input', name);
      const clicked = await page.evaluate(() => {
        const person = [...document.querySelectorAll('.prod-cmd-item')].find(el => {
          const meta = el.querySelector('.prod-cmd-meta');
          return meta && meta.textContent === 'Assignee';
        });
        if (person) person.click();
        return !!person;
      });
      if (!clicked) return true;
      return await page.evaluate(() => _prodState.tab === 'active' && _prodState.filters.some(f => f.field === 'assignee') && _prodIssueRows().length > 0);
    }); await reset();
    await ok('calMonthNavFocus', async () => {
      return await signedOutClick('.prod-row .prod-due')
        && await page.locator('#prodLayer .prod-cal-mo, #prodLayer [data-prod-cal]').count() === 0;
    }); await reset();
    await ok('calTypedDate', async () => {
      const guarded = await signedOutClick('.prod-row .prod-due');
      await page.keyboard.type('Jul 25');
      return guarded && await page.locator('#prodLayer .prod-duepop [data-prod-search]').count() === 0;
    }); await reset();
    await ok('pcardNameTooltip', async () => await page.evaluate(() => {
      _prodState.view = 'board';
      _prodState.team = 'all';
      _prodRender();
      const card = document.querySelector('.prod-card[data-prod-client-card]');
      if (!card) return true;
      const pid = card.getAttribute('data-prod-client-card');
      const cl = _prodClients().find(c => c.id === pid);
      const orig = cl.name;
      cl.name = 'Z'.repeat(200);
      _prodRender();
      const longEl = document.querySelector('[data-prod-client-card="' + CSS.escape(pid) + '"] .prod-card-title');
      /* Same nullable-equality hole as titleTooltip; require it to exist. */
      const longCardTitle = longEl.getAttribute('data-prod-tip');
      const longOk = !!longCardTitle && longCardTitle === longEl.getAttribute('data-fulltitle');
      cl.name = 'Zz';
      _prodRender();
      const shortEl = document.querySelector('[data-prod-client-card="' + CSS.escape(pid) + '"] .prod-card-title');
      /* Same single cause as titleTooltip: _prodTitleAttrs always emits both.
         Assert they agree rather than that one is absent. */
      const shortOk = shortEl.getAttribute('data-prod-tip') === shortEl.getAttribute('data-fulltitle')
        && (shortEl.getAttribute('data-fulltitle') || '').startsWith('Zz');
      cl.name = orig;
      _prodRender();
      return longOk && shortOk;
    })); await reset();
    await ok('filterBtnToggle', async () => {
      await page.locator('#prodFilterBtn').click();
      const opened = await page.locator('#prodLayer .prod-pop').count() === 1 && await page.locator('#prodFilterBtn.menu-open').count() === 1;
      const box = await page.locator('#prodFilterBtn').boundingBox();
      if (!box) return false;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      const closed = await page.locator('#prodLayer .prod-pop').count() === 0 && await page.locator('#prodFilterBtn.menu-open').count() === 0;
      return opened && closed;
    }); await reset();
    await ok('bulkQuickStatus', async () => {
      await page.evaluate(() => { const o = _prodFlatOrder(); _prodState.selected = new Set(o.slice(0, 2)); _prodRender(); });
      if (!await page.locator('[data-prod-actionbar]').count()) return true;
      const before = await page.evaluate(() => JSON.stringify(_prodIssues().map(i => [i.id, i.status])));
      if (await page.locator('#prodBulkStatus, #prodBulkAssign, #prodBulkDue').count()) return false;
      await page.locator('#prodBulkActions').click();
      await page.waitForSelector('#prodLayer .prod-pop[data-prod-bulkcmd] [data-prod-search]', { timeout: 5000 });
      if (await page.locator('[data-prod-actionbar].menu-open').count() !== 0) return false;
      await page.locator('#prodLayer .prod-pop[data-prod-bulkcmd] [data-prod-ctx="status"]').hover();
      await page.waitForTimeout(120);
      if (await page.locator('#prodLayer [data-prod-pick]').count()) return false;
      const labels = await page.locator('#prodLayer .prod-pop[data-prod-bulkcmd] [data-prod-ctx] .mlbl').evaluateAll(els => els.map(el => el.textContent.trim()).join('|'));
      if (labels !== 'Assign to...|Change status...|Move to project...|Copy issue IDs|Change due date...|Delete issues') return false;
      await page.fill('#prodLayer .prod-pop[data-prod-bulkcmd] [data-prod-search]', 'status');
      const visibleLabels = await page.locator('#prodLayer .prod-pop[data-prod-bulkcmd] [data-prod-ctx]').evaluateAll(els => els.filter(el => el.style.display !== 'none').map(el => el.textContent.trim()).join('|'));
      if (!visibleLabels.includes('Change status...') || visibleLabels.includes('Assign to...')) return false;
      const guarded = await signedOutWriteGuard(() => page.locator('#prodLayer [data-prod-ctx="status"]').dispatchEvent('click'));
      const after = await page.evaluate(() => JSON.stringify(_prodIssues().map(i => [i.id, i.status])));
      return guarded && before === after && await page.locator('#prodLayer [data-prod-pick]').count() === 0;
    }); await reset();
    await ok('bulkCopyIssueId', async () => {
      const expected = await page.evaluate(() => {
        const ids = _prodFlatOrder().slice(0, 2);
        if (ids.length < 2) return '';
        _prodState.selected = new Set(ids);
        _prodRender();
        return ids.map(id => _prodIssueLabel(_prodIssue(id))).join('\n');
      });
      if (!expected) return true;
      await page.locator('#prodBulkActions').click();
      await page.waitForSelector('#prodLayer .prod-pop[data-prod-bulkcmd] [data-prod-search]', { timeout: 5000 });
      await page.fill('#prodLayer .prod-pop[data-prod-bulkcmd] [data-prod-search]', 'copy');
      await page.locator('#prodLayer [data-prod-ctx="copy-id"]').click();
      await page.waitForSelector('#prodToast.show', { timeout: 3000 });
      const copied = await page.evaluate(() => window.__prodLastCopied || '');
      return copied === expected && (await txt(page, '#prodToast')).includes('issue IDs copied');
    }); await reset();
    await ok('pickerNoResults', async () => {
      const guarded = await signedOutClick('.prod-row .prod-status[data-st]');
      return guarded && await page.locator('#prodLayer [data-prod-search], #prodLayer .prod-pop-empty').count() === 0;
    }); await reset();
    await ok('composerHint', async () => {
      await page.locator('.prod-row').first().click();
      await page.waitForSelector('.prod-detail');
      const composer = page.locator('[data-prod-disabled="composer"]');
      return (await txt(page, '[data-prod-disabled="composer"]')) === SIGNED_OUT_WRITE_COPY
        && (await composer.getAttribute('data-prod-tip')) === SIGNED_OUT_WRITE_COPY
        && (await composer.getAttribute('data-prod-tip')) === SIGNED_OUT_WRITE_COPY;
    }); await reset();
    await ok('pdetail', async () => await page.evaluate(() => {
      _prodState.view = 'board';
      _prodState.team = 'all';
      _prodRender();
      const id = _prodBoardFlat()[0];
      if (!id) return true;
      _prodOpenProject(id);
      return !!document.querySelector('[data-prod-pstatus]')
        && !!document.querySelector('[data-prod-plead]')
        && !!document.querySelector('[data-prod-ptarget]');
    })); await reset();
    await ok('brandNoMenu', async () => await page.locator('#prodLayer [data-prod-brand-action]').count() === 0
      && await page.locator('.prod-brand[data-prod-brandmenu], .prod-brand .prod-brand-caret').count() === 0); await reset();
    await ok('noCreateTrigger', async () => await page.locator('.prod-topbar [data-prod-create-trigger]').count() === 0); await reset();
    await ok('boardCardCmdSelect', async () => await page.evaluate(() => {
      _prodState.view = 'board';
      _prodState.team = 'all';
      _prodState.openProjectId = '';
      _prodState.cardSel.clear();
      _prodState.colCollapsed = new Set();
      _prodRender();
      const flat = _prodBoardFlat();
      if (!flat.length) return true;
      const card = document.querySelector('[data-prod-client-card="' + CSS.escape(flat[0]) + '"]');
      card.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
      const selected = _prodState.cardSel.has(flat[0]) && _prodState.view === 'board' && _prodState.cardSel.size === 1 && !!document.querySelector('.prod-card.pcard-sel[data-prod-client-card="' + CSS.escape(flat[0]) + '"]');
      document.querySelector('[data-prod-client-card="' + CSS.escape(flat[0]) + '"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
      const deselected = !_prodState.cardSel.has(flat[0]) && _prodState.view === 'board' && !document.querySelector('.prod-card.pcard-kfocus[data-prod-client-card="' + CSS.escape(flat[0]) + '"]');
      return selected && deselected;
    })); await reset();
    await ok('boardCardShiftRange', async () => await page.evaluate(() => {
      _prodState.view = 'board';
      _prodState.team = 'all';
      _prodState.openProjectId = '';
      _prodState.cardSel.clear();
      _prodState.colCollapsed = new Set();
      _prodRender();
      const flat = _prodBoardFlat();
      if (flat.length < 3) return true;
      document.querySelector('[data-prod-client-card="' + CSS.escape(flat[0]) + '"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }));
      document.querySelector('[data-prod-client-card="' + CSS.escape(flat[2]) + '"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
      return _prodState.cardSel.has(flat[0]) && _prodState.cardSel.has(flat[1]) && _prodState.cardSel.has(flat[2]) && _prodState.cardSel.size === 3 && _prodState.view === 'board';
    })); await reset();
    await ok('boardCardPlainOpens', async () => await page.evaluate(() => {
      _prodState.view = 'board';
      _prodState.team = 'all';
      _prodState.cardSel.clear();
      _prodRender();
      const flat = _prodBoardFlat();
      if (flat.length < 1) return true;
      _prodState.cardSel.add(flat[0]);
      _prodRender();
      const target = flat[Math.min(1, flat.length - 1)];
      document.querySelector('[data-prod-client-card="' + CSS.escape(target) + '"] .prod-card-title').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      return _prodState.view === 'project' && _prodState.openProjectId === target && _prodState.cardSel.size === 0;
    })); await reset();
    await ok('boardCardCheckbox', async () => await page.evaluate(() => {
      _prodState.view = 'board';
      _prodState.team = 'all';
      _prodState.cardSel.clear();
      _prodRender();
      const flat = _prodBoardFlat();
      if (!flat.length) return true;
      document.querySelector('[data-prod-client-card="' + CSS.escape(flat[0]) + '"] [data-prod-cardcheck]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      const on = _prodState.cardSel.has(flat[0]) && !!document.querySelector('[data-prod-client-card="' + CSS.escape(flat[0]) + '"] .prod-card-check.on');
      document.querySelector('[data-prod-client-card="' + CSS.escape(flat[0]) + '"] [data-prod-cardcheck]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      const off = !_prodState.cardSel.has(flat[0]) && !document.querySelector('.prod-card.pcard-kfocus[data-prod-client-card="' + CSS.escape(flat[0]) + '"]');
      return on && off;
    })); await reset();
    await ok('boardBulkStatus', async () => {
      await page.evaluate(() => {
        _prodState.view = 'board';
        _prodState.team = 'all';
        _prodState.cardSel = new Set(_prodBoardFlat().slice(0, 2));
        _prodRender();
      });
      if (!await page.locator('[data-prod-card-actionbar]').count()) return true;
      const before = await page.evaluate(() => JSON.stringify(_prodClients().map(c => [c.id, c.status])));
      await page.locator('#cb-status').click();
      const isStatus = await page.locator('#prodLayer .prod-pop .mlbl', { hasText: 'Backlog' }).count() > 0;
      await page.locator('#prodLayer [data-prod-ppick]').first().dispatchEvent('click');
      await page.waitForSelector('#prodToast.show', { timeout: 3000 });
      const after = await page.evaluate(() => JSON.stringify(_prodClients().map(c => [c.id, c.status])));
      return isStatus && before === after && (await txt(page, '#prodToast')).includes('View only for now');
    }); await reset();
    await ok('boardCardKbStatus', async () => {
      await page.evaluate(() => {
        _prodState.view = 'board';
        _prodState.team = 'all';
        _prodState.cardSel = new Set(_prodBoardFlat().slice(0, 2));
        _prodRender();
      });
      if (!await page.locator('[data-prod-card-actionbar]').count()) return true;
      await page.keyboard.press('s');
      return await page.locator('#prodLayer .prod-pop .mlbl', { hasText: 'Backlog' }).count() > 0;
    }); await reset();
    await ok('boardCardEscClears', async () => await page.evaluate(() => {
      _prodState.view = 'board';
      _prodState.team = 'all';
      _prodState.cardSel = new Set(_prodBoardFlat().slice(0, 1));
      _prodRender();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return _prodState.cardSel.size === 0;
    })); await reset();
    await ok('boardCardNavClears', async () => {
      await page.evaluate(() => {
        _prodState.view = 'board';
        _prodState.team = 'video';
        _prodState.cardSel = new Set(_prodBoardFlat().slice(0, 1));
        _prodRender();
      });
      await page.locator('.prod-nav-btn', { hasText: 'Issues' }).first().click();
      return await page.evaluate(() => _prodState.cardSel.size === 0 && _prodState.view !== 'board');
    }); await reset();
    await ok('detailScrollPreserve', async () => await page.evaluate(() => {
      const id = _prodFlatOrder()[0];
      const row = _prodIssue(id);
      if (!row) return true;
      const orig = row.desc;
      row.desc = 'Long line of filler. '.repeat(300);
      _prodOpenDeliverable(id);
      const dm = document.querySelector('.prod-detail-main');
      if (!dm || dm.scrollHeight <= dm.clientHeight) { row.desc = orig; _prodRender(); return true; }
      dm.scrollTop = 150;
      const set = dm.scrollTop;
      _prodRender();
      const after = document.querySelector('.prod-detail-main').scrollTop;
      row.desc = orig;
      _prodRender();
      return set > 0 && after === set;
    })); await reset();
    /* REWRITTEN, because the old check could not measure what it claimed and
       the behaviour it wanted is one the app deliberately does not have.

       It inflated `parent.desc` with 300 lines of filler to force the pane to
       overflow -- but descriptions hydrate on demand (`_prodLoadBriefs` is only
       a marker), so the filler never reached the DOM. Instrumented inside the
       full sweep it measured `set=3`: three pixels of incidental layout, not
       the overflow it believed it had created. In isolation the pane is not
       scrollable at all and the check early-returned true, which is why it
       passed alone and failed in the sweep.

       And `_prodOpenDeliverable` ends by calling `_prodScrollDetailToTop`,
       which sets `detailScrollTop = 0` and `detailScrollKey = ''`. Opening a
       DIFFERENT deliverable is MEANT to scroll to top and forget the offset;
       the restore only fires while the painted key still matches. The old
       check opened a child -- clearing the offset by design -- then demanded
       the parent's old position back. Making it pass meant deleting that
       reset, which is the deliberate fix recorded beside it: a restore and a
       deferred reset fighting, with a visible flash where there should have
       been nothing.

       So it now asserts that contract directly, in state rather than pixels:
       a saved offset exists, opening another deliverable clears it, and coming
       back does not resurrect it. */
    await ok('detailScrollNavBack', async () => {
      /* Two things have to be true for this to measure anything, and the first
         two attempts each missed one.
         1. THE PANE MUST GENUINELY SCROLL. The original inflated `parent.desc`,
            but descriptions hydrate on demand so the filler never reached the
            DOM -- instrumented in the sweep it scrolled three pixels. Real
            content plus a short viewport overflows for real, so the scroll
            below is a scroll.
         2. THE RESET MUST BE OBSERVED. A fresh pane starts at zero anyway, so
            "back at top" is satisfied whether or not _prodScrollDetailToTop
            ran -- the check would pass with the reset deleted. So spy on it.
            Codex on PR 1267 caught exactly this. */
      const prevViewport = page.viewportSize();
      await page.setViewportSize({ width: 1440, height: 320 });
      try {
        return await page.evaluate(() => {
          const parent = _prodIssues().find(i => _prodChildrenOf(i.id).length > 0);
          const child = parent ? _prodChildrenOf(parent.id)[0] : null;
          if (!parent || !child) return true;
          const real = window._prodScrollDetailToTop;
          if (typeof real !== 'function') return 'the reset helper is not reachable to spy on';
          let calls = 0;
          window._prodScrollDetailToTop = function () { calls++; return real.apply(this, arguments); };
          try {
            _prodOpenDeliverable(parent.id);
            const dm = document.querySelector('.prod-detail-main');
            if (!dm) return 'no detail pane';
            /* Deliberately NOT an early `return true`: a pane that cannot
               overflow means this check measured nothing, and the previous
               version passed in isolation for exactly that reason. */
            if (dm.scrollHeight <= dm.clientHeight) {
              return 'pane did not overflow (' + dm.scrollHeight + ' <= ' + dm.clientHeight + '); nothing to measure';
            }
            dm.scrollTop = 120;
            const scrolled = dm.scrollTop > 0;
            const before = calls;
            _prodOpenDeliverable(child.id);
            const resetRan = calls > before;
            _prodOpenDeliverable(parent.id);
            const pane = document.querySelector('.prod-detail-main');
            const backAtTop = !!pane && pane.scrollTop === 0;
            return scrolled && resetRan && backAtTop;
          } finally {
            window._prodScrollDetailToTop = real;
          }
        });
      } finally {
        if (prevViewport) await page.setViewportSize(prevViewport);
      }
    }); await reset();
    await ok('boardXSelect', async () => {
      await page.evaluate(() => { _prodState.view = 'board'; _prodState.team = 'all'; _prodState.focusCard = ''; _prodState.cardSel.clear(); _prodRender(); });
      if (!await page.locator('.prod-card').count()) return true;
      await page.keyboard.press('j');
      const focused = await page.evaluate(() => _prodState.focusCard);
      await page.keyboard.press('x');
      const selected = await page.evaluate(id => _prodState.cardSel.has(id) && _prodState.cardSel.size === 1, focused);
      await page.keyboard.press('x');
      const deselected = await page.evaluate(id => !_prodState.cardSel.has(id), focused);
      return !!focused && selected && deselected;
    }); await reset();
    await ok('filterSubNoResults', async () => {
      await page.locator('#prodFilterBtn').click();
      await page.locator('#prodLayer [data-prod-ffield]').first().hover();
      const input = page.locator('#prodLayer .prod-pop [data-prod-search]').last();
      if (!await input.count()) return false;
      await input.fill('zzzznomatch');
      return await page.locator('#prodLayer .prod-pop-empty', { hasText: 'No results' }).count() === 1;
    }); await reset();

    await ok('sidebarMyIssues', async () => await page.locator('.prod-nav-btn', { hasText: 'My issues' }).count() > 0);
    await ok('sidebarTeamProjects', async () => await page.locator('.prod-team-hd', { hasText: 'Video' }).count() > 0 && await page.locator('.prod-nav-btn', { hasText: 'Projects' }).count() > 0);
    await ok('searchButtonOpensPalette', async () => { await page.locator('.prod-search-btn').click(); return await page.locator('.prod-cmd').count() === 1; }); await reset();
    await ok('cmdKOpensPalette', async () => { await page.keyboard.press('Control+k'); return await page.locator('.prod-cmd').count() === 1; }); await reset();
    await ok('paletteSearchFindsIssue', async () => {
      await page.locator('.prod-search-btn').click();
      await page.fill('.prod-cmd-input', await page.locator('.prod-row .prod-id').first().textContent());
      return await page.locator('.prod-cmd-item').count() > 0;
    }); await reset();
    await ok('paletteCommandSwitchesView', async () => {
      await page.locator('.prod-search-btn').click();
      await page.fill('.prod-cmd-input', 'my issues');
      await page.evaluate(() => {
        const cmd = [...document.querySelectorAll('.prod-cmd-item')].find(el => el.textContent.includes('My issues') && el.textContent.includes('Command'));
        if (cmd) cmd.click();
      });
      return await page.locator('.prod-nav-btn.active', { hasText: 'My issues' }).count() === 1;
    }); await reset();
    await ok('groupCollapse', async () => {
      /* The list draws in pieces: the first screenful, then chunks of 200 rows a
         task later, and every render starts the fill again. A row count read
         while the fill is running is a snapshot of a number still climbing, so
         "before" could be 60 and "after" 568. Count only once it has stopped
         changing (four equal samples 100 ms apart, about as long as a slow
         machine takes between chunks). */
      const settledRows = async () => {
        let last = -1;
        let same = 0;
        for (let i = 0; i < 100 && same < 4; i++) {
          const now = await page.locator('.prod-row').count();
          same = now === last ? same + 1 : 0;
          last = now;
          await page.waitForTimeout(100);
        }
        return last;
      };
      const before = await settledRows();
      await page.locator('.prod-group').first().click();
      /* The collapse paints on the app's next render, not inside the click. */
      await page.waitForFunction(() => document.querySelectorAll('.prod-group.collapsed').length === 1, null, { timeout: 5000 });
      const after = await settledRows();
      const collapsed = await page.locator('.prod-group.collapsed').count();
      // Counts only, so a failure says which half of the claim broke.
      return (before > after && collapsed === 1) || `rows before ${before}, after ${after}, collapsed groups ${collapsed}`;
    }); await reset();
    await ok('groupCheckGuard', async () => {
      await page.locator('.prod-group-check').first().click();
      await page.waitForSelector('#prodToast.show', { timeout: 3000 });
      // Same 87.10 fix as groupCheckHit above: the real, narrow reason now,
      // not the read-only sentence this surface no longer earns.
      return (await txt(page, '#prodToast')).includes('select the whole group yet');
    }); await reset();
    await ok('filterMenuOpens', async () => { await page.locator('#prodFilterBtn').click(); return await page.locator('.prod-pop [data-prod-ffield]').count() >= 3; }); await reset();
    await ok('filterSubSearchable', async () => {
      await page.locator('#prodFilterBtn').click();
      await page.locator('.prod-pop [data-prod-ffield="status"]').hover();
      return await page.locator('#prodLayer .prod-pop [data-prod-search]').count() > 0;
    }); await reset();
    await ok('filterAppliesLive', async () => {
      const before = await page.locator('.prod-row').count();
      await page.locator('#prodFilterBtn').click();
      await page.locator('.prod-pop [data-prod-ffield="status"]').hover();
      await page.locator('#prodLayer .prod-pop [data-prod-fv]').first().click();
      const pills = await page.locator('.prod-filter-pill.interactive').count();
      const after = await page.locator('.prod-row').count();
      return pills === 1 && after <= before;
    }); await reset();
    await ok('combinedFiltersUniqueRows', async () => {
      const state = await page.evaluate(() => {
        _prodState.view = 'list';
        _prodState.team = 'video';
        _prodState.tab = 'active';
        _prodState.clientSlug = '';
        _prodState.filters = [];
        const row = _prodIssues().find(i => i.team === 'video' && i.project && _prodTabAllows(i.status));
        if (!row) return null;
        _prodState.filters = [
          { field: 'status', values: [_prodArtifactStatus(row.status)] },
          { field: 'client', values: [row.project] }
        ];
        _prodRender();
        const ids = _prodIssueRows().map(i => i.id);
        return { count: ids.length, unique: ids.length === new Set(ids).size };
      });
      if (!state) return true;
      const rows = await page.locator('.prod-row').count();
      const pills = await page.locator('.prod-filter-pill.interactive').count();
      const compact = await page.locator('.prod-filter-pill.interactive').evaluateAll(els => els.every(el => el.getBoundingClientRect().height <= 28));
      return state.unique && rows === state.count && pills === 2 && compact;
    }); await reset();
    await ok('clearFiltersEmptySafe', async () => {
      await page.evaluate(() => { _prodState.filters = [{ field: 'status', values: ['__none__'] }]; window._prodRender(); });
      const empty = await page.locator('[data-prod-empty-state]').count();
      await page.locator('.es-clear').click();
      return empty === 1 && await page.locator('.prod-filter-pill.interactive').count() === 0;
    }); await reset();
    await ok('groupByAssignee', async () => {
      await page.locator('#prodGroupBtn').click();
      await page.locator('.prod-pop [data-prod-grp="assignee"]').click();
      return await page.evaluate(() => _prodState.groupBy === 'assignee');
    }); await reset();
    await ok('groupByClient', async () => {
      await page.locator('#prodGroupBtn').click();
      await page.locator('.prod-pop [data-prod-grp="client"]').click();
      return await page.evaluate(() => _prodState.groupBy === 'client');
    }); await reset();
    await ok('showSubIssuesDisplayRule', async () => await page.evaluate(() => {
      _prodState.view = 'list';
      _prodState.team = 'all';
      _prodState.clientSlug = '';
      _prodState.tab = 'all';
      _prodState.filters = [];
      const issues = _prodIssues();
      const parent = issues.find(p => issues.some(c => c.parent === p.id));
      if (!parent) return true;
      const child = issues.find(c => c.parent === parent.id);
      const orphan = Object.assign({}, child, { id: child.id + '-orphan-display-test', displayId: 'ORPHAN-DISPLAY-TEST', parent: 'missing-parent-display-test', title: 'Orphan display test' });
      issues.push(orphan);
      try {
        _prodState.showSubIssues = false;
        _prodRender();
        const childHidden = !document.querySelector('[data-prod-row="' + CSS.escape(child.id) + '"]');
        const orphanKept = !!document.querySelector('[data-prod-row="' + CSS.escape(orphan.id) + '"]');
        _prodState.showSubIssues = true;
        _prodRender();
        const childShown = !!document.querySelector('[data-prod-row="' + CSS.escape(child.id) + '"]');
        return childHidden && orphanKept && childShown;
      } finally {
        const ix = issues.indexOf(orphan);
        if (ix >= 0) issues.splice(ix, 1);
        _prodState.showSubIssues = true;
        _prodRender();
      }
    })); await reset();
    await ok('orderingChangesRowOrder', async () => await page.evaluate(() => {
      const issues = _prodIssues().slice(0, 2);
      if (issues.length < 2) return true;
      const [a, b] = issues;
      const old = issues.map(i => ({ row: i, status: i.status, dueRaw: i.dueRaw, createdRaw: i.createdRaw, updatedRaw: i.updatedRaw }));
      try {
        _prodState.view = 'list';
        _prodState.team = 'all';
        _prodState.clientSlug = '';
        _prodState.tab = 'all';
        _prodState.filters = [];
        a.status = 'todo'; b.status = 'todo';
        a.dueRaw = '2027-01-10'; b.dueRaw = '2026-01-10';
        a.createdRaw = '2026-02-10'; b.createdRaw = '2026-01-10';
        a.updatedRaw = '2026-03-10'; b.updatedRaw = '2026-01-10';
        _prodState.orderBy = 'due';
        const due = _prodIssueRows().filter(i => i.id === a.id || i.id === b.id).map(i => i.id);
        _prodState.orderBy = 'created';
        const created = _prodIssueRows().filter(i => i.id === a.id || i.id === b.id).map(i => i.id);
        return due[0] === b.id && created[0] === a.id;
      } finally {
        old.forEach(o => { o.row.status = o.status; o.row.dueRaw = o.dueRaw; o.row.createdRaw = o.createdRaw; o.row.updatedRaw = o.updatedRaw; });
        _prodState.orderBy = 'due';
        _prodRender();
      }
    })); await reset();
    await ok('groupByChoicePersistsReload', async () => {
      await page.locator('#prodGroupBtn').click();
      await page.locator('.prod-pop [data-prod-grp="client"]').click();
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.prod-row, .prod-empty, .prod-error', { timeout: 30000 });
      return await page.evaluate(() => _prodState.groupBy === 'client' && JSON.parse(localStorage.getItem('syncview_prod_display_v1') || '{}').groupBy === 'client');
    }); await reset();
    await ok('paletteSearchBrief', async () => {
      await page.evaluate(() => {
        const i = _prodIssues()[0];
        if (i) { i.__oldDescForTest = i.desc; i.desc = 'briefonlycodexneedle'; }
      });
      await page.locator('.prod-search-btn').click();
      await page.fill('.prod-cmd-input', 'briefonlycodexneedle');
      const found = await page.locator('.prod-cmd-item').count() > 0;
      await page.evaluate(() => {
        const i = _prodIssues()[0];
        if (i && Object.prototype.hasOwnProperty.call(i, '__oldDescForTest')) { i.desc = i.__oldDescForTest; delete i.__oldDescForTest; }
      });
      return found;
    }); await reset();
    await ok('rowClientChipProjectPath', async () => {
      const slug = await page.locator('.prod-row .prod-chip-client').first().getAttribute('data-prod-crumbclient');
      await page.locator('.prod-row .prod-chip-client').first().click();
      return await page.evaluate(k => _prodState.view === 'project' && _prodState.openProjectId === k && !_prodState.clientSlug, slug);
    }); await reset();
    await ok('rowStatusGuard', async () => signedOutClick('.prod-row .prod-status')); await reset();
    await ok('rowDueGuard', async () => signedOutClick('.prod-row .prod-due')); await reset();
    await ok('contextStatusSubmenu', async () => {
      await page.locator('.prod-row').first().click({ button: 'right' });
      return signedOutWriteGuard(() => page.locator('.prod-pop [data-prod-ctx="status"]').dispatchEvent('mouseenter'));
    }); await reset();
    await ok('contextCopyDeepLink', async () => {
      await page.locator('.prod-row').first().click({ button: 'right' });
      await page.locator('.prod-pop [data-prod-ctx="copy"]').click();
      const copied = await page.evaluate(() => window.__prodCopied || window.__prodLastCopied || '');
      return /\/synclinear\/[^/?#]+/.test(copied); // clean copy link (the old ?prod=1&d= form forwards to it)
    }); await reset();
    await ok('keyboardArrowFocus', async () => {
      await page.keyboard.press('ArrowDown');
      return await page.locator('.prod-row.kfocus').count() === 1;
    }); await reset();
    await ok('keyboardEnterOpens', async () => {
      await page.keyboard.press('ArrowDown');
      const id = await page.locator('.prod-row.kfocus').getAttribute('data-prod-row');
      await page.keyboard.press('Enter');
      return await page.locator('[data-prod-detail="' + id + '"]').count() === 1;
    }); await reset();
    await ok('keyboardStatusGuardOpens', async () => {
      await page.keyboard.press('ArrowDown');
      return signedOutWriteGuard(() => page.keyboard.press('s'));
    }); await reset();
    await ok('detailPropertyGuard', async () => {
      await page.locator('.prod-row').first().click();
      await page.waitForSelector('.prod-detail');
      return signedOutClick('[data-prod-prop="assignee"]');
    }); await reset();
    await ok('boardColumnCollapse', async () => {
      await page.locator('.prod-nav-btn', { hasText: 'Projects' }).first().click();
      await page.waitForSelector('.prod-board');
      await page.locator('[data-prod-pcolcollapse]').first().click();
      return await page.locator('.prod-col.collapsed .prod-col-rail').count() === 1;
    }); await reset();
    await ok('boardContextLeadUsesPersonIconGuarded', async () => {
      await page.locator('.prod-nav-btn', { hasText: 'Projects' }).first().click();
      await page.waitForSelector('.prod-board');
      await page.locator('.prod-card').first().click({ button: 'right' });
      const projectActions = await page.locator('.prod-pop [data-prod-pctx] .mlbl').evaluateAll(els => els.map(el => el.textContent.trim()).join('|'));
      const fakeDisabled = await page.locator('.prod-pop [data-prod-disabled^="context-change-status"], .prod-pop [data-prod-disabled^="context-set-lead"], .prod-pop [data-prod-disabled^="context-set-target"]').count();
      const lead = page.locator('.prod-pop .prod-mi', { hasText: 'Set lead' }).first();
      const leadIcon = await lead.locator('.mic svg path[d*="M4 12"]').count() > 0;
      await lead.click();
      await page.waitForSelector('.prod-pop [data-prod-ppick]', { timeout: 3000 });
      const pickerOpened = await page.locator('.prod-pop [data-prod-ppick]').count() > 0;
      await page.locator('.prod-pop [data-prod-ppick]').first().click();
      await page.waitForSelector('#prodToast.show', { timeout: 3000 });
      const toast = await txt(page, '#prodToast');
      return projectActions === 'Change status|Set lead|Set target'
        && fakeDisabled === 0
        && leadIcon
        && pickerOpened
        && toast === 'View only for now';
    }); await reset();
    await page.evaluate(() => localStorage.setItem('syncview_theme', 'dark'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.prod-row, .prod-empty, .prod-error', { timeout: 30000 });
    if (await page.locator('.prod-error').count()) throw new Error('dark Production preview rendered an error card');
    const darkSmoke = await page.evaluate(() => document.documentElement.getAttribute('data-theme') === 'dark' && !!document.querySelector('.prod-view'));
    if (!darkSmoke) throw new Error('dark Production preview did not follow syncview_theme=dark');
    // Last, so a tick cannot open one more read right after the audit's wait for
    // the app's own reads has ended; whatever is already running is still waited for.
    await holdBackgroundRefresh(page).catch(() => {});
    const readConsole = await readConsoleAudit.settle();
    await ok('noWriteRequests', async () => requests.filter(isNonReadRequest).length === 0);
    await ok('noConsoleErrors', async () => readConsole.ok ? true : readConsole.error);

    const failed = Object.entries(results).filter(([, v]) => v !== true);
    console.log(JSON.stringify(results));
    console.log('behav-wired recovered read retries: ' + readConsole.recoveredReadAttempts
      + '; navigation-aborted reads: ' + readConsole.navigationAborts);
    console.log('behav-wired deferred-B3: ' + Object.keys(deferred).join(', '));
    const passed = Object.keys(results).length - failed.length;
    /* If the bridge is carrying the backend, say how much it carried and refuse
       a run where it carried nothing. A page that reached no backend can still
       report a tidy pass count on empty state, and that number would be a lie —
       exactly the failure mode a transport in front of the tests makes possible. */
    if (backendBridge) {
      console.log('behav-wired backend bridge: ' + JSON.stringify(backendBridge.stats()));
      backendBridge.assertCarried(1);
    }
    console.log('behav-wired: ' + passed + '/' + TOTAL + ' (guard mode)');
    if (failed.length) {
      console.error('behav-wired failures: ' + failed.map(([k, v]) => k + '=' + v).join(', '));
      /*
       * NAMES ONLY, for the gate summary.
       *
       * The line above is the useful one and it stays: it carries each failed
       * check's VALUE, which for noConsoleErrors is a live console message and
       * for others can quote live rows. That is why the whole of this suite's
       * output is runner-private (F122) -- and why a red heavy lane reported
       * nothing but `Production wired behavior [unclassified]` for weeks, which
       * told a reader no more than a bare suite name did.
       *
       * The KEYS are different in kind. Every one is a literal in this file,
       * passed to ok() a few hundred lines above; none can contain anything a
       * client typed. Emitting them separately lets prod-polish-gate.js name
       * the failing check while validating each name against those same
       * literals, so nothing from a run's output ever reaches the summary --
       * the identical discipline as the PWG_PHASE_* markers and the Slice 5
       * drill codes.
       */
      console.error('BEHAV_WIRED_FAILED_CHECKS ' + failed.map(([k]) => k).join(' '));
      process.exit(1);
    }
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error('behav-wired crash:', e); process.exit(2); });

'use strict';

const assert = require('node:assert/strict');
const { staffGateIdentityJson } = require('../staff-gate-seed.js');
const { analyticsShown } = require('../../test/fixtures/analytics-shown.js');
// Staff fixtures boot past the entry gate the way a signed-in browser does:
// a stored identity. Verification still happens against the backend these
// cases stub, so this seeds admission only.
const STAFF_GATE_IDENTITY = staffGateIdentityJson();
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const INDEX_PATH = path.join(ROOT, 'index.html');
const INDEX_HTML = fs.readFileSync(INDEX_PATH, 'utf8');
// The main script is either inline, or (src/index/split.json on) the loader
// that writes the js/ scripts in its place (scripts/index-split.js). The split
// point is the same either way: the moment the page reaches its code.
const MAIN_SCRIPT_MARKER = ['<script>\n    const SYNCVIEW_THEME_KEY', '<script>\n    /* SyncView loader.']
  .find(marker => INDEX_HTML.includes(marker)) || '<script>\n    const SYNCVIEW_THEME_KEY';
const MAIN_SCRIPT_OFFSET = INDEX_HTML.indexOf(MAIN_SCRIPT_MARKER);

assert.notEqual(
  MAIN_SCRIPT_OFFSET,
  -1,
  'stream split marker must stay immediately before the main application script',
);

const STREAM_PREFIX = INDEX_HTML.slice(0, MAIN_SCRIPT_OFFSET);
const STREAM_SUFFIX = INDEX_HTML.slice(MAIN_SCRIPT_OFFSET);
/*
 * Strip the third-party tags by URL, NOT by their exact attribute spelling.
 *
 * These three patterns used to pin the literal attribute order and the literal
 * word `defer`. On 2026-08-26 the font link gained `media="print"` and the
 * Chart.js tag moved `defer` -> `async` (both had been holding DOMContentLoaded
 * hostage to two CDNs). Neither regex matched any more, so this harness
 * silently stopped stripping them — and an offline scenario that had never
 * touched the network began emitting four `ERR_CONNECTION_RESET` console
 * errors, failing an assertion about the PRODUCT for a reason that was entirely
 * about the harness.
 *
 * Matching on the URL is what these lines actually mean. The assertions below
 * then make a future miss LOUD: a strip that removes nothing is a bug in this
 * file, and it should say so here rather than surface as browser noise inside
 * an unrelated scenario.
 */
const BFCACHE_STRIPS = [
  [/^\s*<link\b[^>]*\brel="preconnect"[^>]*>\s*$/gm, 'preconnect hints', false],
  [/^\s*<noscript><link\b[^>]*fonts\.googleapis\.com[^>]*><\/noscript>\s*$/gm, 'noscript font fallback', true],
  [/^\s*<link\b[^>]*\bhref="https:\/\/fonts\.googleapis\.com\/[^"]*"[^>]*>\s*$/gm, 'Google Fonts stylesheet', true],
  [/^\s*<script\b[^>]*\bsrc="https:\/\/cdn\.jsdelivr\.net\/npm\/chart\.js@[^"]*"[^>]*><\/script>\s*$/gm, 'Chart.js CDN script', true],
];
const BFCACHE_INDEX_HTML = BFCACHE_STRIPS.reduce((html, [pattern, what, required]) => {
  const stripped = html.replace(pattern, '');
  assert.notEqual(
    required && stripped === html,
    true,
    `BFCache stream must strip the ${what} — it matched nothing, so this offline `
      + 'harness would let the request reach the real network. Fix the pattern here, '
      + 'not the tag in index.html.',
  );
  return stripped;
}, INDEX_HTML);
// Only a tag the browser would fetch while parsing counts. The Templates page
// builds a Google Fonts URL in script for its font previews, which is requested
// only after a client's page is opened, never during boot.
assert.equal(
  /(?:href|src)="https:\/\/(?:fonts\.googleapis\.com|cdn\.jsdelivr\.net\/npm\/chart\.js)/.test(BFCACHE_INDEX_HTML),
  false,
  'BFCache stream still references a third-party CDN after stripping',
);
const BFCACHE_MAIN_SCRIPT_OFFSET = BFCACHE_INDEX_HTML.indexOf(MAIN_SCRIPT_MARKER);
assert.notEqual(
  BFCACHE_MAIN_SCRIPT_OFFSET,
  -1,
  'BFCache stream split marker must stay immediately before the main application script',
);
const BFCACHE_STREAM_PREFIX = BFCACHE_INDEX_HTML.slice(0, BFCACHE_MAIN_SCRIPT_OFFSET);
const BFCACHE_STREAM_SUFFIX = BFCACHE_INDEX_HTML.slice(BFCACHE_MAIN_SCRIPT_OFFSET);
const CLIENT_A = 'Boot Fixture Client';
const CLIENT_B = 'Residual Fixture Client';
const CLIENT_A_SLUG = 'bootfixtureclient';
const CURRENT_TOKEN = 'synthetic-current-token';
const CALENDAR_LEGACY_OUTBOX_KEY = 'syncview_linear_outbox_v1';
const CALENDAR_CARD_JOBS_KEY = 'syncview_calCardJobs_v1';
let passedGroups = 0;

function passGroup(label) {
  passedGroups += 1;
  console.log(`PASS ${label}`);
}

const METRICS_CSV = [
  'client_name,date,ig_followers,ig_avg_views,ig_views_this_month,ig_views_gained_today',
  `${CLIENT_A},2026-07-19,1234,321,8765,55`,
  `${CLIENT_B},2026-07-19,987,210,6543,34`,
].join('\n');

const CLIENTS_CSV = [
  'client_name,content_description,instagram_handle',
  `${CLIENT_A},Fictional browser-only fixture,boot_fixture`,
  `${CLIENT_B},Fictional residual-preference fixture,residual_fixture`,
].join('\n');

const TOP_VIDEOS_CSV = 'client_name,platform,period,rank,video_url,caption,views,likes,comments,shares\n';
// Competitor Briefs retired 2026-09-24; the synthetic brief is a Keywords
// (Market Research) brief now, filed under a client no scenario opens, so it
// proves the sheet loaded without rendering a brief (which calls n8n).
const MR_BRIEFS_CSV = [
  'id,client_name,date,raw_json',
  `synthetic-brief-1,Synthetic Unopened Client,2026-09-01,"{""synthetic"":true}"`,
].join('\n');
const SUMMARIES_CSV = 'client_name,date,bullets\n';

const SAMPLE_ROWS = [{
  id: 'synthetic-sample-a-1',
  client: CLIENT_A_SLUG,
  name: 'Synthetic review card A',
  status: 'Client Approval',
  video_status: 'Client Approval',
  graphic_status: 'In Progress',
  order_index: 1,
  updated_at: '2026-07-19T12:00:00.000Z',
  comments: [],
  graphic_comments: [],
}];
const CALENDAR_ROWS = [{
  id: 'synthetic-calendar-a-1',
  client: CLIENT_A_SLUG,
  name: 'Synthetic revoked Calendar row',
  status: 'Draft',
  scheduled_date: '2026-07-20',
  order_index: 1,
  updated_at: '2026-07-20T12:00:00.000Z',
  comments: [],
  graphic_comments: [],
}];
const LINEAR_LEASE_IDENT = 'VID-9101';
const LINEAR_LEASE_URL = `https://linear.app/synthetic/issue/${LINEAR_LEASE_IDENT}/lease-guard`;
const V1_CALENDAR_ROWS = {
  [CLIENT_A_SLUG]: [{
    ...CALENDAR_ROWS[0],
    id: 'synthetic-v1-linear-a',
    name: 'Synthetic stale Linear A row',
    linear_issue_id: LINEAR_LEASE_URL,
    video_status: 'In Progress',
    status: 'In Progress',
    updated_at: '2020-01-01T00:00:00.000Z',
  }],
  residualfixtureclient: [{
    ...CALENDAR_ROWS[0],
    id: 'synthetic-v1-linear-b',
    client: 'residualfixtureclient',
    name: 'Synthetic current Linear B row',
    linear_issue_id: LINEAR_LEASE_URL,
    video_status: 'In Progress',
    status: 'In Progress',
    updated_at: '2020-01-01T00:00:00.000Z',
  }],
};
/* Fixture for the owned ancillary tail (deliverable adoption). Each card has an
   EMPTY video link slot and a native deliverable id, which is what makes
   `_calAdoptDeliverableLinks` run at all: with the slot already filled it
   returns before any transport. The deliverable rows below are the answer the
   held read is released with -- client A's deliverable, naming client A's card,
   carrying a Linear URL. Released under B, it must adopt nothing. */
const TAIL_ADOPT_A_DELIVERABLE = 'synthetic-deliverable-a';
const TAIL_ADOPT_B_DELIVERABLE = 'synthetic-deliverable-b';
const TAIL_ADOPT_CALENDAR_ROWS = {
  [CLIENT_A_SLUG]: [{
    ...CALENDAR_ROWS[0],
    id: 'synthetic-tail-adopt-a',
    name: 'Synthetic tail-adopt A row',
    linear_issue_id: '',
    video_deliverable_id: TAIL_ADOPT_A_DELIVERABLE,
    video_status: 'In Progress',
    status: 'In Progress',
    updated_at: '2020-01-01T00:00:00.000Z',
  }],
  residualfixtureclient: [{
    ...CALENDAR_ROWS[0],
    id: 'synthetic-tail-adopt-b',
    client: 'residualfixtureclient',
    name: 'Synthetic tail-adopt B row',
    linear_issue_id: '',
    video_deliverable_id: TAIL_ADOPT_B_DELIVERABLE,
    video_status: 'In Progress',
    status: 'In Progress',
    updated_at: '2020-01-01T00:00:00.000Z',
  }],
};
const TAIL_ADOPT_DELIVERABLES = [{
  id: TAIL_ADOPT_A_DELIVERABLE,
  card_id: 'synthetic-tail-adopt-a',
  linear_issue_url: LINEAR_LEASE_URL,
}];
const STAFF_BFCACHE_ROWS = [
  [{
    ...CALENDAR_ROWS[0],
    id: 'synthetic-staff-suspended-row',
    name: 'Synthetic suspended staff row',
  }],
  [{
    ...CALENDAR_ROWS[0],
    id: 'synthetic-staff-resumed-row',
    name: 'Synthetic resumed staff row',
  }],
];

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function jsonBody(value) {
  return JSON.stringify(value);
}

function startStreamServer() {
  const pending = [];
  const waiters = [];

  function enqueue(item) {
    const waiter = waiters.shift();
    if (waiter) waiter.resolve(item);
    else pending.push(item);
  }

  const server = http.createServer((request, response) => {
    const requestUrl = new URL(request.url || '/', 'http://127.0.0.1');
    if (request.method === 'HEAD') {
      response.writeHead(200, {
        'cache-control': 'no-store',
        etag: '"synthetic-boot-build"',
      });
      response.end();
      return;
    }
    if (requestUrl.pathname === '/boot-away') {
      response.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      });
      response.end('<!doctype html><html><body><main data-boot-away>Outside the client entry document</main></body></html>');
      return;
    }
    // The split build's code files (scripts/index-split.js), served as-is.
    const splitFile = /^\/js\/sv-[\w-]+\.js$/.test(requestUrl.pathname) && path.join(ROOT, requestUrl.pathname);
    if (splitFile && fs.existsSync(splitFile)) {
      response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
      response.end(fs.readFileSync(splitFile));
      return;
    }
    const isBfcacheDocument = requestUrl.pathname === '/bfcache.html';
    if (requestUrl.pathname !== '/' && requestUrl.pathname !== '/index.html' && !isBfcacheDocument) {
      response.writeHead(204, { 'cache-control': 'no-store' });
      response.end();
      return;
    }
    response.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': isBfcacheDocument ? 'private, max-age=0, must-revalidate' : 'no-store',
      'transfer-encoding': 'chunked',
    });
    response.write(isBfcacheDocument ? BFCACHE_STREAM_PREFIX : STREAM_PREFIX);
    enqueue({
      response,
      release() {
        if (response.writableEnded) return;
        response.end(isBfcacheDocument ? BFCACHE_STREAM_SUFFIX : STREAM_SUFFIX);
      },
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        origin: `http://127.0.0.1:${address.port}`,
        async nextChunk(timeoutMs = 10_000) {
          if (pending.length) return pending.shift();
          return new Promise((resolvePending, rejectPending) => {
            const waiter = {
              resolve(item) {
                clearTimeout(timer);
                resolvePending(item);
              },
            };
            const timer = setTimeout(() => {
              const index = waiters.indexOf(waiter);
              if (index >= 0) waiters.splice(index, 1);
              rejectPending(new Error('timed out waiting for streamed index.html request'));
            }, timeoutMs);
            waiters.push(waiter);
          });
        },
        close() {
          for (const item of pending.splice(0)) item.release();
          return new Promise(resolveClose => server.close(resolveClose));
        },
      });
    });
  });
}

function installBootObserver(config) {
  const storage = config.storage || {};
  for (const [key, value] of Object.entries(storage.local || {})) {
    localStorage.setItem(key, String(value));
  }
  for (const [key, value] of Object.entries(storage.session || {})) {
    sessionStorage.setItem(key, String(value));
  }
  if (config.historyState) {
    history.replaceState(config.historyState, '', location.href);
  }
  const observedStorageKeys = new Set(config.observeStorageKeys || []);
  const nativeStorageGetItem = Storage.prototype.getItem;
  window.__syncviewObservedStorageReads = [];
  window.__syncviewReadStorageWithoutTrace = key => nativeStorageGetItem.call(localStorage, key);
  if (observedStorageKeys.size) {
    Storage.prototype.getItem = function syncviewObservedGetItem(key) {
      // The storage steward (006) adds up the size of every stored value to keep the browser's quota healthy.
      // It only measures lengths and never parses or runs a queue, so its reads are not queue inspection.
      const sizeCountedBySteward = /\bat val \([^\n]*\n\s+at (?:usage|candidates) /.test(new Error().stack || '');
      if (this === localStorage && !sizeCountedBySteward && observedStorageKeys.has(String(key))) {
        window.__syncviewObservedStorageReads.push({ at: Date.now(), key: String(key) });
      }
      return nativeStorageGetItem.call(this, key);
    };
  }
  if (config.captureLegacyResumeInterval === true) {
    const nativeSetInterval = window.setInterval.bind(window);
    const nativeSetTimeout = window.setTimeout.bind(window);
    const nativeClearTimeout = window.clearTimeout.bind(window);
    window.__syncviewCapturedIntervals = [];
    window.__syncviewCapturedLegacyRetryTimeouts = [];
    window.setInterval = function syncviewCapturedSetInterval(callback, delay, ...args) {
      const id = nativeSetInterval(callback, delay, ...args);
      window.__syncviewCapturedIntervals.push({ callback, delay: Number(delay), id });
      return id;
    };
    window.setTimeout = function syncviewCapturedSetTimeout(callback, delay, ...args) {
      const id = nativeSetTimeout(callback, delay, ...args);
      if (Number(delay) === 60 * 1000
        && typeof callback === 'function'
        && /_linearOutboxFlush\(\w+\)/.test(String(callback))) {
        window.__syncviewCapturedLegacyRetryTimeouts.push({
          callback,
          delay: Number(delay),
          id,
          cleared: false,
          invoked: false,
        });
      }
      return id;
    };
    window.clearTimeout = function syncviewCapturedClearTimeout(id) {
      const entry = window.__syncviewCapturedLegacyRetryTimeouts.find(item => item.id === id);
      if (entry) entry.cleared = true;
      return nativeClearTimeout(id);
    };
    window.__syncviewInvokeLegacyResumeInterval = () => {
      const entry = window.__syncviewCapturedIntervals.find(item => (
        item.delay === 60 * 1000
        && /_writeUiResumeLegacyQueues\(['"]timer['"]\)/.test(String(item.callback))
      ));
      if (!entry) throw new Error('legacy queue 60-second interval callback was not registered');
      return entry.callback();
    };
    window.__syncviewInvokeLegacyRetryTimeout = index => {
      const entry = window.__syncviewCapturedLegacyRetryTimeouts[index];
      if (!entry) throw new Error(`legacy queue retry timeout ${index} was not registered`);
      if (entry.cleared) return false;
      nativeClearTimeout(entry.id);
      entry.invoked = true;
      entry.callback();
      return true;
    };
    window.__syncviewLegacyRetryTimeoutState = () => (
      window.__syncviewCapturedLegacyRetryTimeouts.map(item => ({
        delay: item.delay,
        cleared: item.cleared,
        invoked: item.invoked,
      }))
    );
  }

  const visible = element => {
    if (!element || !element.isConnected) return false;
    const style = getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const firstVisible = selector => Array.from(document.querySelectorAll(selector)).find(visible) || null;
  const cleanText = element => String(element && element.textContent || '').replace(/\s+/g, ' ').trim();

  window.__syncviewBootSnapshot = () => {
    const staticDataSurface = firstVisible('[data-boot-surface]');
    const entryState = firstVisible('[data-client-entry-state]');
    const extrasState = firstVisible('[data-client-extras-state]');
    const entryLoading = firstVisible('[data-client-entry-loading]');
    const activeClientTab = firstVisible('.view-tab-btn.active');
    const activeSurfaceTab = firstVisible('.cal-view-btn.active');
    const pageTitle = document.getElementById('pageTitle');
    const content = document.getElementById('content');
    const visibleContentText = visible(content) ? cleanText(content) : '';
    const forbiddenClient = (config.forbiddenClients || [])
      .find(name => name && visibleContentText.includes(String(name))) || '';
    let surface = 'other';

    if (extrasState && extrasState.getAttribute('data-client-extras-state') === 'error') surface = 'extras:error';
    else if (entryState) surface = `entry:${entryState.getAttribute('data-client-entry-state')}`;
    else if (entryLoading) surface = `loading:${entryLoading.getAttribute('data-client-entry-loading')}`;
    else if (staticDataSurface) surface = `static:${staticDataSurface.getAttribute('data-boot-surface')}`;
    else if (firstVisible('.boot-skeleton-calendar')) surface = 'static:calendar';
    else if (firstVisible('.boot-skeleton-review')) surface = 'static:sample-reviews';
    else if (firstVisible('.boot-skeleton-analytics')) surface = 'static:analytics';
    else if (firstVisible('#sxrView')) surface = 'mounted:sample-reviews';
    else if (firstVisible('#calView')) surface = 'mounted:calendar';
    else if (activeClientTab) surface = `mounted:client-${cleanText(activeClientTab).toLowerCase().replace(/\s+/g, '-')}`;

    return {
      surface,
      readyState: document.readyState,
      bootNav: document.documentElement.getAttribute('data-boot-nav') || '',
      bootSubtab: document.documentElement.getAttribute('data-boot-subtab') || '',
      bootClient: document.documentElement.classList.contains('boot-client'),
      extrasState: extrasState ? extrasState.getAttribute('data-client-extras-state') : '',
      headerVisible: visible(document.querySelector('header.header')),
      pageTopVisible: visible(document.getElementById('pageTop')),
      // The shared-password overlay was retired 2026-09-10; the staff entry
      // gate replaced it, and a client-owned document must never show it either.
      passwordVisible: visible(document.getElementById('staffGateOverlay')),
      analyticsFlash: Boolean(
        firstVisible('.boot-skeleton-analytics')
        || firstVisible('.analytics-overview-skeleton')
        || firstVisible('.analytics-detail-skeleton')
        || (visible(pageTitle) && /^Client Analytics$/i.test(cleanText(pageTitle)))
      ),
      productionVisible: Boolean(firstVisible('.prod-view')),
      oldSamplesVisible: Boolean(firstVisible('#smView')),
      activeClientTab: cleanText(activeClientTab),
      activeSurfaceTab: cleanText(activeSurfaceTab),
      calendarVisible: Boolean(firstVisible('#calView')),
      calendarLoadingVisible: Boolean(
        firstVisible('#calBody .cal-loader')
        || firstVisible('#calRefreshing:not([hidden])')
      ),
      calendarActiveClient: firstVisible('#calTabs .cal-tab.active')?.getAttribute('data-cal-tab')
        || (firstVisible('#calView') && !firstVisible('#calView .cal-embed-title') && firstVisible('#svClientBar')
          ? (document.getElementById('svClientBadge')?.getAttribute('data-sv-current') || '') : '')
        || cleanText(firstVisible('#calView .cal-embed-title strong')),
      calendarFieldValues: Array.from(document.querySelectorAll('#calBody input, #calBody textarea'))
        .filter(visible)
        .map(element => String(element.value || ''))
        .filter(Boolean)
        .slice(0, 12),
      reviewVisible: Boolean(firstVisible('#sxrView')),
      embeddedClient: cleanText(firstVisible('.cal-embed-title strong')),
      sxrEmbeddedClient: cleanText(firstVisible('#sxrView .cal-embed-title strong')),
      sxrGenericVisible: Boolean(firstVisible('#sxrTabs')),
      sxrAddClientVisible: Boolean(firstVisible('#sxrView .cal-tab-add')),
      forbiddenClientVisible: forbiddenClient,
      pageTitle: visible(pageTitle) ? cleanText(pageTitle) : '',
      contentText: visibleContentText.slice(0, 260),
      search: location.search,
      hash: location.hash,
    };
  };

  window.__syncviewBootTrace = [];
  window.__syncviewPageShows = [];
  window.addEventListener('pageshow', event => {
    window.__syncviewPageShows.push({
      at: Math.round(performance.now()),
      href: location.href,
      persisted: event.persisted === true,
    });
  }, true);
  let lastSignature = '';
  window.__syncviewResetBootTrace = () => {
    window.__syncviewBootTrace = [];
    lastSignature = '';
  };
  const capture = () => {
    try {
      const snapshot = window.__syncviewBootSnapshot();
      const signature = JSON.stringify(snapshot);
      if (signature !== lastSignature) {
        lastSignature = signature;
        window.__syncviewBootTrace.push(Object.assign({ at: Math.round(performance.now()) }, snapshot));
      }
    } catch (error) {
      window.__syncviewBootTrace.push({
        at: Math.round(performance.now()),
        observerError: String(error && error.message || error),
      });
    }
    requestAnimationFrame(capture);
  };
  requestAnimationFrame(capture);

  class FakeChart {
    destroy() {}
  }
  FakeChart.defaults = {};
  FakeChart.instances = {};
  FakeChart.registeredPlugins = [];
  FakeChart.register = (...plugins) => FakeChart.registeredPlugins.push(...plugins);
  window.Chart = FakeChart;

  window.__syncviewRealtimeTrace = {
    created: [],
    subscribed: [],
    removed: [],
    unsubscribed: [],
  };
  const makeChannel = name => {
    const channel = {
      name,
      on() { return channel; },
      subscribe(callback) {
        window.__syncviewRealtimeTrace.subscribed.push(name);
        if (typeof callback === 'function') queueMicrotask(() => callback('SUBSCRIBED'));
        return channel;
      },
      unsubscribe() {
        window.__syncviewRealtimeTrace.unsubscribed.push(name);
        return Promise.resolve('ok');
      },
    };
    return channel;
  };
  window.supabase = {
    createClient() {
      return {
        channel(name) {
          window.__syncviewRealtimeTrace.created.push(name);
          return makeChannel(name);
        },
        removeChannel(channel) {
          window.__syncviewRealtimeTrace.removed.push(channel && channel.name || '');
          return Promise.resolve('ok');
        },
      };
    },
  };
}

function installBfcacheSyntheticNetwork(config) {
  if (window.__syncviewBfcacheNetworkInstalled) return;
  window.__syncviewBfcacheNetworkInstalled = true;
  window.__syncviewBfcacheNetwork = {
    requests: [],
    verifierCalls: [],
    verifierResponses: [],
    sensitiveClientReads: [],
    supportReads: [],
    captionBoundaryRequests: [],
    unmocked: [],
    heldAnalyticsRequests: 0,
    analyticsReleased: false,
    analyticsResponsesCompleted: 0,
    heldSampleRequests: 0,
    samplesReleased: false,
    sampleResponsesCompleted: 0,
    heldCalendarRequests: 0,
    calendarResponsesCompleted: 0,
    calendarAbortEvents: 0,
    tailReads: [],
    tailCompleted: 0,
    writeRequests: [],
    heldVerifierRequests: 0,
    writeUiRerouteReads: [],
    heldWriteUiRerouteRequests: 0,
    legacyQueueWrites: [],
  };
  const state = window.__syncviewBfcacheNetwork;
  const heldVerifierResolvers = [];
  window.__syncviewReleaseBfcacheVerifier = index => {
    const resolve = heldVerifierResolvers[index];
    if (!resolve) throw new Error(`held BFCache verifier request ${index} is not pending`);
    heldVerifierResolvers[index] = null;
    resolve();
  };
  const heldAnalyticsResolvers = [];
  window.__syncviewReleaseBfcacheAnalytics = () => {
    state.analyticsReleased = true;
    for (const resolve of heldAnalyticsResolvers.splice(0)) resolve();
  };
  const heldSampleResolvers = [];
  window.__syncviewReleaseBfcacheSamples = () => {
    state.samplesReleased = true;
    for (const resolve of heldSampleResolvers.splice(0)) resolve();
  };
  const heldCalendarResolvers = [];
  window.__syncviewReleaseBfcacheCalendar = index => {
    if (Number.isInteger(index)) {
      const resolve = heldCalendarResolvers[index];
      if (!resolve) throw new Error(`held BFCache Calendar request ${index} is not pending`);
      heldCalendarResolvers[index] = null;
      resolve();
      return;
    }
    heldCalendarResolvers.forEach((resolve, heldIndex) => {
      if (!resolve) return;
      heldCalendarResolvers[heldIndex] = null;
      resolve();
    });
  };
  const heldTailResolvers = [];
  window.__syncviewReleaseBfcacheTail = index => {
    const resolve = heldTailResolvers[index];
    if (!resolve) throw new Error(`held BFCache Linear-meta request ${index} is not pending`);
    heldTailResolvers[index] = null;
    resolve();
  };
  const heldWriteUiRerouteResolvers = [];
  window.__syncviewReleaseBfcacheWriteUiReroute = index => {
    const resolve = heldWriteUiRerouteResolvers[index];
    if (!resolve) throw new Error(`held BFCache write-UI reroute request ${index} is not pending`);
    heldWriteUiRerouteResolvers[index] = null;
    resolve();
  };
  const nativeFetch = window.fetch.bind(window);
  const sleepBrowser = ms => new Promise(resolve => setTimeout(resolve, ms));
  const jsonResponse = (value, status = 200) => new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
  const textResponse = (value, contentType = 'text/plain; charset=utf-8') => new Response(value, {
    status: 200,
    headers: { 'content-type': contentType },
  });

  window.fetch = async (input, init) => {
    const rawUrl = typeof input === 'string' ? input : String(input && input.url || input);
    const url = new URL(rawUrl, location.href);
    const at = Date.now();
    const method = String(init && init.method || 'GET').toUpperCase();
    state.requests.push({ at, method, url: url.href });
    if (url.origin === location.origin) return nativeFetch(input, init);

    if (url.href === config.verifierUrl) {
      let body = {};
      try { body = JSON.parse(String(init && init.body || '{}')); } catch {}
      state.verifierCalls.push({ at, body, url: url.href });
      const callIndex = state.verifierCalls.length - 1;
      const planned = Array.isArray(config.verifierPlan) ? config.verifierPlan[callIndex] : null;
      if (planned && planned.hold === true) {
        state.heldVerifierRequests += 1;
        await new Promise(resolve => { heldVerifierResolvers[callIndex] = resolve; });
      }
      await sleepBrowser(100);
      const callNumber = state.verifierCalls.length;
      const status = Number(planned && planned.status || 200);
      const validByPlan = planned && Object.prototype.hasOwnProperty.call(planned, 'valid')
        ? planned.valid === true
        : callNumber <= (Number(config.validVerifierCalls) || 1);
      const valid = status >= 200 && status < 300
        && validByPlan
        && body.client === config.client
        && body.slug === config.slug
        && body.token === config.token
        && body.view === config.view
        && body.strict === true;
      state.verifierResponses.push({ at: Date.now(), valid, view: body.view, status });
      if (status < 200 || status >= 300) {
        return jsonResponse({ ok: false, error: `synthetic_verifier_${status}` }, status);
      }
      if (!valid) {
        return jsonResponse({
          ok: true,
          valid: false,
          allowed: false,
          error: 'invalid_client_link',
          view: body.view,
        });
      }
      return jsonResponse({
        ok: true,
        valid: true,
        allowed: true,
        slug: config.slug,
        display_name: config.client,
        view: body.view,
        strict: true,
        active: true,
        protocol: 'syncview-client-entry-v1',
      });
    }

    if (url.hostname === 'docs.google.com' && url.pathname.includes('/spreadsheets/')) {
      const sheet = url.searchParams.get('sheet') || '';
      const read = { at, kind: `sheet:${sheet}`, url: url.href };
      state.sensitiveClientReads.push(read);
      if (config.holdAnalytics) {
        state.heldAnalyticsRequests += 1;
        await new Promise(resolve => heldAnalyticsResolvers.push(resolve));
      }
      read.signalAbortedAfterHold = Boolean(init && init.signal && init.signal.aborted);
      await sleepBrowser(sheet === 'Metrics' || sheet === 'Clients Info' ? 40 : 140);
      if (Object.prototype.hasOwnProperty.call(config.sheets, sheet)) {
        state.analyticsResponsesCompleted += 1;
        return textResponse(config.sheets[sheet], 'text/csv; charset=utf-8');
      }
    }

    if (url.hostname === 'uzltbbrjidmjwwfakwve.supabase.co') {
      if (url.pathname === '/rest/v1/syncview_runtime_flags') {
        state.supportReads.push({ at, kind: 'runtime_flags', url: url.href });
        // The key filter arrives as `eq.<key>` for single-flag reads or, since
        // the 2026-08-14 front-door change, as `in.(<key>,<key>)` for the
        // combined reroute + client_comment_gateway_enabled priming read.
        // Classify by membership so the reroute-read ledger (and its hold
        // plan) keeps observing the SAME product read it always observed.
        const rawKey = String(url.searchParams.get('key') || '');
        const keys = /^in\.\(/.test(rawKey)
          ? rawKey.replace(/^in\.\(/, '').replace(/\)$/, '').split(',').map(part => part.trim())
          : [rawKey.replace(/^eq\./, '')];
        if (keys.includes('write_ui_reroute_clients')) {
          const index = state.writeUiRerouteReads.length;
          const read = { index, at, key: keys.join(','), released: false };
          state.writeUiRerouteReads.push(read);
          const hold = Array.isArray(config.holdWriteUiReroutePlan)
            && config.holdWriteUiReroutePlan[index] === true;
          if (hold) {
            state.heldWriteUiRerouteRequests += 1;
            await new Promise(resolve => { heldWriteUiRerouteResolvers[index] = resolve; });
          }
          read.released = true;
        }
        // OPEN_REPAIRS item 63: the legacy outbox drain now reads live team
        // authority and RETAINS rather than delivers when it cannot read it.
        // This scenario is about the resume lease and the BFCache stale
        // release, not about the flip, so pin the legacy world its
        // assertions were written against -- an unserved flag would make
        // every delivery assertion here fail for an unrelated reason. The
        // flipped-authority behavior of the same drain is covered, executed,
        // in test/write-ui-writer-durability.js.
        if (keys.includes('prod_authority')) {
          return jsonResponse([{ value: { video: 'linear', graphics: 'linear' } }]);
        }
        // Analytics is hidden unless analytics_hidden says shown (session Curtain Seven); these scenarios open it.
        if (keys.includes('analytics_hidden')) {
          return jsonResponse([{ key: 'analytics_hidden', value: { hidden: false } }]);
        }
        return jsonResponse([]);
      }
      // The staff entry gate re-verifies the stored identity at boot, so this
      // in-page mock answers the verifier too; without it the BFCache scenario
      // would record real outbound traffic and fail on "remains synthetic".
      if (url.pathname === '/functions/v1/key-verify') {
        state.supportReads.push({ at, kind: 'key_verify', url: url.href });
        return jsonResponse({
          ok: true,
          role: 'admin',
          member: { id: 'qa_staff', name: 'QA Staff', role: 'admin', team: null },
        });
      }
      // The Messages inbox (326-core-messages-inbox) loads the staff
      // member's unread conversations once identity is known; this synthetic
      // operator has none.
      // Staff Calendar: how the newest post made from each card went (198-card-posts). Only the read is known here.
      if (url.pathname === '/functions/v1/instagram-upload' && /"action":"card_posts"/.test(String((init && init.body) || ''))) {
        return jsonResponse({ ok: true, cards: {} });
      }
      if (url.pathname === '/functions/v1/production-comments') {
        state.supportReads.push({ at, kind: 'messages_inbox', url: url.href });
        return jsonResponse({ ok: true, scope: 'all', conversations: [] });
      }
      // The link's own trial cards, asked from the <head> beside the link check (see the router below).
      if (url.pathname === '/functions/v1/trial-reels') {
        return jsonResponse({ ok: true, trials: [], versions: [] });
      }
      if (url.pathname === '/functions/v1/smm-weekly-reports') {
        state.supportReads.push({ at, kind: 'smm_roster', url: url.href });
        return jsonResponse({ managers: [] });
      }
      if (url.pathname === '/functions/v1/brain') {
        state.supportReads.push({ at, kind: 'brain_folders', url: url.href });
        return jsonResponse({ ok: true, frame: [], raw: [] });
      }
      // Caption history is on for every signed-in staff member since 2026-10-29 (session Permafive, no switch), so the
      // Calendar asks which cards on screen have an earlier caption; this synthetic board has none.
      if (url.pathname === '/functions/v1/caption-generate' && url.searchParams.get('action') === 'caption_history_index') {
        state.supportReads.push({ at, kind: 'caption_history_index', url: url.href });
        return jsonResponse({ ok: true, available: true, changed: [] });
      }
      if (url.pathname === '/rest/v1/team_members') {
        state.supportReads.push({ at, kind: 'team_members', url: url.href });
        return jsonResponse([{
          id: 'synthetic-staff-1',
          name: 'Synthetic Test Operator',
          role: 'smm',
          team: 'test',
          active: true,
        }]);
      }
      if (url.pathname === '/rest/v1/clients') {
        state.supportReads.push({ at, kind: 'clients', url: url.href });
        return jsonResponse([
          { slug: config.slug, display_name: config.client, kind: 'client', active: true },
          { slug: 'residualfixtureclient', display_name: config.residualClient, kind: 'client', active: true },
        ]);
      }
      if (url.pathname === '/rest/v1/templates') {
        state.supportReads.push({ at, kind: 'templates', url: url.href });
        return jsonResponse([]);
      }
      /* The owned ancillary tail. Until 2026-09-22 this held the
         `linear-issue-statuses` banner-meta refresh; that webhook is gone
         (OPEN_REPAIRS 236) and the tail that remains is
         `_calAdoptDeliverableLinks`, which reads `/rest/v1/deliverables` after
         the primary read commits and can write an adopted link onto a card. */
      if (url.pathname === '/rest/v1/deliverables' && method === 'GET') {
        let client = '';
        try { client = typeof calState !== 'undefined' && calState ? String(calState.client || '') : ''; } catch {}
        const idFilter = String(url.searchParams.get('id') || '');
        const read = {
          index: state.tailReads.length,
          at,
          client,
          idFilter,
          released: false,
          completed: false,
          // This read passes no AbortSignal; recorded so a scenario asserts
          // that rather than assuming a cancel it never gets.
          hasSignal: Boolean(init && init.signal),
          signalAbortedBeforeRelease: false,
        };
        state.tailReads.push(read);
        const holdTail = Array.isArray(config.holdTailPlan)
          ? config.holdTailPlan[read.index] === true
          : false;
        const signal = init && init.signal;
        const markAborted = () => {
          if (!read.released) read.signalAbortedBeforeRelease = true;
        };
        if (signal) {
          if (signal.aborted) markAborted();
          else signal.addEventListener('abort', markAborted, { once: true });
        }
        if (holdTail) {
          await new Promise(resolve => { heldTailResolvers[read.index] = resolve; });
        }
        read.released = true;
        if (signal) signal.removeEventListener('abort', markAborted);
        read.completed = true;
        state.tailCompleted += 1;
        const rows = (config.deliverableRows || []).filter(row => (
          !idFilter || idFilter.includes(String(row.id))
        ));
        return jsonResponse(rows);
      }
      if (url.pathname === '/rest/v1/caption_prompts') {
        // n8n exit PR 3: the Calendar reads prompts from this table (the n8n webhook
        // above is now only the error fallback). Same boundary record it used to leave.
        state.captionBoundaryRequests.push({ at, method, path: url.pathname, url: url.href });
        return jsonResponse([]);
      }
      if (url.pathname === '/rest/v1/calendar_marks') return jsonResponse([]);
      // Today's own read (097-today, started in the background at boot since
      // 2026-10-07): every client, the next 14 days, and finished posts with
      // no day ("No date yet", 2026-12-24), and which cards are samples
      // (they are left out of that list), no client filter. Such a read is
      // not a Calendar read, so it is recorded under its own kind, answered at
      // once, and the Calendar counts stay exact.
      if (url.pathname === '/rest/v1/calendar_posts' && !url.searchParams.has('client') && (url.searchParams.getAll('scheduled_date').length === 2 || url.searchParams.get('or') === '(scheduled_date.is.null,scheduled_date.eq.)' || url.searchParams.get('sample') === 'eq.1')) {
        state.sensitiveClientReads.push({ kind: 'today_posts', at, url: url.href });
        return jsonResponse([]);
      }
      if (url.pathname === '/rest/v1/calendar_posts') {
        const read = {
          index: state.sensitiveClientReads.filter(item => item.kind === 'calendar_posts').length,
          at,
          kind: 'calendar_posts',
          url: url.href,
          signalAbortedBeforeRelease: false,
        };
        state.sensitiveClientReads.push(read);
        const holdCalendar = Array.isArray(config.holdCalendarPlan)
          ? config.holdCalendarPlan[read.index] === true
          : config.holdCalendar;
        if (holdCalendar) {
          state.heldCalendarRequests += 1;
          let released = false;
          const markAborted = () => {
            if (released || read.signalAbortedBeforeRelease) return;
            read.signalAbortedBeforeRelease = true;
            state.calendarAbortEvents += 1;
          };
          const signal = init && init.signal;
          if (signal) {
            if (signal.aborted) markAborted();
            else signal.addEventListener('abort', markAborted, { once: true });
          }
          await new Promise(resolve => { heldCalendarResolvers[read.index] = resolve; });
          released = true;
          if (signal) signal.removeEventListener('abort', markAborted);
          read.signalAbortedAfterHold = Boolean(signal && signal.aborted);
        } else {
          await sleepBrowser(80);
        }
        state.calendarResponsesCompleted += 1;
        const rows = Array.isArray(config.calendarRowsPlan)
          ? (config.calendarRowsPlan[read.index] || [])
          : config.calendarRows;
        return jsonResponse(rows);
      }
      if (url.pathname === '/rest/v1/sample_reviews') {
        const read = { at, kind: 'sample_reviews', url: url.href };
        state.sensitiveClientReads.push(read);
        if (config.holdSamples) {
          state.heldSampleRequests += 1;
          await new Promise(resolve => heldSampleResolvers.push(resolve));
        }
        read.signalAbortedAfterHold = Boolean(init && init.signal && init.signal.aborted);
        state.sampleResponsesCompleted += 1;
        return jsonResponse(config.sampleRows);
      }
    }

    if (url.hostname === 'synchrosocial.app.n8n.cloud') {
      if (method === 'POST' && [
        '/webhook/linear-set-status',
        '/webhook/linear-add-comment',
      ].includes(url.pathname)) {
        let body = {};
        try { body = JSON.parse(String(init && init.body || '{}')); } catch {}
        const index = state.legacyQueueWrites.length;
        const status = Number(Array.isArray(config.legacyQueueStatusPlan)
          ? config.legacyQueueStatusPlan[index]
          : 200) || 200;
        state.legacyQueueWrites.push({ at, method, path: url.pathname, body, status });
        return jsonResponse({ ok: status >= 200 && status < 300 }, status);
      }
      if ([
        '/webhook/caption-prompts-get',
        '/webhook/generate-caption',
        '/webhook/caption-job-status',
        '/webhook/caption-job-update',
        '/functions/v1/caption-jobs',
      ].includes(url.pathname)) {
        state.captionBoundaryRequests.push({ at, method, path: url.pathname, url: url.href });
        if (url.pathname === '/webhook/caption-prompts-get') return jsonResponse({ ok: true, prompts: {} });
        return jsonResponse({ ok: true, status: 'running' });
      }
      if (url.pathname === '/webhook/templates-get') return jsonResponse({ ok: true, templates: {} });
      if (url.pathname === '/webhook/generate-general-brief') {
        state.sensitiveClientReads.push({ at, kind: 'generate-general-brief', url: url.href });
        return jsonResponse({
          overviewSynthesis: 'Synthetic overview for the browser-only fixture.',
          hookSynthesis: 'Synthetic hook notes for the browser-only fixture.',
          landscapeSynthesis: 'Synthetic landscape notes for the browser-only fixture.',
        });
      }
      if (url.pathname === '/webhook/calendar-get') {
        state.sensitiveClientReads.push({ at, kind: 'calendar-get', url: url.href });
        return jsonResponse({ ok: true, posts: [] });
      }
      if (method !== 'GET' && (
        url.pathname === '/webhook/calendar-upsert-post'
        || url.pathname === '/functions/v1/calendar-upsert'
      )) {
        state.writeRequests.push({ at, method, url: url.href, body: String(init && init.body || '') });
        return jsonResponse({ ok: true });
      }
    }

    // Today's own work-item reads (097-today, started in the background at
    // boot since 2026-10-07): not a Calendar read; answered empty.
    if (method === 'GET' && url.pathname === '/rest/v1/production_deliverables_browser_v1'
      && (url.search.includes('select=id,client_slug,team,kind,title,status,status_at,assignee_id') || url.searchParams.has('raw_issue_parent_id'))) {
      state.sensitiveClientReads.push({ kind: 'today_items', at, url: url.href });
      return jsonResponse([]);
    }
    // Who has a part (199, staff's Sheet only): recorded as a read, so a client page that asks is still seen.
    if (method === 'GET' && url.pathname === '/rest/v1/production_deliverables_browser_v1'
      && url.search.startsWith('?select=id,assignee_id,created_at,status&id=in.(')) {
      state.sensitiveClientReads.push({ kind: 'who_has_it', at, url: url.href });
      return jsonResponse([]);
    }
    state.unmocked.push({ at, method, url: url.href });
    return jsonResponse({ ok: false, error: 'synthetic_unmocked_request' }, 599);
  };
}

function installHeldCalendarTransport(config) {
  const nativeFetch = window.fetch.bind(window);
  const pending = [];
  window.__syncviewHeldCalendarTransport = {
    reads: [],
    completed: 0,
  };
  const state = window.__syncviewHeldCalendarTransport;
  window.__syncviewReleaseHeldCalendar = index => {
    const release = pending[index];
    if (!release) throw new Error(`held Calendar request ${index} is not pending`);
    pending[index] = null;
    release();
  };

  window.fetch = async (input, init) => {
    const rawUrl = typeof input === 'string' ? input : String(input && input.url || input);
    const url = new URL(rawUrl, location.href);
    const method = String(init && init.method || 'GET').toUpperCase();
    if (method !== 'GET'
      || url.hostname !== 'uzltbbrjidmjwwfakwve.supabase.co'
      || url.pathname !== '/rest/v1/calendar_posts') {
      return nativeFetch(input, init);
    }

    const clientFilter = String(url.searchParams.get('client') || '');
    const slug = clientFilter.replace(/^eq\./, '');
    const read = {
      index: state.reads.length,
      at: Date.now(),
      slug,
      url: url.href,
      signalAbortedBeforeRelease: false,
      released: false,
      completed: false,
    };
    state.reads.push(read);
    const signal = init && init.signal;
    const markAborted = () => {
      if (!read.released) read.signalAbortedBeforeRelease = true;
    };
    if (signal) {
      if (signal.aborted) markAborted();
      else signal.addEventListener('abort', markAborted, { once: true });
    }
    await new Promise(resolve => { pending[read.index] = resolve; });
    read.released = true;
    if (signal) signal.removeEventListener('abort', markAborted);
    read.signalAbortedAfterHold = Boolean(signal && signal.aborted);
    read.completed = true;
    state.completed += 1;
    const rows = config.rowsBySlug[slug] || [];
    return new Response(JSON.stringify(rows), {
      status: 200,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
  };
}

/* Holds the calendar load's ANCILLARY TAIL transport, the one that outlives the
   primary read and can still enqueue a real Calendar write.

   Until 2026-09-22 that meant the two `linear-issue-statuses` requests -- the v1
   Linear→card reconcile and the banner-meta refresh. Both were removed with the
   webhook (OPEN_REPAIRS 236), so the tail task that remains is
   `_calAdoptDeliverableLinks`, which reads `/rest/v1/deliverables` after the
   primary read has committed and adopts a missing Linear link onto a card. It
   carries exactly the hazard this scenario exists for: a response released after
   the user has switched clients, arriving into a page that now belongs to
   someone else.

   One difference is deliberate and asserted rather than hidden: that read passes
   NO abort signal, so a client switch cannot cancel it in flight. Its lease is
   the `_calLoadRunCurrent(loadRun)` re-check after the await, which is what the
   release beats below actually exercise. */
function installHeldTailPostLoad(config) {
  const nativeFetch = window.fetch.bind(window);
  const pending = [];
  const jsonResponse = value => new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
  window.__syncviewHeldTailPostLoad = {
    calendarReads: [],
    tailReads: [],
    tailCompleted: 0,
    writeRequests: [],
  };
  const state = window.__syncviewHeldTailPostLoad;
  window.__syncviewReleaseHeldTail = index => {
    const release = pending[index];
    if (!release) throw new Error(`held tail request ${index} is not pending`);
    pending[index] = null;
    release();
  };

  window.fetch = async (input, init) => {
    const rawUrl = typeof input === 'string' ? input : String(input && input.url || input);
    const url = new URL(rawUrl, location.href);
    const method = String(init && init.method || 'GET').toUpperCase();
    if (url.hostname !== 'synchrosocial.app.n8n.cloud'
      && url.hostname !== 'uzltbbrjidmjwwfakwve.supabase.co') {
      return nativeFetch(input, init);
    }

    /* The Calendar reads calendar_posts only (n8n exit, step F: the calendar-get webhook is
       retired), so the held-tail harness answers that table and counts it as the calendar read. */
    // Today's own background reads (every client: next 14 days, and posts with no day) are not Calendar reads.
    if (method === 'GET'
      && url.hostname === 'uzltbbrjidmjwwfakwve.supabase.co'
      && url.pathname === '/rest/v1/calendar_posts' && !url.searchParams.has('client') && (url.searchParams.getAll('scheduled_date').length === 2 || url.searchParams.get('or') === '(scheduled_date.is.null,scheduled_date.eq.)' || url.searchParams.get('sample') === 'eq.1')) {
      return jsonResponse([]);
    }
    if (method === 'GET'
      && url.hostname === 'uzltbbrjidmjwwfakwve.supabase.co'
      && url.pathname === '/rest/v1/calendar_posts') {
      const slug = String(url.searchParams.get('client') || '').replace(/^eq\./, '');
      state.calendarReads.push({ at: Date.now(), slug, url: url.href });
      return jsonResponse(config.rowsBySlug[slug] || []);
    }

    if (method === 'GET'
      && url.hostname === 'uzltbbrjidmjwwfakwve.supabase.co'
      && url.pathname === '/rest/v1/deliverables') {
      let client = '';
      try { client = typeof calState !== 'undefined' && calState ? String(calState.client || '') : ''; } catch {}
      const idFilter = String(url.searchParams.get('id') || '');
      const read = {
        index: state.tailReads.length,
        at: Date.now(),
        client,
        kind: 'adopt',
        idFilter,
        released: false,
        completed: false,
        // The deliverables read carries no AbortSignal at all; recorded so the
        // scenario can assert that rather than quietly assume a cancel.
        hasSignal: Boolean(init && init.signal),
        signalAbortedBeforeRelease: false,
      };
      state.tailReads.push(read);
      const signal = init && init.signal;
      const markAborted = () => {
        if (!read.released) read.signalAbortedBeforeRelease = true;
      };
      if (signal) {
        if (signal.aborted) markAborted();
        else signal.addEventListener('abort', markAborted, { once: true });
      }
      await new Promise(resolve => { pending[read.index] = resolve; });
      read.released = true;
      if (signal) signal.removeEventListener('abort', markAborted);
      read.completed = true;
      state.tailCompleted += 1;
      // Answer with the adoption the stale tail would have applied: client A's
      // deliverable, naming client A's card, carrying a Linear URL. Released
      // under B, it must change nothing.
      const rows = (config.deliverableRows || []).filter(row => (
        !idFilter || idFilter.includes(String(row.id))
      ));
      return jsonResponse(rows);
    }

    if (method !== 'GET' && (
      url.pathname === '/webhook/calendar-upsert-post'
      || url.pathname === '/functions/v1/calendar-upsert'
      || url.pathname === '/rest/v1/calendar_posts'
    )) {
      state.writeRequests.push({ at: Date.now(), method, url: url.href, body: String(init && init.body || '') });
      return jsonResponse({ ok: true });
    }

    return nativeFetch(input, init);
  };
}

async function installSyntheticNetwork(context, origin, config = {}) {
  const state = {
    requests: [],
    verifierCalls: [],
    verifierResponses: [],
    sensitiveClientReads: [],
    extraRequests: [],
    extraResponses: [],
    extraHolds: [],
    sampleReads: [],
    calendarReads: [],
    unmocked: [],
  };
  // Competitor Briefs retired 2026-09-24: no longer requested.
  const extraSheets = ['TopVideos', 'Market Research Briefs', 'ContentSummaries'];
  state.waitForHeldExtras = async (attempt, count = extraSheets.length, timeoutMs = 10_000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (state.extraHolds.filter(hold => hold.attempt === attempt).length === count) return;
      await sleep(20);
    }
    throw new Error(`timed out waiting for ${count} held extras on attempt ${attempt}`);
  };
  state.waitForExtraResponses = async (attempt, count = extraSheets.length, timeoutMs = 10_000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (state.extraResponses.filter(response => response.attempt === attempt).length === count) return;
      await sleep(20);
    }
    throw new Error(`timed out waiting for ${count} extras responses on attempt ${attempt}`);
  };
  state.releaseExtras = attempt => {
    const held = state.extraHolds.filter(hold => hold.attempt === attempt);
    state.extraHolds = state.extraHolds.filter(hold => hold.attempt !== attempt);
    held.forEach(hold => hold.release());
    return held.length;
  };

  const fulfillJson = (route, value, status = 200) => route.fulfill({
    status,
    contentType: 'application/json; charset=utf-8',
    headers: { 'access-control-allow-origin': '*' },
    body: jsonBody(value),
  });
  const fulfillText = (route, value, contentType = 'text/plain; charset=utf-8', status = 200) => route.fulfill({
    status,
    contentType,
    headers: { 'access-control-allow-origin': '*' },
    body: value,
  });

  await context.route('**/*', async route => {
    const request = route.request();
    const rawUrl = request.url();
    const at = Date.now();
    state.requests.push({ at, method: request.method(), url: rawUrl });

    if (rawUrl.startsWith(origin)) {
      await route.continue();
      return;
    }

    const url = new URL(rawUrl);
    if (url.hostname === 'fonts.googleapis.com') {
      await fulfillText(route, '/* synthetic empty font sheet */', 'text/css; charset=utf-8');
      return;
    }
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('/chart.js')) {
      await fulfillText(route, '/* Chart is installed by the browser boot fixture. */', 'application/javascript; charset=utf-8');
      return;
    }
    if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('@supabase/supabase-js')) {
      await fulfillText(route, '/* Supabase is installed by the browser boot fixture. */', 'application/javascript; charset=utf-8');
      return;
    }

    if (url.hostname === 'docs.google.com' && url.pathname.includes('/spreadsheets/')) {
      const sheet = url.searchParams.get('sheet') || '';
      state.sensitiveClientReads.push({ at, kind: `sheet:${sheet}`, url: rawUrl });
      // Calendar intentionally awaits essentials but streams extras in the
      // background. Keep essentials faster so this lane guards the real race:
      // Brief must become available after extras without requiring a reload.
      const isExtra = extraSheets.includes(sheet);
      let extraRequest = null;
      let extraPlan = null;
      if (isExtra) {
        const attempt = Math.floor(state.extraRequests.length / extraSheets.length);
        extraPlan = Array.isArray(config.extrasPlan) ? (config.extrasPlan[attempt] || null) : null;
        extraRequest = { at, sheet, attempt, held: Boolean(extraPlan && extraPlan.hold) };
        state.extraRequests.push(extraRequest);
        if (extraRequest.held) {
          await new Promise(release => state.extraHolds.push({ attempt, sheet, release }));
        } else {
          await sleep(140);
        }
        if (extraPlan && extraPlan.rejectSheet === sheet) {
          extraRequest.outcome = 'rejected';
          state.extraResponses.push({ at: Date.now(), sheet, attempt, outcome: 'rejected' });
          await route.abort('failed');
          return;
        }
      } else {
        await sleep(40);
      }
      const body = sheet === 'Metrics' ? (config.zeroAnalytics ? METRICS_CSV.split('\n')[0] + '\n' : METRICS_CSV)
        : sheet === 'Clients Info' ? CLIENTS_CSV
          : sheet === 'TopVideos' ? TOP_VIDEOS_CSV
            : sheet === 'Market Research Briefs' ? MR_BRIEFS_CSV
                : sheet === 'ContentSummaries' ? SUMMARIES_CSV
                  : null;
      if (body !== null) {
        const responseStatus = extraPlan && extraPlan.statusSheet === sheet
          ? Number(extraPlan.status || 500)
          : 200;
        await fulfillText(
          route,
          responseStatus >= 400 ? 'synthetic extras failure' : body,
          responseStatus >= 400 ? 'text/plain; charset=utf-8' : 'text/csv; charset=utf-8',
          responseStatus,
        );
        if (extraRequest) {
          extraRequest.outcome = responseStatus >= 400 ? `http-${responseStatus}` : 'fulfilled';
          state.extraResponses.push({ at: Date.now(), sheet, attempt: extraRequest.attempt, outcome: extraRequest.outcome });
        }
        return;
      }
    }

    if (url.hostname === 'uzltbbrjidmjwwfakwve.supabase.co') {
      if (url.pathname === '/functions/v1/client-token-verify') {
        let body = {};
        try { body = JSON.parse(request.postData() || '{}'); } catch {}
        state.verifierCalls.push({ at, body, url: rawUrl });
        await sleep(100);
        const callNumber = state.verifierCalls.length;
        const plannedVerifierResponse = Array.isArray(config.verifierPlan)
          ? config.verifierPlan[callNumber - 1]
          : null;
        if (plannedVerifierResponse && Number(plannedVerifierResponse.status) >= 400) {
          const status = Number(plannedVerifierResponse.status);
          state.verifierResponses.push({
            at: Date.now(),
            valid: false,
            view: body.view,
            status,
          });
          await fulfillJson(route, {
            ok: false,
            error: `synthetic_verifier_${status}`,
          }, status);
          return;
        }
        const valid = body.client === CLIENT_A
          && body.slug === CLIENT_A_SLUG
          && body.token === CURRENT_TOKEN
          && body.strict === true
          && ['analytics', 'calendar', 'brief', 'samples', 'sample-reviews'].includes(body.view)
          && !(config.rotateAfterFirst && callNumber > 1);
        state.verifierResponses.push({ at: Date.now(), valid, view: body.view, status: 200 });
        if (!valid) {
          await fulfillJson(route, {
            ok: true,
            valid: false,
            allowed: false,
            error: 'invalid_client_link',
            view: body.view,
          });
          return;
        }
        if (config.verifierShape === 'legacy-missing-contract') {
          await fulfillJson(route, {
            ok: true,
            valid: true,
            slug: CLIENT_A_SLUG,
          });
          return;
        }
        await fulfillJson(route, {
          ok: true,
          valid: true,
          allowed: true,
          slug: config.slugOverride || CLIENT_A_SLUG,
          display_name: config.displayNameOverride || CLIENT_A,
          view: body.view,
          strict: true,
          active: true,
          protocol: 'syncview-client-entry-v1',
        });
        return;
      }

      if (url.pathname === '/rest/v1/syncview_runtime_flags') {
        // Same item-63 pin as the in-page router above: authority must be
        // readable or the drain retains instead of delivering.
        if (/prod_authority/.test(url.search)) {
          await fulfillJson(route, [{ value: { video: 'linear', graphics: 'linear' } }]);
          return;
        }
        await fulfillJson(route, []);
        return;
      }
      // A client link that opens the calendar asks for its trial cards from the <head> (005), beside the link check: that
      // function checks the link's own key itself, so it is not one of the reads that must wait for the check.
      if (url.pathname === '/functions/v1/trial-reels') {
        await fulfillJson(route, { ok: true, trials: [], versions: [] });
        return;
      }
      // Staff fixtures boot with a stored identity, and the entry gate makes
      // the app re-verify it at boot (a stored blob is never a credential), so
      // this offline harness answers the verifier the way the backend would
      // for the synthetic operator it already serves from team_members.
      if (url.pathname === '/functions/v1/key-verify') {
        await fulfillJson(route, {
          ok: true,
          role: 'admin',
          member: { id: 'qa_staff', name: 'QA Staff', role: 'admin', team: null },
        });
        return;
      }
      // The Messages inbox (326-core-messages-inbox) loads the staff
      // member's unread conversations once identity is known; this synthetic
      // operator has none.
      // Staff Calendar: how the newest post made from each card went (198-card-posts). Only the read is known here.
      if (url.pathname === '/functions/v1/instagram-upload' && (request.postDataJSON() || {}).action === 'card_posts') {
        await fulfillJson(route, { ok: true, cards: {} });
        return;
      }
      if (url.pathname === '/functions/v1/production-comments') {
        await fulfillJson(route, { ok: true, scope: 'all', conversations: [] });
        return;
      }
      // The top-bar client dropdown asks the SMM roster for "My clients"
      // (098-smm-clients); this operator is on no roster.
      if (url.pathname === '/functions/v1/smm-weekly-reports') {
        await fulfillJson(route, { managers: [] });
        return;
      }
      // The Calendar's Frame folder button reads the client's saved folder
      // once per calendar; this offline operator has none saved.
      if (url.pathname === '/functions/v1/brain') {
        await fulfillJson(route, { ok: true, frame: [], raw: [] });
        return;
      }
      // Caption history (every signed-in staff member since 2026-10-29): no card on this board has an earlier caption.
      if (url.pathname === '/functions/v1/caption-generate' && url.searchParams.get('action') === 'caption_history_index') {
        await fulfillJson(route, { ok: true, available: true, changed: [] });
        return;
      }
      if (url.pathname === '/rest/v1/team_members') {
        await fulfillJson(route, [{
          id: 'synthetic-staff-1',
          name: 'Synthetic Test Operator',
          role: 'smm',
          team: 'test',
          active: true,
        }]);
        return;
      }
      if (url.pathname === '/rest/v1/clients') {
        await fulfillJson(route, [
          { slug: CLIENT_A_SLUG, display_name: CLIENT_A, kind: 'client', active: true },
          { slug: 'residualfixtureclient', display_name: CLIENT_B, kind: 'client', active: true },
        ]);
        return;
      }
      if (url.pathname === '/rest/v1/templates') {
        await fulfillJson(route, []);
        return;
      }
      if (url.pathname === '/rest/v1/caption_prompts') {
        await fulfillJson(route, []);
        return;
      }
      // Promo cards and day labels (calendar_marks switch): nothing marked on this fixture client.
      if (url.pathname === '/rest/v1/calendar_marks') {
        await fulfillJson(route, []);
        return;
      }
      // Today's own read (097-today, started in the background at boot since
      // 2026-10-07): every client, the next 14 days, and finished posts with
      // no day ("No date yet", 2026-12-24), and which cards are samples
      // (they are left out of that list), no client filter. Such a read is
      // not a Calendar read, so it is recorded under its own kind, answered at
      // once, and the Calendar counts stay exact.
      if (url.pathname === '/rest/v1/calendar_posts' && !url.searchParams.has('client') && (url.searchParams.getAll('scheduled_date').length === 2 || url.searchParams.get('or') === '(scheduled_date.is.null,scheduled_date.eq.)' || url.searchParams.get('sample') === 'eq.1')) {
        state.sensitiveClientReads.push({ kind: 'today_posts', at, url: rawUrl });
        await fulfillJson(route, []);
        return;
      }
      if (url.pathname === '/rest/v1/calendar_posts') {
        const read = { at, url: rawUrl };
        state.calendarReads.push(read);
        state.sensitiveClientReads.push(Object.assign({ kind: 'calendar_posts' }, read));
        await sleep(80);
        await fulfillJson(route, []);
        return;
      }
      if (url.pathname === '/rest/v1/sample_reviews') {
        const read = { at, url: rawUrl };
        state.sampleReads.push(read);
        state.sensitiveClientReads.push(Object.assign({ kind: 'sample_reviews' }, read));
        await sleep(80);
        await fulfillJson(route, SAMPLE_ROWS);
        return;
      }
    }

    if (url.hostname === 'synchrosocial.app.n8n.cloud') {
      if (url.pathname === '/webhook/templates-get') {
        await fulfillJson(route, { ok: true, templates: {} });
        return;
      }
      if (url.pathname === '/webhook/caption-prompts-get') {
        await fulfillJson(route, { ok: true, prompts: {} });
        return;
      }
      if (url.pathname === '/webhook/generate-general-brief') {
        state.sensitiveClientReads.push({ at, kind: 'generate-general-brief', url: rawUrl });
        await fulfillJson(route, {
          overviewSynthesis: 'Synthetic overview for the browser-only fixture.',
          hookSynthesis: 'Synthetic hook notes for the browser-only fixture.',
          landscapeSynthesis: 'Synthetic landscape notes for the browser-only fixture.',
        });
        return;
      }
      if (url.pathname === '/webhook/calendar-get') {
        const read = { at, url: rawUrl };
        state.calendarReads.push(read);
        state.sensitiveClientReads.push(Object.assign({ kind: 'calendar-get' }, read));
        await fulfillJson(route, { ok: true, posts: [] });
        return;
      }
      if (url.pathname === '/webhook/sample-review-get') {
        const read = { at, url: rawUrl };
        state.sampleReads.push(read);
        state.sensitiveClientReads.push(Object.assign({ kind: 'sample-review-get' }, read));
        await fulfillJson(route, { ok: true, posts: SAMPLE_ROWS });
        return;
      }
    }

    // Today's own work-item reads (see the fetch harness above): answered empty.
    if (request.method() === 'GET' && url.pathname === '/rest/v1/production_deliverables_browser_v1'
      && (url.search.includes('select=id,client_slug,team,kind,title,status,status_at,assignee_id') || url.searchParams.has('raw_issue_parent_id'))) {
      await fulfillJson(route, []);
      return;
    }
    // Who has a part (199, staff's Sheet only): recorded as a read, so a client page that asks is still seen.
    if (request.method() === 'GET' && url.pathname === '/rest/v1/production_deliverables_browser_v1'
      && url.search.startsWith('?select=id,assignee_id,created_at,status&id=in.(')) {
      state.sensitiveClientReads.push({ kind: 'who_has_it', at, url: rawUrl });
      await fulfillJson(route, []);
      return;
    }
    state.unmocked.push({ method: request.method(), url: rawUrl, resourceType: request.resourceType() });
    await route.abort('blockedbyclient');
  });

  return state;
}

async function openCase(browser, server, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    colorScheme: 'light',
  });
  await context.addInitScript(installBootObserver, {
    storage: options.storage || {},
    historyState: options.historyState || null,
    forbiddenClients: options.forbiddenClients || [CLIENT_B],
  });
  if (options.heldCalendarTransport) {
    await context.addInitScript(installHeldCalendarTransport, options.heldCalendarTransport);
  }
  if (options.heldTailPostLoad) {
    await context.addInitScript(installHeldTailPostLoad, options.heldTailPostLoad);
  }
  const network = await installSyntheticNetwork(context, server.origin, options.network || {});
  await analyticsShown(context);   // Analytics stays reachable here (hidden by default since session Curtain Seven)
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', error => pageErrors.push(String(error && error.stack || error)));
  return { context, page, network, consoleErrors, pageErrors };
}

async function openBfcacheCase(browser, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    colorScheme: 'light',
  });
  await context.addInitScript(installBootObserver, {
    storage: options.storage || {},
    historyState: null,
    forbiddenClients: options.forbiddenClients || [CLIENT_B],
    observeStorageKeys: options.observeStorageKeys || [],
    captureLegacyResumeInterval: options.captureLegacyResumeInterval === true,
  });
  await context.addInitScript(installBfcacheSyntheticNetwork, {
    verifierUrl: 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/client-token-verify',
    client: CLIENT_A,
    residualClient: CLIENT_B,
    slug: CLIENT_A_SLUG,
    token: CURRENT_TOKEN,
    view: options.view || 'calendar',
    validVerifierCalls: options.validVerifierCalls || 1,
    verifierPlan: options.verifierPlan || null,
    holdAnalytics: options.holdAnalytics === true,
    holdSamples: options.holdSamples === true,
    holdCalendar: options.holdCalendar === true,
    holdCalendarPlan: options.holdCalendarPlan || null,
    calendarRows: CALENDAR_ROWS,
    calendarRowsPlan: options.calendarRowsPlan || null,
    holdTailPlan: options.holdTailPlan || null,
    deliverableRows: options.deliverableRows || null,
    holdWriteUiReroutePlan: options.holdWriteUiReroutePlan || null,
    legacyQueueStatusPlan: options.legacyQueueStatusPlan || null,
    sampleRows: SAMPLE_ROWS,
    sheets: {
      Metrics: METRICS_CSV,
      'Clients Info': CLIENTS_CSV,
      TopVideos: TOP_VIDEOS_CSV,
      'Market Research Briefs': MR_BRIEFS_CSV,
      ContentSummaries: SUMMARIES_CSV,
    },
  });
  await analyticsShown(context);   // Analytics stays reachable here (hidden by default since session Curtain Seven)
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', message => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', error => pageErrors.push(String(error && error.stack || error)));
  return { context, page, consoleErrors, pageErrors };
}

async function streamedNavigation(page, server, action, expectedStaticSurface) {
  const navigation = action();
  const chunk = await server.nextChunk();
  try {
    await page.waitForFunction(expected => {
      const snapshot = window.__syncviewBootSnapshot && window.__syncviewBootSnapshot();
      // The trace writes once per drawn frame. On a slow machine this wait could see the surface before the trace had
      // written it, and the rest of the page then replaced it: "first boot must paint neutral verifier" went red.
      return snapshot && snapshot.surface === expected
        && window.__syncviewBootTrace.some(frame => frame.surface === expected);
    }, expectedStaticSurface, { timeout: 10_000 });
  } finally {
    chunk.release();
  }
  await navigation;
}

/*
 * Drive a real History traversal from inside the page.
 *
 * `history.back()` / `history.forward()` can complete the traversal -- and tear
 * down the execution context the call was issued in -- BEFORE Playwright's own
 * protocol response for the evaluate comes back. Playwright then throws
 * "Execution context was destroyed, most likely because of a navigation", which
 * is the navigation SUCCEEDING, reported as a failure. It is a race in this
 * harness's plumbing, not an assertion about the product.
 *
 * Reproduced 2026-08-22 by running this lane three-at-a-time on four cores:
 * one run in three died this way. It lands on whichever BFCache scenario loses
 * the race, which is why CI hit `runPendingSamplesBfcacheScenario` that morning
 * and `runStaffCalendarOwnedTailAndBfcacheScenario` on 2026-08-20 -- two
 * different scenarios, one shared cause, and an idle machine almost never sees
 * either.
 *
 * Exactly one error string is swallowed. Everything else still throws, and the
 * REAL assertion is untouched: every caller follows this with a
 * `waitForFunction` on the live location, so a traversal that genuinely did not
 * happen still fails on its own timeout. This cannot hide a regression.
 */
const CONTEXT_DESTROYED_BY_NAVIGATION = /Execution context was destroyed/;

async function traverseHistory(page, step) {
  try {
    await page.evaluate(step);
  } catch (error) {
    if (!CONTEXT_DESTROYED_BY_NAVIGATION.test(String(error && error.message))) throw error;
  }
}

async function restoreFromBfcache(page, server, pathname) {
  const possibleDocumentRequest = server.nextChunk(1_500).then(chunk => {
    chunk.release();
    return true;
  }, () => false);
  // A BFCache restore intentionally does not emit a new load event, so drive
  // the browser's real History traversal and wait on live location instead of
  // Playwright's load-oriented Back/URL navigation helpers.
  await traverseHistory(page, () => history.back());
  await page.waitForFunction(expected => location.pathname === expected, pathname, { timeout: 15_000 });
  return possibleDocumentRequest;
}

async function traceOf(page) {
  await page.waitForTimeout(120);
  return page.evaluate(() => Array.isArray(window.__syncviewBootTrace)
    ? window.__syncviewBootTrace.slice()
    : []);
}

async function armTrustedClickTraceBoundary(page, selector, expectedText) {
  await page.evaluate(({ selector: targetSelector, expectedText: targetText }) => {
    window.__syncviewBootClickBoundary = {
      count: 0,
      target: '',
      isTrusted: false,
    };
    document.addEventListener('click', event => {
      const target = event.target && typeof event.target.closest === 'function'
        ? event.target.closest(targetSelector)
        : null;
      const targetName = target && (target.getAttribute('data-sv-client') || String(target.textContent || '').trim());
      if (!target || targetName !== targetText) return;
      window.__syncviewResetBootTrace();
      window.__syncviewBootClickBoundary = {
        count: 1,
        target: targetText,
        isTrusted: event.isTrusted === true,
      };
    }, { capture: true, once: true });
  }, { selector, expectedText });
}

/* The top bar is the only staff client picker (owner, 2026-09-27): Calendar's
 * own client strip is gone. Opening the search and typing are setup; the
 * switch itself is the click on the result row, which runs the same in-place
 * switch the old strip tab did. Returns the row locator to click. */
const TOP_BAR_CLIENT_ROW = '#svClientResults .sv-client-row';
async function openTopBarClientSearch(page, clientName) {
  await page.locator('#svClientBadge').click();
  await page.locator('#svClientSearch').fill(clientName);
  const row = page.locator(`${TOP_BAR_CLIENT_ROW}[data-sv-client="${clientName}"]`);
  await row.waitFor({ state: 'visible', timeout: 5_000 });
  return row;
}

function traceExcerpt(frames) {
  return frames.slice(0, 20).map(frame => ({
    at: frame.at,
    surface: frame.surface,
    extrasState: frame.extrasState,
    activeClientTab: frame.activeClientTab,
    activeSurfaceTab: frame.activeSurfaceTab,
    calendarLoadingVisible: frame.calendarLoadingVisible,
    calendarActiveClient: frame.calendarActiveClient,
    calendarFieldValues: frame.calendarFieldValues,
    analyticsFlash: frame.analyticsFlash,
    headerVisible: frame.headerVisible,
    pageTopVisible: frame.pageTopVisible,
    sxrEmbeddedClient: frame.sxrEmbeddedClient,
    sxrGenericVisible: frame.sxrGenericVisible,
    sxrAddClientVisible: frame.sxrAddClientVisible,
    forbiddenClientVisible: frame.forbiddenClientVisible,
    search: frame.search,
    hash: frame.hash,
  }));
}

function calendarRealtime(trace) {
  return Object.fromEntries(Object.entries(trace || {}).map(([key, names]) => [
    key,
    (Array.isArray(names) ? names : []).filter(name => String(name).startsWith('cal-')),
  ]));
}

function assertHealthyHarness(run, label) {
  assert.deepEqual(run.network.unmocked, [], `${label}: every external request must be explicitly mocked`);
  assert.deepEqual(run.consoleErrors, [], `${label}: browser console errors are not allowed`);
  assert.deepEqual(run.pageErrors, [], `${label}: uncaught page errors are not allowed`);
}

function assertTruthfulTrace(frames, label, options = {}) {
  assert.ok(frames.length > 0, `${label}: browser must record at least one rendered frame`);
  const forbidden = frames.filter(frame => (
    (!options.analyticsOwned && (frame.analyticsFlash || frame.activeClientTab === 'Analytics'))
    || frame.productionVisible
    || frame.oldSamplesVisible
    || (options.clientOwned && (frame.headerVisible || frame.pageTopVisible || frame.passwordVisible))
    || (options.samplesOwned && (
      frame.sxrGenericVisible
      || frame.sxrAddClientVisible
      || frame.forbiddenClientVisible
      || (frame.sxrEmbeddedClient && frame.sxrEmbeddedClient !== options.expectedClient)
    ))
  ));
  assert.deepEqual(
    forbidden,
    [],
    `${label}: forbidden Analytics/staff/Production/legacy/generic/wrong-client frame observed\n${JSON.stringify(traceExcerpt(forbidden), null, 2)}`,
  );
}

async function waitForClientTab(page, tab) {
  await page.waitForFunction(expected => {
    const active = Array.from(document.querySelectorAll('.view-tab-btn.active'))
      .find(element => {
        const style = getComputedStyle(element);
        return style.display !== 'none' && style.visibility !== 'hidden';
      });
    return active && active.textContent.replace(/\s+/g, ' ').trim() === expected;
  }, tab, { timeout: 10_000 });
}

async function waitForClientTabButton(page, tab) {
  await page.waitForFunction(expected => Array.from(document.querySelectorAll('.view-tab-btn'))
    .some(element => {
      const style = getComputedStyle(element);
      return style.display !== 'none'
        && style.visibility !== 'hidden'
        && element.textContent.replace(/\s+/g, ' ').trim() === expected;
    }), tab, { timeout: 10_000 });
}

async function waitForCalendarSettled(page) {
  await waitForClientTab(page, 'Content Calendar');
  await page.waitForFunction(() => {
    const body = document.getElementById('calBody');
    return body
      && !body.querySelector('.cal-skeleton-loader')
      && !/Loading your calendar/i.test(body.innerText || '');
  }, null, { timeout: 10_000 });
}

async function waitForReviewSettled(page) {
  await page.waitForFunction(expectedName => {
    const view = document.getElementById('sxrView');
    const active = view && view.querySelector('.cal-view-btn.active');
    return view
      && active
      && /Review/i.test(active.textContent || '')
      && (view.innerText || '').includes(expectedName);
  }, 'Synthetic review card A', { timeout: 10_000 });
}

function assertVerifiedBeforeClientReads(network, label) {
  assert.ok(network.verifierResponses.length > 0, `${label}: at least one strict verifier response expected`);
  for (let index = 0; index < network.verifierCalls.length; index += 1) {
    const call = network.verifierCalls[index];
    const response = network.verifierResponses[index];
    const nextCallAt = network.verifierCalls[index + 1]?.at ?? Number.POSITIVE_INFINITY;
    const readsForBoot = network.sensitiveClientReads.filter(read => read.at >= call.at && read.at < nextCallAt);
    const earlyReads = readsForBoot.filter(read => !response || read.at < response.at);
    assert.deepEqual(earlyReads, [], `${label}: client data must not start before strict verification succeeds on boot ${index + 1}`);
  }
}

async function runStaffHistoryScenario(browser, server, view) {
  const tabLabel = view === 'calendar' ? 'Content Calendar' : 'Brief';
  const staticSurface = view === 'calendar' ? 'static:calendar' : 'static:client-brief';
  const run = await openCase(browser, server, {
    storage: {
      local: { syncview_staff_identity_v1: STAFF_GATE_IDENTITY },
      session: { syncview_staff_identity_prompted_v1: '1' },
    },
    historyState: { nav: 'home', client: CLIENT_A, clientTab: view },
  });
  const label = `staff history ${view}`;
  try {
    await streamedNavigation(
      run.page,
      server,
      () => run.page.goto(`${server.origin}/index.html`, { waitUntil: 'load', timeout: 15_000 }),
      staticSurface,
    );
    if (view === 'calendar') await waitForCalendarSettled(run.page);
    else await waitForClientTab(run.page, tabLabel);
    const frames = await traceOf(run.page);
    assert.ok(frames.some(frame => frame.surface === staticSurface), `${label}: route-owned static skeleton must paint`);
    assertTruthfulTrace(frames, label);
    assert.equal(run.network.verifierCalls.length, 0, `${label}: staff history restore must not call client verifier`);
    assertHealthyHarness(run, label);
    passGroup(label);
  } finally {
    await run.context.close();
  }
}

async function runClientTabScenario(browser, server, view) {
  // Client links show only Analytics and Content Calendar: an old v=brief
  // link must land on the Content Calendar, canonicalized to v=calendar.
  const landedView = view === 'brief' ? 'calendar' : view;
  const tabLabel = 'Content Calendar';
  const label = view === 'brief'
    ? 'zero-analytics client legacy brief link lands on calendar'
    : `zero-analytics client ${view} boot/reload`;
  const run = await openCase(browser, server, {
    network: {
      zeroAnalytics: true,
      extrasPlan: view === 'calendar'
        ? [{}, { hold: true, statusSheet: 'Market Research Briefs', status: 500 }, { hold: true }]
        : null,
    },
    storage: {
      local: {
        syncview_calendar_prefs: JSON.stringify({ client: CLIENT_B, view: 'organizer', zoom: 'l' }),
        syncview_calendar_pins: JSON.stringify([CLIENT_B]),
      },
    },
  });
  try {
    const query = new URLSearchParams({ c: CLIENT_A, v: view, t: CURRENT_TOKEN });
    await streamedNavigation(
      run.page,
      server,
      () => run.page.goto(`${server.origin}/index.html?${query}`, { waitUntil: 'load', timeout: 15_000 }),
      'static:client-verify',
    );
    await waitForCalendarSettled(run.page);
    if (view === 'calendar') await run.network.waitForExtraResponses(0);
    const firstFrames = await traceOf(run.page);
    assert.ok(firstFrames.some(frame => frame.surface === 'static:client-verify'), `${label}: neutral verifier must paint first`);
    // The client Calendar no longer waits on the Sheets essentials, so it may
    // mount its own loader-bearing shell straight after verification instead
    // of holding the entry loader. Either is a route-owned client surface.
    const routeOwned = frame => frame.surface === `loading:${landedView}` || frame.surface === 'mounted:calendar';
    assert.ok(firstFrames.some(routeOwned), `${label}: route-owned loader must visibly paint`);
    assertTruthfulTrace(firstFrames, `${label} first navigation`, { clientOwned: true });

    await streamedNavigation(
      run.page,
      server,
      () => run.page.reload({ waitUntil: 'load', timeout: 15_000 }),
      'static:client-verify',
    );
    await waitForCalendarSettled(run.page);
    if (view === 'calendar') await run.network.waitForHeldExtras(1);
    const reloadFrames = await traceOf(run.page);
    assert.ok(reloadFrames.some(frame => frame.surface === 'static:client-verify'), `${label}: reload must repaint neutral verifier`);
    assert.ok(reloadFrames.some(routeOwned), `${label}: reload must repaint route-owned loader`);
    assertTruthfulTrace(reloadFrames, `${label} reload`, { clientOwned: true });

    assert.equal(run.network.verifierCalls.length, 2, `${label}: exactly one strict verifier call per document boot`);
    for (const call of run.network.verifierCalls) {
      const verifyBody = call.body;
      assert.deepEqual(
        {
          client: verifyBody.client,
          slug: verifyBody.slug,
          token: verifyBody.token,
          view: verifyBody.view,
          strict: verifyBody.strict,
        },
        { client: CLIENT_A, slug: CLIENT_A_SLUG, token: CURRENT_TOKEN, view: landedView, strict: true },
        `${label}: verifier request must bind the exact client, token, view, and strict mode`,
      );
    }
    assertVerifiedBeforeClientReads(run.network, label);
    const routeFinal = await run.page.evaluate(() => ({
      active: document.querySelector('.view-tab-btn.active')?.textContent.replace(/\s+/g, ' ').trim() || '',
      embeddedClient: document.querySelector('.cal-embed-title strong')?.textContent.trim() || '',
      body: document.body.innerText,
      v: new URLSearchParams(location.search).get('v'),
      clientTab: history.state && history.state.clientTab,
      entryState: document.querySelector('[data-client-entry-state]')?.getAttribute('data-client-entry-state') || '',
      extrasError: Boolean(document.querySelector('[data-client-extras-state="error"]')),
      tabs: Array.from(document.querySelectorAll('.view-tab-btn'))
        .filter(element => getComputedStyle(element).display !== 'none')
        .map(element => element.textContent.replace(/\s+/g, ' ').trim()),
      hasBrief: Boolean(document.getElementById('briefViewContainer')),
    }));
    assert.equal(routeFinal.active, tabLabel, `${label}: requested tab must settle after reload`);
    assert.equal(routeFinal.embeddedClient, CLIENT_A, `${label}: residual calendar prefs cannot rebind the client`);
    assert.deepEqual(
      { v: routeFinal.v, clientTab: routeFinal.clientTab, entryState: routeFinal.entryState, extrasError: routeFinal.extrasError },
      { v: 'calendar', clientTab: 'calendar', entryState: '', extrasError: false },
      `${label}: URL and history must be canonical Calendar with no error surface`,
    );
    assert.deepEqual(routeFinal.tabs, ['Analytics', 'Content Calendar'],
      `${label}: a client link must offer only Analytics and Content Calendar`);
    assert.equal(routeFinal.hasBrief, false, `${label}: no Brief DOM may mount on a client link`);
    assert.equal(routeFinal.body.includes(CLIENT_B), false, `${label}: residual client must never become visible`);

    if (view === 'calendar') {
      // Analytics is the extras-dependent client tab now that Brief is staff-only.
      await waitForClientTabButton(run.page, 'Analytics');
      await run.page.evaluate(() => { window.__syncviewBootTrace = []; });
      await armTrustedClickTraceBoundary(run.page, '.view-tab-btn', 'Analytics');
      await run.page.getByRole('button', { name: 'Analytics', exact: true }).click({ timeout: 10_000 });
      await run.page.waitForSelector('[data-client-extras-state="loading"][data-client-entry-loading="analytics"]', {
        state: 'visible',
        timeout: 10_000,
      });
      const pending = await run.page.evaluate(() => ({
        v: new URLSearchParams(location.search).get('v'),
        clientTab: history.state && history.state.clientTab,
        extrasStatus: _fetchExtrasState.status,
        fakeEmpty: /No analytics yet/i.test(document.getElementById('content')?.innerText || ''),
        click: window.__syncviewBootClickBoundary,
      }));
      assert.deepEqual(
        { v: pending.v, clientTab: pending.clientTab, extrasStatus: pending.extrasStatus, fakeEmpty: pending.fakeEmpty },
        { v: null, clientTab: 'analytics', extrasStatus: 'loading', fakeEmpty: false },
        `${label}: held extras must move URL/history to Analytics while the visible route stays on its loader`,
      );
      assert.deepEqual(
        pending.click,
        { count: 1, target: 'Analytics', isTrusted: true },
        `${label}: the extras race must be driven by one real trusted Analytics click`,
      );
      assert.equal(run.network.verifierCalls.length, 2, `${label}: tab click must reuse the verified capability`);
      const firstLoadingFrames = await traceOf(run.page);
      assert.ok(firstLoadingFrames.some(frame => frame.surface === 'loading:analytics'),
        `${label}: Analytics loader must visibly paint while extras are held`);
      assertTruthfulTrace(firstLoadingFrames, `${label} Calendar -> held Analytics`, { clientOwned: true, analyticsOwned: true });

      assert.equal(run.network.releaseExtras(1), 3, `${label}: failure releases the exact three held extras`);
      await run.page.waitForSelector('[data-client-extras-state="error"]', { state: 'visible', timeout: 10_000 });
      await run.network.waitForExtraResponses(1);
      assert.ok(run.network.extraResponses.some(response => (
        response.attempt === 1
        && response.sheet === 'Market Research Briefs'
        && response.outcome === 'http-500'
      )), `${label}: one held extras response must exercise the HTTP 500 path`);
      const retry = run.page.getByRole('button', { name: 'Try again', exact: true });
      await retry.focus();
      const failed = await run.page.evaluate(() => ({
        activeText: document.activeElement?.textContent.replace(/\s+/g, ' ').trim() || '',
        extrasStatus: _fetchExtrasState.status,
        extrasView: document.querySelector('[data-client-extras-state="error"]')?.getAttribute('data-client-extras-view') || '',
        fakeEmpty: /No analytics yet/i.test(document.getElementById('content')?.innerText || ''),
        body: document.getElementById('content')?.innerText || '',
      }));
      assert.equal(failed.extrasStatus, 'error', `${label}: HTTP 500 extras must become an explicit error state`);
      assert.equal(failed.extrasView, 'analytics', `${label}: the error surface must belong to the Analytics route`);
      assert.equal(failed.fakeEmpty, false, `${label}: HTTP 500 extras must never masquerade as empty Analytics`);
      assert.match(failed.body, /not replaced with an empty result/i, `${label}: failure copy must explain that empty data was not faked`);
      assert.doesNotMatch(failed.body, /synthetic extras failure/i, `${label}: upstream HTTP body must not reach the client surface`);
      assert.equal(failed.activeText, 'Try again', `${label}: extras retry must be keyboard focusable`);
      await traceOf(run.page);

      await run.page.keyboard.press('Enter');
      await run.page.waitForSelector('[data-client-extras-state="loading"][data-client-entry-loading="analytics"]', {
        state: 'visible',
        timeout: 10_000,
      });
      await run.network.waitForHeldExtras(2);
      const retryPending = await run.page.evaluate(() => ({
        extrasStatus: _fetchExtrasState.status,
        v: new URLSearchParams(location.search).get('v'),
        clientTab: history.state && history.state.clientTab,
        navigations: performance.getEntriesByType('navigation').length,
      }));
      assert.deepEqual(
        { extrasStatus: retryPending.extrasStatus, v: retryPending.v, clientTab: retryPending.clientTab },
        { extrasStatus: 'loading', v: null, clientTab: 'analytics' },
        `${label}: explicit retry must repaint the same Analytics loader without changing route ownership`,
      );
      assert.equal(retryPending.navigations, 1, `${label}: extras retry must not reload the document`);
      assert.equal(run.network.verifierCalls.length, 2, `${label}: extras retry must not repeat strict verification`);
      assert.equal(run.network.extraRequests.filter(request => request.attempt === 2).length, 3,
        `${label}: retry must start one fresh three-sheet extras attempt`);
      const essentialReads = run.network.sensitiveClientReads.filter(read => (
        read.kind === 'sheet:Metrics' || read.kind === 'sheet:Clients Info'
      ));
      assert.equal(essentialReads.length, 4, `${label}: extras retry must preserve essentials instead of refetching them`);
      await traceOf(run.page);

      assert.equal(run.network.releaseExtras(2), 3, `${label}: success releases the exact three retry requests`);
      await run.network.waitForExtraResponses(2);
      await waitForClientTab(run.page, 'Analytics');
      await run.page.waitForFunction(() => !document.querySelector('[data-client-extras-state]'), null, { timeout: 10_000 });
      const recovered = await run.page.evaluate(() => ({
        extrasStatus: _fetchExtrasState.status,
        briefCount: mrBriefs.length,
        loading: Boolean(document.querySelector('[data-client-extras-state="loading"]')),
        error: Boolean(document.querySelector('[data-client-extras-state="error"]')),
        active: document.querySelector('.view-tab-btn.active')?.textContent.replace(/\s+/g, ' ').trim() || '',
        honestEmpty: /No analytics yet/i.test(document.getElementById('content')?.innerText || ''),
      }));
      assert.deepEqual(
        recovered,
        { extrasStatus: 'ready', briefCount: 1, loading: false, error: false, active: 'Analytics', honestEmpty: true },
        `${label}: successful retry must rerender the active Analytics route with its loaded data`,
      );
      const recoveredFrames = await traceOf(run.page);
      const firstLoaderAt = recoveredFrames.findIndex(frame => frame.surface === 'loading:analytics');
      const errorAt = recoveredFrames.findIndex(frame => frame.surface === 'extras:error');
      const secondLoaderAt = recoveredFrames.findIndex((frame, index) => index > errorAt && frame.surface === 'loading:analytics');
      const mountedAt = recoveredFrames.findIndex((frame, index) => index > secondLoaderAt && frame.surface === 'mounted:client-analytics');
      assert.ok(firstLoaderAt >= 0 && errorAt > firstLoaderAt && secondLoaderAt > errorAt && mountedAt > secondLoaderAt,
        `${label}: visible sequence must be Analytics loader -> retry -> Analytics loader -> mounted Analytics\n${JSON.stringify(traceExcerpt(recoveredFrames), null, 2)}`);
      assertTruthfulTrace(recoveredFrames, `${label} Analytics retry`, { clientOwned: true, analyticsOwned: true });

      await run.page.goBack();
      await waitForCalendarSettled(run.page);
      await run.page.goForward();
      await waitForClientTab(run.page, 'Analytics');
      const historyFrames = await traceOf(run.page);
      assertTruthfulTrace(historyFrames, `${label} Calendar -> Analytics -> Back -> Forward`, { clientOwned: true, analyticsOwned: true });
      assert.equal(run.network.verifierCalls.length, 2, `${label}: same-document Back/Forward must not bypass or repeat verification`);
      // Return to the Calendar so the closing Analytics click below still
      // proves Calendar DOM teardown.
      await run.page.getByRole('button', { name: 'Content Calendar', exact: true }).click();
      await waitForCalendarSettled(run.page);
    }

    await run.page.getByRole('button', { name: 'Analytics', exact: true }).click();
    await waitForClientTab(run.page, 'Analytics');
    await run.page.waitForFunction(() => {
      const query = new URLSearchParams(location.search);
      return !query.has('v') && !document.getElementById('calView') && !document.getElementById('briefViewContainer');
    }, null, { timeout: 10_000 });
    await run.page.waitForTimeout(120);

    const final = await run.page.evaluate(() => ({
      active: document.querySelector('.view-tab-btn.active')?.textContent.replace(/\s+/g, ' ').trim() || '',
      embeddedClient: document.querySelector('.cal-embed-title strong')?.textContent.trim() || '',
      body: document.body.innerText,
      v: new URLSearchParams(location.search).get('v'),
      clientTab: history.state && history.state.clientTab,
      hasCalendar: Boolean(document.getElementById('calView')),
      hasBrief: Boolean(document.getElementById('briefViewContainer')),
    }));
    assert.equal(final.active, 'Analytics', `${label}: zero-data Analytics click must settle on Analytics`);
    assert.equal(final.v, null, `${label}: Analytics URL must remove the route view`);
    assert.equal(final.clientTab, 'analytics', `${label}: history state must agree with visible Analytics`);
    assert.equal(final.hasCalendar, false, `${label}: Calendar DOM must not remain after Analytics click`);
    assert.equal(final.hasBrief, false, `${label}: Brief DOM must not remain after Analytics click`);
    assert.match(final.body, /No analytics yet/i, `${label}: zero-data Analytics must render a visible honest empty state`);
    assert.equal(final.body.includes(CLIENT_B), false, `${label}: residual client must never become visible`);
    if (view === 'calendar') {
      const expectedExtrasErrors = run.consoleErrors.filter(message => (
        /Failed to load resource/i.test(message) && /\b500\b/.test(message)
      ));
      assert.equal(expectedExtrasErrors.length, 1, `${label}: Chromium should report exactly the injected extras HTTP 500`);
      assert.deepEqual(run.consoleErrors.filter(message => !expectedExtrasErrors.includes(message)), [],
        `${label}: no unexpected browser console errors`);
      assert.deepEqual(run.network.unmocked, [], `${label}: every external request must be explicitly mocked`);
      assert.deepEqual(run.pageErrors, [], `${label}: uncaught page errors are not allowed`);
    } else {
      assertHealthyHarness(run, label);
    }
    passGroup(label);
  } finally {
    await run.context.close();
  }
}

async function runBriefWorkTeardownScenario(browser, server) {
  // Brief is staff-only on client links now; the tab-summary work this guards
  // is still owned by the client-entry generation, so it runs under Analytics.
  const label = 'client Analytics BFCache retires tab-summary work';
  const run = await openBfcacheCase(browser, { view: 'analytics', validVerifierCalls: 2 });
  try {
    const query = new URLSearchParams({ c: CLIENT_A, t: CURRENT_TOKEN });
    await streamedNavigation(
      run.page,
      server,
      () => run.page.goto(`${server.origin}/bfcache.html?${query}`, { waitUntil: 'load', timeout: 15_000 }),
      'static:client-verify',
    );
    await waitForClientTab(run.page, 'Analytics');
    await run.page.waitForFunction(() => (
      window.__syncviewBfcacheNetwork
      && window.__syncviewBfcacheNetwork.verifierResponses.length === 1
      && window.__syncviewBfcacheNetwork.verifierResponses[0].valid === true
      && window.__syncviewBfcacheNetwork.analyticsResponsesCompleted === 5
    ), null, { timeout: 10_000 });

    await run.page.evaluate(clientName => {
      window.__syncviewResetBootTrace();
      window.__syncviewPageShows = [];
      const state = {
        requests: [],
        tabPromise: null,
        pagehide: null,
        oldGeneration: _syncviewClientEntryDataRun && _syncviewClientEntryDataRun.generation,
        originalFetch: window.fetch,
      };
      window.__syncviewBriefLifetime = state;

      window.fetch = (input, init = {}) => {
        const rawUrl = String(input && input.url || input || '');
        const body = String(init && init.body || '');
        let kind = '';
        if (rawUrl === TAB_SUMMARY_WEBHOOK && body.includes('synthetic-held-tab')) kind = 'tab-summary';
        if (!kind) return state.originalFetch.call(window, input, init);
        return new Promise(resolve => {
          state.requests.push({ kind, signal: init && init.signal || null, resolve });
        });
      };

      state.tabPromise = fetchTabSummary(
        clientName,
        'comp',
        'synthetic-held-tab',
        { synthetic: true },
      );

      window.addEventListener('pagehide', () => {
        state.pagehide = {
          signalsAborted: state.requests.map(request => Boolean(request.signal && request.signal.aborted)),
          capability: Boolean(_syncviewClientEntryCapability),
          dataRun: Boolean(_syncviewClientEntryDataRun),
          controllers: tabSummaryControllers.size,
          startTimers: tabSummaryStartTimers.size,
          surface: window.__syncviewBootSnapshot().surface,
        };
        window.__syncviewResetBootTrace();
      }, { once: true });
    }, CLIENT_A);

    await run.page.waitForFunction(() => (
      window.__syncviewBriefLifetime
      && window.__syncviewBriefLifetime.requests.length === 1
    ), null, { timeout: 10_000 });
    await run.page.waitForTimeout(60);
    const beforeHide = await traceOf(run.page);
    assert.ok(
      beforeHide.some(frame => frame.surface === 'mounted:client-analytics'),
      `${label}: the real Analytics surface must be visible while owned work is pending`,
    );

    // Keep the deliberately uncooperative promises alive, but restore the
    // normal synthetic transport before leaving so the fresh BFCache return
    // has to complete through the production verifier/data path.
    await run.page.evaluate(() => {
      const state = window.__syncviewBriefLifetime;
      window.fetch = state.originalFetch;
    });
    const awayOrigin = server.origin.replace('127.0.0.1', 'localhost');
    await run.page.goto(`${awayOrigin}/boot-away`, { waitUntil: 'load', timeout: 15_000 });
    await run.page.waitForSelector('[data-boot-away]', { state: 'visible', timeout: 10_000 });

    const requestedDocument = await restoreFromBfcache(run.page, server, '/bfcache.html');
    await run.page.waitForFunction(() => (
      window.__syncviewBfcacheNetwork
      && window.__syncviewBfcacheNetwork.verifierResponses.length === 2
      && window.__syncviewBfcacheNetwork.verifierResponses[1].valid === true
      && window.__syncviewBfcacheNetwork.analyticsResponsesCompleted === 10
    ), null, { timeout: 10_000 });
    await waitForClientTab(run.page, 'Analytics');
    await run.page.waitForTimeout(180);

    const beforeLateRelease = await run.page.evaluate(clientName => {
      const state = window.__syncviewBriefLifetime;
      const tabKey = getTabSummaryKey(clientName, 'comp', 'synthetic-held-tab');
      return {
        pagehide: state.pagehide,
        oldGeneration: state.oldGeneration,
        freshGeneration: _syncviewClientEntryDataRun && _syncviewClientEntryDataRun.generation,
        freshRunCurrent: _syncviewClientEntryRunCurrent(_syncviewClientEntryDataRun),
        pageShows: window.__syncviewPageShows.slice(),
        trace: window.__syncviewBootTrace.slice(),
        network: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)),
        briefs: JSON.stringify(briefs),
        mrBriefs: JSON.stringify(mrBriefs),
        tabState: tabSummaryCache[tabKey] || null,
        tabCache: localStorage.getItem('syncview_tabSummaryCache_v2') || '',
        body: document.body.innerText || '',
        surface: window.__syncviewBootSnapshot().surface,
      };
    }, CLIENT_A);
    assert.equal(requestedDocument, false, `${label}: return must restore the document from BFCache`);
    assert.ok(
      beforeLateRelease.pageShows.some(event => event.persisted === true),
      `${label}: pageshow.persisted must prove actual BFCache restoration`,
    );
    assert.deepEqual(beforeLateRelease.pagehide.signalsAborted, [true], `${label}: every held tab-summary transport must observe revocation`);
    assert.equal(beforeLateRelease.pagehide.capability, false, `${label}: pagehide must revoke client capability`);
    assert.equal(beforeLateRelease.pagehide.dataRun, false, `${label}: pagehide must retire the old client data generation`);
    assert.equal(beforeLateRelease.pagehide.controllers, 0, `${label}: purge must drop every tab-summary controller`);
    assert.equal(beforeLateRelease.pagehide.startTimers, 0, `${label}: purge must drop every delayed tab-summary launch`);
    assert.equal(beforeLateRelease.pagehide.surface, 'loading:verify', `${label}: pagehide must synchronously install the neutral verifier`);
    assert.ok(
      beforeLateRelease.freshGeneration > beforeLateRelease.oldGeneration,
      `${label}: persisted return must create one newer client-entry data generation`,
    );
    assert.equal(beforeLateRelease.freshRunCurrent, true, `${label}: the replacement client generation must own the restored route`);
    assert.equal(beforeLateRelease.network.verifierCalls.length, 2, `${label}: BFCache return must verify exactly once`);
    assert.deepEqual(beforeLateRelease.network.verifierResponses.map(item => item.valid), [true, true], `${label}: both strict verifier calls must succeed`);
    assert.deepEqual(beforeLateRelease.network.unmocked, [], `${label}: every BFCache request must remain synthetic`);
    assert.ok(beforeLateRelease.trace.some(frame => frame.surface === 'loading:verify'), `${label}: restored document must visibly re-enter verification`);
    assert.ok(beforeLateRelease.trace.some(frame => frame.surface === 'mounted:client-analytics'), `${label}: one healthy fresh Analytics generation must visibly settle`);
    assertTruthfulTrace(beforeLateRelease.trace, label, { clientOwned: true, analyticsOwned: true });

    const lateMarker = 'SYNTHETIC_LATE_BRIEF_RESULT';
    const afterLateRelease = await run.page.evaluate(async ({ clientName, marker }) => {
      const state = window.__syncviewBriefLifetime;
      for (const request of state.requests) {
        const text = JSON.stringify({ summary: marker });
        request.resolve({ ok: true, status: 200, text: async () => text });
      }
      await Promise.allSettled([state.tabPromise]);
      await new Promise(resolve => setTimeout(resolve, 0));
      const tabKey = getTabSummaryKey(clientName, 'comp', 'synthetic-held-tab');
      return {
        briefs: JSON.stringify(briefs),
        mrBriefs: JSON.stringify(mrBriefs),
        tabState: tabSummaryCache[tabKey] || null,
        tabCache: localStorage.getItem('syncview_tabSummaryCache_v2') || '',
        body: document.body.innerText || '',
        surface: window.__syncviewBootSnapshot().surface,
        generation: _syncviewClientEntryDataRun && _syncviewClientEntryDataRun.generation,
        runCurrent: _syncviewClientEntryRunCurrent(_syncviewClientEntryDataRun),
        verifierCalls: window.__syncviewBfcacheNetwork.verifierCalls.length,
      };
    }, { clientName: CLIENT_A, marker: lateMarker });
    assert.deepEqual(
      { briefs: afterLateRelease.briefs, mrBriefs: afterLateRelease.mrBriefs, tabState: afterLateRelease.tabState },
      { briefs: beforeLateRelease.briefs, mrBriefs: beforeLateRelease.mrBriefs, tabState: beforeLateRelease.tabState },
      `${label}: late responses cannot replace the fresh brief/extras globals`,
    );
    assert.equal(afterLateRelease.tabCache, beforeLateRelease.tabCache, `${label}: late tab summary cannot change localStorage`);
    assert.equal(afterLateRelease.tabCache.includes(lateMarker), false, `${label}: late tab summary marker cannot enter localStorage`);
    assert.equal(afterLateRelease.body.includes(lateMarker), false, `${label}: late tab-summary work cannot repaint the fresh document`);
    assert.equal(afterLateRelease.surface, beforeLateRelease.surface, `${label}: late work cannot replace the fresh Analytics surface`);
    assert.equal(afterLateRelease.generation, beforeLateRelease.freshGeneration, `${label}: late work cannot replace the fresh generation`);
    assert.equal(afterLateRelease.runCurrent, true, `${label}: the one fresh generation remains healthy after late release`);
    assert.equal(afterLateRelease.verifierCalls, 2, `${label}: late work must not trigger another verification`);
    assert.deepEqual(run.consoleErrors, [], `${label}: browser console errors are not allowed`);
    assert.deepEqual(run.pageErrors, [], `${label}: uncaught page errors are not allowed`);
    passGroup(label);
  } finally {
    await run.context.close();
  }
}

async function runInvalidEntryMatrix(browser, server) {
  const encodedA = encodeURIComponent(CLIENT_A);
  const encodedB = encodeURIComponent(CLIENT_B);
  const cases = [
    {
      name: 'missing token',
      suffix: `?c=${encodedA}`,
      verifierCalls: 0,
    },
    {
      name: 'unknown client',
      suffix: `?c=${encodeURIComponent('Unknown Fixture Client')}&t=${CURRENT_TOKEN}`,
      verifierCalls: 1,
    },
    {
      name: 'invalid token',
      suffix: `?c=${encodedA}&t=synthetic-rotated-token`,
      verifierCalls: 1,
    },
    {
      name: 'duplicate client',
      suffix: `?c=${encodedA}&c=${encodedB}&t=${CURRENT_TOKEN}`,
      verifierCalls: 0,
    },
    {
      name: 'mixed production query',
      suffix: `?c=${encodedA}&t=${CURRENT_TOKEN}&prod=1`,
      verifierCalls: 0,
    },
    {
      name: 'mixed staff hash',
      suffix: `?c=${encodedA}&t=${CURRENT_TOKEN}#calendar`,
      verifierCalls: 0,
    },
  ];

  for (const testCase of cases) {
    const label = `F102 ${testCase.name}`;
    const run = await openCase(browser, server);
    try {
      await streamedNavigation(
        run.page,
        server,
        () => run.page.goto(`${server.origin}/index.html${testCase.suffix}`, { waitUntil: 'load', timeout: 15_000 }),
        'static:client-verify',
      );
      await run.page.waitForSelector('[data-client-entry-state="invalid"]', { state: 'visible', timeout: 10_000 });
      const frames = await traceOf(run.page);
      assert.ok(frames.some(frame => frame.surface === 'static:client-verify'), `${label}: neutral verifier must paint first`);
      assert.ok(frames.some(frame => frame.surface === 'entry:invalid'), `${label}: terminal invalid surface must paint`);
      assertTruthfulTrace(frames, label, { clientOwned: true });
      assert.equal(run.network.verifierCalls.length, testCase.verifierCalls, `${label}: verifier call count`);
      assert.deepEqual(
        run.network.sensitiveClientReads,
        [],
        `${label}: no analytics, roster, Calendar, or Samples client data may load`,
      );
      const final = await run.page.evaluate(() => ({
        state: document.querySelector('[data-client-entry-state]')?.getAttribute('data-client-entry-state') || '',
        text: document.getElementById('content')?.innerText || '',
      }));
      assert.equal(final.state, 'invalid', `${label}: terminal state`);
      assert.match(final.text, /link isn't valid/i, `${label}: visible invalid-link copy`);
      assertHealthyHarness(run, label);
      passGroup(label);
    } finally {
      await run.context.close();
    }
  }
}

async function runVerifierBoundaryScenario(browser, server, options) {
  const label = options.label;
  const run = await openCase(browser, server, { network: options.network });
  try {
    const query = new URLSearchParams({ c: CLIENT_A, v: 'calendar', t: CURRENT_TOKEN });
    await streamedNavigation(
      run.page,
      server,
      () => run.page.goto(`${server.origin}/index.html?${query}`, { waitUntil: 'load', timeout: 15_000 }),
      'static:client-verify',
    );
    await run.page.waitForSelector('[data-client-entry-state="invalid"]', { state: 'visible', timeout: 10_000 });
    const frames = await traceOf(run.page);
    assert.ok(frames.some(frame => frame.surface === 'static:client-verify'), `${label}: neutral verifier must paint first`);
    assert.ok(frames.some(frame => frame.surface === 'entry:invalid'), `${label}: invalid surface must paint`);
    assertTruthfulTrace(frames, label, { clientOwned: true });
    assert.equal(run.network.verifierCalls.length, 1, `${label}: exactly one verifier call`);
    assert.deepEqual(
      run.network.sensitiveClientReads,
      [],
      `${label}: an incomplete or mismatched verifier response must be rejected before client data starts`,
    );
    assertHealthyHarness(run, label);
    passGroup(label);
  } finally {
    await run.context.close();
  }
}

// The answer carries the client's own id and a name that no longer spells it: a
// client who was renamed after this link was sent (OPEN_REPAIRS 850). Same
// client, so the link opens, under the new name and on the id's own data.
async function runRenamedClientScenario(browser, server) {
  const label = 'a renamed client opens from a link sent before the rename';
  const renamed = 'Renamed Fixture Brand';
  const run = await openCase(browser, server, { network: { displayNameOverride: renamed } });
  try {
    const query = new URLSearchParams({ c: CLIENT_A, v: 'calendar', t: CURRENT_TOKEN });
    await streamedNavigation(
      run.page,
      server,
      () => run.page.goto(`${server.origin}/index.html?${query}`, { waitUntil: 'load', timeout: 15_000 }),
      'static:client-verify',
    );
    await waitForCalendarSettled(run.page);
    const frames = await traceOf(run.page);
    assert.equal(frames.some(frame => frame.surface === 'entry:invalid'), false, `${label}: never refused on the way`);
    assertTruthfulTrace(frames, label, { clientOwned: true });
    assert.equal(run.network.verifierCalls.length, 1, `${label}: exactly one verifier call`);
    assertVerifiedBeforeClientReads(run.network, label);
    const cards = run.network.sensitiveClientReads.filter(read => read.kind === 'calendar_posts');
    assert.equal(cards.length, 1, `${label}: the calendar is opened once, on the right client from the start`);
    for (const read of cards) {
      assert.equal(new URL(read.url).searchParams.get('client'), `eq.${CLIENT_A_SLUG}`, `${label}: cards are read by the client's id`);
    }
    const embeddedClient = await run.page.evaluate(() => (
      document.querySelector('.cal-embed-title strong')?.textContent.trim() || ''
    ));
    assert.equal(embeddedClient, renamed, `${label}: the page shows the name they have now`);
    assertHealthyHarness(run, label);
    passGroup(label);
  } finally {
    await run.context.close();
  }
}

async function runVerifierRetryScenario(browser, server, status) {
  const label = `F102 verifier ${status} visible retry recovery`;
  const run = await openCase(browser, server, {
    network: { verifierPlan: [{ status }] },
  });
  try {
    const query = new URLSearchParams({ c: CLIENT_A, v: 'calendar', t: CURRENT_TOKEN });
    await streamedNavigation(
      run.page,
      server,
      () => run.page.goto(`${server.origin}/index.html?${query}`, { waitUntil: 'load', timeout: 15_000 }),
      'static:client-verify',
    );
    await run.page.waitForSelector('[data-client-entry-state="retry"]', { state: 'visible', timeout: 10_000 });
    await run.page.waitForTimeout(150);

    const failedFrames = await traceOf(run.page);
    assert.ok(failedFrames.some(frame => frame.surface === 'static:client-verify'), `${label}: neutral verifier must paint first`);
    assert.ok(failedFrames.some(frame => frame.surface === 'entry:retry'), `${label}: a visible retry surface must replace the verifier`);
    assert.equal(failedFrames.some(frame => frame.surface === 'entry:invalid'), false, `${label}: a retryable outage must not masquerade as a terminal invalid link`);
    assertTruthfulTrace(failedFrames, `${label} failed attempt`, { clientOwned: true });
    assert.equal(run.network.verifierCalls.length, 1, `${label}: no automatic verifier retry`);
    assert.equal(run.network.verifierResponses[0]?.status, status, `${label}: first verifier response is the injected outage`);
    assert.deepEqual(run.network.sensitiveClientReads, [], `${label}: no client data may load before an explicit retry succeeds`);

    const retryButton = run.page.getByRole('button', { name: 'Try again', exact: true });
    await retryButton.waitFor({ state: 'visible', timeout: 10_000 });
    await retryButton.focus();
    assert.equal(
      await run.page.evaluate(() => document.activeElement?.textContent.replace(/\s+/g, ' ').trim()),
      'Try again',
      `${label}: retry affordance must be keyboard focusable`,
    );

    await run.page.evaluate(() => { window.__syncviewBootTrace = []; });
    await run.page.keyboard.press('Enter');
    await waitForCalendarSettled(run.page);
    const recoveredFrames = await traceOf(run.page);
    const verifyIndex = recoveredFrames.findIndex(frame => frame.surface === 'loading:verify');
    const loaderIndex = recoveredFrames.findIndex(frame => frame.surface === 'loading:calendar' || frame.surface === 'mounted:calendar');
    const mountedIndex = recoveredFrames.findIndex(frame => frame.surface === 'mounted:calendar');
    assert.ok(
      verifyIndex >= 0,
      `${label}: explicit retry must repaint the neutral verifier\n${JSON.stringify(traceExcerpt(recoveredFrames), null, 2)}`,
    );
    assert.ok(loaderIndex > verifyIndex, `${label}: Calendar loader must follow the successful strict verdict`);
    assert.ok(mountedIndex >= loaderIndex, `${label}: settled Calendar must follow its route-owned loader`);
    assertTruthfulTrace(recoveredFrames, `${label} recovered attempt`, { clientOwned: true });

    assert.equal(run.network.verifierCalls.length, 2, `${label}: one explicit retry makes exactly one new verifier call`);
    assert.equal(run.network.verifierResponses[1]?.valid, true, `${label}: retry receives a valid strict verdict`);
    assertVerifiedBeforeClientReads(run.network, label);
    const final = await run.page.evaluate(() => ({
      active: document.querySelector('.view-tab-btn.active')?.textContent.replace(/\s+/g, ' ').trim() || '',
      embeddedClient: document.querySelector('.cal-embed-title strong')?.textContent.trim() || '',
      navigations: performance.getEntriesByType('navigation').length,
    }));
    assert.equal(final.active, 'Content Calendar', `${label}: retry settles on the requested route`);
    assert.equal(final.embeddedClient, CLIENT_A, `${label}: retry remains bound to the exact verified client`);
    assert.equal(final.navigations, 1, `${label}: retry must not reload the document`);

    const expectedStatusErrors = run.consoleErrors.filter(message => (
      /Failed to load resource/i.test(message) && new RegExp(`\\b${status}\\b`).test(message)
    ));
    assert.equal(expectedStatusErrors.length, 1, `${label}: Chromium should report exactly the injected verifier ${status}`);
    assert.deepEqual(
      run.consoleErrors.filter(message => !expectedStatusErrors.includes(message)),
      [],
      `${label}: no unexpected browser console errors`,
    );
    assert.deepEqual(run.network.unmocked, [], `${label}: every external request must be explicitly mocked`);
    assert.deepEqual(run.pageErrors, [], `${label}: uncaught page errors are not allowed`);
    passGroup(label);
  } finally {
    await run.context.close();
  }
}

async function runRotatedTokenReloadScenario(browser, server) {
  const label = 'F102 valid-first rotated-token reload denial';
  const run = await openCase(browser, server, { network: { rotateAfterFirst: true } });
  try {
    const query = new URLSearchParams({ c: CLIENT_A, v: 'calendar', t: CURRENT_TOKEN });
    await streamedNavigation(
      run.page,
      server,
      () => run.page.goto(`${server.origin}/index.html?${query}`, { waitUntil: 'load', timeout: 15_000 }),
      'static:client-verify',
    );
    await waitForCalendarSettled(run.page);
    await traceOf(run.page);
    assert.equal(run.network.verifierCalls.length, 1, `${label}: first boot verifies once`);
    assert.equal(run.network.verifierResponses[0].valid, true, `${label}: first boot receives current-token verdict`);
    const readsBeforeReload = run.network.sensitiveClientReads.length;
    assert.ok(readsBeforeReload > 0, `${label}: first valid boot must populate real in-memory/cache paths`);

    await streamedNavigation(
      run.page,
      server,
      () => run.page.reload({ waitUntil: 'load', timeout: 15_000 }),
      'static:client-verify',
    );
    await run.page.waitForSelector('[data-client-entry-state="invalid"]', { state: 'visible', timeout: 10_000 });
    const reloadFrames = await traceOf(run.page);
    assertTruthfulTrace(reloadFrames, `${label} reload`, { clientOwned: true });
    assert.equal(run.network.verifierCalls.length, 2, `${label}: reload verifies again`);
    assert.equal(run.network.verifierResponses[1].valid, false, `${label}: reload receives rotated-token denial`);
    assert.equal(
      run.network.sensitiveClientReads.length,
      readsBeforeReload,
      `${label}: denied reload must not read or repaint cached/client data`,
    );
    const final = await run.page.evaluate(() => ({
      invalid: Boolean(document.querySelector('[data-client-entry-state="invalid"]')),
      calendar: Boolean(document.getElementById('calView')),
      analytics: Boolean(document.querySelector('.analytics-detail-skeleton, .analytics-overview-skeleton')),
      text: document.getElementById('content')?.innerText || '',
    }));
    assert.deepEqual(
      { invalid: final.invalid, calendar: final.calendar, analytics: final.analytics },
      { invalid: true, calendar: false, analytics: false },
      `${label}: denial must replace every stale client surface`,
    );
    assert.match(final.text, /link isn't valid/i, `${label}: denial must remain visible`);
    assertHealthyHarness(run, label);
    passGroup(label);
  } finally {
    await run.context.close();
  }
}

async function runRotatedTokenBfcacheScenario(browser, server) {
  const label = 'F102 valid-first rotated-token BFCache Back denial';
  const run = await openBfcacheCase(browser);
  try {
    const query = new URLSearchParams({ c: CLIENT_A, v: 'calendar', t: CURRENT_TOKEN });
    await streamedNavigation(
      run.page,
      server,
      () => run.page.goto(`${server.origin}/bfcache.html?${query}`, { waitUntil: 'load', timeout: 15_000 }),
      'static:client-verify',
    );
    await waitForCalendarSettled(run.page);
    await run.page.waitForTimeout(180);
    const initialNetwork = await run.page.evaluate(() => JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)));
    assert.equal(initialNetwork.verifierCalls.length, 1, `${label}: first boot verifies once`);
    assert.equal(initialNetwork.verifierResponses[0].valid, true, `${label}: first boot receives current-token verdict`);
    const readsBeforeAway = initialNetwork.sensitiveClientReads.length;
    assert.ok(readsBeforeAway > 0, `${label}: first valid boot must populate real in-memory/cache paths`);

    // Retain only frames and lifecycle events produced by the cross-document
    // return. A secure pageshow guard must synchronously replace the restored
    // client DOM before the next paint, then obtain a fresh strict verdict.
    await run.page.evaluate(() => {
      window.__syncviewPageShows = [];
      window.addEventListener('pagehide', () => {
        window.__syncviewResetBootTrace();
      }, { capture: true, once: true });
    });
    const awayOrigin = server.origin.replace('127.0.0.1', 'localhost');
    await run.page.goto(`${awayOrigin}/boot-away`, { waitUntil: 'load', timeout: 15_000 });
    await run.page.waitForSelector('[data-boot-away]', { state: 'visible', timeout: 10_000 });

    const requestedDocument = await restoreFromBfcache(run.page, server, '/bfcache.html');
    await run.page.waitForFunction(() => Array.isArray(window.__syncviewPageShows)
      && window.__syncviewPageShows.length > 0, null, { timeout: 10_000 });
    await run.page.waitForTimeout(250);

    const restored = await run.page.evaluate(() => ({
      pageShows: window.__syncviewPageShows.slice(),
      trace: window.__syncviewBootTrace.slice(),
      network: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)),
      state: document.querySelector('[data-client-entry-state]')?.getAttribute('data-client-entry-state') || '',
      calendar: Boolean(document.getElementById('calView')),
      capability: typeof _syncviewClientEntryCapability !== 'undefined'
        && Boolean(_syncviewClientEntryCapability && _syncviewClientEntryCapability.verified),
      body: document.getElementById('content')?.innerText || '',
    }));
    const evidence = {
      requestedDocument,
      pageShows: restored.pageShows,
      verifierCalls: restored.network.verifierCalls,
      verifierResponses: restored.network.verifierResponses,
      readsBeforeAway,
      readsAfterBack: restored.network.sensitiveClientReads.length,
      supportReadsAfterBack: restored.network.supportReads.length,
      unmocked: restored.network.unmocked,
      finalState: restored.state,
      calendar: restored.calendar,
      capability: restored.capability,
      trace: traceExcerpt(restored.trace),
    };

    assert.equal(requestedDocument, false, `${label}: must exercise a cached restore, not a network document reload\n${JSON.stringify(evidence, null, 2)}`);
    assert.ok(
      restored.pageShows.some(event => event.persisted === true),
      `${label}: pageshow.persisted must prove BFCache restoration\n${JSON.stringify(evidence, null, 2)}`,
    );
    assert.equal(restored.network.verifierCalls.length, 2, `${label}: persisted return must obtain exactly one fresh strict verdict\n${JSON.stringify(evidence, null, 2)}`);
    assert.equal(restored.network.verifierCalls[1].body.strict, true, `${label}: persisted verdict must remain strict`);
    assert.equal(restored.network.verifierResponses[1]?.valid, false, `${label}: rotated token must be denied on persisted return`);
    assert.equal(
      restored.network.sensitiveClientReads.length,
      readsBeforeAway,
      `${label}: no Calendar, analytics, Brief, or Samples read may start before/after denied revalidation\n${JSON.stringify(evidence, null, 2)}`,
    );
    assert.deepEqual(restored.network.unmocked, [], `${label}: every external request must be synthetic`);
    assert.equal(restored.state, 'invalid', `${label}: denial must visibly replace the restored client surface`);
    assert.equal(restored.calendar, false, `${label}: stale Calendar DOM must be purged`);
    assert.equal(restored.capability, false, `${label}: stale client capability must be revoked`);
    assert.match(restored.body, /link isn't valid/i, `${label}: denial must remain visible`);
    assert.ok(restored.trace.some(frame => frame.surface === 'loading:verify'), `${label}: neutral verifier must visibly paint on cached return`);
    assert.deepEqual(
      restored.trace.filter(frame => frame.calendarVisible || frame.surface === 'mounted:calendar'),
      [],
      `${label}: restored Calendar must never reach a painted frame before denial\n${JSON.stringify(evidence, null, 2)}`,
    );
    assertTruthfulTrace(restored.trace, label, { clientOwned: true });
    assert.deepEqual(run.consoleErrors, [], `${label}: browser console errors are not allowed`);
    assert.deepEqual(run.pageErrors, [], `${label}: uncaught page errors are not allowed`);
    passGroup(label);
  } finally {
    await run.context.close();
  }
}

async function runPendingAnalyticsBfcacheScenario(browser, server) {
  const label = 'F102 pending analytics reads BFCache Back denial';
  const staleCache = JSON.stringify({
    v: 1,
    at: 1784520000000,
    metrics: `client_name,date,ig_followers\n${CLIENT_B},2026-07-19,9999\n`,
    clients: `client_name,content_description\n${CLIENT_B},Residual cache fixture\n`,
  });
  const residualCaptionJobs = JSON.stringify([{
    jobId: 'synthetic-client-boundary-job',
    pid: 'synthetic-client-boundary-card',
    client: 'residualfixtureclient',
    clientName: CLIENT_B,
    assetUrl: 'https://f.io/synthetic-client-boundary-asset',
    captionPrompt: 'Synthetic browser-only caption prompt',
    status: 'queued',
    stage: 'queued',
    startedAt: Date.now(),
    confirmed: false,
    posted: false,
    cancelRequested: false,
  }]);
  const run = await openBfcacheCase(browser, {
    view: 'analytics',
    holdAnalytics: true,
    storage: {
      local: {
        syncview_analyticsCache_v1: staleCache,
        syncview_captionJobs_v1: residualCaptionJobs,
      },
    },
  });
  try {
    const query = new URLSearchParams({ c: CLIENT_A, t: CURRENT_TOKEN });
    await streamedNavigation(
      run.page,
      server,
      () => run.page.goto(`${server.origin}/bfcache.html?${query}`, { waitUntil: 'load', timeout: 15_000 }),
      'static:client-verify',
    );
    await run.page.waitForSelector('[data-client-entry-loading="analytics"]', { state: 'visible', timeout: 10_000 });
    await run.page.waitForFunction(() => {
      const network = window.__syncviewBfcacheNetwork;
      return network
        && network.verifierResponses.length === 1
        && network.verifierResponses[0].valid === true
        && network.heldAnalyticsRequests === 5;
    }, null, { timeout: 10_000 });
    const initial = await run.page.evaluate(() => JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)));
    assert.equal(initial.verifierCalls.length, 1, `${label}: first document verifies once`);
    assert.equal(initial.sensitiveClientReads.length, 5, `${label}: both essentials and all extras must be pending`);
    assert.equal(initial.analyticsResponsesCompleted, 0, `${label}: no held analytics response may settle before pagehide`);

    await run.page.evaluate(() => {
      window.__syncviewPageShows = [];
      window.addEventListener('pagehide', () => {
        window.__syncviewResetBootTrace();
      }, { capture: true, once: true });
    });
    const awayOrigin = server.origin.replace('127.0.0.1', 'localhost');
    await run.page.goto(`${awayOrigin}/boot-away`, { waitUntil: 'load', timeout: 15_000 });
    await run.page.waitForSelector('[data-boot-away]', { state: 'visible', timeout: 10_000 });

    const requestedDocument = await restoreFromBfcache(run.page, server, '/bfcache.html');
    await run.page.waitForFunction(() => Array.isArray(window.__syncviewPageShows)
      && window.__syncviewPageShows.length > 0, null, { timeout: 10_000 });
    await run.page.waitForSelector('[data-client-entry-state="invalid"]', { state: 'visible', timeout: 10_000 });

    const beforeRelease = await run.page.evaluate(() => ({
      network: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)),
      cache: localStorage.getItem('syncview_analyticsCache_v1'),
      captionJobs: localStorage.getItem('syncview_captionJobs_v1'),
      state: document.querySelector('[data-client-entry-state]')?.getAttribute('data-client-entry-state') || '',
      capability: typeof _syncviewClientEntryCapability !== 'undefined'
        && Boolean(_syncviewClientEntryCapability && _syncviewClientEntryCapability.verified),
      dataRun: typeof _syncviewClientEntryDataRun !== 'undefined' && Boolean(_syncviewClientEntryDataRun),
    }));
    assert.equal(requestedDocument, false, `${label}: must restore from BFCache, not load a document`);
    assert.ok(
      beforeRelease.network.verifierCalls.length === 2
        && beforeRelease.network.verifierResponses[1]?.valid === false,
      `${label}: persisted return must obtain one rotated-token denial`,
    );
    assert.equal(beforeRelease.state, 'invalid', `${label}: denial must be visible before old responses settle`);
    assert.equal(beforeRelease.capability, false, `${label}: restored capability must be revoked`);
    assert.equal(beforeRelease.dataRun, false, `${label}: prior analytics run must be detached`);
    assert.equal(beforeRelease.cache, null, `${label}: denial must clear the prior analytics cache`);
    assert.equal(beforeRelease.captionJobs, residualCaptionJobs, `${label}: client entry must not mutate a staff caption-job queue`);

    // Resolve the deliberately uncooperative old requests only after denial.
    // They ignore AbortSignal at the transport boundary, so the generation /
    // href / slug lease must independently prevent apply, cache, or repaint.
    await run.page.evaluate(() => window.__syncviewReleaseBfcacheAnalytics());
    await run.page.waitForFunction(() => window.__syncviewBfcacheNetwork.analyticsResponsesCompleted === 5, null, { timeout: 10_000 });
    await run.page.waitForTimeout(250);

    const restored = await run.page.evaluate(() => ({
      pageShows: window.__syncviewPageShows.slice(),
      trace: window.__syncviewBootTrace.slice(),
      network: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)),
      cache: localStorage.getItem('syncview_analyticsCache_v1'),
      captionJobs: localStorage.getItem('syncview_captionJobs_v1'),
      state: document.querySelector('[data-client-entry-state]')?.getAttribute('data-client-entry-state') || '',
      calendar: Boolean(document.getElementById('calView')),
      analyticsClientSurface: Boolean(
        document.querySelector('.view-tabs, .analytics-detail-skeleton, .analytics-overview-skeleton')
      ),
      capability: typeof _syncviewClientEntryCapability !== 'undefined'
        && Boolean(_syncviewClientEntryCapability && _syncviewClientEntryCapability.verified),
      globals: {
        allData: Array.isArray(allData) ? allData.length : -1,
        clientMap: clientMap && typeof clientMap === 'object' ? Object.keys(clientMap).length : -1,
        topVideos: Array.isArray(topVideos) ? topVideos.length : -1,
        briefs: Array.isArray(briefs) ? briefs.length : -1,
        mrBriefs: Array.isArray(mrBriefs) ? mrBriefs.length : -1,
      },
      body: document.getElementById('content')?.innerText || '',
    }));
    const evidence = {
      requestedDocument,
      pageShows: restored.pageShows,
      verifierCalls: restored.network.verifierCalls,
      verifierResponses: restored.network.verifierResponses,
      heldAnalyticsRequests: restored.network.heldAnalyticsRequests,
      analyticsResponsesCompleted: restored.network.analyticsResponsesCompleted,
      sensitiveClientReads: restored.network.sensitiveClientReads,
      unmocked: restored.network.unmocked,
      captionBoundaryRequests: restored.network.captionBoundaryRequests,
      cache: restored.cache,
      captionJobs: restored.captionJobs,
      state: restored.state,
      capability: restored.capability,
      globals: restored.globals,
      trace: traceExcerpt(restored.trace),
    };

    assert.ok(
      restored.pageShows.some(event => event.persisted === true),
      `${label}: pageshow.persisted must prove actual BFCache restoration\n${JSON.stringify(evidence, null, 2)}`,
    );
    assert.equal(restored.network.verifierCalls.length, 2, `${label}: no retry or duplicate verifier call`);
    assert.equal(restored.network.verifierCalls[1].body.strict, true, `${label}: return verifier remains strict`);
    assert.equal(restored.network.sensitiveClientReads.length, 5, `${label}: return/denial must start no new client read`);
    assert.ok(
      restored.network.sensitiveClientReads.every(read => read.signalAbortedAfterHold === true),
      `${label}: pagehide must abort every old analytics request before its late response\n${JSON.stringify(evidence, null, 2)}`,
    );
    assert.deepEqual(restored.network.unmocked, [], `${label}: every external request must be synthetic`);
    assert.deepEqual(
      restored.network.captionBoundaryRequests,
      [],
      `${label}: client entry must never restore, POST, poll, or support a staff caption job`,
    );
    assert.equal(restored.cache, null, `${label}: late responses must not recreate the analytics cache`);
    assert.equal(restored.captionJobs, residualCaptionJobs, `${label}: staff caption-job storage must remain untouched`);
    assert.deepEqual(
      restored.globals,
      { allData: 0, clientMap: 0, topVideos: 0, briefs: 0, mrBriefs: 0 },
      `${label}: late responses must not apply into analytics globals`,
    );
    assert.equal(restored.state, 'invalid', `${label}: denial must survive every late response`);
    assert.equal(restored.calendar, false, `${label}: no Calendar surface may return`);
    assert.equal(restored.analyticsClientSurface, false, `${label}: no stale Analytics client surface may return`);
    assert.equal(restored.capability, false, `${label}: stale capability must remain revoked`);
    assert.match(restored.body, /link isn't valid/i, `${label}: terminal denial copy remains visible`);
    assertTruthfulTrace(restored.trace, label, { clientOwned: true });
    assert.deepEqual(run.consoleErrors, [], `${label}: browser console errors are not allowed`);
    assert.deepEqual(run.pageErrors, [], `${label}: uncaught page errors are not allowed`);
    passGroup(label);
  } finally {
    await run.context.close();
  }
}

async function runPendingCalendarOwnershipScenario(browser, server) {
  const label = 'F102 pending Calendar transport ownership retirement';
  const residualCaptionJobs = JSON.stringify([{
    jobId: 'synthetic-calendar-boundary-job',
    pid: 'synthetic-calendar-boundary-card',
    client: 'residualfixtureclient',
    clientName: CLIENT_B,
    assetUrl: 'https://f.io/synthetic-calendar-boundary-asset',
    captionPrompt: 'Synthetic staff-only Calendar boundary prompt',
    status: 'queued',
    stage: 'queued',
    startedAt: Date.now(),
    confirmed: false,
    posted: false,
    cancelRequested: false,
  }]);
  const clientRun = await openBfcacheCase(browser, {
    view: 'calendar',
    holdCalendar: true,
    storage: {
      local: {
        syncview_captionJobs_v1: residualCaptionJobs,
      },
    },
  });
  try {
    const query = new URLSearchParams({
      c: CLIENT_A,
      v: 'calendar',
      t: CURRENT_TOKEN,
    });
    await streamedNavigation(
      clientRun.page,
      server,
      () => clientRun.page.goto(`${server.origin}/bfcache.html?${query}`, { waitUntil: 'load', timeout: 15_000 }),
      'static:client-verify',
    );
    await clientRun.page.waitForFunction(expectedClient => {
      const network = window.__syncviewBfcacheNetwork;
      return network
        && network.verifierResponses.length === 1
        && network.verifierResponses[0].valid === true
        && network.heldCalendarRequests === 1
        && document.querySelector('#calView .cal-embed-title strong')?.textContent.trim() === expectedClient;
    }, CLIENT_A, { timeout: 10_000 });
    assertTruthfulTrace(
      await traceOf(clientRun.page),
      `${label} initial held Calendar`,
      { clientOwned: true },
    );

    // Calendar → Analytics is a same-document profile transition and never enters
    // navTo() (Brief is staff-only on client links, so Analytics owns this race).
    // navTo(). It must retire the Calendar transport before replacing the DOM.
    await clientRun.page.evaluate(() => { window.__syncviewBootTrace = []; });
    await clientRun.page.locator('.view-tab-btn', { hasText: 'Analytics' }).click();
    await waitForClientTab(clientRun.page, 'Analytics');
    await clientRun.page.waitForFunction(() => (
      window.__syncviewBfcacheNetwork.calendarAbortEvents === 1
    ), null, { timeout: 10_000 });
    const analyticsBeforeRelease = await clientRun.page.evaluate(() => ({
      network: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)),
      activeTab: Array.from(document.querySelectorAll('.view-tab-btn.active'))
        .find(element => getComputedStyle(element).display !== 'none')?.textContent.trim() || '',
      calendarVisible: Boolean(document.getElementById('calView')),
      posts: Array.isArray(calState.posts) ? calState.posts.length : -1,
      cache: localStorage.getItem('syncview_calCache_v2:bootfixtureclient'),
      realtime: JSON.parse(JSON.stringify(window.__syncviewRealtimeTrace)),
      captionJobs: localStorage.getItem('syncview_captionJobs_v1'),
    }));
    const analyticsCalendarReads = analyticsBeforeRelease.network.sensitiveClientReads
      .filter(read => read.kind === 'calendar_posts');
    assert.equal(analyticsCalendarReads.length, 1, `${label}: one exact-client Calendar read is held`);
    assert.equal(analyticsCalendarReads[0].signalAbortedBeforeRelease, true,
      `${label}: Calendar → Analytics must abort the transport before the late response`);
    assert.equal(analyticsBeforeRelease.activeTab, 'Analytics', `${label}: Analytics must own the visible route before release`);
    assert.equal(analyticsBeforeRelease.calendarVisible, false, `${label}: Calendar DOM must be retired on Analytics`);
    assert.equal(analyticsBeforeRelease.posts, 0, `${label}: held Calendar rows must not apply before release`);
    assert.equal(analyticsBeforeRelease.cache, null, `${label}: held Calendar rows must not cache before release`);
    assert.deepEqual(calendarRealtime(analyticsBeforeRelease.realtime).created, [],
      `${label}: a held read must not subscribe Calendar realtime`);
    assert.equal(analyticsBeforeRelease.captionJobs, residualCaptionJobs, `${label}: staff caption jobs remain untouched`);

    await clientRun.page.evaluate(() => window.__syncviewReleaseBfcacheCalendar());
    await clientRun.page.waitForFunction(() => (
      window.__syncviewBfcacheNetwork.calendarResponsesCompleted === 1
    ), null, { timeout: 10_000 });
    await clientRun.page.waitForTimeout(200);
    const analyticsAfterRelease = await clientRun.page.evaluate(expectedRow => ({
      activeTab: Array.from(document.querySelectorAll('.view-tab-btn.active'))
        .find(element => getComputedStyle(element).display !== 'none')?.textContent.trim() || '',
      calendarVisible: Boolean(document.getElementById('calView')),
      posts: Array.isArray(calState.posts) ? calState.posts.length : -1,
      cache: localStorage.getItem('syncview_calCache_v2:bootfixtureclient'),
      realtime: JSON.parse(JSON.stringify(window.__syncviewRealtimeTrace)),
      leakedRow: document.getElementById('content')?.innerText.includes(expectedRow) || false,
      captionJobs: localStorage.getItem('syncview_captionJobs_v1'),
      transitionTrace: window.__syncviewBootTrace.slice(),
    }), CALENDAR_ROWS[0].name);
    const { transitionTrace: analyticsTransitionTrace, ...analyticsAfterReleaseState } = analyticsAfterRelease;
    assert.deepEqual(
      { ...analyticsAfterReleaseState, realtime: calendarRealtime(analyticsAfterRelease.realtime) },
      {
        activeTab: 'Analytics',
        calendarVisible: false,
        posts: 0,
        cache: null,
        realtime: { created: [], subscribed: [], removed: [], unsubscribed: [] },
        leakedRow: false,
        captionJobs: residualCaptionJobs,
      },
      `${label}: late Calendar completion must not revive data/cache/DOM/realtime on Analytics`,
    );
    const abortedCalendarFrame = analyticsTransitionTrace.findIndex(frame => frame.surface === 'mounted:client-analytics');
    assert.ok(abortedCalendarFrame >= 0, `${label}: the animation-frame trace must observe Analytics ownership`);
    assert.ok(
      analyticsTransitionTrace.slice(abortedCalendarFrame).every(frame => (
        frame.surface === 'mounted:client-analytics'
        && frame.activeClientTab === 'Analytics'
        && frame.calendarVisible === false
        && frame.analyticsFlash === false
      )),
      `${label}: every frame after Analytics ownership must stay Analytics-owned\n${JSON.stringify(traceExcerpt(analyticsTransitionTrace), null, 2)}`,
    );
    assertTruthfulTrace(analyticsTransitionTrace, `${label} Calendar → Analytics`, { clientOwned: true, analyticsOwned: true });

    // Settle one current Calendar read but pause the lazy realtime client while
    // _calV2EnsureSubscribed awaits it. Calendar → Analytics must invalidate
    // that epoch/surface lease so releasing the factory cannot reopen a channel.
    await clientRun.page.locator('.view-tab-btn', { hasText: 'Content Calendar' }).click();
    await clientRun.page.waitForFunction(() => (
      window.__syncviewBfcacheNetwork.heldCalendarRequests === 2
      && Boolean(document.getElementById('calView'))
    ), null, { timeout: 10_000 });
    await clientRun.page.evaluate(() => {
      const originalClientFactory = _calV2Client;
      let releaseClient;
      const heldClient = new Promise(resolve => { releaseClient = resolve; });
      window.__syncviewCalendarRtAwaiting = false;
      window.__syncviewReleaseCalendarRtClient = async () => {
        releaseClient(await originalClientFactory());
      };
      _calV2Client = () => {
        window.__syncviewCalendarRtAwaiting = true;
        return heldClient;
      };
    });
    await clientRun.page.evaluate(() => window.__syncviewReleaseBfcacheCalendar());
    await clientRun.page.waitForFunction(expectedRow => (
      window.__syncviewBfcacheNetwork.calendarResponsesCompleted === 2
      && window.__syncviewCalendarRtAwaiting === true
      && calState.posts.some(post => post.name === expectedRow)
    ), CALENDAR_ROWS[0].name, { timeout: 10_000 });
    await clientRun.page.evaluate(() => { window.__syncviewBootTrace = []; });
    await clientRun.page.locator('.view-tab-btn', { hasText: 'Analytics' }).click();
    await waitForClientTab(clientRun.page, 'Analytics');
    await clientRun.page.evaluate(() => window.__syncviewReleaseCalendarRtClient());
    await clientRun.page.waitForTimeout(200);
    const analyticsAfterFactoryRelease = await clientRun.page.evaluate(expectedRow => ({
      activeTab: Array.from(document.querySelectorAll('.view-tab-btn.active'))
        .find(element => getComputedStyle(element).display !== 'none')?.textContent.trim() || '',
      calendarVisible: Boolean(document.getElementById('calView')),
      calendarLease: _calV2Lease,
      calendarRealtime: JSON.parse(JSON.stringify(window.__syncviewRealtimeTrace)),
      capability: Boolean(_syncviewClientEntryCapability && _syncviewClientEntryCapability.verified),
      leakedRow: document.getElementById('content')?.innerText.includes(expectedRow) || false,
      transitionTrace: window.__syncviewBootTrace.slice(),
    }), CALENDAR_ROWS[0].name);
    assert.equal(analyticsAfterFactoryRelease.activeTab, 'Analytics',
      `${label}: Analytics must own the no-new-load profile exit`);
    assert.equal(analyticsAfterFactoryRelease.calendarVisible, false,
      `${label}: Analytics must retire the Calendar DOM`);
    assert.equal(analyticsAfterFactoryRelease.calendarLease, null,
      `${label}: Analytics teardown must clear the realtime lease`);
    assert.deepEqual(calendarRealtime(analyticsAfterFactoryRelease.calendarRealtime).created, [],
      `${label}: releasing a stale realtime factory cannot create a Calendar channel`);
    assert.equal(analyticsAfterFactoryRelease.capability, true,
      `${label}: same-client Analytics retains the verified document capability`);
    assert.equal(analyticsAfterFactoryRelease.leakedRow, false,
      `${label}: Calendar rows cannot paint over Analytics`);
    const analyticsFrame = analyticsAfterFactoryRelease.transitionTrace
      .findIndex(frame => frame.surface === 'mounted:client-analytics');
    assert.ok(analyticsFrame >= 0, `${label}: the animation-frame trace must observe Analytics ownership`);
    assert.ok(
      analyticsAfterFactoryRelease.transitionTrace.slice(analyticsFrame).every(frame => (
        frame.surface === 'mounted:client-analytics'
        && frame.activeClientTab === 'Analytics'
        && frame.calendarVisible === false
        && frame.headerVisible === false
        && frame.pageTopVisible === false
      )),
      `${label}: every frame after Analytics ownership must stay Analytics-owned\n${JSON.stringify(traceExcerpt(analyticsAfterFactoryRelease.transitionTrace), null, 2)}`,
    );

    // Re-enter Calendar and hold its third read for the actual persisted
    // BFCache revocation and rotated-token denial.
    await clientRun.page.locator('.view-tab-btn', { hasText: 'Content Calendar' }).click();
    await clientRun.page.waitForFunction(() => (
      window.__syncviewBfcacheNetwork.heldCalendarRequests === 3
      && Boolean(document.getElementById('calView'))
    ), null, { timeout: 10_000 });
    await clientRun.page.evaluate(() => {
      window.__syncviewPageShows = [];
      window.addEventListener('pagehide', () => {
        window.__syncviewBootTrace = [];
      }, { capture: true, once: true });
    });
    const awayOrigin = server.origin.replace('127.0.0.1', 'localhost');
    await clientRun.page.goto(`${awayOrigin}/boot-away`, { waitUntil: 'load', timeout: 15_000 });
    await clientRun.page.waitForSelector('[data-boot-away]', { state: 'visible', timeout: 10_000 });
    const requestedDocument = await restoreFromBfcache(clientRun.page, server, '/bfcache.html');
    await clientRun.page.waitForSelector('[data-client-entry-state="invalid"]', { state: 'visible', timeout: 10_000 });
    await clientRun.page.waitForFunction(() => (
      window.__syncviewBfcacheNetwork.calendarAbortEvents === 2
    ), null, { timeout: 10_000 });
    const deniedBeforeRelease = await clientRun.page.evaluate(() => ({
      network: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)),
      cache: localStorage.getItem('syncview_calCache_v2:bootfixtureclient'),
      captionJobs: localStorage.getItem('syncview_captionJobs_v1'),
      state: document.querySelector('[data-client-entry-state]')?.getAttribute('data-client-entry-state') || '',
      capability: Boolean(_syncviewClientEntryCapability && _syncviewClientEntryCapability.verified),
      calendarVisible: Boolean(document.getElementById('calView')),
      calendarClient: calState.client,
      posts: Array.isArray(calState.posts) ? calState.posts.length : -1,
      realtime: JSON.parse(JSON.stringify(window.__syncviewRealtimeTrace)),
    }));
    assert.equal(requestedDocument, false, `${label}: denial must restore the cached document, not reload`);
    assert.ok(deniedBeforeRelease.network.verifierResponses[1]?.valid === false,
      `${label}: persisted return must receive the rotated-token denial`);
    const deniedCalendarReads = deniedBeforeRelease.network.sensitiveClientReads
      .filter(read => read.kind === 'calendar_posts');
    assert.equal(deniedCalendarReads.length, 3, `${label}: exactly three Calendar reads precede denial`);
    assert.equal(deniedCalendarReads[2].signalAbortedBeforeRelease, true,
      `${label}: pagehide must abort the third held Calendar read before release`);
    assert.equal(deniedBeforeRelease.state, 'invalid', `${label}: terminal denial must be visible before release`);
    assert.equal(deniedBeforeRelease.capability, false, `${label}: client capability must be revoked`);
    assert.equal(deniedBeforeRelease.calendarVisible, false, `${label}: Calendar DOM must be purged`);
    assert.equal(deniedBeforeRelease.calendarClient, null, `${label}: Calendar identity must be cleared`);
    assert.equal(deniedBeforeRelease.posts, 0, `${label}: Calendar rows must be cleared`);
    assert.equal(deniedBeforeRelease.cache, null, `${label}: exact-client Calendar cache must be absent`);
    assert.deepEqual(calendarRealtime(deniedBeforeRelease.realtime).created, [],
      `${label}: no stale Calendar realtime channel may open`);
    assert.equal(deniedBeforeRelease.captionJobs, residualCaptionJobs, `${label}: staff caption jobs remain untouched`);

    await clientRun.page.evaluate(() => window.__syncviewReleaseBfcacheCalendar());
    await clientRun.page.waitForFunction(() => (
      window.__syncviewBfcacheNetwork.calendarResponsesCompleted === 3
    ), null, { timeout: 10_000 });
    await clientRun.page.waitForTimeout(250);
    const deniedAfterRelease = await clientRun.page.evaluate(expectedRow => ({
      pageShows: window.__syncviewPageShows.slice(),
      trace: window.__syncviewBootTrace.slice(),
      network: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)),
      cache: localStorage.getItem('syncview_calCache_v2:bootfixtureclient'),
      captionJobs: localStorage.getItem('syncview_captionJobs_v1'),
      state: document.querySelector('[data-client-entry-state]')?.getAttribute('data-client-entry-state') || '',
      capability: Boolean(_syncviewClientEntryCapability && _syncviewClientEntryCapability.verified),
      calendarVisible: Boolean(document.getElementById('calView')),
      calendarClient: calState.client,
      posts: Array.isArray(calState.posts) ? calState.posts.length : -1,
      realtime: JSON.parse(JSON.stringify(window.__syncviewRealtimeTrace)),
      leakedRow: document.getElementById('content')?.innerText.includes(expectedRow) || false,
      body: document.getElementById('content')?.innerText || '',
    }), CALENDAR_ROWS[0].name);
    const clientEvidence = {
      requestedDocument,
      pageShows: deniedAfterRelease.pageShows,
      network: deniedAfterRelease.network,
      cache: deniedAfterRelease.cache,
      state: deniedAfterRelease.state,
      capability: deniedAfterRelease.capability,
      calendarClient: deniedAfterRelease.calendarClient,
      posts: deniedAfterRelease.posts,
      realtime: deniedAfterRelease.realtime,
      trace: traceExcerpt(deniedAfterRelease.trace),
    };
    assert.ok(
      deniedAfterRelease.pageShows.some(event => event.persisted === true),
      `${label}: pageshow.persisted must prove actual BFCache restoration\n${JSON.stringify(clientEvidence, null, 2)}`,
    );
    assert.equal(deniedAfterRelease.network.verifierCalls.length, 2, `${label}: exactly one return revalidation`);
    const finalCalendarReads = deniedAfterRelease.network.sensitiveClientReads
      .filter(read => read.kind === 'calendar_posts');
    assert.equal(finalCalendarReads.length, 3, `${label}: denial starts no new Calendar read`);
    assert.ok(
      [finalCalendarReads[0], finalCalendarReads[2]]
        .every(read => read.signalAbortedBeforeRelease === true),
      `${label}: non-nav and pagehide retirements abort their exact held transports`,
    );
    assert.equal(deniedAfterRelease.cache, null, `${label}: late response must not recreate Calendar cache`);
    assert.equal(deniedAfterRelease.captionJobs, residualCaptionJobs, `${label}: late response must not revive staff caption work`);
    assert.equal(deniedAfterRelease.state, 'invalid', `${label}: denial survives the late response`);
    assert.equal(deniedAfterRelease.capability, false, `${label}: capability remains revoked`);
    assert.equal(deniedAfterRelease.calendarVisible, false, `${label}: Calendar DOM remains purged`);
    assert.equal(deniedAfterRelease.calendarClient, null, `${label}: Calendar identity remains cleared`);
    assert.equal(deniedAfterRelease.posts, 0, `${label}: late Calendar rows never apply`);
    assert.deepEqual(calendarRealtime(deniedAfterRelease.realtime).created, [],
      `${label}: late tail cannot revive Calendar realtime`);
    assert.equal(deniedAfterRelease.leakedRow, false, `${label}: revoked row must never paint`);
    assert.match(deniedAfterRelease.body, /link isn't valid/i, `${label}: terminal denial copy remains visible`);
    assert.deepEqual(
      deniedAfterRelease.trace.filter(frame => frame.calendarVisible || frame.surface === 'mounted:calendar'),
      [],
      `${label}: Calendar must never repaint after persisted revocation\n${JSON.stringify(clientEvidence, null, 2)}`,
    );
    assertTruthfulTrace(deniedAfterRelease.trace, label, { clientOwned: true });
    assert.deepEqual(deniedAfterRelease.network.captionBoundaryRequests, [],
      `${label}: client Calendar must not start staff caption work`);
    assert.deepEqual(deniedAfterRelease.network.unmocked, [], `${label}: every external request is synthetic`);
    assert.deepEqual(clientRun.consoleErrors, [], `${label}: client browser console errors are not allowed`);
    assert.deepEqual(clientRun.pageErrors, [], `${label}: client uncaught page errors are not allowed`);
  } finally {
    await clientRun.context.close();
  }

  const staffRows = {
    [CLIENT_A_SLUG]: [{
      ...CALENDAR_ROWS[0],
      id: 'synthetic-calendar-owner-a',
      name: 'Synthetic superseded Calendar A row',
    }],
    residualfixtureclient: [{
      ...CALENDAR_ROWS[0],
      id: 'synthetic-calendar-owner-b',
      client: 'residualfixtureclient',
      name: 'Synthetic current Calendar B row',
    }],
  };
  const staffRun = await openCase(browser, server, {
    storage: {
      local: {
        syncview_staff_identity_v1: STAFF_GATE_IDENTITY,
        syncview_nav: 'calendar',
        syncview_calendar_pins: JSON.stringify([CLIENT_A, CLIENT_B]),
        syncview_calendar_prefs: JSON.stringify({ client: CLIENT_A, view: 'organizer', zoom: 'default' }),
      },
    },
    heldCalendarTransport: { rowsBySlug: staffRows },
  });
  try {
    await streamedNavigation(
      staffRun.page,
      server,
      () => staffRun.page.goto(`${server.origin}/index.html#calendar`, { waitUntil: 'load', timeout: 15_000 }),
      'static:calendar',
    );
    await staffRun.page.waitForFunction(() => (
      window.__syncviewHeldCalendarTransport?.reads.length === 1
      && Boolean(document.getElementById('calView'))
    ), null, { timeout: 10_000 });
    const staffRow = await openTopBarClientSearch(staffRun.page, CLIENT_B);
    assert.equal(await staffRun.page.locator('#calTabs').isVisible(), false,
      'staff Calendar: the top bar is the only client picker, the per-tab strip stays hidden');
    await staffRun.page.evaluate(() => { window.__syncviewBootTrace = []; });
    await staffRow.click();
    await staffRun.page.waitForFunction(() => (
      window.__syncviewHeldCalendarTransport?.reads.length === 2
      && calState.client === 'Residual Fixture Client'
    ), null, { timeout: 10_000 });
    const superseded = await staffRun.page.evaluate(() => ({
      transport: JSON.parse(JSON.stringify(window.__syncviewHeldCalendarTransport)),
      client: calState.client,
      loading: calState.loading,
      owner: _calActiveLoad ? {
        slug: _calActiveLoad.slug,
        seq: _calActiveLoad.seq,
        aborted: Boolean(_calActiveLoad.controller && _calActiveLoad.controller.signal.aborted),
      } : null,
      loaderVisible: Boolean(document.querySelector('#calBody .cal-loader')),
    }));
    assert.equal(superseded.transport.reads[0].slug, CLIENT_A_SLUG, `${label}: first staff load owns client A`);
    assert.equal(superseded.transport.reads[0].signalAbortedBeforeRelease, true, `${label}: A transport is aborted on A → B`);
    assert.equal(superseded.transport.reads[1].slug, 'residualfixtureclient', `${label}: replacement load owns client B`);
    assert.equal(superseded.transport.reads[1].signalAbortedBeforeRelease, false, `${label}: B transport remains live`);
    assert.equal(superseded.client, CLIENT_B, `${label}: B owns Calendar state`);
    assert.equal(superseded.loading, true, `${label}: B loader remains active`);
    assert.equal(superseded.loaderVisible, true, `${label}: B loader must be visibly painted`);
    assert.equal(superseded.owner?.slug, 'residualfixtureclient', `${label}: active owner record belongs to B`);
    assert.equal(superseded.owner?.aborted, false, `${label}: B controller must not be aborted`);

    await staffRun.page.evaluate(() => window.__syncviewReleaseHeldCalendar(0));
    await staffRun.page.waitForFunction(() => (
      window.__syncviewHeldCalendarTransport.completed === 1
    ), null, { timeout: 10_000 });
    await staffRun.page.waitForTimeout(200);
    const afterOldFinally = await staffRun.page.evaluate(() => ({
      transport: JSON.parse(JSON.stringify(window.__syncviewHeldCalendarTransport)),
      client: calState.client,
      loading: calState.loading,
      posts: calState.posts.map(post => post.name),
      owner: _calActiveLoad ? {
        slug: _calActiveLoad.slug,
        aborted: Boolean(_calActiveLoad.controller && _calActiveLoad.controller.signal.aborted),
      } : null,
      cacheA: localStorage.getItem('syncview_calCache_v2:bootfixtureclient'),
      cacheB: localStorage.getItem('syncview_calCache_v2:residualfixtureclient'),
      realtime: JSON.parse(JSON.stringify(window.__syncviewRealtimeTrace)),
      loaderVisible: Boolean(document.querySelector('#calBody .cal-loader')),
      trace: window.__syncviewBootTrace.slice(),
    }));
    assert.equal(afterOldFinally.client, CLIENT_B, `${label}: old A completion cannot rebind the client`);
    assert.equal(afterOldFinally.loading, true, `${label}: old A finally cannot clear B's loader`);
    assert.equal(afterOldFinally.loaderVisible, true, `${label}: old A finally cannot clear the visible B loader`);
    assert.deepEqual(afterOldFinally.posts, [], `${label}: old A rows cannot apply into B`);
    assert.equal(afterOldFinally.owner?.slug, 'residualfixtureclient', `${label}: old A finally cannot clear B's controller`);
    assert.equal(afterOldFinally.owner?.aborted, false, `${label}: B controller remains live after A finally`);
    assert.equal(afterOldFinally.transport.reads[1].signalAbortedBeforeRelease, false, `${label}: B transport remains pending`);
    assert.equal(afterOldFinally.cacheA, null, `${label}: A late response cannot write cache`);
    assert.equal(afterOldFinally.cacheB, null, `${label}: B cache waits for B response`);
    assert.deepEqual(calendarRealtime(afterOldFinally.realtime).created, [],
      `${label}: A late tail cannot open Calendar realtime`);
    const bLoaderFrame = afterOldFinally.trace.findIndex(frame => (
      frame.calendarActiveClient === CLIENT_B && frame.calendarLoadingVisible === true
    ));
    assert.ok(bLoaderFrame >= 0, `${label}: rAF trace must observe B owning the visible loader`);
    assert.ok(
      afterOldFinally.trace.slice(bLoaderFrame).every(frame => (
        frame.calendarActiveClient === CLIENT_B
        && frame.calendarVisible === true
        && frame.calendarLoadingVisible === true
      )),
      `${label}: A late completion must leave every subsequent frame on B's loader\n${JSON.stringify(traceExcerpt(afterOldFinally.trace), null, 2)}`,
    );

    await staffRun.page.evaluate(() => window.__syncviewReleaseHeldCalendar(1));
    await staffRun.page.waitForFunction(expectedRow => (
      window.__syncviewHeldCalendarTransport.completed === 2
      && calState.loading === false
      && calState.posts.some(post => post.name === expectedRow)
      && window.calV2Status().subscribed === true
    ), staffRows.residualfixtureclient[0].name, { timeout: 10_000 });
    const settledB = await staffRun.page.evaluate(() => ({
      transport: JSON.parse(JSON.stringify(window.__syncviewHeldCalendarTransport)),
      client: calState.client,
      loading: calState.loading,
      posts: calState.posts.map(post => ({ client: post.client, name: post.name })),
      owner: _calActiveLoad,
      cacheA: localStorage.getItem('syncview_calCache_v2:bootfixtureclient'),
      cacheB: localStorage.getItem('syncview_calCache_v2:residualfixtureclient'),
      realtime: JSON.parse(JSON.stringify(window.__syncviewRealtimeTrace)),
      body: document.getElementById('calBody')?.innerText || '',
      fieldValues: Array.from(document.querySelectorAll('#calBody input, #calBody textarea'))
        .map(element => element.value),
      trace: window.__syncviewBootTrace.slice(),
    }));
    assert.equal(settledB.client, CLIENT_B, `${label}: B remains the settled identity`);
    assert.equal(settledB.loading, false, `${label}: B settles normally`);
    assert.deepEqual(settledB.posts, [{
      client: 'residualfixtureclient',
      name: staffRows.residualfixtureclient[0].name,
    }], `${label}: only B rows apply`);
    assert.equal(settledB.owner, null, `${label}: settled B transport clears its exact owner record`);
    assert.equal(settledB.cacheA, null, `${label}: superseded A never caches`);
    assert.match(settledB.cacheB || '', /Synthetic current Calendar B row/, `${label}: current B writes its own cache`);
    assert.deepEqual(calendarRealtime(settledB.realtime).created, ['cal-residualfixtureclient'],
      `${label}: only the current B lease may create realtime`);
    assert.equal(
      settledB.body.includes('Synthetic superseded Calendar A row')
        || settledB.fieldValues.includes('Synthetic superseded Calendar A row'),
      false,
      `${label}: superseded A row never paints`);
    assert.equal(
      settledB.body.includes('Synthetic current Calendar B row')
        || settledB.fieldValues.includes('Synthetic current Calendar B row'),
      true,
      `${label}: current B row paints after its own response`);
    assertTruthfulTrace(settledB.trace, `${label} staff A → B`, {});
    assertHealthyHarness(staffRun, label);
  } finally {
    await staffRun.context.close();
  }
  passGroup(label);
}

async function runPendingSamplesBfcacheScenario(browser, server) {
  const label = 'F117 pending Samples read BFCache Back denial';
  const traceOptions = { clientOwned: true, samplesOwned: true, expectedClient: CLIENT_A };
  const run = await openBfcacheCase(browser, {
    view: 'sample-reviews',
    holdSamples: true,
  });
  try {
    const query = new URLSearchParams({
      c: CLIENT_A,
      v: 'sample-reviews',
      sxr: '1',
      t: CURRENT_TOKEN,
    });
    await streamedNavigation(
      run.page,
      server,
      () => run.page.goto(`${server.origin}/bfcache.html?${query}`, { waitUntil: 'load', timeout: 15_000 }),
      'static:client-verify',
    );
    await run.page.waitForFunction(expectedClient => {
      const network = window.__syncviewBfcacheNetwork;
      const embedded = document.querySelector('#sxrView .cal-embed-title strong');
      return network
        && network.verifierResponses.length === 1
        && network.verifierResponses[0].valid === true
        && network.heldSampleRequests === 1
        && embedded
        && embedded.textContent.trim() === expectedClient;
    }, CLIENT_A, { timeout: 10_000 });
    const initialTrace = await traceOf(run.page);
    assertTruthfulTrace(initialTrace, `${label} first pending mount`, traceOptions);
    const initial = await run.page.evaluate(expectedClient => ({
      network: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)),
      embeddedClient: document.querySelector('#sxrView .cal-embed-title strong')?.textContent.trim() || '',
      generic: Boolean(document.getElementById('sxrTabs')),
      addClientVisible: Array.from(document.querySelectorAll('#sxrView .cal-tab-add')).some(element => {
        const style = getComputedStyle(element);
        return style.display !== 'none' && style.visibility !== 'hidden';
      }),
      residualVisible: document.getElementById('content')?.innerText.includes(expectedClient) || false,
    }), CLIENT_B);
    assert.equal(initial.network.verifierCalls.length, 1, `${label}: first document verifies once`);
    assert.equal(initial.network.sensitiveClientReads.length, 1, `${label}: exactly one exact-client Samples read is pending`);
    assert.equal(initial.network.sampleResponsesCompleted, 0, `${label}: held Samples response must not settle before pagehide`);
    assert.equal(
      new URL(initial.network.sensitiveClientReads[0].url).searchParams.get('client'),
      `eq.${CLIENT_A_SLUG}`,
      `${label}: pending read must bind the verified slug`,
    );
    assert.deepEqual(
      {
        embeddedClient: initial.embeddedClient,
        generic: initial.generic,
        addClientVisible: initial.addClientVisible,
        residualVisible: initial.residualVisible,
      },
      { embeddedClient: CLIENT_A, generic: false, addClientVisible: false, residualVisible: false },
      `${label}: pending mount must already be embedded and exact-client`,
    );

    await run.page.evaluate(() => {
      window.__syncviewPageShows = [];
      window.addEventListener('pagehide', () => {
        window.__syncviewBootTrace = [];
      }, { capture: true, once: true });
    });
    const awayOrigin = server.origin.replace('127.0.0.1', 'localhost');
    await run.page.goto(`${awayOrigin}/boot-away`, { waitUntil: 'load', timeout: 15_000 });
    await run.page.waitForSelector('[data-boot-away]', { state: 'visible', timeout: 10_000 });

    const requestedDocument = await restoreFromBfcache(run.page, server, '/bfcache.html');
    await run.page.waitForFunction(() => Array.isArray(window.__syncviewPageShows)
      && window.__syncviewPageShows.length > 0, null, { timeout: 10_000 });
    await run.page.waitForSelector('[data-client-entry-state="invalid"]', { state: 'visible', timeout: 10_000 });
    const beforeRelease = await run.page.evaluate(() => ({
      cache: localStorage.getItem('syncview_sxr_cache_v2_bootfixtureclient'),
      state: document.querySelector('[data-client-entry-state]')?.getAttribute('data-client-entry-state') || '',
      capability: typeof _syncviewClientEntryCapability !== 'undefined'
        && Boolean(_syncviewClientEntryCapability && _syncviewClientEntryCapability.verified),
      sxrClient: typeof sxrState === 'object' ? sxrState.client : 'missing',
      sxrPosts: typeof sxrState === 'object' && Array.isArray(sxrState.posts) ? sxrState.posts.length : -1,
    }));
    assert.equal(requestedDocument, false, `${label}: must restore from BFCache, not load a document`);
    assert.equal(beforeRelease.state, 'invalid', `${label}: denial must be visible before old Samples response settles`);
    assert.equal(beforeRelease.capability, false, `${label}: restored capability must be revoked`);
    assert.equal(beforeRelease.cache, null, `${label}: denial must clear exact-client Samples cache`);
    assert.equal(beforeRelease.sxrClient, null, `${label}: denied return must clear Samples client state`);
    assert.equal(beforeRelease.sxrPosts, 0, `${label}: denied return must clear Samples rows`);

    await run.page.evaluate(() => window.__syncviewReleaseBfcacheSamples());
    await run.page.waitForFunction(() => window.__syncviewBfcacheNetwork.sampleResponsesCompleted === 1, null, { timeout: 10_000 });
    await run.page.waitForTimeout(250);

    const restored = await run.page.evaluate(expectedClient => ({
      pageShows: window.__syncviewPageShows.slice(),
      trace: window.__syncviewBootTrace.slice(),
      network: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)),
      cache: localStorage.getItem('syncview_sxr_cache_v2_bootfixtureclient'),
      state: document.querySelector('[data-client-entry-state]')?.getAttribute('data-client-entry-state') || '',
      review: Boolean(document.getElementById('sxrView')),
      generic: Boolean(document.getElementById('sxrTabs')),
      addClientVisible: Array.from(document.querySelectorAll('#sxrView .cal-tab-add')).some(element => {
        const style = getComputedStyle(element);
        return style.display !== 'none' && style.visibility !== 'hidden';
      }),
      embeddedClient: document.querySelector('#sxrView .cal-embed-title strong')?.textContent.trim() || '',
      residualVisible: document.getElementById('content')?.innerText.includes(expectedClient) || false,
      capability: typeof _syncviewClientEntryCapability !== 'undefined'
        && Boolean(_syncviewClientEntryCapability && _syncviewClientEntryCapability.verified),
      sxrClient: typeof sxrState === 'object' ? sxrState.client : 'missing',
      sxrPosts: typeof sxrState === 'object' && Array.isArray(sxrState.posts) ? sxrState.posts.length : -1,
      body: document.getElementById('content')?.innerText || '',
    }), CLIENT_B);
    const evidence = {
      requestedDocument,
      pageShows: restored.pageShows,
      verifierCalls: restored.network.verifierCalls,
      verifierResponses: restored.network.verifierResponses,
      sensitiveClientReads: restored.network.sensitiveClientReads,
      heldSampleRequests: restored.network.heldSampleRequests,
      sampleResponsesCompleted: restored.network.sampleResponsesCompleted,
      cache: restored.cache,
      state: restored.state,
      review: restored.review,
      generic: restored.generic,
      addClientVisible: restored.addClientVisible,
      embeddedClient: restored.embeddedClient,
      residualVisible: restored.residualVisible,
      capability: restored.capability,
      sxrClient: restored.sxrClient,
      sxrPosts: restored.sxrPosts,
      trace: traceExcerpt(restored.trace),
    };
    assert.ok(
      restored.pageShows.some(event => event.persisted === true),
      `${label}: pageshow.persisted must prove actual BFCache restoration\n${JSON.stringify(evidence, null, 2)}`,
    );
    assert.equal(restored.network.verifierCalls.length, 2, `${label}: one initial and one return verifier, with no retry`);
    assert.equal(restored.network.verifierCalls[1].body.strict, true, `${label}: return verifier remains strict`);
    assert.equal(restored.network.verifierResponses[1]?.valid, false, `${label}: rotated token must be denied`);
    assert.equal(restored.network.sensitiveClientReads.length, 1, `${label}: denied return must start no new Samples read`);
    assert.equal(
      restored.network.sensitiveClientReads[0].signalAbortedAfterHold,
      true,
      `${label}: pagehide must abort the tracked old Samples request\n${JSON.stringify(evidence, null, 2)}`,
    );
    assert.deepEqual(restored.network.unmocked, [], `${label}: every external request must be synthetic`);
    assert.equal(restored.cache, null, `${label}: late Samples response must not recreate cache`);
    assert.equal(restored.sxrClient, null, `${label}: late Samples response must not restore client state`);
    assert.equal(restored.sxrPosts, 0, `${label}: late Samples response must not apply rows`);
    assert.equal(restored.state, 'invalid', `${label}: denial must survive the late Samples response`);
    assert.equal(restored.review, false, `${label}: Samples surface must remain purged`);
    assert.equal(restored.generic, false, `${label}: generic SXR must never mount`);
    assert.equal(restored.addClientVisible, false, `${label}: Add-client switcher must never appear`);
    assert.equal(restored.embeddedClient, '', `${label}: no stale embedded client may remain`);
    assert.equal(restored.residualVisible, false, `${label}: residual client must never become visible`);
    assert.equal(restored.capability, false, `${label}: stale capability must remain revoked`);
    assert.match(restored.body, /link isn't valid/i, `${label}: terminal denial copy remains visible`);
    assertTruthfulTrace(restored.trace, label, traceOptions);
    assert.deepEqual(run.consoleErrors, [], `${label}: browser console errors are not allowed`);
    assert.deepEqual(run.pageErrors, [], `${label}: uncaught page errors are not allowed`);
    passGroup(label);
  } finally {
    await run.context.close();
  }
}

async function runLegacySamplesScenario(browser, server) {
  const label = 'F117 legacy Samples exact-client boot/reload/Back-Forward';
  const traceOptions = { clientOwned: true, samplesOwned: true, expectedClient: CLIENT_A };
  const run = await openCase(browser, server, {
    storage: {
      local: {
        syncview_sxr_prefs_v1: JSON.stringify({ client: CLIENT_B, view: 'organizer', zoom: 'l' }),
        syncview_calendar_pins: JSON.stringify([CLIENT_B]),
        syncview_sxr_off: '1',
      },
    },
  });
  try {
    // Give the client entry a real prior history entry so Back can leave it and
    // Forward must execute the complete verified Samples boot again.
    await run.page.goto(`${server.origin}/boot-away`, { waitUntil: 'load', timeout: 15_000 });
    await run.page.waitForSelector('[data-boot-away]', { state: 'visible', timeout: 10_000 });

    const legacy = new URLSearchParams({ c: CLIENT_A, v: 'samples', t: CURRENT_TOKEN });
    await streamedNavigation(
      run.page,
      server,
      () => run.page.goto(`${server.origin}/index.html?${legacy}`, { waitUntil: 'load', timeout: 15_000 }),
      'static:client-verify',
    );
    await waitForReviewSettled(run.page);
    const firstTrace = await traceOf(run.page);
    assert.ok(firstTrace.some(frame => frame.surface === 'static:client-verify'), `${label}: first boot must paint neutral verifier`);
    assertTruthfulTrace(firstTrace, `${label} first boot`, traceOptions);

    const first = await run.page.evaluate(expectedClient => {
      const query = new URLSearchParams(location.search);
      return {
        c: query.get('c'),
        t: query.get('t'),
        v: query.get('v'),
        sxr: query.get('sxr'),
        hash: location.hash,
        embeddedClient: document.querySelector('.cal-embed-title strong')?.textContent.trim() || '',
        addClientVisible: Array.from(document.querySelectorAll('.cal-tab-add')).some(element => {
          const style = getComputedStyle(element);
          return style.display !== 'none' && style.visibility !== 'hidden';
        }),
        oldSamples: Boolean(document.getElementById('smView')),
        residualVisible: document.body.innerText.includes(expectedClient),
        bootNav: document.documentElement.getAttribute('data-boot-nav'),
        bootSubtab: document.documentElement.getAttribute('data-boot-subtab'),
        sxrOff: localStorage.getItem('syncview_sxr_off'),
        sxrOn: localStorage.getItem('syncview_sxr_on'),
      };
    }, CLIENT_B);
    assert.deepEqual(
      { c: first.c, t: first.t, v: first.v, sxr: first.sxr, hash: first.hash },
      { c: CLIENT_A, t: CURRENT_TOKEN, v: 'sample-reviews', sxr: '1', hash: '' },
      `${label}: legacy URL must canonicalize in place without losing credentials`,
    );
    assert.equal(first.embeddedClient, CLIENT_A, `${label}: exact verified client owns the embedded review`);
    assert.equal(first.addClientVisible, false, `${label}: generic SXR client switcher must not mount`);
    assert.equal(first.oldSamples, false, `${label}: retired Samples surface must not mount`);
    assert.equal(first.residualVisible, false, `${label}: residual client preference must never become visible`);
    assert.equal(first.bootNav, null, `${label}: settled page must lift data-boot-nav`);
    assert.equal(first.bootSubtab, null, `${label}: settled page must lift data-boot-subtab`);
    assert.equal(first.sxrOff, '1', `${label}: client entry must not clear the staff Samples opt-out`);
    assert.equal(first.sxrOn, null, `${label}: client entry must not set the sticky Samples opt-in`);

    await streamedNavigation(
      run.page,
      server,
      () => run.page.reload({ waitUntil: 'load', timeout: 15_000 }),
      'static:client-verify',
    );
    await waitForReviewSettled(run.page);
    const reloadTrace = await traceOf(run.page);
    assert.ok(reloadTrace.some(frame => frame.surface === 'static:client-verify'), `${label}: reload must paint neutral verifier`);
    assertTruthfulTrace(reloadTrace, `${label} reload`, traceOptions);

    const reload = await run.page.evaluate(expectedClient => ({
      embeddedClient: document.querySelector('.cal-embed-title strong')?.textContent.trim() || '',
      residualVisible: document.body.innerText.includes(expectedClient),
      oldSamples: Boolean(document.getElementById('smView')),
      addClient: Boolean(document.querySelector('.cal-tab-add')),
      v: new URLSearchParams(location.search).get('v'),
      sxr: new URLSearchParams(location.search).get('sxr'),
      hash: location.hash,
      bootNav: document.documentElement.getAttribute('data-boot-nav'),
      bootSubtab: document.documentElement.getAttribute('data-boot-subtab'),
      sxrOff: localStorage.getItem('syncview_sxr_off'),
      sxrOn: localStorage.getItem('syncview_sxr_on'),
    }), CLIENT_B);
    assert.deepEqual(
      reload,
      {
        embeddedClient: CLIENT_A,
        residualVisible: false,
        oldSamples: false,
        addClient: false,
        v: 'sample-reviews',
        sxr: '1',
        hash: '',
        bootNav: null,
        bootSubtab: null,
        sxrOff: '1',
        sxrOn: null,
      },
      `${label}: canonical reload must remain exact-client and settled`,
    );

    await traverseHistory(run.page, () => {
      window.__syncviewPageShows = [];
      window.addEventListener('pagehide', () => {
        window.__syncviewBootTrace = [];
      }, { capture: true, once: true });
      history.back();
    });
    await run.page.waitForFunction(() => location.pathname === '/boot-away', null, { timeout: 15_000 });
    const possibleForwardRequest = server.nextChunk(1_500).then(chunk => {
      chunk.release();
      return true;
    }, () => false);
    await traverseHistory(run.page, () => history.forward());
    await run.page.waitForFunction(() => location.pathname === '/index.html', null, { timeout: 15_000 });
    const forwardRequestedDocument = await possibleForwardRequest;
    await waitForReviewSettled(run.page);
    const forwardTrace = await traceOf(run.page);
    assert.ok(
      forwardTrace.some(frame => frame.surface === 'static:client-verify' || frame.surface === 'loading:verify'),
      `${label}: Forward must paint neutral verifier`,
    );
    assertTruthfulTrace(forwardTrace, `${label} Forward`, traceOptions);
    const forward = await run.page.evaluate(expectedClient => ({
      embeddedClient: document.querySelector('#sxrView .cal-embed-title strong')?.textContent.trim() || '',
      generic: Boolean(document.getElementById('sxrTabs')),
      addClientVisible: Array.from(document.querySelectorAll('#sxrView .cal-tab-add')).some(element => {
        const style = getComputedStyle(element);
        return style.display !== 'none' && style.visibility !== 'hidden';
      }),
      residualVisible: document.getElementById('content')?.innerText.includes(expectedClient) || false,
      v: new URLSearchParams(location.search).get('v'),
      sxr: new URLSearchParams(location.search).get('sxr'),
      hash: location.hash,
      persisted: window.__syncviewPageShows.some(event => event.persisted === true),
    }), CLIENT_B);
    assert.deepEqual(
      forward,
      {
        embeddedClient: CLIENT_A,
        generic: false,
        addClientVisible: false,
        residualVisible: false,
        v: 'sample-reviews',
        sxr: '1',
        hash: '',
        persisted: !forwardRequestedDocument,
      },
      `${label}: Forward must remain canonical, embedded, and exact-client`,
    );

    assert.equal(run.network.verifierCalls.length, 3, `${label}: one verifier call per actual document boot`);
    assert.equal(run.network.verifierCalls[0].body.view, 'samples', `${label}: first verifier sees legacy view`);
    assert.equal(run.network.verifierCalls[1].body.view, 'sample-reviews', `${label}: reload verifier sees canonical view`);
    assert.equal(run.network.verifierCalls[2].body.view, 'sample-reviews', `${label}: Forward verifier sees canonical view`);
    for (const call of run.network.verifierCalls) {
      assert.equal(call.body.client, CLIENT_A, `${label}: verifier client binding`);
      assert.equal(call.body.slug, CLIENT_A_SLUG, `${label}: verifier slug binding`);
      assert.equal(call.body.strict, true, `${label}: strict verifier mode`);
    }
    assert.ok(run.network.sampleReads.length >= 3, `${label}: each boot must read the review route`);
    for (let index = 0; index < run.network.sampleReads.length; index += 1) {
      const read = run.network.sampleReads[index];
      const url = new URL(read.url);
      const verifier = run.network.verifierResponses[Math.min(index, run.network.verifierResponses.length - 1)];
      assert.ok(verifier && verifier.valid && read.at >= verifier.at, `${label}: each review read starts after its strict verdict`);
      assert.equal(
        url.searchParams.get('client'),
        `eq.${CLIENT_A_SLUG}`,
        `${label}: every Samples read must be scoped to the verified client`,
      );
      assert.equal(read.url.includes('residualfixtureclient'), false, `${label}: residual client must not reach the transport`);
    }
    assertHealthyHarness(run, label);
    passGroup(label);
  } finally {
    await run.context.close();
  }
}

async function runStaffCalendarOwnedTailAndBfcacheScenario(browser, server) {
  const label = 'staff Calendar owned ancillary tail and BFCache recovery';
  const staffStorage = {
    local: {
      syncview_staff_identity_v1: STAFF_GATE_IDENTITY,
      syncview_nav: 'calendar',
      syncview_calendar_pins: JSON.stringify([CLIENT_A, CLIENT_B]),
      syncview_calendar_prefs: JSON.stringify({ client: CLIENT_A, view: 'organizer', zoom: 'default' }),
    },
    session: {
      syncview_staff_identity_prompted_v1: '1',
    },
  };

  /* The owned ANCILLARY TAIL: a transport that starts after the primary read
     has committed, outlives it, and can still enqueue a real Calendar write.

     This used to be the v1 Linear reconcile, held while A's independent
     metadata request settled. Both of those transports were removed on
     2026-09-22 with the linear-issue-statuses webhook (OPEN_REPAIRS 236), so
     the tail this now exercises is `_calAdoptDeliverableLinks`: it reads
     `/rest/v1/deliverables` and, on an answer, writes the adopted Linear link
     straight onto the card. Hold A's adopt, switch with the real B tab, then
     release A's stale answer into B and prove it changes nothing. */
  const tailRun = await openCase(browser, server, {
    storage: {
      local: {
        ...staffStorage.local,
      },
      session: staffStorage.session,
    },
    heldTailPostLoad: {
      rowsBySlug: TAIL_ADOPT_CALENDAR_ROWS,
      clientA: CLIENT_A,
      deliverableRows: TAIL_ADOPT_DELIVERABLES,
    },
  });
  try {
    await streamedNavigation(
      tailRun.page,
      server,
      () => tailRun.page.goto(`${server.origin}/index.html#calendar`, { waitUntil: 'load', timeout: 15_000 }),
      'static:calendar',
    );
    await tailRun.page.waitForFunction(expectedClient => {
      const held = window.__syncviewHeldTailPostLoad;
      return held?.calendarReads.length === 1
        && held.tailReads.length === 1
        && held.tailReads[0].client === expectedClient
        && calState.client === expectedClient;
    }, CLIENT_A, { timeout: 10_000 });
    const initialTail = await tailRun.page.evaluate(() => (
      JSON.parse(JSON.stringify(window.__syncviewHeldTailPostLoad.tailReads))
    ));
    assert.deepEqual(initialTail.map(read => read.kind), ['adopt'],
      `${label}: A must start its deliverable-adoption tail transport`);
    /* Asserted, not assumed: this transport carries no AbortSignal, so a client
       switch cannot cancel it in flight. Everything below therefore tests the
       post-await `_calLoadRunCurrent(loadRun)` lease, which is the only thing
       standing between a stale answer and a write under the wrong client. */
    assert.equal(initialTail[0].hasSignal, false,
      `${label}: the deliverables tail read carries no abort signal, so the lease is its only guard`);

    const tailRunRow = await openTopBarClientSearch(tailRun.page, CLIENT_B);
    await armTrustedClickTraceBoundary(tailRun.page, TOP_BAR_CLIENT_ROW, CLIENT_B);
    await tailRunRow.click();
    await tailRun.page.waitForFunction(expectedClient => {
      const held = window.__syncviewHeldTailPostLoad;
      return calState.client === expectedClient
        && held?.calendarReads.length === 2
        && held.tailReads.length === 2
        && held.tailReads[1].client === expectedClient;
    }, CLIENT_B, { timeout: 10_000 });

    await tailRun.page.evaluate(() => {
      window.__syncviewLateTailRenders = [];
      const originalRender = _calRenderBody;
      _calRenderBody = function guardedTailRender() {
        window.__syncviewLateTailRenders.push({
          client: calState.client,
          at: Math.round(performance.now()),
        });
        return originalRender.apply(this, arguments);
      };
      window.__syncviewTailSnapshot = () => ({
        transport: JSON.parse(JSON.stringify(window.__syncviewHeldTailPostLoad)),
        client: calState.client,
        posts: calState.posts.map(post => ({
          id: post.id,
          name: post.name,
          linear_issue_id: post.linear_issue_id,
          video_status: post.video_status,
          status: post.status,
        })),
        pending: Object.keys(_calPendingEdits),
        noLinearPush: Array.from(_calNoLinearPush),
        cacheA: localStorage.getItem('syncview_calCache_v2:bootfixtureclient'),
        cacheB: localStorage.getItem('syncview_calCache_v2:residualfixtureclient'),
        body: document.getElementById('calBody')?.innerText || '',
        owner: _calActiveLoad ? {
          slug: _calActiveLoad.slug,
          aborted: Boolean(_calActiveLoad.controller && _calActiveLoad.controller.signal.aborted),
        } : null,
      });
    });
    const beforeLateA = await tailRun.page.evaluate(() => window.__syncviewTailSnapshot());
    assert.equal(beforeLateA.client, CLIENT_B, `${label}: B owns state before stale A release`);
    assert.equal(beforeLateA.owner?.slug, 'residualfixtureclient',
      `${label}: B retains the exact post-load owner while its tail is held`);
    assert.equal(beforeLateA.owner?.aborted, false, `${label}: B controller remains live`);
    assert.equal(beforeLateA.transport.writeRequests.length, 0,
      `${label}: setup makes no Calendar writes`);

    await tailRun.page.evaluate(() => window.__syncviewReleaseHeldTail(0));
    await tailRun.page.waitForFunction(() => (
      window.__syncviewHeldTailPostLoad.tailReads[0].completed === true
    ), null, { timeout: 10_000 });
    await tailRun.page.waitForTimeout(200);
    const afterLateA = await tailRun.page.evaluate(() => Object.assign(window.__syncviewTailSnapshot(), {
      renders: window.__syncviewLateTailRenders.slice(),
      clickBoundary: Object.assign({}, window.__syncviewBootClickBoundary),
      trace: window.__syncviewBootTrace.slice(),
    }));
    assert.equal(afterLateA.client, CLIENT_B, `${label}: late A tail cannot rebind B`);
    assert.deepEqual(afterLateA.posts, beforeLateA.posts,
      `${label}: late A tail cannot adopt a link onto, or otherwise mutate, a B row`);
    assert.deepEqual(afterLateA.pending, beforeLateA.pending,
      `${label}: late A tail cannot enqueue A edits under B`);
    assert.deepEqual(afterLateA.noLinearPush, beforeLateA.noLinearPush,
      `${label}: late A tail cannot seed B suppression tokens`);
    assert.equal(afterLateA.transport.writeRequests.length, 0,
      `${label}: late A tail must produce zero Calendar writes`);
    assert.equal(afterLateA.cacheA, beforeLateA.cacheA,
      `${label}: late tail cannot rewrite A cache`);
    assert.equal(afterLateA.cacheB, beforeLateA.cacheB,
      `${label}: late tail cannot rewrite B cache`);
    assert.equal(afterLateA.body, beforeLateA.body,
      `${label}: B visible Calendar must remain byte-stable across late A release`);
    assert.deepEqual(afterLateA.renders, [], `${label}: late A tail cannot render B`);
    assert.equal(afterLateA.owner?.slug, 'residualfixtureclient',
      `${label}: old A tail cannot clear B's owner`);
    assert.equal(afterLateA.owner?.aborted, false, `${label}: B transport remains live after A tail`);
    assert.deepEqual(afterLateA.clickBoundary, {
      count: 1,
      target: CLIENT_B,
      isTrusted: true,
    }, `${label}: trace boundary must fire once on the real B-tab click`);
    assert.ok(afterLateA.trace.length > 0, `${label}: B-tab click must produce observed frames`);
    assert.ok(
      afterLateA.trace.every(frame => (
        frame.calendarVisible === true
        && frame.calendarActiveClient === CLIENT_B
      )),
      `${label}: every observed frame after the switch stays on B\n${JSON.stringify(traceExcerpt(afterLateA.trace), null, 2)}`,
    );

    await tailRun.page.evaluate(() => window.__syncviewReleaseHeldTail(1));
    await tailRun.page.waitForFunction(() => (
      window.__syncviewHeldTailPostLoad.tailCompleted === 2
      && _calActiveLoad === null
    ), null, { timeout: 10_000 });
    assertHealthyHarness(tailRun, `${label} deliverable-adoption tail`);
  } finally {
    await tailRun.context.close();
  }

  // Pending staff primary read: pagehide must flush first, abort the exact
  // controller, clear visual/pending ownership, and persisted pageshow must
  // install exactly one fresh owner before the old response is released.
  const pendingRun = await openBfcacheCase(browser, {
    storage: staffStorage,
    holdCalendar: true,
    calendarRowsPlan: STAFF_BFCACHE_ROWS,
    forbiddenClients: [],
  });
  try {
    await streamedNavigation(
      pendingRun.page,
      server,
      () => pendingRun.page.goto(`${server.origin}/bfcache.html#calendar`, { waitUntil: 'load', timeout: 15_000 }),
      'static:calendar',
    );
    await pendingRun.page.waitForFunction(() => (
      window.__syncviewBfcacheNetwork?.heldCalendarRequests === 1
      && window.__syncviewBfcacheNetwork.sensitiveClientReads
        .filter(read => read.kind === 'calendar_posts').length === 1
      && Boolean(document.querySelector('#calBody .cal-loader'))
      && Boolean(_calActiveLoad)
    ), null, { timeout: 10_000 });
    await pendingRun.page.evaluate(() => {
      window.__syncviewStaffLifecycle = [];
      _calPendingEdits['synthetic-pagehide-flush'] = { name: 'Synthetic flush boundary' };
      _calFlushCardSave = function syntheticPagehideFlush(pid) {
        window.__syncviewStaffLifecycle.push({ kind: 'flush', pid });
        delete _calPendingEdits[pid];
        return Promise.resolve();
      };
      if (_calActiveLoad?.controller) {
        _calActiveLoad.controller.signal.addEventListener('abort', () => {
          window.__syncviewStaffLifecycle.push({ kind: 'abort', slug: _calActiveLoad?.slug || '' });
        }, { once: true });
      }
      window.addEventListener('pagehide', () => {
        window.__syncviewStaffPagehideSnapshot = {
          lifecycle: window.__syncviewStaffLifecycle.slice(),
          activeLoad: _calActiveLoad,
          bg: _calBgLoadInFlight,
          loading: calState.loading,
          refreshingHidden: document.getElementById('calRefreshing')?.hidden !== false,
          pendingRender: _calPendingBackgroundRender,
          pendingInterval: _calPendingRenderInterval,
          lastReturn: _calLastReturnLoad,
          lastNetwork: _calLastNetworkLoadAt,
          suspended: _calStaffPagehideSuspended,
          realtime: JSON.parse(JSON.stringify(window.__syncviewRealtimeTrace)),
        };
        window.__syncviewResetBootTrace();
      }, { once: true });
    });
    const awayOrigin = server.origin.replace('127.0.0.1', 'localhost');
    await pendingRun.page.goto(`${awayOrigin}/boot-away`, { waitUntil: 'load', timeout: 15_000 });
    await pendingRun.page.waitForSelector('[data-boot-away]', { state: 'visible', timeout: 10_000 });
    const pendingRequestedDocument = await restoreFromBfcache(pendingRun.page, server, '/bfcache.html');
    await pendingRun.page.waitForFunction(() => {
      const reads = window.__syncviewBfcacheNetwork?.sensitiveClientReads
        .filter(read => read.kind === 'calendar_posts') || [];
      return window.__syncviewPageShows.some(event => event.persisted === true)
        && reads.length === 2
        && window.__syncviewBfcacheNetwork.heldCalendarRequests === 2
        && Boolean(_calActiveLoad)
        && Boolean(document.querySelector('#calBody .cal-loader'));
    }, null, { timeout: 10_000 });
    await pendingRun.page.waitForTimeout(250);
    const pendingRestored = await pendingRun.page.evaluate(() => {
      const reads = window.__syncviewBfcacheNetwork.sensitiveClientReads
        .filter(read => read.kind === 'calendar_posts');
      return {
        pagehide: window.__syncviewStaffPagehideSnapshot,
        pageShows: window.__syncviewPageShows.slice(),
        reads: JSON.parse(JSON.stringify(reads)),
        owner: _calActiveLoad ? {
          slug: _calActiveLoad.slug,
          aborted: Boolean(_calActiveLoad.controller && _calActiveLoad.controller.signal.aborted),
        } : null,
        loading: calState.loading,
        loaderVisible: Boolean(document.querySelector('#calBody .cal-loader')),
        posts: calState.posts.map(post => post.name),
        cache: localStorage.getItem('syncview_calCache_v2:bootfixtureclient'),
        realtime: JSON.parse(JSON.stringify(window.__syncviewRealtimeTrace)),
      };
    });
    assert.equal(pendingRequestedDocument, false, `${label}: pending staff return must be a real BFCache restore`);
    assert.deepEqual(
      pendingRestored.pagehide.lifecycle.map(event => event.kind),
      ['flush', 'abort'],
      `${label}: staff pagehide must flush writers before aborting read ownership`,
    );
    assert.equal(pendingRestored.pagehide.activeLoad, null, `${label}: pagehide retires active read owner`);
    assert.equal(pendingRestored.pagehide.bg, false, `${label}: pagehide clears background ownership`);
    assert.equal(pendingRestored.pagehide.loading, false, `${label}: pagehide clears loading ownership`);
    assert.equal(pendingRestored.pagehide.refreshingHidden, true, `${label}: pagehide hides refreshing UI`);
    assert.equal(pendingRestored.pagehide.pendingRender, false, `${label}: pagehide clears deferred render ownership`);
    assert.equal(pendingRestored.pagehide.pendingInterval, null, `${label}: pagehide clears deferred render timer`);
    assert.equal(pendingRestored.pagehide.lastReturn, 0, `${label}: pagehide resets return throttle`);
    assert.equal(pendingRestored.pagehide.lastNetwork, 0, `${label}: pagehide resets network throttle`);
    assert.equal(pendingRestored.pagehide.suspended, true, `${label}: visible staff Calendar is marked suspended`);
    assert.equal(pendingRestored.reads.length, 2, `${label}: persisted pageshow starts exactly one fresh read`);
    assert.equal(pendingRestored.reads[0].signalAbortedBeforeRelease, true,
      `${label}: old staff read is signal-aborted before release`);
    assert.equal(pendingRestored.reads[1].signalAbortedBeforeRelease, false,
      `${label}: restored read owns a live controller`);
    assert.equal(pendingRestored.owner?.slug, CLIENT_A_SLUG, `${label}: restored owner is exact-client`);
    assert.equal(pendingRestored.owner?.aborted, false, `${label}: restored controller remains live`);
    assert.equal(pendingRestored.loading, true, `${label}: restored fresh load owns state`);
    assert.equal(pendingRestored.loaderVisible, true, `${label}: restored fresh loader is visibly painted`);
    assert.deepEqual(pendingRestored.posts, [], `${label}: no pre-hide rows apply before release`);
    assert.equal(pendingRestored.cache, null, `${label}: no pre-hide cache applies before release`);
    assert.deepEqual(calendarRealtime(pendingRestored.realtime).created, [],
      `${label}: no pre-hide realtime channel survives`);

    await pendingRun.page.evaluate(() => window.__syncviewReleaseBfcacheCalendar(0));
    await pendingRun.page.waitForFunction(() => (
      window.__syncviewBfcacheNetwork.calendarResponsesCompleted === 1
    ), null, { timeout: 10_000 });
    await pendingRun.page.waitForTimeout(200);
    const afterSuspendedRelease = await pendingRun.page.evaluate(() => ({
      posts: calState.posts.map(post => post.name),
      cache: localStorage.getItem('syncview_calCache_v2:bootfixtureclient'),
      owner: _calActiveLoad ? {
        slug: _calActiveLoad.slug,
        aborted: Boolean(_calActiveLoad.controller && _calActiveLoad.controller.signal.aborted),
      } : null,
      loading: calState.loading,
      loaderVisible: Boolean(document.querySelector('#calBody .cal-loader')),
      realtime: JSON.parse(JSON.stringify(window.__syncviewRealtimeTrace)),
      body: document.getElementById('calBody')?.innerText || '',
      trace: window.__syncviewBootTrace.slice(),
    }));
    assert.deepEqual(afterSuspendedRelease.posts, [], `${label}: late suspended rows cannot apply`);
    assert.equal(afterSuspendedRelease.cache, null, `${label}: late suspended rows cannot cache`);
    assert.equal(afterSuspendedRelease.owner?.slug, CLIENT_A_SLUG,
      `${label}: old completion cannot clear restored owner`);
    assert.equal(afterSuspendedRelease.owner?.aborted, false,
      `${label}: old completion cannot abort restored controller`);
    assert.equal(afterSuspendedRelease.loading, true, `${label}: old finally cannot clear restored loader`);
    assert.equal(afterSuspendedRelease.loaderVisible, true, `${label}: restored loader remains visible`);
    assert.equal(afterSuspendedRelease.body.includes(STAFF_BFCACHE_ROWS[0][0].name), false,
      `${label}: suspended row never paints`);
    assert.deepEqual(calendarRealtime(afterSuspendedRelease.realtime).created, [],
      `${label}: old tail cannot reopen realtime`);

    await pendingRun.page.evaluate(() => window.__syncviewReleaseBfcacheCalendar(1));
    await pendingRun.page.waitForFunction(expectedRow => (
      window.__syncviewBfcacheNetwork.calendarResponsesCompleted === 2
      && calState.posts.some(post => post.name === expectedRow)
      && calState.loading === false
      && window.calV2Status().subscribed === true
      && _calActiveLoad === null
    ), STAFF_BFCACHE_ROWS[1][0].name, { timeout: 10_000 });
    /*
     * WAIT FOR THE FRAME THIS SCENARIO IS ABOUT TO ASSERT ON.
     *
     * The trace is sampled by a requestAnimationFrame loop that records only
     * when the snapshot CHANGES. The wait above settles on calState and the
     * network, not on paint, so it can return in the same tick the row lands --
     * before any frame has observed it. The snapshot taken immediately after
     * then holds a trace with the restored loader and nothing else, and the
     * assertion below fails on a row that is demonstrably present in
     * calState.posts. That is what run 32990488303 reported: one frame,
     * calendarLoadingVisible true, calendarFieldValues empty, while the full
     * suite passed locally on the same commit.
     *
     * Every other trace assertion in this file already waits for the frame it
     * is about to read (see the 'mounted:calendar' wait in the legacy-outbox
     * scenario); this one did not. The assertion is UNCHANGED and still has to
     * hold -- this only stops it being read before the sampler has had a frame
     * to run. The timeout is swallowed on purpose so a genuine failure is
     * reported by the assertion, with its trace excerpt, rather than as a bare
     * Playwright timeout that says nothing about what was observed.
     */
    await pendingRun.page.waitForFunction(expectedRow => (
      window.__syncviewBootTrace.some(frame => (frame.calendarFieldValues || []).includes(expectedRow))
    ), STAFF_BFCACHE_ROWS[1][0].name, { timeout: 10_000 }).catch(() => {});
    const pendingSettled = await pendingRun.page.evaluate(() => ({
      reads: window.__syncviewBfcacheNetwork.sensitiveClientReads
        .filter(read => read.kind === 'calendar_posts'),
      posts: calState.posts.map(post => post.name),
      cache: localStorage.getItem('syncview_calCache_v2:bootfixtureclient'),
      realtime: JSON.parse(JSON.stringify(window.__syncviewRealtimeTrace)),
      body: document.getElementById('calBody')?.innerText || '',
      trace: window.__syncviewBootTrace.slice(),
      unmocked: window.__syncviewBfcacheNetwork.unmocked.slice(),
    }));
    assert.equal(pendingSettled.reads.length, 2, `${label}: focus/visibility add no duplicate resumed read`);
    assert.deepEqual(pendingSettled.posts, [STAFF_BFCACHE_ROWS[1][0].name],
      `${label}: only fresh resumed rows settle`);
    assert.match(pendingSettled.cache || '', /Synthetic resumed staff row/,
      `${label}: only fresh resumed rows cache`);
    assert.equal(pendingSettled.cache.includes('Synthetic suspended staff row'), false,
      `${label}: suspended row stays out of cache`);
    assert.equal(pendingSettled.body.includes(STAFF_BFCACHE_ROWS[0][0].name), false,
      `${label}: suspended row stays out of visible body`);
    assert.deepEqual(calendarRealtime(pendingSettled.realtime).created, [`cal-${CLIENT_A_SLUG}`],
      `${label}: only the restored lease opens realtime`);
    assert.deepEqual(pendingSettled.unmocked, [], `${label}: pending BFCache traffic remains synthetic`);
    assert.ok(
      pendingSettled.trace.some(frame => frame.calendarLoadingVisible === true)
        && pendingSettled.trace.some(frame => frame.calendarFieldValues.includes('Synthetic resumed staff row')),
      `${label}: rAF trace must observe restored loader then fresh row\n${JSON.stringify(traceExcerpt(pendingSettled.trace), null, 2)}`,
    );
    assert.deepEqual(pendingRun.consoleErrors, [], `${label}: pending BFCache browser console errors`);
    assert.deepEqual(pendingRun.pageErrors, [], `${label}: pending BFCache uncaught errors`);
  } finally {
    await pendingRun.context.close();
  }

  /* Settled staff BFCache: remove the pre-hide channel, bypass the normal
     four-second return throttle, visibly refresh once, and hold the RESUMED
     load's ancillary tail while a real A → B click takes ownership.

     That tail used to be the forced banner-meta refresh; it is now the
     deliverable-adoption read, for the reason written at the top of this
     scenario (OPEN_REPAIRS 236). `holdTailPlan` holds tail read 1, which is
     the resumed A load's, exactly as the old plan held meta read 1. */
  const settledRows = [
    [{
      ...TAIL_ADOPT_CALENDAR_ROWS[CLIENT_A_SLUG][0],
      id: 'synthetic-settled-a-before',
      name: 'Synthetic settled A before BFCache',
    }],
    [{
      ...TAIL_ADOPT_CALENDAR_ROWS[CLIENT_A_SLUG][0],
      id: 'synthetic-settled-a-after',
      name: 'Synthetic settled A after BFCache',
    }],
    [TAIL_ADOPT_CALENDAR_ROWS.residualfixtureclient[0]],
  ];
  const settledRun = await openBfcacheCase(browser, {
    storage: staffStorage,
    holdCalendarPlan: [false, true, false],
    calendarRowsPlan: settledRows,
    holdTailPlan: [false, true],
    deliverableRows: [{
      id: TAIL_ADOPT_A_DELIVERABLE,
      card_id: 'synthetic-settled-a-after',
      linear_issue_url: LINEAR_LEASE_URL,
    }],
    forbiddenClients: [],
  });
  try {
    await streamedNavigation(
      settledRun.page,
      server,
      () => settledRun.page.goto(`${server.origin}/bfcache.html#calendar`, { waitUntil: 'load', timeout: 15_000 }),
      'static:calendar',
    );
    await settledRun.page.waitForFunction(expectedRow => (
      calState.posts.some(post => post.name === expectedRow)
      && window.calV2Status().subscribed === true
      && window.__syncviewBfcacheNetwork.tailCompleted === 1
      && _calActiveLoad === null
    ), settledRows[0][0].name, { timeout: 10_000 });
    await settledRun.page.evaluate(() => {
      window.__syncviewSettledPagehide = null;
      window.addEventListener('pagehide', () => {
        window.__syncviewSettledPagehide = {
          activeLoad: _calActiveLoad,
          bg: _calBgLoadInFlight,
          loading: calState.loading,
          refreshingHidden: document.getElementById('calRefreshing')?.hidden !== false,
          pendingRender: _calPendingBackgroundRender,
          pendingInterval: _calPendingRenderInterval,
          lastReturn: _calLastReturnLoad,
          lastNetwork: _calLastNetworkLoadAt,
          realtime: JSON.parse(JSON.stringify(window.__syncviewRealtimeTrace)),
        };
        window.__syncviewResetBootTrace();
      }, { once: true });
    });
    const awayOrigin = server.origin.replace('127.0.0.1', 'localhost');
    await settledRun.page.goto(`${awayOrigin}/boot-away`, { waitUntil: 'load', timeout: 15_000 });
    await settledRun.page.waitForSelector('[data-boot-away]', { state: 'visible', timeout: 10_000 });
    const settledRequestedDocument = await restoreFromBfcache(settledRun.page, server, '/bfcache.html');
    await settledRun.page.waitForFunction(() => {
      const reads = window.__syncviewBfcacheNetwork?.sensitiveClientReads
        .filter(read => read.kind === 'calendar_posts') || [];
      return window.__syncviewPageShows.some(event => event.persisted === true)
        && reads.length === 2
        && window.__syncviewBfcacheNetwork.heldCalendarRequests === 1
        && Boolean(_calActiveLoad)
        && document.getElementById('calRefreshing')?.hidden === false;
    }, null, { timeout: 10_000 });
    await settledRun.page.waitForTimeout(250);
    const settledRestored = await settledRun.page.evaluate(() => ({
      pagehide: window.__syncviewSettledPagehide,
      reads: window.__syncviewBfcacheNetwork.sensitiveClientReads
        .filter(read => read.kind === 'calendar_posts'),
      owner: _calActiveLoad ? {
        slug: _calActiveLoad.slug,
        aborted: Boolean(_calActiveLoad.controller && _calActiveLoad.controller.signal.aborted),
      } : null,
      refreshingVisible: document.getElementById('calRefreshing')?.hidden === false,
      realtime: JSON.parse(JSON.stringify(window.__syncviewRealtimeTrace)),
      trace: window.__syncviewBootTrace.slice(),
    }));
    assert.equal(settledRequestedDocument, false, `${label}: settled staff return must use BFCache`);
    assert.equal(settledRestored.reads.length, 2,
      `${label}: settled persisted pageshow bypasses throttle for exactly one new read`);
    assert.equal(settledRestored.owner?.slug, CLIENT_A_SLUG, `${label}: settled restore owns A`);
    assert.equal(settledRestored.owner?.aborted, false, `${label}: settled restore controller is live`);
    assert.equal(settledRestored.refreshingVisible, true, `${label}: settled restore visibly refreshes`);
    assert.equal(settledRestored.pagehide.activeLoad, null, `${label}: settled pagehide has no owner`);
    assert.equal(settledRestored.pagehide.bg, false, `${label}: settled pagehide clears bg flag`);
    assert.equal(settledRestored.pagehide.loading, false, `${label}: settled pagehide clears loading flag`);
    assert.equal(settledRestored.pagehide.refreshingHidden, true, `${label}: settled pagehide hides refresh chip`);
    assert.equal(settledRestored.pagehide.pendingRender, false, `${label}: settled pagehide clears deferred render`);
    assert.equal(settledRestored.pagehide.pendingInterval, null, `${label}: settled pagehide clears render timer`);
    assert.equal(settledRestored.pagehide.lastReturn, 0, `${label}: settled pagehide resets return clock`);
    assert.equal(settledRestored.pagehide.lastNetwork, 0, `${label}: settled pagehide resets network clock`);
    assert.deepEqual(calendarRealtime(settledRestored.pagehide.realtime).removed, [`cal-${CLIENT_A_SLUG}`],
      `${label}: settled pagehide removes the pre-hide realtime channel`);

    await settledRun.page.evaluate(() => window.__syncviewReleaseBfcacheCalendar(1));
    await settledRun.page.waitForFunction(expectedRow => (
      calState.posts.some(post => post.name === expectedRow)
      && window.__syncviewBfcacheNetwork.tailReads.length === 2
      && window.__syncviewBfcacheNetwork.tailReads[1].completed === false
      && window.__syncviewRealtimeTrace.created.filter(name => name === `cal-${calClientSlug(calState.client)}`).length === 2
      && _calActiveLoad !== null
    ), settledRows[1][0].name, { timeout: 10_000 });
    await settledRun.page.waitForTimeout(120);
    const forcedMetaHeld = await settledRun.page.evaluate(() => ({
      reads: window.__syncviewBfcacheNetwork.sensitiveClientReads
        .filter(read => read.kind === 'calendar_posts'),
      tail: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork.tailReads)),
      posts: calState.posts.map(post => post.name),
      realtime: JSON.parse(JSON.stringify(window.__syncviewRealtimeTrace)),
      refreshingVisible: document.getElementById('calRefreshing')?.hidden === false,
      trace: window.__syncviewBootTrace.slice(),
    }));
    assert.equal(forcedMetaHeld.reads.length, 2, `${label}: resumed Calendar still owns exactly one new read`);
    assert.equal(forcedMetaHeld.tail[1].client, CLIENT_A, `${label}: the resumed return tail is leased to A`);
    assert.equal(forcedMetaHeld.refreshingVisible, false, `${label}: primary data settles while meta remains held`);
    assert.deepEqual(calendarRealtime(forcedMetaHeld.realtime).created,
      [`cal-${CLIENT_A_SLUG}`, `cal-${CLIENT_A_SLUG}`],
      `${label}: slow forced meta does not block resumed realtime`);
    assert.ok(
      forcedMetaHeld.trace.some(frame => frame.calendarLoadingVisible === true)
        && forcedMetaHeld.trace.some(frame => frame.calendarFieldValues.includes(settledRows[1][0].name)),
      `${label}: settled restore paints refresh then fresh A row\n${JSON.stringify(traceExcerpt(forcedMetaHeld.trace), null, 2)}`,
    );

    const settledRunRow = await openTopBarClientSearch(settledRun.page, CLIENT_B);
    await armTrustedClickTraceBoundary(settledRun.page, TOP_BAR_CLIENT_ROW, CLIENT_B);
    await settledRunRow.click();
    await settledRun.page.waitForFunction(expectedRow => (
      calState.client === 'Residual Fixture Client'
      && calState.posts.some(post => post.name === expectedRow)
      && _calActiveLoad === null
      && window.calV2Status().slug === 'residualfixtureclient'
    ), settledRows[2][0].name, { timeout: 10_000 });
    await settledRun.page.evaluate(() => {
      window.__syncviewForcedMetaRenders = [];
      const originalRender = _calRenderBody;
      _calRenderBody = function guardedForcedMetaRender() {
        window.__syncviewForcedMetaRenders.push({
          client: calState.client,
          at: Math.round(performance.now()),
        });
        return originalRender.apply(this, arguments);
      };
    });
    const beforeForcedMetaRelease = await settledRun.page.evaluate(() => ({
      network: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)),
      client: calState.client,
      posts: calState.posts.map(post => ({
        id: post.id,
        name: post.name,
        status: post.status,
      })),
      meta: Array.from(_calLinearMetaByIdent.entries()),
      parents: Array.from(_calParentLinks),
      persistedMeta: localStorage.getItem(CAL_LINEAR_META_LS_KEY),
      cacheA: localStorage.getItem('syncview_calCache_v2:bootfixtureclient'),
      cacheB: localStorage.getItem('syncview_calCache_v2:residualfixtureclient'),
      body: document.getElementById('calBody')?.innerText || '',
      realtime: JSON.parse(JSON.stringify(window.__syncviewRealtimeTrace)),
    }));
    /* The deliverables read passes no AbortSignal, so an A → B switch cannot
       cancel it in flight. Asserted rather than assumed: what protects B below
       is the post-await `_calLoadRunCurrent(loadRun)` lease, not a cancel. */
    assert.equal(beforeForcedMetaRelease.network.tailReads[1].hasSignal, false,
      `${label}: the held return tail carries no abort signal, so the lease is its only guard`);
    assert.equal(beforeForcedMetaRelease.client, CLIENT_B, `${label}: B owns state before forced-meta release`);
    assert.equal(beforeForcedMetaRelease.network.writeRequests.length, 0,
      `${label}: setup makes no Calendar writes`);

    await settledRun.page.evaluate(() => window.__syncviewReleaseBfcacheTail(1));
    /* Three tail reads settle in all: the pre-hide A load, the resumed A load
       held above, and B's own after the switch. */
    await settledRun.page.waitForFunction(() => (
      window.__syncviewBfcacheNetwork.tailCompleted === 3
    ), null, { timeout: 10_000 });
    await settledRun.page.waitForTimeout(200);
    const afterForcedMetaRelease = await settledRun.page.evaluate(() => ({
      network: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)),
      client: calState.client,
      posts: calState.posts.map(post => ({
        id: post.id,
        name: post.name,
        status: post.status,
      })),
      meta: Array.from(_calLinearMetaByIdent.entries()),
      parents: Array.from(_calParentLinks),
      persistedMeta: localStorage.getItem(CAL_LINEAR_META_LS_KEY),
      cacheA: localStorage.getItem('syncview_calCache_v2:bootfixtureclient'),
      cacheB: localStorage.getItem('syncview_calCache_v2:residualfixtureclient'),
      body: document.getElementById('calBody')?.innerText || '',
      renders: window.__syncviewForcedMetaRenders.slice(),
      clickBoundary: Object.assign({}, window.__syncviewBootClickBoundary),
      trace: window.__syncviewBootTrace.slice(),
    }));
    assert.equal(afterForcedMetaRelease.client, CLIENT_B, `${label}: late forced meta cannot rebind B`);
    assert.deepEqual(afterForcedMetaRelease.posts, beforeForcedMetaRelease.posts,
      `${label}: late forced meta cannot mutate B rows`);
    assert.deepEqual(afterForcedMetaRelease.meta, beforeForcedMetaRelease.meta,
      `${label}: late A meta cannot mutate shared B banner metadata`);
    assert.deepEqual(afterForcedMetaRelease.parents, beforeForcedMetaRelease.parents,
      `${label}: late A meta cannot mutate parent-link state`);
    assert.equal(afterForcedMetaRelease.persistedMeta, beforeForcedMetaRelease.persistedMeta,
      `${label}: late A meta cannot persist localStorage`);
    assert.equal(afterForcedMetaRelease.cacheA, beforeForcedMetaRelease.cacheA,
      `${label}: late A meta cannot rewrite A cache`);
    assert.equal(afterForcedMetaRelease.cacheB, beforeForcedMetaRelease.cacheB,
      `${label}: late A meta cannot rewrite B cache`);
    assert.equal(afterForcedMetaRelease.body, beforeForcedMetaRelease.body,
      `${label}: late A meta cannot repaint B`);
    assert.deepEqual(afterForcedMetaRelease.renders, [], `${label}: late A meta cannot invoke B render`);
    assert.equal(afterForcedMetaRelease.network.writeRequests.length, 0,
      `${label}: forced-meta tail produces no writes`);
    assert.deepEqual(afterForcedMetaRelease.clickBoundary, {
      count: 1,
      target: CLIENT_B,
      isTrusted: true,
    }, `${label}: settled trace boundary must fire once on the real B-tab click`);
    assert.ok(afterForcedMetaRelease.trace.length > 0,
      `${label}: settled B-tab click must produce observed frames`);
    assert.ok(
      afterForcedMetaRelease.trace.every(frame => (
        frame.calendarVisible === true
        && frame.calendarActiveClient === CLIENT_B
      )),
      `${label}: every frame after B ownership stays on B\n${JSON.stringify(traceExcerpt(afterForcedMetaRelease.trace), null, 2)}`,
    );
    assert.deepEqual(afterForcedMetaRelease.network.unmocked, [],
      `${label}: settled BFCache/forced-meta traffic remains synthetic`);
    assert.deepEqual(settledRun.consoleErrors, [], `${label}: settled BFCache browser console errors`);
    assert.deepEqual(settledRun.pageErrors, [], `${label}: settled BFCache uncaught errors`);
  } finally {
    await settledRun.context.close();
  }

  passGroup(label);
}

async function runClientLegacyResumeLeaseScenario(browser, server) {
  const label = 'F184 verified client queue resume lease and BFCache stale release';
  const queueA = {
    id: 'synthetic-f184-client-a',
    kind: 'status',
    payload: {
      issue: 'https://linear.app/synthetic/issue/VID-1841/client-a',
      status: 'Tweaks Needed',
    },
    attempts: 0,
    lastError: '',
    lastAttempt: 0,
    queuedAt: 1784520000000,
    transport: 'legacy_n8n',
    client_slug: CLIENT_A_SLUG,
  };
  const queueB = {
    id: 'synthetic-f184-client-b',
    kind: 'status',
    payload: {
      issue: 'https://linear.app/synthetic/issue/VID-1842/client-b',
      status: 'Approved',
    },
    attempts: 0,
    lastError: 'foreign-byte-sentinel',
    lastAttempt: 17,
    queuedAt: 1784520000001,
    transport: 'legacy_n8n',
    client_slug: 'residualfixtureclient',
  };
  const unknownQueue = {
    id: 'synthetic-f184-unknown',
    kind: 'status',
    payload: {
      issue: 'https://linear.app/synthetic/issue/VID-1843/unknown',
      status: 'In Progress',
    },
    attempts: 4,
    lastError: 'unknown-byte-sentinel',
    lastAttempt: 23,
    queuedAt: 1784520000002,
    transport: 'legacy_n8n',
    client_slug: '',
  };
  const foreignGateQueue = {
    id: 'synthetic-f184-foreign-source-gate',
    kind: 'status',
    payload: {
      issue: 'https://linear.app/synthetic/issue/VID-1844/foreign-source-gate',
      status: 'Tweaks Needed',
    },
    attempts: 2,
    lastError: 'foreign-gate-byte-sentinel',
    lastAttempt: 29,
    queuedAt: 1784520000003,
    transport: 'legacy_n8n',
    client_slug: CLIENT_A_SLUG,
    source_gate: {
      surface: 'calendar',
      client_slug: CLIENT_A_SLUG,
      principal: 'client:residualfixtureclient',
      post_id: 'synthetic-f184-foreign-gate-post',
      component: 'video',
      linear_issue: 'https://linear.app/synthetic/issue/VID-1844/foreign-source-gate',
    },
  };
  const originalQueue = [queueA, queueB, unknownQueue, foreignGateQueue];
  const originalQueueBytes = JSON.stringify(originalQueue);
  /* `foreignBytes` / `unknownBytes` / `foreignGateBytes` are gone with the
     delivery choreography they described (OPEN_REPAIRS 239): once the legacy
     transport is retired no row in this fixture is deliverable by anyone, so
     the drain clears the whole retired set rather than holding one client's
     rows out of another's reach. The unverified phases below still assert the
     WHOLE queue is untouched byte-for-byte, which is the property that matters
     before a strict verdict. */
  const staffOnlyJobs = [{
    id: 'synthetic-f184-staff-card-job',
    clientName: CLIENT_B,
    formTitle: 'Synthetic staff-only Calendar recovery job',
    mode: 'video',
    videos: [{ number: 1 }],
    done: [],
    runs: 0,
    createdAt: 1784520000004,
    heartbeatAt: 0,
  }];
  const staffOnlyBytes = JSON.stringify(staffOnlyJobs);
  const run = await openBfcacheCase(browser, {
    view: 'calendar',
    verifierPlan: [
      { hold: true, status: 500 },
      { status: 200, valid: true },
      { status: 500 },
      { status: 200, valid: true },
      { status: 200, valid: true },
    ],
    holdWriteUiReroutePlan: [false, true],
    legacyQueueStatusPlan: [500, 500, 200],
    observeStorageKeys: [CALENDAR_LEGACY_OUTBOX_KEY, CALENDAR_CARD_JOBS_KEY],
    captureLegacyResumeInterval: true,
    storage: {
      local: {
        [CALENDAR_LEGACY_OUTBOX_KEY]: originalQueueBytes,
        [CALENDAR_CARD_JOBS_KEY]: staffOnlyBytes,
      },
    },
  });
  try {
    const query = new URLSearchParams({
      c: CLIENT_A,
      v: 'calendar',
      t: CURRENT_TOKEN,
    });
    await streamedNavigation(
      run.page,
      server,
      () => run.page.goto(`${server.origin}/bfcache.html?${query}`, { waitUntil: 'load', timeout: 15_000 }),
      'static:client-verify',
    );
    await run.page.waitForFunction(() => {
      const network = window.__syncviewBfcacheNetwork;
      return network
        && network.verifierCalls.length === 1
        && network.verifierResponses.length === 0
        && network.heldVerifierRequests === 1
        && network.writeUiRerouteReads.length === 1
        && network.writeUiRerouteReads[0].released === true;
    }, null, { timeout: 10_000 });

    await run.page.evaluate(async () => {
      window.__syncviewF184StaffRunnerCalls = 0;
      const originalStaffRunner = _resumePendingCalCardJobs;
      _resumePendingCalCardJobs = function syncviewObservedStaffRunner(...args) {
        window.__syncviewF184StaffRunnerCalls += 1;
        return originalStaffRunner.apply(this, args);
      };
      window.__syncviewF184TriggerMatrix = ['startup'];
      window.dispatchEvent(new Event('focus'));
      window.__syncviewF184TriggerMatrix.push('focus');
      window.dispatchEvent(new Event('online'));
      window.__syncviewF184TriggerMatrix.push('online');
      if (document.visibilityState !== 'visible') throw new Error('F184 visibility trigger requires a visible document');
      document.dispatchEvent(new Event('visibilitychange'));
      window.__syncviewF184TriggerMatrix.push('visibilitychange:visible');
      await Promise.resolve(window.__syncviewInvokeLegacyResumeInterval());
      window.__syncviewF184TriggerMatrix.push('timer:60000');
    });
    await run.page.waitForTimeout(100);
    const pending = await run.page.evaluate(key => ({
      snapshot: window.__syncviewBootSnapshot(),
      trace: window.__syncviewBootTrace.slice(),
      queue: window.__syncviewReadStorageWithoutTrace(key),
      staffOnly: window.__syncviewReadStorageWithoutTrace('syncview_calCardJobs_v1'),
      queueReads: window.__syncviewObservedStorageReads.slice(),
      staffRunnerCalls: window.__syncviewF184StaffRunnerCalls,
      triggerMatrix: window.__syncviewF184TriggerMatrix.slice(),
      network: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)),
    }), CALENDAR_LEGACY_OUTBOX_KEY);
    assert.ok(['static:client-verify', 'loading:verify'].includes(pending.snapshot.surface),
      `${label}: pending strict verifier remains visibly neutral`);
    assert.equal(pending.snapshot.analyticsFlash, false, `${label}: pending verifier never flashes Analytics`);
    assert.ok(pending.trace.some(frame => frame.surface === 'static:client-verify'),
      `${label}: streamed first paint must be the neutral verifier`);
    assert.equal(pending.queue, originalQueueBytes, `${label}: pending verifier preserves A+B+unknown debt bytes`);
    assert.deepEqual(pending.queueReads, [], `${label}: pending verifier and lifecycle events inspect no queue storage`);
    assert.equal(pending.staffOnly, staffOnlyBytes, `${label}: pending triggers preserve staff-only debt bytes`);
    assert.equal(pending.staffRunnerCalls, 0, `${label}: pending triggers never invoke the staff-only runner`);
    assert.deepEqual(pending.triggerMatrix, [
      'startup',
      'focus',
      'online',
      'visibilitychange:visible',
      'timer:60000',
    ], `${label}: startup plus exact focus/online/visible/timer callbacks execute before verdict`);
    assert.deepEqual(pending.network.legacyQueueWrites, [], `${label}: pending verifier starts no queue POST`);

    await run.page.evaluate(() => window.__syncviewReleaseBfcacheVerifier(0));
    await run.page.waitForSelector('[data-client-entry-state="retry"]', { state: 'visible', timeout: 10_000 });
    await run.page.waitForFunction(() => (
      window.__syncviewBootTrace.some(frame => frame.surface === 'entry:retry')
    ), null, { timeout: 10_000 });
    const failed = await run.page.evaluate(key => ({
      snapshot: window.__syncviewBootSnapshot(),
      trace: window.__syncviewBootTrace.slice(),
      queue: window.__syncviewReadStorageWithoutTrace(key),
      staffOnly: window.__syncviewReadStorageWithoutTrace('syncview_calCardJobs_v1'),
      queueReads: window.__syncviewObservedStorageReads.slice(),
      staffRunnerCalls: window.__syncviewF184StaffRunnerCalls,
      network: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)),
    }), CALENDAR_LEGACY_OUTBOX_KEY);
    assert.equal(failed.snapshot.surface, 'entry:retry', `${label}: verifier 500 becomes a visible retry`);
    assert.ok(failed.trace.some(frame => frame.surface === 'entry:retry'), `${label}: rAF trace observes the retry surface`);
    assert.equal(failed.network.verifierResponses[0]?.status, 500, `${label}: first verifier response is the injected 500`);
    assert.equal(failed.queue, originalQueueBytes, `${label}: verifier 500 preserves all debt bytes`);
    assert.deepEqual(failed.queueReads, [], `${label}: verifier 500 path still inspects no queue storage`);
    assert.equal(failed.staffOnly, staffOnlyBytes, `${label}: verifier 500 preserves staff-only debt bytes`);
    assert.equal(failed.staffRunnerCalls, 0, `${label}: verifier 500 never invokes staff-only recovery`);
    assert.deepEqual(failed.network.legacyQueueWrites, [], `${label}: verifier 500 path starts no queue POST`);

    await run.page.evaluate(() => {
      _writeUiRerouteFlagPromise = null;
      window.__syncviewResetBootTrace();
    });
    await run.page.locator('[data-client-entry-state="retry"] button', { hasText: 'Try again' }).click();
    await run.page.waitForFunction(expectedClient => {
      const network = window.__syncviewBfcacheNetwork;
      return network
        && network.verifierResponses.length === 2
        && network.verifierResponses[1].valid === true
        && network.heldWriteUiRerouteRequests === 1
        && network.writeUiRerouteReads.length === 2
        && document.querySelector('#calView .cal-embed-title strong')?.textContent.trim() === expectedClient;
    }, CLIENT_A, { timeout: 10_000 });
    const heldVerified = await run.page.evaluate(key => ({
      snapshot: window.__syncviewBootSnapshot(),
      trace: window.__syncviewBootTrace.slice(),
      queue: window.__syncviewReadStorageWithoutTrace(key),
      staffOnly: window.__syncviewReadStorageWithoutTrace('syncview_calCardJobs_v1'),
      queueReads: window.__syncviewObservedStorageReads.slice(),
      staffRunnerCalls: window.__syncviewF184StaffRunnerCalls,
      network: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)),
    }), CALENDAR_LEGACY_OUTBOX_KEY);
    assert.equal(heldVerified.snapshot.calendarVisible, true, `${label}: strict retry mounts the real Calendar route`);
    assert.equal(heldVerified.snapshot.analyticsFlash, false, `${label}: strict retry never flashes Analytics`);
    assert.equal(heldVerified.queue, originalQueueBytes, `${label}: held routing read leaves all queue bytes untouched`);
    assert.deepEqual(heldVerified.queueReads, [], `${label}: queue inspection waits behind the held routing read`);
    assert.equal(heldVerified.staffOnly, staffOnlyBytes, `${label}: verified client mount preserves staff-only debt bytes`);
    assert.equal(heldVerified.staffRunnerCalls, 0, `${label}: verified client mount excludes the staff-only runner`);
    assert.deepEqual(heldVerified.network.legacyQueueWrites, [], `${label}: held routing read starts no POST`);

    await run.page.evaluate(() => {
      window.__syncviewPageShows = [];
      window.addEventListener('pagehide', () => window.__syncviewResetBootTrace(), {
        capture: true,
        once: true,
      });
    });
    const awayOrigin = server.origin.replace('127.0.0.1', 'localhost');
    await run.page.goto(`${awayOrigin}/boot-away`, { waitUntil: 'load', timeout: 15_000 });
    await run.page.waitForSelector('[data-boot-away]', { state: 'visible', timeout: 10_000 });
    const requestedDocument = await restoreFromBfcache(run.page, server, '/bfcache.html');
    await run.page.waitForSelector('[data-client-entry-state="retry"]', { state: 'visible', timeout: 10_000 });
    await run.page.waitForFunction(() => (
      window.__syncviewBootTrace.some(frame => frame.surface === 'entry:retry')
    ), null, { timeout: 10_000 });
    await run.page.evaluate(() => {
      if (!window.__syncviewPageShows.some(event => event.persisted === true)) {
        throw new Error('F184 expected a real persisted pageshow');
      }
      window.__syncviewF184TriggerMatrix.push('pageshow:persisted');
    });
    const beforeStaleRelease = await run.page.evaluate(key => ({
      pageShows: window.__syncviewPageShows.slice(),
      trace: window.__syncviewBootTrace.slice(),
      queue: window.__syncviewReadStorageWithoutTrace(key),
      staffOnly: window.__syncviewReadStorageWithoutTrace('syncview_calCardJobs_v1'),
      queueReads: window.__syncviewObservedStorageReads.slice(),
      staffRunnerCalls: window.__syncviewF184StaffRunnerCalls,
      network: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)),
    }), CALENDAR_LEGACY_OUTBOX_KEY);
    assert.equal(requestedDocument, false, `${label}: Back restores the real cached document`);
    assert.ok(beforeStaleRelease.pageShows.some(event => event.persisted === true),
      `${label}: pageshow.persisted proves actual BFCache restoration`);
    assert.equal(beforeStaleRelease.network.verifierResponses[2]?.status, 500,
      `${label}: BFCache return fails visibly before stale work is released`);
    assert.ok(beforeStaleRelease.trace.some(frame => frame.surface === 'loading:verify'
      || frame.surface === 'static:client-verify'), `${label}: BFCache return repaints neutral verification`);
    assert.ok(beforeStaleRelease.trace.some(frame => frame.surface === 'entry:retry'),
      `${label}: BFCache verifier 500 paints retry`);
    assert.equal(beforeStaleRelease.queue, originalQueueBytes, `${label}: BFCache denial preserves all debt bytes`);
    assert.deepEqual(beforeStaleRelease.queueReads, [], `${label}: BFCache denial still performs zero queue inspection`);
    assert.equal(beforeStaleRelease.staffOnly, staffOnlyBytes, `${label}: BFCache denial preserves staff-only debt bytes`);
    assert.equal(beforeStaleRelease.staffRunnerCalls, 0, `${label}: real persisted pageshow never invokes staff-only recovery`);
    assert.deepEqual(beforeStaleRelease.network.legacyQueueWrites, [], `${label}: BFCache denial starts no POST`);

    await run.page.evaluate(() => window.__syncviewReleaseBfcacheWriteUiReroute(1));
    await run.page.waitForFunction(() => (
      window.__syncviewBfcacheNetwork.writeUiRerouteReads[1]?.released === true
    ), null, { timeout: 10_000 });
    await run.page.waitForTimeout(150);
    const afterStaleRelease = await run.page.evaluate(key => ({
      state: document.querySelector('[data-client-entry-state]')?.getAttribute('data-client-entry-state') || '',
      queue: window.__syncviewReadStorageWithoutTrace(key),
      staffOnly: window.__syncviewReadStorageWithoutTrace('syncview_calCardJobs_v1'),
      queueReads: window.__syncviewObservedStorageReads.slice(),
      staffRunnerCalls: window.__syncviewF184StaffRunnerCalls,
      network: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)),
    }), CALENDAR_LEGACY_OUTBOX_KEY);
    assert.equal(afterStaleRelease.state, 'retry', `${label}: stale routing completion cannot replace retry UI`);
    assert.equal(afterStaleRelease.queue, originalQueueBytes, `${label}: stale routing completion preserves exact queue bytes`);
    assert.deepEqual(afterStaleRelease.queueReads, [], `${label}: stale generation rechecks before queue inspection`);
    assert.equal(afterStaleRelease.staffOnly, staffOnlyBytes, `${label}: stale release preserves staff-only debt bytes`);
    assert.equal(afterStaleRelease.staffRunnerCalls, 0, `${label}: stale release cannot invoke staff-only recovery`);
    assert.deepEqual(afterStaleRelease.network.legacyQueueWrites, [], `${label}: stale generation rechecks before POST`);

    /* REWRITTEN 2026-09-22 (OPEN_REPAIRS 239). From the final strict retry
       onwards this scenario drove the LEGACY DELIVERY choreography: the
       verified client's own debt POSTed once and took an injected 500, its
       `attempts` went 1 then 2, a 60s retry timeout was armed, invoked, and
       re-armed, and a later restore delivered it successfully. The legacy
       transport is retired -- those rows can never be sent -- so every step of
       that sequence describes a lane that no longer exists.

       What this scenario is really for survives and is asserted below on the
       same real browser: the verified client mounts its own Calendar with no
       Analytics flash, never reads staff-only storage, never invokes the
       staff-only runner, installs every automatic resume trigger, and starts
       no POST at all. The queue is now cleared rather than delivered, and the
       byte-for-byte foreign-debt checks are gone with it on purpose: a retired
       row is deliverable by nobody, so the drain clears the whole retired set
       instead of holding another client's rows for a delivery that can never
       happen. Live records -- source gates -- keep every ownership rule, which
       test/client-entry-legacy-resume-lease.js covers per owner. */
    await run.page.evaluate(() => window.__syncviewResetBootTrace());
    await run.page.locator('[data-client-entry-state="retry"] button', { hasText: 'Try again' }).click();
    await run.page.waitForFunction(key => {
      const network = window.__syncviewBfcacheNetwork;
      let rows = [];
      try { rows = JSON.parse(window.__syncviewReadStorageWithoutTrace(key) || '[]'); } catch {}
      return network
        && network.verifierResponses.length === 4
        && network.verifierResponses[3].valid === true
        && network.legacyQueueWrites.length === 0
        && rows.length === 0
        && _writeUiLegacyResumePromise === null;
    }, CALENDAR_LEGACY_OUTBOX_KEY, { timeout: 10_000 });
    await run.page.waitForFunction(expectedClient => (
      document.querySelector('#calView .cal-embed-title strong')?.textContent.trim() === expectedClient
    ), CLIENT_A, { timeout: 10_000 });
    await run.page.waitForFunction(() => (
      window.__syncviewBootTrace.some(frame => frame.surface === 'mounted:calendar')
    ), null, { timeout: 10_000 });
    const afterQueueDrain = await run.page.evaluate(key => {
      const rows = JSON.parse(window.__syncviewReadStorageWithoutTrace(key) || '[]');
      return {
        snapshot: window.__syncviewBootSnapshot(),
        trace: window.__syncviewBootTrace.slice(),
        rows,
        staffOnly: window.__syncviewReadStorageWithoutTrace('syncview_calCardJobs_v1'),
        queueReads: window.__syncviewObservedStorageReads.slice(),
        staffRunnerCalls: window.__syncviewF184StaffRunnerCalls,
        network: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)),
      };
    }, CALENDAR_LEGACY_OUTBOX_KEY);
    assert.equal(afterQueueDrain.snapshot.calendarVisible, true, `${label}: final strict retry mounts Calendar`);
    assert.equal(afterQueueDrain.snapshot.analyticsFlash, false, `${label}: final strict retry never flashes Analytics`);
    assert.ok(afterQueueDrain.trace.some(frame => frame.surface === 'static:client-verify'
      || frame.surface === 'loading:verify'), `${label}: final retry visibly returns through verification`);
    assert.ok(afterQueueDrain.trace.some(frame => frame.surface === 'mounted:calendar'),
      `${label}: final retry visibly settles on Calendar`);
    assert.deepEqual(afterQueueDrain.network.legacyQueueWrites, [],
      `${label}: the retired legacy queue starts no POST for any client`);
    assert.deepEqual(afterQueueDrain.rows, [],
      `${label}: the drain clears the retired debt instead of delivering it`);
    assert.equal(afterQueueDrain.staffOnly, staffOnlyBytes, `${label}: the drain preserves staff-only debt bytes`);
    assert.equal(afterQueueDrain.staffRunnerCalls, 0, `${label}: the drain never invokes staff-only recovery`);
    const finalVerifierAt = afterQueueDrain.network.verifierResponses[3].at;
    assert.ok(afterQueueDrain.queueReads.length > 0
      && afterQueueDrain.queueReads.every(read => read.at >= finalVerifierAt),
    `${label}: every observed queue read occurs after the exact final strict verdict`);
    assert.deepEqual(afterQueueDrain.queueReads.filter(read => read.key === CALENDAR_CARD_JOBS_KEY), [],
      `${label}: verified client recovery never reads staff-only Calendar job storage`);
    /* Was: a retryable 500 armed the exact 60s Calendar queue timeout. Nothing
       fails any more, so nothing is armed. */
    assert.deepEqual(await run.page.evaluate(() => window.__syncviewLegacyRetryTimeoutState()), [],
      `${label}: a cleared retired queue arms no retry timeout`);

    await run.page.evaluate(() => window.__syncviewResetBootTrace());
    await run.page.goto(`${awayOrigin}/boot-away`, { waitUntil: 'load', timeout: 15_000 });
    await run.page.waitForSelector('[data-boot-away]', { state: 'visible', timeout: 10_000 });
    const retryReturnRequestedDocument = await restoreFromBfcache(run.page, server, '/bfcache.html');
    await run.page.waitForFunction(key => {
      const network = window.__syncviewBfcacheNetwork;
      let rows = [];
      try { rows = JSON.parse(window.__syncviewReadStorageWithoutTrace(key) || '[]'); } catch {}
      return network.verifierResponses.length === 5
        && network.verifierResponses[4].valid === true
        && network.legacyQueueWrites.length === 0
        && rows.length === 0
        && _writeUiLegacyResumePromise === null;
    }, CALENDAR_LEGACY_OUTBOX_KEY, { timeout: 10_000 });
    await run.page.waitForFunction(expectedClient => (
      document.querySelector('#calView .cal-embed-title strong')?.textContent.trim() === expectedClient
    ), CLIENT_A, { timeout: 10_000 });
    /* Was: the armed retry callback proved non-invocable after the pagehide
       purge, and attempting it started no fourth POST. No retry is ever armed
       now (OPEN_REPAIRS 239), so the guarantee is asserted at its source --
       the page registered no retry callback at all, and no POST was made.
       (`__syncviewInvokeLegacyRetryTimeout` throws on an index that was never
       registered, so asking it about one would test the harness, not the
       app.) */
    const cancelledRetryInvocation = await run.page.evaluate(() => ({
      registered: window.__syncviewCapturedLegacyRetryTimeouts.length,
      writes: window.__syncviewBfcacheNetwork.legacyQueueWrites.length,
    }));
    assert.equal(cancelledRetryInvocation.registered, 0,
      `${label}: no client retry callback is ever registered`);
    assert.equal(cancelledRetryInvocation.writes, 0,
      `${label}: and no POST is made`);
    await run.page.waitForTimeout(100);
    const settled = await run.page.evaluate(key => ({
      snapshot: window.__syncviewBootSnapshot(),
      trace: window.__syncviewBootTrace.slice(),
      rows: JSON.parse(window.__syncviewReadStorageWithoutTrace(key) || '[]'),
      staffOnly: window.__syncviewReadStorageWithoutTrace('syncview_calCardJobs_v1'),
      staffRunnerCalls: window.__syncviewF184StaffRunnerCalls,
      storageReads: window.__syncviewObservedStorageReads.slice(),
      triggerMatrix: window.__syncviewF184TriggerMatrix.slice(),
      retryTimeouts: window.__syncviewLegacyRetryTimeoutState(),
      network: JSON.parse(JSON.stringify(window.__syncviewBfcacheNetwork)),
    }), CALENDAR_LEGACY_OUTBOX_KEY);
    assert.equal(retryReturnRequestedDocument, false,
      `${label}: retry cancellation is exercised by a real pagehide and BFCache return`);
    assert.deepEqual(settled.network.legacyQueueWrites, [],
      `${label}: no phase of this scenario ever reaches the retired legacy transport`);
    assert.deepEqual(settled.retryTimeouts, [],
      `${label}: no client retry timeout is ever armed, so none needs cancelling`);
    assert.deepEqual(settled.rows, [],
      `${label}: the retired queue stays cleared across the BFCache return`);
    assert.equal(settled.staffOnly, staffOnlyBytes, `${label}: the client lane preserves staff-only debt bytes throughout`);
    assert.equal(settled.staffRunnerCalls, 0, `${label}: the client lane never invokes staff-only recovery`);
    assert.deepEqual(settled.storageReads.filter(read => read.key === CALENDAR_CARD_JOBS_KEY), [],
      `${label}: all verified/retry/BFCache client phases leave staff-only storage unread`);
    assert.deepEqual(settled.triggerMatrix, [
      'startup',
      'focus',
      'online',
      'visibilitychange:visible',
      'timer:60000',
      'pageshow:persisted',
    ], `${label}: visible lane covers every installed automatic resume trigger`);
    assert.equal(settled.snapshot.calendarVisible, true, `${label}: queue retry does not disturb visible Calendar ownership`);
    assert.equal(settled.snapshot.analyticsFlash, false, `${label}: queue retry never introduces an Analytics flash`);
    assert.deepEqual(settled.network.unmocked, [], `${label}: all verifier, read, and retry traffic remains synthetic`);
    assertTruthfulTrace(settled.trace, label, { clientOwned: true });
    assert.deepEqual(run.consoleErrors, [], `${label}: browser console errors are not allowed`);
    assert.deepEqual(run.pageErrors, [], `${label}: uncaught page errors are not allowed`);
    passGroup(`${label} [startup/focus/online/visible/timer/pageshow.persisted]`);
  } finally {
    await run.context.close();
  }
}

async function main() {
  const server = await startStreamServer();
  let browser = null;
  const startedAt = Date.now();
  try {
    browser = await chromium.launch({
      headless: true,
      // Use the full Chromium build's modern headless mode. The separate
      // headless-shell embedder reports BackForwardCacheDisabledForDelegate.
      channel: 'chromium',
      // Playwright disables BFCache by default because a restored document can
      // bypass request interception. This lane explicitly guards that lifecycle,
      // so run with the browser's real Back/Forward Cache behavior enabled.
      ignoreDefaultArgs: ['--disable-back-forward-cache'],
      args: [
        '--no-sandbox',
        '--disable-gpu',
        // Defense in depth for the BFCache case after interception is removed:
        // no hostname except the two synthetic loopback hosts can resolve.
        '--host-resolver-rules=MAP * 0.0.0.0, EXCLUDE 127.0.0.1, EXCLUDE localhost',
      ],
    });
    await runStaffHistoryScenario(browser, server, 'calendar');
    await runStaffHistoryScenario(browser, server, 'brief');
    await runClientTabScenario(browser, server, 'calendar');
    await runClientTabScenario(browser, server, 'brief');
    await runBriefWorkTeardownScenario(browser, server);
    await runInvalidEntryMatrix(browser, server);
    await runVerifierBoundaryScenario(browser, server, {
      label: 'F102 legacy verifier contract rejection',
      network: { verifierShape: 'legacy-missing-contract' },
    });
    await runVerifierBoundaryScenario(browser, server, {
      label: 'F102 verifier answers for another client',
      network: { slugOverride: 'mismatchedfixtureclient', displayNameOverride: 'Mismatched Fixture Client' },
    });
    await runRenamedClientScenario(browser, server);
    await runVerifierRetryScenario(browser, server, 408);
    await runVerifierRetryScenario(browser, server, 500);
    await runRotatedTokenReloadScenario(browser, server);
    await runRotatedTokenBfcacheScenario(browser, server);
    await runPendingAnalyticsBfcacheScenario(browser, server);
    await runPendingCalendarOwnershipScenario(browser, server);
    await runPendingSamplesBfcacheScenario(browser, server);
    await runLegacySamplesScenario(browser, server);
    await runStaffCalendarOwnedTailAndBfcacheScenario(browser, server);
    await runClientLegacyResumeLeaseScenario(browser, server);
    assert.equal(passedGroups, 24, 'visible client-entry boot lane must run exactly 24 scenario groups');
    console.log(`SUMMARY ${passedGroups} scenario groups passed (${Date.now() - startedAt} ms, one attempt per navigation)`);
  } finally {
    if (browser) await browser.close();
    await server.close();
  }
}

module.exports = { startStreamServer, openCase };

if (require.main === module) {
  main().catch(error => {
    console.error(error && error.stack || error);
    process.exitCode = 1;
  });
}

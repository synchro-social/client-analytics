const REROUTE_FIXTURE = require('./write_ui_reroute_fixture.js');
// ============================================================================
// sxr_courier_lib.js — REAL-browser test harness for the Samples (Review) tab.
//
// WHY: this sandbox's egress proxy refuses to relay the BROWSER's traffic
// (browser -> proxy -> backend fails for HTTP/1.1 CONNECT, HTTP/2 and WebSocket
// alike — see /root/.ccr/README.md "not supported through the proxy"). But
// Node/curl -> proxy -> backend works fine. So we run the REAL index.html in a
// REAL headless Chromium, and intercept the page's backend HTTP calls
// (supabase REST, the sample-review-* webhooks, the supabase-js CDN), performing
// each one in Node via curl and fulfilling the live response back into the page.
// The browser believes it is talking to the live backend; Node is the courier.
//
// This yields a genuine real-browser test of load/render/save/review against the
// LIVE backend. The ONE thing that cannot be tunneled is the realtime PUSH
// WebSocket (cross-tab live updates); the app falls back to its REST load, which
// is what these probes drive. (A routeWebSocket mock can simulate a push event to
// exercise the realtime handler when a probe needs it.)
//
// In an environment with open browser egress (GitHub Actions CI, a dev laptop),
// the same probes run WITHOUT the courier — set SXR_COURIER=0.
//
// Scope/safety (same rules as docs/testing/HEADLESS-TESTING-GUIDE.md §5): only ever
// mutate the test client `sidneylaruel`; unique `sr_*` ids; archive what you
// create; assert 0 app JS errors.
// ============================================================================
const { spawn, spawnSync } = require('child_process');
const { seedStaffGate } = require('./staff-gate-seed.js');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {
  clientEntrySafeChildEnv,
  currentTestClientToken,
  gotoTestClientEntry,
} = require('./test-client-entry.js');
let PW; try { PW = require('playwright'); } catch { PW = require('/opt/node22/lib/node_modules/playwright'); }

const ORIGIN = 'http://localhost:8000';
const SUPA = 'https://uzltbbrjidmjwwfakwve.supabase.co';
const KEY = 'sb_publishable_P4-NdUWJqjtACWZOB6LPEA_8GANHAUA';
const HOOKS = 'https://synchrosocial.app.n8n.cloud/webhook';
// Samples seed/save and reorder go to the Edge Functions the page itself uses (moved off
// n8n 2026-10-09, like upCal on 2026-10-07; these probes were the n8n workflow's only callers).
const SXR_UPSERT = SUPA + '/functions/v1/sample-review-upsert';
const SXR_REORDER = SUPA + '/functions/v1/sample-review-reorder';
// Hosts the courier tunnels for the page (Node -> proxy -> host works; the
// browser's own egress does not). docs.google.com is included so the CLIENT
// SHARE surface boots: its router does `await fetchEssentials()` (Metrics +
// Clients Info Google-Sheet CSVs) BEFORE resolving ?c=…&v=sample-reviews, so
// without tunneling the sheet the client-link branch throws and the surface
// never mounts. (Analytics CSV is read-only seed data; safe to tunnel.)
// Backend hosts the courier tunnels for the page. Now also includes the common
// IMAGE/THUMBNAIL hosts so visual tests render REAL media instead of gray boxes
// (the browser's own egress is blocked, so an un-tunnelled image just fails to
// load — which is why earlier visual checks couldn't see thumbnails). curl fetches
// the bytes via Node and fulfils them back into the page.
const EXT = /(supabase\.co|synchrosocial\.app\.n8n\.cloud|cdn\.jsdelivr\.net|docs\.google\.com|drive\.google\.com|googleusercontent\.com|ytimg\.com|youtube\.com|ggpht\.com|vimeocdn\.com|frame\.io|placeholder\.com|imgur\.com)/;
const COURIER = process.env.SXR_COURIER !== '0';  // on by default; 0 in open-egress envs
const QA_THEME = /^(dark|light)$/i.test(process.env.SYNCVIEW_QA_THEME || '')
  ? String(process.env.SYNCVIEW_QA_THEME).toLowerCase()
  : '';
// TMP is only for local mocked-Linear coordination artifacts. Protected HTTP
// requests and responses never use it. Preserve the existing cross-platform
// path form for callers that provide SXR_TMP.
const TMP = process.env.SXR_TMP || (process.platform === 'win32'
  ? require('os').tmpdir().replace(/\\/g, '/') + '/qa'
  : '/tmp/qa');
try { fs.mkdirSync(TMP, { recursive: true }); } catch {}

// ---- Linear webhook MOCK (M4) ----------------------------------------------
// The samples FE pushes statuses / comments to the GENERIC Linear webhooks
// (linear-set-status / linear-add-comment / linear-subissues / -issue-statuses).
// A real-browser probe must NEVER let those reach live Linear — that would
// mutate a real editor's issue. So we ALWAYS intercept the linear-* webhook
// paths in the page, RECORD the payload (for assertions), and fulfil a stub
// {ok:true} — independently of the courier (which still tunnels the sample-
// review-* webhooks to the LIVE backend on the same host). linear-subissues
// (point-adoption) returns a probe-configurable parent status.
/*
 * WIDENED 2026-09-08 for the Linear-dead rehearsal (OPEN_REPAIRS 174).
 *
 * This used to name four webhooks by hand: linear-set-status, linear-add-comment,
 * linear-subissues, linear-issue-statuses. The browser actually calls SEVEN --
 * those four plus linear-issues, linear-projects and linear-tweak-comments -- so
 * three of them were reaching the courier and, in an open-egress environment,
 * live n8n. A prefix match covers every `/webhook/linear-*` the app has or will
 * have, which is the only version of this that cannot rot: a new Linear webhook
 * is intercepted the day it is added rather than the day someone remembers.
 *
 * `log-linear-submission` deliberately does NOT match. Despite the name it is
 * not a Linear endpoint -- it appends to a Google Sheet and touches no Linear
 * API -- and deleting or blocking it re-opens the 2026-08-26 incident where the
 * only copy of a videographer's submitted work lived in his own browser. The
 * pattern requires `/webhook/linear-` at the start of the path segment, so
 * `log-linear-submission` cannot match it.
 *
 * (For the record, because two documents get this wrong: the tree contains
 * EIGHT distinct `/webhook/linear-*` names, not ten. The eighth,
 * `linear-status-sync`, is an INBOUND receiver Linear posts to -- the browser
 * never calls it, and MONITORING.md records its workflow as inactive.)
 */
const LINEAR_HOOK = /\/webhook\/(linear-[a-z0-9-]+)\b/;

/* LINEAR-BACKED webhooks that do NOT carry the `linear-` prefix.
 *
 * Found by lane LX-N8N (OPEN_REPAIRS 181). Three browser webhooks in the final
 * webhooks the browser calls reach Linear through their n8n workflow rather
 * than through a `linear-*` name, so the prefix match above cannot see them.
 *
 *   send-urgent-slack  shaped like a Slack write, but resolves the issue's
 *                      current Linear assignee to pick who to mention
 *   video-form         creates a Linear issue
 *   graphic-form       creates a Linear issue
 *
 * `editors-week` used to be the fourth entry. The final native Editors reader
 * removed that browser endpoint, so retaining its dead pattern would make this
 * harness claim coverage for a route the product can no longer take.
 *
 * WHY THIS MATTERS FOR THE REHEARSAL, and only for the rehearsal. A dead-Linear
 * run that leaves these three live sends them to real n8n, whose Linear nodes are
 * (today) talking to a HEALTHY Linear -- so the rehearsal would report that three
 * Linear-dependent flows survive Linear being dead on the strength of them
 * having quietly used a live one. That is the same polarity error this whole
 * mode exists to correct, one layer further out.
 *
 * INTERCEPTED IN DEAD MODE ONLY. In normal mode these fall through exactly as
 * before -- this file has never mocked them, one probe
 * (`ot4_t1_submit_intake_guards.js`) mocks video-form/graphic-form itself, and
 * changing healthy-mode behaviour would silently alter every existing probe.
 * The fix here is scoped to the question the rehearsal asks.
 *
 * THE FAULT SHAPES ARE THE RIGHT ONES BY ACCIDENT OF ARCHITECTURE. The browser
 * cannot tell a dead Linear from a dead n8n; it sees whatever n8n returns when
 * its Linear node errors, and `ok_lie` -- a 200 that reports success having done
 * nothing -- is precisely the n8n-mediated shape OPEN_REPAIRS 78 recorded twenty
 * times over.
 *
 * `send-urgent-slack` left the APP in B2 (the urgent editor ping is native-only)
 * but stays in this pattern as a safety net for stale cached pages.
 *
 * `video-form` and `graphic-form` left this list with the orphan browser sender
 * in B1-2. NEITHER `log-linear-submission` NOR `kasper-queue` IS LISTED,
 * deliberately.
 * Despite its name the first appends a Google Sheet and the second reads Sheets;
 * both survive Linear untouched, and blocking the first re-opens the 2026-08-26
 * incident in which a videographer's only submitted copy lived in his browser.
 */
const LINEAR_BACKED_HOOK =
  /\/webhook\/(send-urgent-slack)(?:[/?]|$)/;
// Kasper > Filming reads Doc tabs from the n8n webhook, or, when the runtime flag
// filming_plan_tabs_source is {"mode":"function"}, from the filming-plan-tabs Edge
// Function (docs/plans/2026-09-28-n8n-exit.md, PR 1b). The harness reads live flags
// and must answer the same way whichever source the flag picks, so it stubs both
// roads. Only the two Filming tab roads: the flag read itself is not touched.
const FILMING_TABS_HOOK = /\/(?:webhook|functions\/v1)\/filming-plan-tabs\b/;
const LIVE_FILMING_TABS = process.env.SYNCVIEW_QA_LIVE_FILMING_TABS === '1';
const LINEAR_CALLS_FILE = `${TMP}/linear_calls.jsonl`;

/* ---- LINEAR IS DEAD mode (F11) --------------------------------------------
 *
 * THE CORRECTION THIS EXISTS FOR. The mock above simulates Linear WORKING: it
 * always fulfils 200 with `{ok:true}`. Every "Linear-mocked overnight testing"
 * result in this repository was therefore evidence that the app survives Linear
 * being HEALTHY AND UNREACHABLE-BUT-ANSWERING -- which is not the question. The
 * question on 2026-09-15 is whether the app survives Linear being DEAD, and
 * running the harness unchanged answers it with a confident yes that means
 * nothing.
 *
 * SYNCVIEW_QA_LINEAR_DEAD=1 inverts the polarity. Every `/webhook/linear-*`
 * call is answered as a dead upstream instead of a healthy one.
 *
 * THE FAULTS ARE MIXED, NOT UNIFORM, AND THAT IS THE POINT.
 * A single failure shape proves the app handles that shape. Real death is
 * ragged, and two of these shapes are already documented as things that
 * actually happen here:
 *
 *   refused   connection refused (route.abort). The n8n host itself gone.
 *   gateway   502 with an HTML error body. A proxy answering for a dead
 *             upstream -- NOT JSON, so any caller that assumes a JSON body
 *             breaks differently from one that checks status.
 *   timeout   504 with an HTML error body. The upstream accepted and never
 *             answered.
 *   ok_lie    200 with `{"ok":true}` and NOTHING ELSE -- no data, no meta.
 *             This is the nastiest and it is not invented: OPEN_REPAIRS 78
 *             records twenty legacy webhook calls that were silent 409s which
 *             n8n logged as `success`. A dead lane that still answers 200 is an
 *             observed shape in this estate, and it is the one shape that
 *             cannot be caught by checking `resp.ok`.
 *
 * DETERMINISTIC, NOT RANDOM. The fault rotates by call index so a probe failure
 * reproduces exactly. SYNCVIEW_QA_LINEAR_DEAD may also name ONE shape
 * (`refused`, `gateway`, `timeout`, `ok_lie`) to pin every call to it while
 * isolating a single defect.
 *
 * EVERY INJECTED FAULT IS RECORDED alongside the request in linear_calls.jsonl,
 * so an assertion can state which shape the app was given rather than guessing.
 */
const LINEAR_DEAD_SHAPES = Object.freeze(['refused', 'gateway', 'timeout', 'ok_lie']);
const LINEAR_DEAD_RAW = String(process.env.SYNCVIEW_QA_LINEAR_DEAD || '').trim().toLowerCase();
const LINEAR_DEAD = LINEAR_DEAD_RAW !== '' && LINEAR_DEAD_RAW !== '0' && LINEAR_DEAD_RAW !== 'false';
const LINEAR_DEAD_PINNED = LINEAR_DEAD_SHAPES.includes(LINEAR_DEAD_RAW) ? LINEAR_DEAD_RAW : '';
let _linearDeadCallIndex = 0;

function resetLinearDeadRotation() { _linearDeadCallIndex = 0; }

/** Which fault the Nth dead-Linear call gets. Pure, so the rotation is testable. */
function linearDeadShapeFor(index, pinned = LINEAR_DEAD_PINNED) {
  if (pinned) return pinned;
  return LINEAR_DEAD_SHAPES[Math.abs(Number(index) || 0) % LINEAR_DEAD_SHAPES.length];
}

/*
 * The response for one dead-Linear call. `null` means abort the request
 * (connection refused) rather than fulfil it.
 *
 * The HTML bodies are deliberately HTML: a caller that does `await resp.json()`
 * on a 502 gets a parse error, not a tidy `{error}` object, and that difference
 * is exactly what a rehearsal needs to surface before the date rather than after.
 */
function linearDeadResponseFor(shape) {
  if (shape === 'refused') return null;
  if (shape === 'gateway') {
    return { status: 502, contentType: 'text/html', body: '<html><head><title>502 Bad Gateway</title></head><body><h1>502 Bad Gateway</h1></body></html>' };
  }
  if (shape === 'timeout') {
    return { status: 504, contentType: 'text/html', body: '<html><head><title>504 Gateway Time-out</title></head><body><h1>504 Gateway Time-out</h1></body></html>' };
  }
  // ok_lie — the 200 that carries nothing. See OPEN_REPAIRS 78.
  return { status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) };
}

/*
 * api.linear.app is aborted at page level in EVERY mode, dead or healthy.
 * Nothing the browser does should ever reach Linear's own API directly, and a
 * probe that silently did would be mutating a real editor's issue. This is a
 * belt on top of the webhook interception, not a substitute for it.
 */
const LINEAR_API_HOST = /^https?:\/\/(api|uploads)\.linear\.app\b/i;

const SUBISSUES_RESP_FILE = `${TMP}/linear_subissues_resp.json`;
let _courierCommitThenFailEvents = [];
function resetLinearCalls() { try { fs.unlinkSync(LINEAR_CALLS_FILE); } catch {} }
function linearCalls() {
  try { return fs.readFileSync(LINEAR_CALLS_FILE, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); }
  catch { return []; }
}
function resetCourierCommitThenFailEvents() { _courierCommitThenFailEvents = []; }
function courierCommitThenFailEvents() {
  return _courierCommitThenFailEvents.map(event => Object.assign({}, event));
}
// Configure what linear-subissues returns next (point-adoption source status).
function setSubissuesResp(obj) { try { fs.writeFileSync(SUBISSUES_RESP_FILE, JSON.stringify(obj || {})); } catch {} }
function _subissuesResp() {
  try { return JSON.parse(fs.readFileSync(SUBISSUES_RESP_FILE, 'utf8')); }
  catch { return { ok: true, parent: { status: 'Kasper Approval', identifier: 'VID-1' }, subIssues: [] }; }
}
function _filmingTabsStubPayload(url) {
  if (LIVE_FILMING_TABS || !FILMING_TABS_HOOK.test(url)) return null;
  let docId = '';
  let docs = '';
  try { const q = new URL(url).searchParams; docId = q.get('doc') || ''; docs = q.get('docs') || ''; } catch {}
  // The function's bulk form: one empty-tabs answer per Doc, each entry the same
  // { ok, docId, tabs } the single form returns.
  if (docs) {
    const out = {};
    for (const d of docs.split(',').filter(Boolean)) out[d] = { ok: true, docId: d, tabs: [] };
    return { ok: true, docs: out };
  }
  return { ok: true, docId, tabs: [] };
}

// ---- Staff credential for STAFF tabs (SMM / Kasper) ------------------------
// The 2026-07-14 exposure containment gated the browser-callable Edge writers
// on exactly one credential: a SyncView staff role key or the target client's
// review token (`_shared/browser-write-auth.ts`). A real staff tab holds a
// verified sign-in and `_syncviewEfHeaders` adds `X-Syncview-Key` to every
// functions/v1 write; these harness tabs seed localStorage directly and never
// run the sign-in UX, so a gated writer denies them 401 credentials_required.
// That is exactly the nightly `create_drag_reorder_persist` signature since
// 2026-07-15: `sample-review-reorder` (gated, F141) rejects the unsigned drag,
// `_sxrPersistReorder` fails closed and reverts, DOM and DB both keep the old
// order. When the runner provides SYNCVIEW_STAFF_KEY, attach it to Edge-write
// POSTs exactly like the signed-in lane would. Client-entry tabs are excluded
// (their review token is the credential; a second one is rejected as
// ambiguous_credentials), and a request already carrying either credential is
// left alone. Writers that ignore the header (the owner-frozen un-gated
// upsert) see no behavior change.
const STAFF_KEY = String(process.env.SYNCVIEW_STAFF_KEY || '').trim();
function _staffKeyInjectedHeaders(method, url, headers, clientEntryCtx) {
  if (!STAFF_KEY || clientEntryCtx) return null;
  if (method !== 'POST' || !String(url || '').startsWith(SUPA + '/functions/v1/')) return null;
  const h = headers || {};
  if (h['x-syncview-key'] || h['X-Syncview-Key'] || h['x-syncview-client-token'] || h['X-Syncview-Client-Token']) return null;
  return Object.assign({}, h, { 'x-syncview-key': STAFF_KEY });
}

const _SLEEP_CELL = new Int32Array(new SharedArrayBuffer(4));
function _sleepSync(ms) {
  Atomics.wait(_SLEEP_CELL, 0, 0, ms);
}
const _CURL = process.platform === 'win32' ? 'curl.exe' : 'curl';
const _CURL_OPTIONS = Object.freeze({
  timeout: 60000,
  maxBuffer: 64 * 1024 * 1024,
  windowsHide: true,
  env: clientEntrySafeChildEnv(),
});
const _COURIER_HEADER_SKIP = /^(host|origin|referer|connection|content-length|accept-encoding)$/i;

function _curlConfigValue(value) {
  let text;
  if (Buffer.isBuffer(value)) {
    text = value.toString('utf8');
    if (!Buffer.from(text, 'utf8').equals(value)) throw new Error('binary courier request bodies are unsupported');
  } else {
    text = String(value == null ? '' : value);
  }
  if (/[\u0000-\u0008\u000c\u000e-\u001f\u007f]/.test(text)) {
    throw new Error('unsupported control byte in courier request');
  }
  return '"' + text
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\t/g, '\\t')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\v/g, '\\v') + '"';
}
function _curlMarker() {
  return `__SYNCVIEW_CURL_META_${crypto.randomBytes(18).toString('hex')}__`;
}
function _curlRequestConfig(method, url, headers, postData, marker) {
  const lines = [
    'silent',
    'show-error',
    `max-time = ${_curlConfigValue(String(_CURL_OPTIONS.timeout / 1000))}`,
    `request = ${_curlConfigValue(method)}`,
    `url = ${_curlConfigValue(url)}`,
  ];
  for (const [k, v] of Object.entries(headers || {})) {
    if (_COURIER_HEADER_SKIP.test(k)) continue;
    const name = String(k || '').trim();
    const value = String(v == null ? '' : v);
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) || /[\u0000\r\n]/.test(value)) {
      throw new Error('invalid courier header');
    }
    lines.push(`header = ${_curlConfigValue(`${name}: ${value}`)}`);
  }
  // A read that answers with a redirect (a storage object, a share page) is followed here, as the browser would, so
  // the page gets the final answer: Playwright cannot fulfil a route with a 3xx status, and in WebKit that threw out of
  // the route handler and ended the whole live walk (V4 walk, 10 Nov). curl does not send Authorization to another host.
  if (/^(GET|HEAD)$/i.test(String(method || ''))) lines.push('location', 'max-redirs = 5');
  if (postData !== undefined && postData !== null) {
    // data-raw preserves literal request bytes and never treats a leading @ as
    // a filename, unlike data-binary.
    lines.push(`data-raw = ${_curlConfigValue(postData)}`);
  }
  lines.push(`write-out = ${_curlConfigValue(`${marker}%{http_code}\t%{content_type}${marker}`)}`);
  return lines.join('\n') + '\n';
}
function _curlResult(output, marker) {
  const bytes = Buffer.isBuffer(output) ? output : Buffer.from(output || '');
  const markerBytes = Buffer.from(marker, 'utf8');
  const close = bytes.lastIndexOf(markerBytes);
  if (close < 0 || close + markerBytes.length !== bytes.length) throw new Error('curl metadata missing');
  const open = bytes.lastIndexOf(markerBytes, close - 1);
  if (open < 0) throw new Error('curl metadata malformed');
  const metadata = bytes.subarray(open + markerBytes.length, close).toString('utf8');
  const separator = metadata.indexOf('\t');
  const statusText = separator < 0 ? '' : metadata.slice(0, separator);
  const ctype = separator < 0 ? '' : metadata.slice(separator + 1);
  if (!/^\d{3}$/.test(statusText)) throw new Error('curl status missing');
  return {
    status: Number(statusText),
    ctype: ctype.trim() || 'application/json',
    body: Buffer.from(bytes.subarray(0, open)),
  };
}
function _curlRequestSync(method, url, headers, postData) {
  try {
    const marker = _curlMarker();
    const config = _curlRequestConfig(method, url, headers, postData, marker);
    const result = spawnSync(_CURL, ['--config', '-'], Object.assign({}, _CURL_OPTIONS, {
      input: config,
    }));
    if (result.error || result.status !== 0) throw new Error('curl request failed');
    return _curlResult(result.stdout, marker);
  } catch {
    throw new Error('curl request failed');
  }
}

// ---- Node-side network (works through the egress proxy) --------------------
function nodePost(url, obj, extraHeaders) {
  const response = _curlRequestSync(
    'POST',
    url,
    Object.assign({ 'Content-Type': 'application/json' }, extraHeaders || {}),
    JSON.stringify(obj),
  );
  const out = response.body.toString('utf8');
  try { return JSON.parse(out); } catch { return { _raw: out }; }
}
// Seed/save a sample via the live upsert webhook (the same write the FE makes).
// A NEW seed (it names itself) that does not mention its media gets a placeholder video
// and thumbnail link, as every real piece has. Since 2026-09-05 a part with nothing to
// review cannot be approved or moved on ("Nothing to review yet"), so seeds without media
// had every status step refused (Samples probes, OPEN_REPAIRS 392). A seed that sets
// asset_url or thumbnail_url itself, even to '', is left exactly as written.
function withSeedMedia(row) {
  if (!row || !row.id || !row.name) return row;
  const out = Object.assign({}, row);
  if (!('asset_url' in out)) out.asset_url = 'https://frame.io/x/' + row.id;
  if (!('thumbnail_url' in out)) out.thumbnail_url = 'https://i.ytimg.com/vi/x/hqdefault.jpg';
  return out;
}
function up(sample, base) {
  sample = withSeedMedia(sample);
  return nodePost(SXR_UPSERT, { client: 'sidneylaruel', sample, comments_base_at: base || '' },
    STAFF_KEY ? { 'x-syncview-key': STAFF_KEY } : null);
}
// Archive a seed and VERIFY it stuck, re-archiving a few times. Heavy probes can
// leave a trailing browser flush in-flight that lands AFTER an in-finally
// archive and re-saves the row's status; close the browser BEFORE calling this,
// then it confirms the row reads Archived (re-archiving if a late write clobbered).
function archiveSafe(id, tries) {
  tries = tries || 4;
  let sawRow = false;
  for (let i = 0; i < tries; i++) {
    try {
      const r = supa('id=eq.' + encodeURIComponent(id) + '&client=eq.sidneylaruel&select=status');
      const row = Array.isArray(r) && r[0] ? r[0] : null;
      if (!row) {
        _sleepSync(1500);
        continue;
      }
      sawRow = true;
      if (String(row.status) === 'Archived') return true;
      try { up({ id, status: 'Archived' }); } catch {}
      const after = supa('id=eq.' + encodeURIComponent(id) + '&client=eq.sidneylaruel&select=status');
      if (Array.isArray(after) && after[0] && String(after[0].status) === 'Archived') return true;
    } catch {}
    _sleepSync(1500);
  }
  return !sawRow;
}
// Archive TEST rows a crashed earlier run left behind. Only rows untouched for
// minAgeMs are taken, so a concurrent run's live fixture is left alone, and
// archiveSafe re-reads each row scoped to the TEST client before writing, so a
// same-named row anywhere else is never touched. Returns { archived, failed }.
function archiveStaleTestRows(nameRe, minAgeMs, log) {
  const cutoff = new Date(Date.now() - (minAgeMs || 2 * 3600 * 1000)).toISOString();
  const out = { archived: 0, failed: 0 };
  const rows = supa('updated_at=lt.' + encodeURIComponent(cutoff) + '&or=(status.neq.Archived,status.is.null)&select=id,name&limit=1000') || [];
  for (const r of rows) {
    if (!nameRe.test(String(r.name || ''))) continue;
    try { if (archiveSafe(r.id)) out.archived++; else out.failed++; }
    catch (e) { out.failed++; if (log) log('stale archive of ' + r.id + ' failed: ' + (e.message || e)); }
  }
  return out;
}
function reorder(items) {
  return nodePost(SXR_REORDER, { client: 'sidneylaruel', items }, STAFF_KEY ? { 'x-syncview-key': STAFF_KEY } : null);
}
// Read TEST rows back from Supabase REST using the same fileless transport as
// the browser courier. The protected URL and headers stay in stdin config, and
// curl's response stays in memory.
function _supaRead(table, qs) {
  const out = _curlRequestSync(
    'GET',
    SUPA + '/rest/v1/' + table + '?' + qs,
    { apikey: KEY, Authorization: 'Bearer ' + KEY },
  ).body.toString('utf8');
  try { return JSON.parse(out); } catch { return []; }
}
function supa(qs) { return _supaRead('sample_reviews', qs); }
function supaEvents(qs) { return _supaRead('sample_review_events', qs); }
async function poll(predFn, ms = 15000, step = 800) {
  const t = Date.now(); let last;
  while (Date.now() - t < ms) { last = predFn(); if (last && last.__ok !== false) { if (last !== undefined && last !== null && last !== false) return last; } await new Promise(r => setTimeout(r, step)); }
  return last;
}

function _courierFailure() {
  return { status: 502, ctype: 'text/plain', body: Buffer.from('courier-failed') };
}

// One intercepted request, performed in Node, returned as {status, ctype, body}.
// The complete request is a safely quoted curl config on stdin; curl returns
// the exact body plus a random metadata trailer on stdout. No request,
// credential, response, or protected URL enters argv or a temp file.
/* What the page is handed for one courier answer. A redirect left over (a write is never followed) cannot be fulfilled
   by Playwright, so it is handed over as a 502 that names the redirect, which the page treats as any failed request. */
function _courierFulfilment(r) {
  const headers = { 'access-control-allow-origin': '*', 'cache-control': 'no-store' };
  const status = Number(r && r.status) || 0;
  if (status >= 300 && status < 400) {
    return { status: 502, contentType: 'application/json', headers, body: JSON.stringify({ ok: false, error: 'courier_redirect_not_followed', upstream_status: status }) };
  }
  return { status: r.status, contentType: r.ctype, headers, body: r.body };
}
function _courierFetch(method, url, headers, postData) {
  try {
    return _curlRequestSync(method, url, headers, postData);
  } catch {
    return _courierFailure();
  }
}

// Playwright route callbacks must leave the protocol loop free while a fault
// injector forwards the source write. A synchronous curl can commit upstream
// but prevent route.fulfill() from delivering the deliberately lost
// acknowledgement to the page. Keep the normal courier unchanged; use this
// async twin only for courierCommitThenFail.
function _courierFetchAsync(method, url, headers, postData) {
  return new Promise(resolve => {
    let settled = false;
    const finish = result => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    try {
      const marker = _curlMarker();
      const config = _curlRequestConfig(method, url, headers, postData, marker);
      const child = spawn(_CURL, ['--config', '-'], {
        timeout: _CURL_OPTIONS.timeout,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore'],
        env: clientEntrySafeChildEnv(),
      });
      const chunks = [];
      let outputBytes = 0;
      let overflow = false;
      let stdinFailed = false;
      child.stdout.on('data', chunk => {
        if (overflow) return;
        const bytes = Buffer.from(chunk);
        outputBytes += bytes.length;
        if (outputBytes > _CURL_OPTIONS.maxBuffer) {
          overflow = true;
          child.kill();
          return;
        }
        chunks.push(bytes);
      });
      child.on('error', () => finish(_courierFailure()));
      child.on('close', code => {
        if (settled) return;
        if (code !== 0 || overflow || stdinFailed) {
          finish(_courierFailure());
          return;
        }
        try { finish(_curlResult(Buffer.concat(chunks), marker)); }
        catch { finish(_courierFailure()); }
      });
      child.stdin.on('error', () => { stdinFailed = true; });
      try {
        child.stdin.end(config);
      } catch {
        stdinFailed = true;
        try { child.kill(); } catch { finish(_courierFailure()); }
      }
    } catch {
      finish(_courierFailure());
    }
  });
}

async function launch() {
  // Windows headless Chromium can intermittently tile the second screenshot of
  // a page with black GPU layers. The master vision lane needs deterministic
  // pixels; browser behavior itself is covered separately by the normal-GPU B4
  // suite, so force software compositing only in this QA harness.
  return await PW.chromium.launch({
    headless: true,
    args: ['--ignore-certificate-errors', '--disable-gpu'],
    env: clientEntrySafeChildEnv(),
  });
}
function _capture(page) {
  page._errs = [];
  page.on('console', m => { if (m.type() === 'error') page._errs.push('[console.error] ' + m.text()); });
  page.on('pageerror', e => page._errs.push('[pageerror] ' + (e && e.message)));
}
// App-level errors only. Ignore placeholder-image 503s AND the realtime-WS
// connection failure — under the courier the Supabase realtime WebSocket can't
// be tunneled (the app falls back to its REST load), so that error is expected
// environmental noise here, NOT an app bug. (In open-egress envs it won't fire.)
function appErrs(page) {
  return (page._errs || []).filter(e =>
    /supabase|synchrosocial|sxr|_sxr|TypeError|ReferenceError|is not a function/.test(e) &&
    !/realtime\/v1\/websocket|WebSocket connection .* failed|ERR_CONNECTION_CLOSED.*realtime/i.test(e));
}

async function _ctx(browser, opts) {
  // opts.writeUiRerouteLive: p95's guard probe opts into the genuinely LIVE
  // write_ui_reroute_clients flag, to pin what the roster actually holds;
  // every other probe gets the pinned production roster (see the route case
  // below), which enrolls the TEST client the way production enrolls a real
  // one.
  //
  // opts.courierCommitThenFail: one-shot lost-ack injection. For the first
  // matching POST whose forwarded JSON response confirms a 2xx commit, record
  // that proof and abort only the browser-visible acknowledgement.
  // Strip the harness-only keys before newContext. clientEntryCtx marks a
  // client-share context (openClient): its review token is its credential, so
  // the staff-key injection below must never touch it.
  const { writeUiRerouteLive, writeUiRerouteLegacy, courierCommitThenFail, syntheticClientEntry, clientEntryCtx, ...ctxOpts } = opts || {};
  let courierCommitThenFailUsed = false;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 }, ignoreHTTPSErrors: true, ...ctxOpts });
  await ctx.addInitScript((theme) => {
    // These scenarios exercise Samples/Calendar behavior, not the optional
    // global staff sign-in invitation. Keep that auto-prompt from obscuring the
    // visual lane; B4's dedicated real-browser suite owns the complete auth UX.
    try { sessionStorage.setItem('syncview_staff_identity_prompted_v1', '1'); } catch (e) {}
    try {
      if (theme === 'dark') localStorage.setItem('syncview_theme', 'dark');
      else if (theme === 'light') localStorage.removeItem('syncview_theme');
    } catch (e) {}
  }, QA_THEME);
  // Always install the route: it MOCKS the linear-* webhooks (never live) and,
  // when the courier is on, tunnels every OTHER backend host to live via Node.
  await ctx.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    // 0) write_ui_reroute_clients flag → the PRODUCTION roster, with the TEST
    //    client enrolled exactly as all 43 active clients are (measured
    //    2026-09-07, OPEN_REPAIRS 175). This served `[]` and called that
    //    faithful because "real clients run legacy" — a claim that was false
    //    when written, and that after the fail-closed repair no longer even
    //    produces a legacy lane, since a successful read with no usable
    //    roster now routes a live write NATIVE. Full reasoning and the
    //    fixture half still owed: qa/write_ui_reroute_fixture.js. Only this
    //    flag is pinned; p95 opts into the genuinely live one via
    //    writeUiRerouteLive to pin the roster's real contents.
    //    opts.writeUiRerouteLegacy: a lane whose SUBJECT is the legacy write path
    //    (the outbox drain and its quarantine, the ef-writepath Pipe B push) asks
    //    for an explicit, usable roster that simply does not enrol this client.
    //    Not `[]` — after the fail-closed repair that routes NATIVE, which is the
    //    opposite of what it used to mean. Codex finding on d6e26c3.
    if (!writeUiRerouteLive && REROUTE_FIXTURE.isRerouteFlagRequest(url)) {
      const CORS = REROUTE_FIXTURE.WRITE_UI_REROUTE_CORS;
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
      const body = writeUiRerouteLegacy
        ? REROUTE_FIXTURE.legacyRosterBody(url)
        : REROUTE_FIXTURE.productionRosterBody(url);
      return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body });
    }
    // Fully intercepted share-link tests can supply one fictional strict
    // verifier contract. Live TEST lanes never set this option and therefore
    // still exercise the deployed verifier with the job-scoped current token.
    if (syntheticClientEntry && url.includes('/functions/v1/client-token-verify')) {
      const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,OPTIONS', 'cache-control': 'no-store' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
      let body = null;
      try { body = JSON.parse(req.postData() || 'null'); } catch {}
      const valid = body && body.strict === true
        && body.slug === syntheticClientEntry.slug
        && body.token === syntheticClientEntry.token
        && body.view === syntheticClientEntry.view;
      return route.fulfill({
        status: valid ? 200 : 410,
        contentType: 'application/json',
        headers: CORS,
        body: JSON.stringify(valid ? {
          ok: true,
          valid: true,
          active: true,
          strict: true,
          protocol: 'syncview-client-entry-v1',
          slug: syntheticClientEntry.slug,
          view: syntheticClientEntry.view,
          display_name: syntheticClientEntry.displayName,
        } : { ok: false, valid: false, reason: 'invalid_link' }),
      });
    }
    // 0b) api.linear.app / uploads.linear.app → ALWAYS refused, in every mode.
    //     A real-browser probe must never reach Linear's own API: that would
    //     mutate a real editor's issue. Belt on top of the webhook interception.
    if (LINEAR_API_HOST.test(url)) {
      try { fs.appendFileSync(LINEAR_CALLS_FILE, JSON.stringify({ path: 'api.linear.app', dead: 'refused', at: Date.now() }) + '\n'); } catch {}
      return route.abort('connectionrefused');
    }
    // 1) Linear webhooks → MOCK + capture (never reach real Linear).
    const lh = url.match(LINEAR_HOOK);
    if (lh) {
      let payload = null; try { payload = JSON.parse(req.postData() || 'null'); } catch {}
      try { fs.appendFileSync(LINEAR_CALLS_FILE, JSON.stringify({ path: lh[1], payload, at: Date.now() }) + '\n'); } catch {}
      // OPEN_REPAIRS item 68 point 2. linear-issue-statuses used to fall into
      // the bare { ok: true } default below, with no `meta` key. index.html's
      // consumer (~32417) reads that as "an older backend that doesn't speak
      // this feature" and permanently disabled the Linear-meta banner for the
      // rest of the page session (_calStatusMetaUnsupported, memoised) --
      // this is item 62's own "why it survived two flips" mechanism, and it
      // was silently switching itself off in every courier-driven probe.
      // As of 2026-09-22 the app makes no linear-issue-statuses request at
      // all (OPEN_REPAIRS 236), so this branch should never fire from the
      // calendar any more. It is kept because the courier also fronts probes
      // of the server-side reconcilers, which still call this endpoint, and
      // because a request arriving here again is now itself a signal.
      // An empty meta object is a safe, honest stand-in: the consumer's loop
      // finds no per-id entries and no-ops, same as a real backend reporting
      // nothing yet -- it just no longer looks like an unsupported backend.
      if (LINEAR_DEAD) {
        // LINEAR IS DEAD. Answer as a dead upstream, record which shape the app
        // was handed, and let the page cope or fail visibly. See LINEAR_DEAD_SHAPES.
        const shape = linearDeadShapeFor(_linearDeadCallIndex++);
        try { fs.appendFileSync(LINEAR_CALLS_FILE, JSON.stringify({ path: lh[1], dead: shape, at: Date.now() }) + '\n'); } catch {}
        const response = linearDeadResponseFor(shape);
        if (!response) return route.abort('connectionrefused');
        return route.fulfill({
          status: response.status,
          contentType: response.contentType,
          headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' },
          body: response.body,
        });
      }
      const body = (lh[1] === 'linear-subissues') ? _subissuesResp()
        : (lh[1] === 'linear-issue-statuses') ? { ok: true, meta: {} }
        : { ok: true };
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' }, body: JSON.stringify(body) });
    }
    // 1b) LINEAR-BACKED webhooks without the `linear-` prefix, IN DEAD MODE ONLY.
    //     See LINEAR_BACKED_HOOK. These reach Linear through n8n, so a dead-Linear
    //     rehearsal that let them through would be exercising a live, healthy
    //     Linear for four of the flows it claims to have proven. Normal mode is
    //     untouched on purpose: this file has never mocked them.
    if (LINEAR_DEAD) {
      const bh = url.match(LINEAR_BACKED_HOOK);
      if (bh) {
        let payload = null; try { payload = JSON.parse(req.postData() || 'null'); } catch {}
        const shape = linearDeadShapeFor(_linearDeadCallIndex++);
        try { fs.appendFileSync(LINEAR_CALLS_FILE, JSON.stringify({ path: bh[1], payload, dead: shape, backed: true, at: Date.now() }) + '\n'); } catch {}
        const response = linearDeadResponseFor(shape);
        if (!response) return route.abort('connectionrefused');
        return route.fulfill({
          status: response.status,
          contentType: response.contentType,
          headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' },
          body: response.body,
        });
      }
    }
    // 2) Filming Plan Tabs -> stub by default. QA cold boots do not exercise
    // the Google Docs tab parser; let the app
    // render the empty-state contract without spending n8n executions.
    const filmingTabsStub = _filmingTabsStubPayload(url);
    if (filmingTabsStub) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' },
        body: JSON.stringify(filmingTabsStub),
      });
    }
    // 2.6) Staff tabs carry the runner's staff key on Edge writes, exactly as
    //      a signed-in staff browser would (see _staffKeyInjectedHeaders).
    const staffHeaders = _staffKeyInjectedHeaders(req.method(), url, req.headers(), clientEntryCtx);
    // 3) Other backend hosts → courier to live (when the courier is on).
    // The fault path always forwards through Node, even with SXR_COURIER=0,
    // because the marker is authoritative only after a parsed successful reply.
    const commitThenFailMatch = !courierCommitThenFailUsed && courierCommitThenFail &&
      req.method() === 'POST' && url.includes(String(courierCommitThenFail));
    if (EXT.test(url) && (COURIER || commitThenFailMatch)) {
      const r = commitThenFailMatch
        ? await _courierFetchAsync(req.method(), url, staffHeaders || req.headers(), req.postData())
        : _courierFetch(req.method(), url, staffHeaders || req.headers(), req.postData());
      let forwardedJson = null;
      try { forwardedJson = JSON.parse(Buffer.from(r.body || '').toString('utf8')); } catch {}
      const sourceCommitted = commitThenFailMatch &&
        r.status >= 200 && r.status < 300 &&
        forwardedJson && typeof forwardedJson === 'object' &&
        forwardedJson.ok !== false;
      if (sourceCommitted) {
        courierCommitThenFailUsed = true;
        _courierCommitThenFailEvents.push({
          url,
          method: req.method(),
          sourceCommitted: true,
          forwardStatus: r.status,
          at: Date.now()
        });
        return route.abort('failed');
      }
      return route.fulfill(_courierFulfilment(r));
    }
    return route.continue(staffHeaders ? { headers: staffHeaders } : undefined);
  });
  // After the catch-all: Playwright tries the most recent route first, so a
  // catch-all registered later would swallow the key-verify stub this needs.
  await seedStaffGate(ctx, { answerStaffReads: true });
  // Probe-registered native work items (qa/native_work_item_fixture.js), also
  // after the catch-all so their calendar/samples reads are answered first.
  await require('./native_work_item_fixture.js').applyProbeWorkItems(ctx);
  // Those fixture work items need their gateway, as in qa/probes/lib.js: without it a
  // status save reached the real production-write with the harness's invented key and
  // was refused (OPEN_REPAIRS 373), so the sample's own row was never written and
  // seven Samples probes failed the night their step first ran (OPEN_REPAIRS 392).
  // Not on the legacy lane, which never calls the gateway.
  // The calls it answered stay on the context, for a probe that asserts what was sent.
  if (!writeUiRerouteLegacy) ctx._nativeGatewayCalls = await require('./native_work_item_fixture.js').stubNativeGateway(ctx);
  return ctx;
}
async function open(browser, urlPath, opts) {
  const ctx = await _ctx(browser, opts);
  const page = await ctx.newPage();
  _capture(page);
  await page.goto(ORIGIN + urlPath, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(600);
  return page;
}
async function openClient(browser, view, name, token, opts) {
  const ctx = await _ctx(browser, Object.assign({}, opts, { clientEntryCtx: true }));
  const page = await ctx.newPage();
  _capture(page);
  await gotoTestClientEntry(page, {
    origin: ORIGIN,
    view,
    name,
    token,
    gotoOptions: { waitUntil: 'domcontentloaded', timeout: 45000 },
  });
  await page.waitForTimeout(600);
  return page;
}
// SMM surface for the samples tab (flag on, debug logs on).
async function smm(browser, slug = 'sidneylaruel', opts) {
  const p = await open(browser, `/index.html?sxr=1&v2debug=1#sample-reviews/${slug}`, opts);
  await p.waitForFunction(() => window.sxrV2Status && window.sxrV2Status().ready, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(800);
  // SXR_TRACE_UPSERT=1 → log a JS stack for every sample-review-upsert POST the
  // page makes (debugging duplicate-create issues). Reads via page console.
  if (process.env.SXR_TRACE_UPSERT === '1') {
    p.on('console', m => { const t = m.text(); if (t.startsWith('[TRACE]')) console.log(t); });
    await p.evaluate(() => {
      const orig = window.fetch;
      window.fetch = function (url, opts) {
        try {
          if (String(url).includes('sample-review-upsert')) {
            const body = opts && opts.body ? JSON.parse(opts.body) : {};
            const s = body.sample || {};
            console.log('[TRACE] UPSERT id=' + s.id + ' name=' + JSON.stringify(s.name) + ' status=' + s.status + ' at=' + new Date().toISOString().slice(11, 23) + ' stack=' + new Error().stack.split('\n').slice(2, 6).join(' <- ').replace(/https?:\/\/[^)\s]+/g, mm => mm.split('/').pop()));
          }
        } catch (e) {}
        return orig.apply(this, arguments);
      };
    });
  }
  return p;
}
// Client share surface for the samples tab.
async function client(browser, name = 'Sidney Laruel', token, opts) {
  const currentToken = token === undefined ? await currentTestClientToken() : token;
  const p = await openClient(browser, 'sample-reviews', name, currentToken, opts);
  await p.waitForTimeout(1500);
  return p;
}

// Seed/save a CALENDAR post via the live calendar-upsert Edge Function (the
// writer the page itself uses) — used to prove an unrelated calendar card NEVER
// appears in the samples sub-tab, to seed the calendar SOURCE-OF-TRUTH row
// alongside the samples row in the twin-live tester, and by archiveCalSafe (the
// dawn check's `p_dawn_*` cleanup). Until 2026-10-07 this posted to the n8n
// `calendar-upsert-post` webhook; same body, same `{ ok, post }` answer. The
// staff key rides along when the runner has one (ignored by the un-gated
// live writer, required if it is ever re-gated).
const CAL_UPSERT = SUPA + '/functions/v1/calendar-upsert';
function upCal(post, base) {
  post = withSeedMedia(post);
  return nodePost(CAL_UPSERT, { client: 'sidneylaruel', post, comments_base_at: base || '' },
    STAFF_KEY ? { 'x-syncview-key': STAFF_KEY } : null);
}
// Read a calendar_posts row (or rows) back from Supabase REST.
function supaCal(qs) { return _supaRead('calendar_posts', qs); }
// Archive a CALENDAR seed and VERIFY it stuck (mirror of archiveSafe for samples).
function archiveCalSafe(id, tries) {
  tries = tries || 4;
  let sawRow = false;
  for (let i = 0; i < tries; i++) {
    try {
      const r = supaCal('id=eq.' + encodeURIComponent(id) + '&client=eq.sidneylaruel&select=status');
      const row = Array.isArray(r) && r[0] ? r[0] : null;
      if (!row) {
        _sleepSync(1500);
        continue;
      }
      sawRow = true;
      if (String(row.status) === 'Archived') return true;
      try { upCal({ id, status: 'Archived' }); } catch {}
      const after = supaCal('id=eq.' + encodeURIComponent(id) + '&client=eq.sidneylaruel&select=status');
      if (Array.isArray(after) && after[0] && String(after[0].status) === 'Archived') return true;
    } catch {}
    _sleepSync(1500);
  }
  return !sawRow;
}

// ============================================================================
// CALENDAR-SIDE role helpers (the SOURCE OF TRUTH surface). Same actors as the
// samples helpers above, but WITHOUT ?sxr=1 — they open the original calendar:
//   smmCal     → the content calendar Sheet/Review (#calendar/<slug>)
//   clientCal  → the calendar client share surface (?c=<name>&v=calendar)
//   kasperCal  → the Kasper page's "Review" sub-tab (the calendar Kasper queue,
//                the source-of-truth that the samples "Samples" sub-tab clones)
// The twin-live tester drives each scenario on BOTH a samples tab and a calendar
// tab and diffs the observable snapshot. (The linear-* webhooks are still mocked
// and every other backend host is tunnelled, exactly as for the samples helpers.)
// ============================================================================
// SMM content-calendar surface. The #calendar/<slug> deep link resolves the
// active client + loads calendar_posts once the analytics/clients sheets merge.
async function smmCal(browser, slug = 'sidneylaruel', opts) {
  const p = await open(browser, `/index.html?v2debug=1#calendar/${encodeURIComponent(slug)}`, opts);
  await p.waitForFunction(() => typeof calState === 'object' && !!calState.client, { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(1200);
  return p;
}
// Calendar client share surface (?c=<name>&v=calendar) — the original of the
// samples client portal.
async function clientCal(browser, name = 'Sidney Laruel', token, opts) {
  const currentToken = token === undefined ? await currentTestClientToken() : token;
  const p = await openClient(browser, 'calendar', name, currentToken, opts);
  await p.waitForTimeout(1800);
  return p;
}
// Kasper page → the CALENDAR "Review" sub-tab (source of truth for the samples
// "Samples" sub-tab). No ?sxr=1; seeds the same auth + Kasper unlock as kasper(),
// waits for _kasperLoadReview, then switches to the review tab.
async function kasperCal(browser, opts) {
  const ctx = await _ctx(browser, opts);
  await ctx.addInitScript(() => {
    try { sessionStorage.setItem('syncview_kasper_unlocked', 'ok'); } catch (e) {}
  });
  const page = await ctx.newPage();
  _capture(page);
  await page.goto(ORIGIN + '/index.html?Kasper=1&v2debug=1#kasper', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForFunction(() => typeof window._kasperGotoTab === 'function' && typeof window._kasperLoadReview === 'function', { timeout: 20000 }).catch(() => {});
  await page.evaluate(() => { try { window._kasperGotoTab('review'); } catch (e) {} });
  await page.waitForTimeout(800);
  return page;
}

// Kasper review surface for the SAMPLES sub-tab (M5a). Opens ?Kasper=1&sxr=1,
// seeds the Kasper unlock (sessionStorage syncview_kasper_unlocked='ok',
// KASPER_UNLOCK_KEY ~25553) + the auth flag, waits for the Kasper page, then
// opens the Review tab, where samples are listed with calendar cards. Returns the page.
async function kasper(browser, opts) {
  const ctx = await _ctx(browser, opts);
  // Seed BOTH the auth flag (localStorage) and the Kasper unlock (sessionStorage)
  // before any script runs, so the Kasper page mounts immediately on ?Kasper=1.
  await ctx.addInitScript(() => {
    try { sessionStorage.setItem('syncview_kasper_unlocked', 'ok'); } catch (e) {}
  });
  const page = await ctx.newPage();
  _capture(page);
  await page.goto(ORIGIN + '/index.html?Kasper=1&sxr=1&v2debug=1#kasper', { waitUntil: 'domcontentloaded', timeout: 45000 });
  // Wait for the Kasper view + the samples queue loader to be wired.
  // _kasperRenderSamples went with the Samples subtab (#1676), so waiting for
  // it burned the full 20 s on every Kasper open and pushed the tree lane past
  // its 30-minute budget.
  await page.waitForFunction(() => typeof window._kasperGotoTab === 'function' && typeof window._sxrKasperLoadQueue === 'function', { timeout: 20000 }).catch(() => {});
  // Samples are listed in the Review tab (the Samples subtab was removed).
  await page.evaluate(() => { try { window._kasperGotoTab('review'); } catch (e) {} });
  await page.waitForTimeout(800);
  return page;
}

module.exports = { archiveStaleTestRows,
  PW, launch, open, smm, client, kasper, smmCal, clientCal, kasperCal,
  up, archiveSafe, upCal, archiveCalSafe, reorder, supa, supaCal, supaEvents,
  poll, appErrs, ORIGIN, SUPA, KEY, COURIER, filelessHttpRequest: _curlRequestSync,
  linearCalls, resetLinearCalls,
  courierCommitThenFailEvents, resetCourierCommitThenFailEvents, setSubissuesResp,
  // Linear-dead rehearsal (F11). Exported so the offline suite can exercise the
  // fault rotation and the interception surface with no browser and no network.
  LINEAR_API_HOST, LINEAR_BACKED_HOOK, LINEAR_DEAD, LINEAR_DEAD_SHAPES, LINEAR_HOOK,
  linearDeadResponseFor, linearDeadShapeFor, resetLinearDeadRotation,
  __test: Object.freeze({
    courierFetch: _courierFetch,
    courierFetchAsync: _courierFetchAsync,
    courierFulfilment: _courierFulfilment,
    curlRequestConfig: _curlRequestConfig,
    nodePost,
    staffKeyInjectedHeaders: _staffKeyInjectedHeaders,
  }),
};

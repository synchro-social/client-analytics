'use strict';
// OPEN_REPAIRS 215: a mouse press that starts inside a dialog and is released
// on the dark backdrop outside it must NOT close the dialog (it used to, and
// took any typed text with it). A dialog closes on an outside click only when
// both the press and the release land on the backdrop.
//
// Opens the real page offline (every backend call answered locally), opens each
// dialog through the app's own opener, then with the REAL mouse:
//   1. presses inside the dialog, drags to the backdrop, releases -> still open;
//   2. clicks the backdrop (press and release both outside)       -> closes.
// The shared guard is `data-backdrop-dismiss` + `_backdropPressBegan`
// (src/index/040-shared-briefs.js.part). A dialog that carries neither fails the
// "marked" check below, so a NEW dialog that forgets the guard cannot hide.
const assert = require('assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity } = require('../qa/staff-gate-seed.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

// Each case: how to open it (runs in the page), the backdrop element it opens.
// Fixture post: enough for the calendar and samples dialogs to render.
const POST = "{ id: 'p1', title: 'Fixture post', client: 'Fixture client', scheduled_date: '2030-01-05', thumbnail_url: 'https://drive.google.com/file/d/abc123def456/view', comments: [] }";
const CLIENT = "'Fixture client'";
const mountViews = "for (const id of ['calView', 'sxrView']) { if (!document.getElementById(id)) { const d = document.createElement('div'); d.id = id; document.body.appendChild(d); } }";
const PICTURE = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="280" height="400"><rect width="280" height="400"/></svg>');
const CASES = [
  { name: 'Sheet picture', overlay: '#calLightbox.open', open: new Function(`${mountViews}; calState.client = ${CLIENT}; calState.posts = [${POST}]; _calRenderShell(); _calOpenThumbLightbox('p1', ${JSON.stringify(PICTURE)});`) },
  { name: 'Notes picture', overlay: '#svThumbZoom.open', open: new Function(`svThumbZoomOpen(${JSON.stringify(PICTURE)});`) },
  { name: 'Confirm', overlay: '#confirmOverlay.active', open: () => showConfirm('Sure?', 'Body', () => {}) },
  { name: 'Resolve and route chooser', overlay: '#resolveDestOverlay.active', open: () => _calShowResolveDest({ comp: 'video', openTweaks: [], recommend: 'client', onChoose: () => {} }) },
  { name: 'Transcript preview', overlay: '#transcriptOverlay.active', open: () => { _hookCardData.t = { hookData: { handle: 'x' }, transcript: 'hello' }; openTranscriptModal('t'); } },
  { name: 'Create Post', overlay: '#calNativePostOverlay', open: () => { calState.client = 'Fixture client'; _calOpenNativePost('Fixture client', calClientSlug('Fixture client'), 'calendar'); } },
  { name: 'Detail info', overlay: '.detail-info-overlay', open: () => { clientMap['Fixture client'] = { content_description: 'ABOUT: fixture text' }; showClientInfoModal('Fixture client'); } },
  { name: 'Supporting reels info', overlay: '.mr-info-overlay', open: () => { _mrInfoStore.t = [{ handle: 'a', url: 'https://example.invalid/r' }]; showMRInfo('t'); } },
  { name: 'Calendar preview', overlay: '#calPreviewOverlay', open: new Function(`${mountViews}; calState.client = ${CLIENT}; calState.posts = [${POST}]; _calRenderShell(); openCalPreview('p1');`) },
  { name: 'Card history', overlay: '#svhOverlay.open', open: new Function(`${mountViews}; calState.client = ${CLIENT}; calState.posts = [${POST}]; _calRenderShell(); svCardHistoryToggle(null, 'calendar', 'p1');`) },
  { name: 'Calendar import', overlay: '#calImportOverlay.open', open: new Function(`${mountViews}; calState.client = ${CLIENT}; _calRenderShell(); openCalImport();`) },
  // Trial reels Import from Frame (V2, OPEN_REPAIRS 658): the Calendar import's dialog, opened from a trial card.
  { name: 'Trial reels import from Frame', overlay: '#trlImportOverlay.open', open: new Function(`${mountViews}; calState.client = ${CLIENT}; calState.posts = [${POST}]; _calRenderShell(); svTrialImportOpen('p1');`) },
  { name: 'Trial reels compare versions', overlay: '#trlCmpOverlay.open', open: new Function(`${mountViews}; calState.client = ${CLIENT}; calState.posts = [${POST}]; _calRenderShell(); { const v = (letter) => ({ id: 'v_' + letter, letter, status: 'approved', revision: 1, on_card: letter === 'A', frame_url: 'https://f.io/' + letter.toLowerCase(), effective: { thumbnail_url: null, caption: 'Caption ' + letter } }); _trlCards[_trlSlug(${CLIENT})] = { at: Date.now(), cards: { p1: { enabled: true, versions: [v('A'), v('B')] } } }; } svTrialCompareOpen('p1');`) },
  { name: 'Calendar comments', overlay: '#calCommentsOverlay', open: new Function(`${mountViews}; calState.client = ${CLIENT}; calState.posts = [${POST}]; _calRenderShell(); openCalComments('p1');`) },
  { name: 'Calendar caption prompt', overlay: '#calPromptOverlay', open: new Function(`${mountViews}; calState.client = ${CLIENT}; _calRenderShell(); _calOpenCaptionPromptModal();`) },
  { name: 'Samples comments', overlay: '#sxrCommentsOverlay', open: new Function(`${mountViews}; sxrState.client = ${CLIENT}; sxrState.posts = [${POST}]; _sxrRenderShell(); openSxrComments('p1');`) },
  { name: 'Thumbnail comparison', overlay: '#thumbCompareOverlay.open', open: new Function(`${mountViews}; calState.client = ${CLIENT}; calState.posts = [${POST}]; _thumbCompareOpen(null, 'calendar', 'p1');`) },
  { name: 'Production command palette', overlay: '.prod-cmd-bd', open: () => _prodOpenPalette() },
  // Create-issue is closed for everyone by owner ruling (_prodOpenCreate refuses),
  // so its form is rendered directly: the backdrop code is still shipped.
  { name: 'Production create issue', overlay: '.prod-create-bd[data-prod-create-backdrop]', open: () => { _prodState.createDraft = _prodCreateDefaults(); _prodEnsureOverlays(); _prodRenderCreateModal(); } },
  { name: 'Production archive repair', overlay: '.prod-create-bd[data-prod-archive-backdrop]', open: () => _prodOpenArchiveRepair() },
  { name: 'Credentials: edit', overlay: '.cc-sensitive-overlay', open: () => _ccOpenEdit('', 'kasper', 'fixture') },
  { name: 'Credentials: history', overlay: '.cc-sensitive-overlay', open: () => _ccOpenHistory('c1', 'fixture') },
  { name: 'Credentials: onboarding import', overlay: '.cc-sensitive-overlay', open: () => _ccOpenOnboardingImport() },
  { name: 'Credentials: bulk import', overlay: '.cc-sensitive-overlay', open: () => _ccOpenBulkImport() },
  { name: 'Emergency codes', overlay: '#staffCodesOverlay', open: () => svCodesOpen() },
  { name: 'Credentials: client dialog', overlay: '#ccOverlay', open: () => _ccOpenModalNow('Fixture client') },
  // Added 2026-09-29 (#1853) and never covered: this test was run by no
  // workflow until 2026-10-10 (OPEN_REPAIRS 408).
  { name: 'Archived cards list', overlay: '#arxOverlay', open: new Function(`${mountViews}; calState.client = ${CLIENT}; _arxOpen('cal');`) },
  { name: 'Archived restore confirm', overlay: '#arxDialog', open: () => { _arxDialog({ title: 'Restore this card?', msg: 'Fixture', yes: 'Restore' }); } },
  // The Notes dialog (with the Watch here player when the card has a Frame.io video) on a page that never drew the
  // Calendar, such as Kasper's board: it is added to the page on first open, with the same backdrop.
  { name: 'Notes on a page without the Calendar', overlay: '#calCommentsOverlay', open: new Function(`calState.client = ${CLIENT}; calState.posts = [${POST}]; const o = document.getElementById('calCommentsOverlay'); if (o) o.remove(); openCalComments('p1');`) },
  { name: 'Notify client confirm', overlay: '#notifyClientDialog', open: () => { Object.assign(_notifyClient, { surface: 'calendar', client: 'Fixture client', status: null, busy: false, loading: false, error: '', done: '', note: '' }); const d = _notifyClientDialog(); _notifyClientRender(); d.showModal(); } },
];

// Inventory, read from the source and independent of the cases above, so a
// dialog added later cannot slip past this test:
//   1. every backdrop marked `data-backdrop-dismiss` in src/index must have a
//      case here (the sign-in backdrop is one site exercised in two modes);
//   2. no event-target comparison may go without reading the press mark,
//      unless it is listed below as not being a backdrop click.
CASES.push({name:'Phone Calendar view',prepare:p=>p.evaluate(()=>{calState.client='';calState.posts=[];}),viewport:{width:390,height:844},overlay:'.thumb-view-sheet[open]',open:new Function(`${mountViews}; calState.embedded=false; calState.client=''; calState.posts=[]; calState.view='organizer'; _calRenderShell(); _calRenderBody(); document.querySelector('.thumb-calendar-view').click();`)});
CASES.push({name:'Phone Workload filters',viewport:{width:390,height:844},prepare:p=>p.evaluate(async()=>{
  // Earlier cases leave their Calendar/Samples roots outside #content. Clear
  // those fictional clients before resizing, so their phone resize handlers
  // cannot start an unrelated folder read during this dialog-only journey.
  calState.client='';calState.posts=[];sxrState.client='';sxrState.posts=[];
  const api=await svArea('workload');document.getElementById('content').innerHTML=api.render();
  // The previous dialog can already be phone-sized, so do not rely on a
  // breakpoint change to mount the native Filters button.
  wlPhoneRender();
}),overlay:'.thumb-wl-filters[open]',open:()=>document.querySelector('[data-thumb-wl-filter]').click()});
CASES.push({name:'Phone conversation actions',viewport:{width:390,height:844},prepare:p=>p.evaluate(()=>{calState.client='';calState.posts=[];sxrState.client='';sxrState.posts=[];}),overlay:'.thumb-msg-more[open]',open:()=>{const b=document.createElement('button');b.textContent='Conversation actions';document.body.append(b);_msgPhoneMore(b);}});
const fs = require('fs');
const path = require('path');
const SRC = path.join(__dirname, '..', 'src', 'index');
const codeLines = fs.readdirSync(SRC).filter(f => f.endsWith('.part')).flatMap(f =>
  fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').map((text, i) => ({ where: f + ':' + (i + 1), text }))
).filter(x => !/^\s*(\/\/|\/\*|\*)/.test(x.text));
const markedSites = codeLines.filter(x => x.text.includes('data-backdrop-dismiss') && !x.where.startsWith('040-shared-briefs'));
assert.equal(markedSites.length, CASES.length + 1,
  `src/index has ${markedSites.length} backdrops marked data-backdrop-dismiss but this test covers ${CASES.length + 1}; add the new dialog to CASES:\n  ` + markedSites.map(x => x.where).join('\n  '));
// This scan is a tripwire, not a proof: text matching cannot cover every way of
// writing a comparison. The guarantee is the browser cases above; this catches
// the common shapes of a dialog added later that forgets the guard.
// Any comparison of an event target with something else, whatever the variable
// is called (any event variable name, either order, `currentTarget` too).
// Each must read the press mark or be listed here with the reason it is not a
// backdrop click, so a new one forces a decision instead of passing unseen.
const NOT_A_BACKDROP_CLICK = [
  ['345-core-tooltip-date-picker', 'target === activeTarget', 'tooltip hover bookkeeping'],
  ['345-core-tooltip-date-picker', 'if (activeTarget === e.target) hide();', 'focusin hides the hint on the field being edited'],
  ['195-review-stage', "if (e.target === b) _rsShowPop(b, e.key === 'ArrowUp' || e.key === 'End');", 'keyboard navigation opens the menu from its trigger'],
  ['100-onboarding-staff-controls', "e.target!==body || e.propertyName", 'waits for a CSS transition to end'],
  ['096-quick-jump', "e.target !== input", 'Escape key from a non-input element'],
  ['092-core-submit-form-navigation', 'r.target !== nav', 'a MutationObserver record of the header tab row, not a pointer event'],
  ['040-shared-briefs', "e.target !== el || e.animationName !== 'sv-fade-in'", 'waits for its own fade-in animation to end (placeholder to content), not a pointer event'],
  ['186-archived-restore', '!== i.plan.target)', 'the status a work item goes back to, not a pointer event'],
  ['096-quick-jump', 'if (e.target === box) svQuickJumpClose()', 'closes on the PRESS itself (mousedown), so a press that starts inside can never dismiss it'],
  // The staff phone sheets (menus and pickers, 2026-10-05..08, OPEN_REPAIRS 342-358)
  // close on a tap on their backdrop. On a touch screen a press that moves is a
  // scroll and fires no click, so the press-and-release case cannot happen there;
  // only a mouse in a window under 768 px wide can reach it, and what closes is a
  // menu, never typed work. Listed so the decision is written down; a sheet that
  // ever holds a form needs the guard instead (OPEN_REPAIRS 408).
  ['095-shared-client', 'event.target === dialog || event.target.closest(\'.view-tab-btn\')', 'phone client picker sheet (touch: a moved press fires no click)'],
  ['099-phone-staff-shell', "ev.target === d || ev.target.closest('[data-fph-close]')", 'phone sheet (touch: a moved press fires no click)'],
  ['099-staff-phone-bar', 'if (e.target === dialog) { finish(); return; }', 'phone sheet (touch: a moved press fires no click)'],
  ['099-staff-phone-bar', 'if (ev.target === dialog) { dialog.close(); return; }', 'phone sheet (touch: a moved press fires no click)'],
  ['099-staff-phone-bar', 'if (event.target === menu) menu.close()', 'phone menu (touch: a moved press fires no click)'],
  ['160-calendar-organize-ui', "dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });", 'phone Calendar Tabs and More menus (touch: a moved press fires no click)'],
  ['160-calendar-organize-ui', "if (ev.target === dialog || ev.target.closest('.view-tab-btn')) dialog.close();", 'phone Calendar menu sheet (touch: a moved press fires no click)'],
  ['270-samples-model', "dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });", 'phone Samples Tabs and More menus (touch: a moved press fires no click)'],
  ['321-kasper-dashboard-replies', "if (event.target === tabs || event.target.closest('.header-nav-btn')) closeTabs();", 'phone Kasper tabs sheet (touch: a moved press fires no click)'],
  ['189-trial-reels-card', 'if (pillOf(e.target) === _trlPopFor)', 'a focusout on a trial pill, not a click on a backdrop'],
  ['189-trial-reels-card', "wrap.addEventListener('click', e => { if (e.target === wrap) svTrialGridSheetClose();", 'phone trial versions sheet (touch: a moved press fires no click)'],
  ['189-trial-reels-card', 'x.letter === swap.target', 'a version swap target, not an event target'],
  ['002-phone-switch', 'if (e.target !== doc.body || !on()) return;', 'which box scrolled, not a pointer event'],
  ['410-phone-base', '_svpRoll1 = { box: e.target, at: now, n: R.box === e.target', 'which list is rolling, not a click'],
  ['435-phone-notes', 'if (e.target !== box) e.preventDefault(); });', 'keeps the keyboard up while a button of the writing bar is pressed; closes nothing'],
  ['450-phone-menu', 'e.target !== svpRim && !_svpS', 'where a finger began, for the menu that follows it; closes nothing by itself'],
  ['450-phone-menu', 'T.menu = e.target === svpRim', 'where a finger began, for the menu that follows it; closes nothing by itself'],
  ['450-phone-menu', 'const edge = e.target === svpRim, t = e.touches[0]', 'where a finger landed, for the list that rolls with it; closes nothing by itself'],
  ['450-phone-menu', "x.target.matches('.svp-pic')", 'a row that comes near the screen, not a click'],
  ['328-crm-leads', "if(event.key===\\'Enter\\'&&event.target===this)", 'a key press on a Leads client row, not a click on a backdrop'],
];
const targetCompare = /(\.(target|currentTarget)\b[\s)]*[!=]==?)|([!=]==?[\s(]*[\w$.]*\.(target|currentTarget)\b)|((?<!\$)\{\s*target\s*\})/g;   // any event variable name, either order, across line breaks, through grouping parentheses
// Whole files, not single lines, so a comparison split over two lines is seen.
// A hit is judged with the two lines either side of it, where the mark is read.
const unguarded = [];
for (const f of fs.readdirSync(SRC).filter(n => n.endsWith('.part'))) {
  const lines = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').map(l => (/^\s*(\/\/|\/\*|\*)/.test(l) ? '' : l));
  const starts = []; let at = 0;
  for (const l of lines) { starts.push(at); at += l.length + 1; }
  const text = lines.join('\n');
  for (const m of text.matchAll(targetCompare)) {
    let n = starts.findIndex((st, i) => st <= m.index && (i + 1 === starts.length || starts[i + 1] > m.index));
    const window = lines.slice(Math.max(0, n - 2), n + 3).join('\n');
    if (window.includes('_backdropPressBegan')) continue;
    if (NOT_A_BACKDROP_CLICK.some(([file, frag]) => f.startsWith(file) && window.includes(frag))) continue;
    unguarded.push({ where: f + ':' + (n + 1), text: lines[n] });
  }
}
assert.deepEqual(unguarded.map(x => x.where + '  ' + x.text.trim().slice(0, 90)), [],
  'a target comparison ignores where the press began: guard it with data-backdrop-dismiss, or list it in NOT_A_BACKDROP_CLICK with the reason');


// The staff sign-in dialog only exists for someone who is not signed in, so it
// is checked on its own page with no saved login: the app opens it at start.
const SIGN_IN = { name: 'Staff sign-in', overlay: '#staffIdentityOverlay',
  open: () => { window.__realIdentity = _syncviewStaffIdentityForHeaders; window._syncviewStaffIdentityForHeaders = () => null; _syncviewOpenStaffIdentity({}); },
  after: () => { window._syncviewStaffIdentityForHeaders = window.__realIdentity; } };
// The start-up version of the same dialog is the login gate itself: it has no
// dismiss at all, so neither gesture may ever close it.
const SIGN_IN_GATE = { name: 'Staff sign-in (start-up gate)', overlay: '#staffIdentityOverlay', neverCloses: true, open: () => { _syncviewOpenStaffIdentity({ entry: true }); } };

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  const covered = [];
  const failures = [];
  const writes = [];
  const errors = [];
  const base = () => `http://127.0.0.1:${server.address().port}/`;
  const newContext = async signedIn => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
      const req = route.request(); const url = req.url();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (/key-verify/.test(url)) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ ok: true, role: 'admin', member: ADMIN }) });
      // Four reads travel as a POST: the credentials lists, the emergency codes, the Sheet card in the Calendar preview asking which folders it can offer, and Today asking which posts did not go out.
      const readByPost = /\/client-credentials$/.test(url) ? /"action":"(list|history)"/ : /\/brain$/.test(url) ? /"action":"folders"/ : /\/staff-sign-in$/.test(url) ? /"action":"codes"/ : /\/instagram-upload$/.test(url) ? /"action":"failed_cards"/ : null;
      if (req.method() !== 'GET' && !/-(read|list|status|verify)(\?|$)/.test(url) && !(readByPost && readByPost.test(req.postData() || ''))) writes.push(req.method() + ' ' + url + ' ' + (req.postData() || '').slice(0, 120));
      if (/\/rest\/v1\/team_members/.test(url)) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify([{ ...ADMIN, active: true }]) });
      if (/frame_viewer_clients/.test(url)) return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify([{ value: { all: true, clients: [] } }]) });
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: /\/rest\/v1\//.test(url) ? '[]' : '{}' });
    });
    if (signedIn) await seedStaffIdentity(context, ADMIN);
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base(), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.showConfirm === 'function' && typeof window._calOpenNativePost === 'function', null, { timeout: 30000 });
    return page;
  };
  const shown = (page, sel) => page.evaluate(s => {
    const el = document.querySelector(s);
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    return getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden' && r.width > 0 && r.height > 0;
  }, sel);
  const until = (page, sel, wantShown, ms) => page.waitForFunction(([s, want]) => {
    const el = document.querySelector(s);
    const on = !!el && el.isConnected && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
    return on === want;
  }, [sel, wantShown], { timeout: ms });

  // Wait until the dialog has finished drawing: no loading skeleton left and
  // the same size for three reads in a row (one second of stillness if a
  // skeleton never clears). The credential history dialog opens 420 px tall
  // with a skeleton and shrinks to 233 px when its read answers; on a slower
  // runner that answer landed between choosing the press point and pressing,
  // so the "inside" press began on the backdrop and the test blamed the page
  // (first hosted run, PR 2044).
  const settle = (page, sel) => page.evaluate(() => { window.__dlgSettle = null; }).then(() => page.waitForFunction(s => {
    const ov = document.querySelector(s);
    if (!ov) return false;
    const shape = Array.from(ov.children).map(ch => { const b = ch.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(Math.round).join(','); }).join('|');
    const loading = !!ov.querySelector('.sv-skeleton, [role="status"][aria-label="Loading"]');
    const w = window.__dlgSettle || (window.__dlgSettle = { shape: '', still: 0 });
    if (shape === w.shape) w.still++; else { w.shape = shape; w.still = 0; }
    return w.still >= (loading ? 20 : 3);
  }, sel, { polling: 50, timeout: 8000 })).catch(() => {});

  async function drive(page, c) {
    const label = c.name;
    if(c.prepare)await c.prepare(page);
    await page.setViewportSize(c.viewport||{width:1280,height:900});
    await page.waitForTimeout(100);
    await page.evaluate(c.open);
    await until(page, c.overlay, true, 10000).catch(() => { throw new Error(label + ': the dialog did not open (' + c.overlay + ')'); });
    await settle(page, c.overlay);
    assert.equal(await page.evaluate(s => document.querySelector(s).hasAttribute('data-backdrop-dismiss'), c.overlay), true,
      label + ': the backdrop is not marked data-backdrop-dismiss, so it has no press guard');

    // A point on the backdrop itself and a point inside the dialog, proven by
    // what the browser says is under each, so the drag really is inside->outside.
    const pts = await page.evaluate(s => {
      const ov = document.querySelector(s);
      const out = { back: null, inner: null };
      for (const [x, y] of [[3, 3], [innerWidth - 3, 3], [3, innerHeight - 3], [innerWidth - 3, innerHeight - 3]]) {
        if (document.elementFromPoint(x, y) === ov) { out.back = [x, y]; break; }
      }
      // Press on the bare dialog surface where possible: dragging off a link or
      // an image starts the browser's own drag-and-drop, which swallows the click
      // and would make a broken dialog look fine.
      const clickable = el => { for (let n = el; n && n !== ov; n = n.parentElement) if (getComputedStyle(n).cursor === 'pointer') return true; return false; };
      const plain = /^(A|IMG|VIDEO|IFRAME|BUTTON|INPUT|TEXTAREA|SELECT|LABEL)$/;
      for (const ch of ov.children) {
        const r = ch.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        const spots = [];
        for (const d of [12, 20, 32]) spots.push([r.left + d, r.top + d], [r.right - d, r.top + d], [r.left + d, r.bottom - d], [r.right - d, r.bottom - d]);
        spots.push([r.left + r.width / 2, r.top + r.height / 2]);
        for (const [x, y] of spots) {
          const u = document.elementFromPoint(x, y);
          if (u && u !== ov && ov.contains(u) && !u.closest('a,img,video,iframe,button,input,textarea,select,label,[draggable="true"]') && !plain.test(u.tagName) && !clickable(u)) { out.inner = [x, y]; break; }
        }
        if (out.inner) break;
      }
      if (!out.inner) {
        // No bare surface: press in a text field (the case that loses typing).
        for (const f of ov.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]),textarea')) {
          const r = f.getBoundingClientRect();
          if (r.width < 8 || r.height < 8) continue;
          const x = r.left + r.width / 2, y = r.top + r.height / 2;
          if (document.elementFromPoint(x, y) === f) { out.inner = [x, y]; break; }
        }
      }
      if (!out.inner) {
        for (const ch of ov.children) {
          const r = ch.getBoundingClientRect();
          const x = r.left + r.width / 2, y = r.top + r.height / 2;
          const u = document.elementFromPoint(x, y);
          if (u && u !== ov && ov.contains(u)) { out.inner = [x, y]; break; }
        }
      }
      return out;
    }, c.overlay);
    assert.ok(pts.back, label + ': no visible backdrop point was found');
    assert.ok(pts.inner, label + ': no point inside the dialog was found');

    // The press point must still be inside the dialog at the moment of the
    // press; if the dialog moved, say so instead of blaming the page.
    assert.equal(await page.evaluate(([s, x, y]) => { const ov = document.querySelector(s); const u = document.elementFromPoint(x, y); return !!u && u !== ov && ov.contains(u); }, [c.overlay, pts.inner[0], pts.inner[1]]), true,
      label + ': the dialog moved after the press point was chosen (the test, not the page)');

    // 1. press inside, release on the backdrop: must stay open.
    await page.mouse.move(pts.inner[0], pts.inner[1]);
    await page.mouse.down();
    await page.mouse.move(pts.back[0], pts.back[1], { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(80);
    assert.equal(await shown(page, c.overlay), true, label + ': a press inside that was released outside closed the dialog');

    // 2. plain click on the backdrop: press and release outside still closes.
    await page.mouse.click(pts.back[0], pts.back[1]);
    if (c.neverCloses) {
      await page.waitForTimeout(150);
      assert.equal(await shown(page, c.overlay), true, label + ': an outside click closed the login gate');
      covered.push(label);
      return;
    }
    await until(page, c.overlay, false, 5000).catch(() => { throw new Error(label + ': a plain outside click no longer closes the dialog'); });
    covered.push(label);
  }

  try {
    const page = await newContext(true);
    await page.evaluate(() => { const g = document.getElementById('staffGateOverlay'); if (g) g.remove(); });
    for (const c of CASES) {
      if (process.env.ONLY && !c.name.includes(process.env.ONLY)) continue;
      try { await drive(page, c); } catch (e) { failures.push(c.name + ': ' + e.message); }
      // Leave nothing behind for the next dialog to sit under.
      await page.evaluate(() => document.querySelectorAll('[data-backdrop-dismiss]').forEach(el => { if (!/^(confirm|resolveDest|transcript)/.test(el.id || '')) el.remove(); }));
    }
    if (!process.env.ONLY || SIGN_IN.name.includes(process.env.ONLY)) {
      try { await drive(page, SIGN_IN); } catch (e) { failures.push(e.message); }
      await page.evaluate(SIGN_IN.after);
      const signedOut = await newContext(false);
      try { await drive(signedOut, SIGN_IN_GATE); } catch (e) { failures.push(e.message); }
    }
    assert.deepEqual(failures, [], 'dialogs that failed:\n  ' + failures.join('\n  '));
    assert.deepEqual(writes, [], 'opening and dismissing dialogs must not write anything');
    assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '));
    console.log(`dialog-backdrop-press-browser: ${covered.length} dialogs covered\n  ` + covered.join('\n  '));
    console.log('dialog-backdrop-press-browser ok');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e); process.exit(1); });

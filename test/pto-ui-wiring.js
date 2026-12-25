'use strict';

// Offline source contract for the PTO browser surface. The app is intentionally
// a single-file SPA, so these checks pin every registration/gating seam that can
// otherwise drift without making a syntax error.
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
let failures = 0;

function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures++; console.error('FAIL  ' + message); }
}

// Delegates to the shared lexer-aware extractor (test/helpers/extract-function.js).
// The hand-rolled brace counter this replaced treated an apostrophe inside a
// // comment as an open string: it over-read navTo by ~28k characters for as
// long as navTo's comments held an even number of apostrophes, then cut it
// short (before the Time Off branch) once the TikTok Pilot comment went on
// 2026-09-24. Same assertions, now over the function they name.
const { extractFunction } = require('./helpers/extract-function');
function functionSource(name) {
  return extractFunction(source, name);
}

const nav = functionSource('navTo');
const setFlag = functionSource('_ptoSetFlagValue');
const apiMessage = functionSource('_ptoApiMessage');
const api = functionSource('_ptoApi');
const unknownWrite = functionSource('_ptoUnknownWrite');
const stateConflict = functionSource('_ptoStateConflict');
const ptoShowToast = functionSource('_ptoShowToast');
const blockWrites = functionSource('_ptoBlockWrites');
const refreshAfterConflict = functionSource('_ptoRefreshAfterConflict');
const paint = functionSource('_ptoPaint');
const calendar = functionSource('_ptoRenderCalendar');
const kasperView = functionSource('renderKasperView');
// Kasper loads on demand: _kasperGotoTab is a core stand-in that forwards to
// the real function, registered as gotoTab.
const kasperGoto = functionSource('_kasperGotoTabNow');
ok(/function _kasperGotoTab\(\.\.\.args\) \{ return _kasperForward\('gotoTab', args, true\); \}/.test(source)
  && /gotoTab: _kasperGotoTabNow,/.test(source), 'Kasper tab switches from outside Kasper reach the real guarded function');
const kasperTab = functionSource('_kasperRenderTab');
const admin = functionSource('_ptoRenderAdmin');
const refreshChrome = functionSource('_syncviewStaffRefreshChrome');
const purgeSensitive = functionSource('_syncviewStaffPurgeSensitiveState');
const invalidateCaches = functionSource('_ptoInvalidateOverviewCaches');
const fetchFlag = functionSource('_ptoFetchFlagOnce');
const loadOverview = functionSource('_ptoLoadOverview');
const loadAdmin = functionSource('_ptoLoadAdmin');
const syncRequest = functionSource('_ptoSyncRequestForm');
const submitRequest = functionSource('_ptoSubmitRequest');
const cancelRequest = functionSource('_ptoCancelRequest');
const applyRequestDayBounds = functionSource('_ptoApplyRequestDayBounds');
const quoteRequest = functionSource('_ptoQuoteRequest');
const setQuotePending = functionSource('_ptoSetRequestQuotePending');
const selectHtml = functionSource('_svSelectHtml');
const selectKeydown = functionSource('_svSelectKeydown');
const selectPlace = functionSource('_svSelectPlace');
const dateHtml = functionSource('_svDateHtml');
const stepperHtml = functionSource('_svStepperHtml');
const stepNumber = functionSource('_svStepNumber');
const globalTooltip = source.slice(source.indexOf('(function setupGlobalTooltip'), source.indexOf('(function setupDatePicker'));
const datePicker = source.slice(source.indexOf('(function setupDatePicker'), source.indexOf('</script>', source.indexOf('(function setupDatePicker')));
const adminCancel = functionSource('_ptoAdminCancel');
const adminDecide = functionSource('_ptoAdminDecide');
const adminSetMember = functionSource('_ptoAdminSetMember');
const adminAdjust = functionSource('_ptoAdminAdjust');
const showValidation = functionSource('_ptoShowValidation');
const clearValidation = functionSource('_ptoClearValidation');
const STAFF_EXPLAIN_KEYS = [
  'wellness-available',
  'granted-this-leave-year',
  'approved-leave',
  'wellness-adjustments',
  'sick-days-remaining',
  'floating-holiday',
  'next-wellness-grant',
  'request-time-off',
  'request-type',
  'days-requested',
];
const KASPER_EXPLAIN_KEYS = [
  'pending-requests',
  'member-balances',
  'member-setup',
  'pto-enabled',
  'add-adjustment',
  'adjustment-days',
  'adjustment-effective-date',
];

// The six route/boot registration touchpoints from the binding handoff.
ok(/else if \(page === 'time-off'\) \{[\s\S]{0,220}renderTimeOffView\(\)[\s\S]{0,120}mountTimeOffView\(\)/.test(nav), 'route 1/6: nav dispatch renders and mounts Time Off');
ok(/getElementById\('navTimeOff'\)[\s\S]{0,120}page === 'time-off'/.test(nav) && !/id=["']navTimeOff["']/.test(source), 'route 2/6: active toggle is a menu-only no-op');
ok(/else if \(hashRaw === 'time-off'\) \{\s*navTo\('time-off', false\)/.test(source), 'route 3/6: fast hash router restores #time-off');
ok(/if\(hash==='time-off'\)\{navTo\('time-off',false\);return;\}/.test(source), 'route 4/6: full hash router restores #time-off');
ok(/var FAST = \[[^\]]*'time-off'[^\]]*\][\s\S]{0,180}var RESTORABLE_FAST = FAST\.filter/.test(source)
  && /const FAST_TABS = \[[^\]]*'time-off'[^\]]*\][\s\S]{0,180}const RESTORABLE_FAST_TABS = FAST_TABS\.filter/.test(source), 'route 5/6: both boot/app fast and restorable lists include Time Off');
ok(source.includes('html[data-boot-nav="time-off"] .boot-skeleton-neutral') && !source.includes('html[data-boot-nav="time-off"] .boot-skeleton-analytics'), 'route 6/6: pre-paint maps #time-off to the neutral skeleton, never Analytics');

// One top-right menu retains the existing identity/theme/palette hooks.
ok(/id="headerMenuButton"[^>]+aria-label="Open staff menu"[^>]+aria-haspopup="menu"[^>]+aria-expanded="false"/.test(source), 'header exposes one accessible staff menu button');
for (const id of ['staffAccountPopover', 'staffIdentitySignOut', 'headerTimeOffMenuItem', 'themeToggle', 'statusPaletteToggle']) {
  ok(source.includes(`id="${id}"`), `header menu retains ${id}`);
}
ok(/id="headerTimeOffMenuItem"[^>]+onclick="_ptoOpenFromMenu\(\)"[^>]+hidden/.test(source), 'Time Off header row ships hidden');
ok(!source.includes('id="staffIdentityButton"'), 'legacy standalone identity button is removed');

// Dark-by-default and fail-closed flag behavior across every entry point.
ok(/let _ptoFlagValue = \{ mode: 'off' \}/.test(source) && /const PTO_FLAG_KEY = 'pto_v1'/.test(source), 'pto_v1 defaults off');
ok(/if \(page === 'time-off' && !_ptoEnabled\(\)\) page = 'home'/.test(nav), 'direct navigation bounces home while disabled');
ok(/menuItem\.hidden = !enabled/.test(setFlag) && /_ptoInvalidateOverviewCaches\(\)/.test(setFlag), 'flag disable hides entry and purges cached PTO data');
ok(/_kasperFallbackToReview\(\)/.test(setFlag) && /navTo\('home'\)/.test(setFlag), 'flag disable retires open top-level and Kasper views');
ok(/KASPER_SUBTABS\.filter\(t => t\.key !== 'time-off' \|\| _ptoEnabled\(\)\)/.test(kasperView)
  && /tab === 'time-off' && !_ptoEnabled\(\)/.test(kasperGoto)
  && /_kasperState\.tab === 'time-off' && !_ptoEnabled\(\)/.test(kasperTab), 'Kasper Time Off tab is filtered and guarded while disabled');
ok(/t\.key === 'time-off' \? 'pto-admin'/.test(kasperView)
  && /tab === 'time-off' && !_syncviewStaffCan\('pto-admin'\)/.test(kasperGoto)
  && /_kasperState\.tab === 'time-off' && !_syncviewStaffCan\('pto-admin'\)/.test(kasperTab)
  && /\.kasper-subtab\[hidden\] \{ display: none; \}/.test(source),
  'Kasper Time Off is hidden and unrestorable without the admin capability');
ok(/await _ptoFlagReady/.test(source) && /hashRaw === 'kasper\/time-off'/.test(source), 'boot awaits the flag before restoring PTO routes');
ok(/feature_disabled[\s\S]{0,140}_ptoSetFlagValue\(\{ mode: 'off' \}\)/.test(api), 'server feature_disabled response closes stale clients');
ok(/AbortController/.test(fetchFlag) && /setTimeout\(\(\) => controller\.abort\(\), 5000\)/.test(fetchFlag), 'runtime flag boot read times out and fails closed');
ok(/const generation = _ptoNextFlagGeneration\(\)/.test(fetchFlag) && /generation !== _ptoFlagGeneration/.test(setFlag)
  && /const generation = _ptoNextFlagGeneration\(\);[\s\S]{0,140}_ptoSetFlagValue/.test(source)
  && /function _ptoNextFlagGeneration\(\) \{ return \+\+_ptoFlagGeneration; \}/.test(source), 'runtime flag reads and realtime events cannot apply out of order');
ok(/window\.addEventListener\('focus', _ptoRefreshFlagOnResume\)/.test(source)
  && /document\.addEventListener\('visibilitychange', _ptoRefreshFlagOnResume\)/.test(source), 'resume paths re-read the rollback flag after a disconnected tab');

// Staff-authenticated Edge Function contract and filming-plans-style 401 retry.
ok(/const PTO_EF_URL = CAL_SUPABASE_URL \+ '\/functions\/v1\/pto'/.test(source), 'PTO uses the first-party Supabase Edge Function');
ok(/_syncviewRequireStaffIdentity\(adminAction \? 'pto-admin' : undefined\)/.test(api), 'PTO calls require verified staff and admin actions require pto-admin');
ok(/_syncviewEfHeaders\([\s\S]{0,260}PTO_EF_URL\)/.test(api), 'PTO requests use the shared staff header injector');
ok(/response\.status === 401[\s\S]{0,500}_syncviewStaffIdentityClear\(\)[\s\S]{0,500}_syncviewOpenStaffIdentity\(\{ reason: 'expired' \}\)[\s\S]{0,260}_ptoApi\(action, method, payload, true\)/.test(api), '401 clears identity, re-prompts, and retries once');
ok(/actor_member_id = identity\.member\.id/.test(api) && /wire\.member_id = identity\.member\.id/.test(api), 'wire payload binds admin and requester actions to verified identities');
ok(/const PTO_API_TIMEOUT_MS = 20000/.test(source)
  && /const mutating = method !== 'GET' && action !== 'quote'/.test(api)
  && /AbortController/.test(api) && /controller\.abort\(\)/.test(api) && /options\.signal = controller\.signal/.test(api)
  && /write_outcome_unknown/.test(api) && /ptoWriteOutcomeUnknown = mutating/.test(api),
  'PTO transport has a deadline and treats only unconfirmed mutations as unknown outcomes');
ok(/ptoWriteOutcomeUnknown/.test(unknownWrite)
  && /writeOutcomeUnknown/.test(blockWrites) && /Refresh Time Off to confirm/.test(blockWrites)
  && /_ptoState\.writeOutcomeUnknown = false/.test(loadOverview)
  && /_ptoAdminState\.writeOutcomeUnknown = false/.test(loadAdmin)
  && /_ptoUnknownWrite\(error\)/.test(submitRequest) && /Refresh to verify/.test(submitRequest)
  && /_ptoBlockWrites\('staff'\)/.test(submitRequest + cancelRequest)
  && /_ptoBlockWrites\('admin'\)/.test(adminDecide + adminCancel + adminSetMember + adminAdjust),
  'unknown write outcomes stay locked until a successful staff or admin overview reconciliation');
for (const code of ['request_not_pending', 'decision_conflict', 'cancel_not_allowed', 'request_not_found', 'pto_service_failed']) {
  ok(apiMessage.includes(code), `PTO maps ${code} to a plain-English lifecycle message`);
}
ok(/request_state_changed/.test(stateConflict) && /request_not_pending/.test(stateConflict)
  && /decision_conflict/.test(stateConflict) && /cancel_not_allowed/.test(stateConflict)
  && /_ptoInvalidateOverviewCaches\(\)/.test(refreshAfterConflict)
  && /_ptoLoadAdmin\(true\)/.test(refreshAfterConflict) && /_ptoLoadOverview\(true\)/.test(refreshAfterConflict)
  && /_ptoRefreshAfterConflict\('staff'/.test(submitRequest + cancelRequest)
  && /_ptoRefreshAfterConflict\('admin'/.test(adminDecide + adminCancel + adminSetMember),
  'known terminal and concurrency conflicts refresh stale staff and Kasper state');
ok(!/n8n|webhook/i.test(api) && !/\/rest\/v1\/pto_(?:members|requests|adjustments)/.test(source), 'browser never calls n8n or PTO tables directly');
ok(/_ptoInvalidateOverviewCaches\(\)/.test(purgeSensitive)
  && /if \(!valid\)[\s\S]*_ptoPaint\(\)[\s\S]*_ptoRenderAdmin\(\)/.test(refreshChrome), 'sign-out and identity changes immediately replace mounted PTO data');
ok(/_ptoState\.overview = null/.test(invalidateCaches) && /_ptoAdminState\.overview = null/.test(invalidateCaches)
  && (source.match(/_ptoInvalidateOverviewCaches\(\);/g) || []).length >= 5, 'every PTO mutation invalidates both staff and admin overview caches');
ok(/_ptoNextOverviewGeneration\(\)/.test(loadOverview) && /generation !== _ptoOverviewGeneration/.test(loadOverview)
  && /_ptoNextAdminOverviewGeneration\(\)/.test(loadAdmin) && /generation !== _ptoAdminOverviewGeneration/.test(loadAdmin)
  && /function _ptoNextOverviewGeneration\(\) \{ return \+\+_ptoOverviewGeneration; \}/.test(source)
  && /function _ptoNextAdminOverviewGeneration\(\) \{ return \+\+_ptoAdminOverviewGeneration; \}/.test(source), 'stale overview responses cannot repopulate invalidated staff or admin caches');
ok(!/localStorage\.(?:setItem|getItem)\([^\n]*(?:_ptoState|_ptoAdminState|PTO_EF_URL)/.test(source), 'PTO and HR payloads remain memory-only, never localStorage data');

// Staff balance, request, history, team, and calendar surfaces.
ok(/pto-balance-card/.test(paint) && /Wellness available/.test(paint) && /sick days remaining/.test(paint) && /floating holiday/.test(paint), 'staff view renders complete balance detail');
ok(/id="ptoRequestForm"/.test(paint) && /_svSelectHtml\('ptoRequestType'/.test(paint)
  && /_svDateHtml\('ptoStartDate'/.test(paint) && /_svDateHtml\('ptoEndDate'/.test(paint)
  && /_svStepperHtml\('ptoDays'/.test(paint) && /id="ptoNotice"[^>]+hidden/.test(paint), 'staff request form uses branded type, date, half-day, and notice controls');
ok(/role="combobox"/.test(selectHtml) && /role="listbox"/.test(selectHtml) && /role="option"/.test(selectHtml)
  && /aria-disabled/.test(selectHtml), 'branded select exposes combobox/listbox semantics and disabled options');
ok(/ArrowDown/.test(selectKeydown) && /ArrowUp/.test(selectKeydown) && /Home/.test(selectKeydown)
  && /End/.test(selectKeydown) && /Enter/.test(selectKeydown) && /_svSelectTypeahead/.test(selectKeydown), 'branded select supports arrow, boundary, enter, and typeahead keyboard use');
ok(/window\.innerHeight/.test(selectPlace) && /open-up/.test(selectPlace) && /menu\.style\.maxHeight/.test(selectPlace)
  && /\.sv-select\.open-up \.sv-select-menu/.test(source), 'branded select flips and constrains itself to short viewports');
ok(/data-sv-date-trigger/.test(dateHtml) && /data-sv-today/.test(dateHtml) && /aria-haspopup="dialog"/.test(dateHtml)
  && /\.cal-date-chip, \[data-sv-date-trigger\]/.test(datePicker), 'branded dates reuse the in-app calendar and pin the server policy date');
ok(/minISO/.test(datePicker) && /maxISO/.test(datePicker) && /ArrowLeft/.test(datePicker)
  && /PageUp/.test(datePicker) && /e\.key === 'Tab'/.test(datePicker) && /button:not\(\[disabled\]\)/.test(datePicker)
  && /const dayTarget/.test(datePicker) && /close\(true\)/.test(datePicker), 'date picker enforces bounds, traps dialog focus, limits day keys, and restores focus');
ok(/day\.focus\(\{ preventScroll: true \}\)/.test(datePicker),
  'date-picker focus never pans the mobile visual viewport away from its visible controls');
ok(/viewportChange/.test(datePicker) && /requestAnimationFrame/.test(datePicker) && /position\(\)/.test(datePicker)
  && /window\.visualViewport/.test(datePicker) && /viewportBottom/.test(datePicker)
  && /MutationObserver/.test(datePicker) && /!document\.contains\(dpTriggerEl\)/.test(datePicker),
  'date picker stays inside the visual viewport through scroll and closes when rerender removes its trigger');
ok(/max-height: calc\(100dvh - 16px\)/.test(source) && /@media \(max-height: 500px\)/.test(source)
  && /overscroll-behavior: contain/.test(source), 'date picker remains operable at short viewport heights and browser zoom');
ok(/sv-stepper-input/.test(stepperHtml) && /type="number"/.test(stepperHtml)
  && /Math\.min\(max, Math\.max\(min, next\)\)/.test(stepNumber), 'branded stepper preserves numeric input and clamps explicit minus/plus controls');
ok(/\.sv-select-trigger, \.sv-select-option, \.sv-date-trigger, \.sv-stepper-btn \{ -webkit-tap-highlight-color: transparent; \}/.test(source),
  'branded PTO controls suppress persistent mobile tap-highlight artifacts');
ok(/\.pto-submit:focus-visible \{ outline: 2px solid var\(--focus-ring\); outline-offset: 3px; \}/.test(source),
  'PTO submit actions expose a visible keyboard focus ring');
ok(/showToast\(message\)/.test(ptoShowToast) && /window\.visualViewport/.test(ptoShowToast)
  && /const current = window\.visualViewport/.test(ptoShowToast)
  && /calc\(50% \+ /.test(ptoShowToast) && /100vw - 24px/.test(ptoShowToast)
  && /window\.innerHeight - \(current\.offsetTop \+ current\.height\)/.test(ptoShowToast)
  && /requestAnimationFrame\(placeInVisibleViewport\)/.test(ptoShowToast)
  && /viewport\.addEventListener\('resize', syncVisibleViewport\)/.test(ptoShowToast)
  && /window\.addEventListener\('resize', syncVisibleViewport\)/.test(ptoShowToast),
  'PTO confirmations remain inside the mobile visual viewport');
ok([blockWrites, refreshAfterConflict, submitRequest, cancelRequest, adminDecide, adminCancel, adminSetMember, adminAdjust]
  .every(fn => !/(?<!_pto)showToast\(/.test(fn)),
  'every PTO lifecycle mutation uses the visible-viewport toast helper');
for (const key of STAFF_EXPLAIN_KEYS) {
  ok(paint.includes(key), `staff label-attached explainer retains stable marker ${key}`);
}
for (const key of KASPER_EXPLAIN_KEYS) {
  ok(admin.includes(key), `Kasper label-attached explainer retains stable marker ${key}`);
}
ok(/sv-explain-label/.test(source) && /data-sv-explain/.test(source) && /data-pto-explain/.test(source),
  'staff and Kasper attach plain-English explanations to the visible labels');
ok(!/\bsv-info\b|_svInfoTip/.test(paint + admin),
  'PTO markup contains no legacy info-icon badges or helper');
ok(/(?:mouseover|pointerover)/.test(globalTooltip) && /(?:mouseout|pointerout)/.test(globalTooltip)
  && /focusin/.test(globalTooltip) && /focusout/.test(globalTooltip),
  'label explanations work on pointer hover and keyboard focus');
ok(/(?:pointerdown|pointerup|touchstart|touchend|click)/.test(globalTooltip)
  && /pointerType/.test(globalTooltip) && /=== 'touch'/.test(globalTooltip)
  && /data-sv-explain/.test(globalTooltip),
  'label explanations expose a touch tap path with tap-away dismissal');
ok(/prefers-reduced-motion: reduce[\s\S]{0,260}\.sv-select-menu/.test(source)
  && /prefers-reduced-motion: reduce[\s\S]{0,260}\.dp-popup/.test(source)
  && /prefers-reduced-motion: reduce[\s\S]{0,260}\.pto-spinner/.test(source),
  'PTO menus, date popup, and loading spinner respect reduced-motion preferences');
ok(/isFloating[\s\S]*end\.value = start\.value/.test(syncRequest)
  && /type === 'floating_holiday' && \(start !== end \|\| allowedDays !== 1\)/.test(submitRequest), 'floating holidays stay on one business-date calendar cell');
ok(/const partialDayCount = Math\.max\(0\.5, allowedDays - 0\.5\)/.test(applyRequestDayBounds)
  && /days !== allowedDays && days !== partialDayCount/.test(submitRequest), 'request UI allows the full count or one half-day endpoint only');
ok(/holiday_date_min/.test(syncRequest) && /holiday_date_max/.test(syncRequest)
  && /_ptoApi\('quote', 'POST'/.test(quoteRequest) && /generation !== _ptoQuoteGeneration/.test(quoteRequest),
  'out-of-overview request ranges use a generation-safe server day-count quote');
ok(/button\.disabled = _ptoState\.writeOutcomeUnknown \|\| !!pending/.test(setQuotePending)
  && /daysInput\.disabled \|\| !String\(daysInput\.value/.test(submitRequest) && /!\(days > 0\)/.test(submitRequest),
  'pending, failed, and zero-day quotes cannot submit a request');
ok(/aria-invalid/.test(showValidation) && /aria-describedby/.test(showValidation) && /\.focus\(\)/.test(showValidation)
  && /removeAttribute\('aria-invalid'\)/.test(clearValidation) && /_ptoShowValidation\('ptoFormError'/.test(submitRequest),
  'staff validation marks, describes, focuses, and clears the visible branded controls');
ok(/end\.value && \(\(end\.min && end\.value < end\.min\) \|\| \(end\.max && end\.value > end\.max\)\)[\s\S]*end\.value = ''/.test(syncRequest),
  'request form clears an end date invalidated by a start-date or leave-type change');
ok(/_ptoState\.overview[\s\S]*as_of_date/.test(syncRequest) && /const asOf = String\(_ptoState\.overview[\s\S]*as_of_date/.test(submitRequest)
  && /overview && overview\.as_of_date/.test(calendar), 'PTO comparisons and calendar today use the server date');
ok(/My requests/.test(paint) && /decision_note/.test(paint) && /_ptoCancelRequest/.test(paint) && /Team snapshot/.test(paint) && /_ptoRenderCalendar\(overview\)/.test(paint), 'staff view renders decision notes, cancellation, team snapshot, and calendar');
ok(/pto-request-history-cards/.test(paint) && /pto-request-history-top/.test(paint)
  && /_ptoStatusHtml\(row\.status\)/.test(paint) && /Cancel request/.test(paint)
  && /\.pto-staff-history-table \{ display: none; \}/.test(source)
  && /\.pto-request-history-cards \{ display: grid;/.test(source),
  'staff mobile history uses complete readable cards with status and cancellation visible');
ok(/@media \(max-width: 520px\)[\s\S]*\.staff-account-popover \{ position: absolute; top: calc\(100% \+ 10px\); right: 0;/.test(source),
  'mobile staff menu stays anchored to its visible trigger instead of the expanded layout viewport');
ok(/overview\.absences/.test(calendar) && /overview\.holidays/.test(calendar) && /getMonth\(\) - 3/.test(calendar) && /getMonth\(\) \+ 3/.test(calendar), 'calendar consumes server absences/holidays within the API window');

// Kasper approval queue, balance table, and admin maintenance controls.
ok(/\{ key: 'time-off', label: 'Time Off', showCount: true/.test(source) && /_ptoRenderAdmin\(\)/.test(kasperTab), 'Kasper registers and renders the Time Off subtab');
ok(/_syncviewStaffCan\('pto-admin'\)/.test(admin) && /Admin sign-in required/.test(admin), 'Kasper admin data is hidden without an admin identity');
ok(/Pending requests/.test(admin) && /_ptoAdminDecide/.test(admin) && />Approve<\/button>/.test(admin) && />Deny<\/button>/.test(admin), 'Kasper queue exposes approve and deny controls');
ok(/member_inactive/.test(adminDecide) && /approve\.disabled = true/.test(adminDecide)
  && /note\.disabled = false/.test(adminDecide) && /deny\.disabled = false/.test(adminDecide)
  && /Approval is unavailable; deny the request to close it/.test(adminDecide),
  'inactive approval remains visibly blocked while the denial cleanup path stays usable');
ok(/Member balances/.test(admin) && /<th>Granted<\/th>/.test(admin) && /<th>Approved<\/th>/.test(admin)
  && /<th>Adjustments<\/th>/.test(admin) && /pto-negative/.test(admin), 'Kasper balance table separates approved leave, adjustments, availability, and negative styling');
ok(/member\.sick_available\) < 0 \? 'pto-negative'/.test(admin), 'negative sick balances are styled red in Kasper');
ok(/_ptoAdminSetMember/.test(admin) && /_svSelectHtml\('ptoAdminMember'/.test(admin) && /_svDateHtml\('ptoAdminStart'/.test(admin) && /id="ptoAdminEnabled"/.test(admin)
  && /_ptoAdminAdjust/.test(admin) && /_svStepperHtml\('ptoAdjustDelta'/.test(admin) && /id="ptoAdjustReason"/.test(admin), 'Kasper uses branded member setup and signed adjustment controls');
ok(/_svDateHtml\('ptoAdminStart', typed\.ptoAdminStart \|\| '', \{ required: true, today: asOf, max: asOf \}\)/.test(admin),
  'Kasper member setup calendar blocks future dates before the server validates them');
ok(/Choose a team member/.test(adminSetMember) && /Choose a valid PTO start date/.test(adminSetMember)
  && /_ptoShowValidation\('ptoAdminMemberError'/.test(adminSetMember)
  && /Choose a team member/.test(adminAdjust) && /valid effective date/.test(adminAdjust)
  && /_ptoShowValidation\('ptoAdjustError',[\s\S]*'ptoAdjustDelta'/.test(adminAdjust),
  'custom admin controls have described, focusable validation including invalid signed amounts');
ok(/upcoming_approved_requests/.test(source) && /Recent decisions and cancellations/.test(admin) && /Upcoming approved leave/.test(admin) && /_ptoAdminCancel/.test(admin)
  && /_ptoApi\('cancel'/.test(adminCancel), 'Kasper exposes future approved leave, recent history, and the server-backed admin cancellation path');
ok(/const decisionNote = String\(row\.decision_note/.test(admin)
  && /pto-history-note/.test(admin) && /Decision note:/.test(admin),
  'Kasper Recent Decisions visibly preserves the decision note');
ok(/pto-table-scroll-cue/.test(admin) && /Swipe sideways to view all balance columns/.test(admin)
  && /tabindex="0"/.test(admin) && /scroll horizontally to view all columns/.test(admin)
  && /\.pto-table-scroll-cue \{ display: block; \}/.test(source),
  'Kasper mobile balance table exposes a visible and keyboard-accessible horizontal-scroll cue');
ok(/wasCancelled && row\.cancelled_by && row\.decided_by/.test(admin)
  && /Approved by /.test(admin) && /Cancelled by /.test(admin)
  && /Cancellation attribution unavailable/.test(admin), 'pre-migration approved cancellations never misattribute the original approver');
ok(/_kasperSetTabCount\('time-off', pending\.length\)/.test(admin), 'Kasper badge is driven by pending request count');


// Kasper team calendar: a visual read of the same admin overview, no new API.
const adminCalendar = functionSource('_ptoRenderAdminCalendar');
const calEvents = functionSource('_ptoCalEvents');
const calBounds = functionSource('_ptoCalBounds');
const calMonthGrid = functionSource('_ptoCalMonthGridHtml');
const calPeopleGrid = functionSource('_ptoCalPeopleGridHtml');
const calDetail = functionSource('_ptoCalDetailHtml');
const calRepaint = functionSource('_ptoCalRepaint');
const calKeydown = functionSource('_ptoCalGridKeydown');
const calFocusDate = functionSource('_ptoCalFocusDate');
const calReview = functionSource('_ptoCalReviewRequest');
const calPickDay = functionSource('_ptoCalPickDay');
const calShiftMonth = functionSource('_ptoCalShiftMonth');

ok(/id="ptoAdminCalendarCard"[\s\S]{0,80}_ptoRenderAdminCalendar\(overview\)/.test(admin)
  && /pto-cal-admin/.test(admin), 'Kasper renders the team calendar card inside the Time Off admin grid');
ok(adminCalendar.includes('team-calendar') && /_svExplainLabel\('team-calendar'/.test(adminCalendar),
  'the team calendar attaches its plain-English explanation to the visible card label');
ok(/_ptoAdminUpcoming\(overview\)/.test(calEvents) && /_ptoAdminRecent\(overview\)/.test(calEvents)
  && /_ptoAdminPending\(overview\)/.test(calEvents) && /overview\.absences/.test(calEvents),
  'the calendar is built from the admin overview already loaded: pending, upcoming, recent, and absences');
ok(/status === 'approved'/.test(calEvents) && /const covered = new Set/.test(calEvents)
  && /if \(covered\.has\(key\)\) return;/.test(calEvents) && /const seen = new Set/.test(calEvents),
  'typed requests suppress the duplicate untyped absence row, so one leave is never drawn twice');
ok(!/_ptoApi\(/.test(adminCalendar + calEvents + calMonthGrid + calPeopleGrid + calDetail + calRepaint + calShiftMonth),
  'browsing the calendar issues no additional PTO request');
ok(/getMonth\(\) - 3/.test(calBounds) && /getMonth\(\) \+ 3/.test(calBounds) && /if \(month > max\) max\.setTime/.test(calBounds),
  'the calendar stops at the guaranteed three-month history and extends forward to the furthest known leave');
ok(/getElementById\('ptoAdminCalendarCard'\)/.test(calRepaint) && /card\.innerHTML = _ptoRenderAdminCalendar/.test(calRepaint)
  && !/_ptoRenderAdmin\(\);\s*$/m.test(calRepaint.replace(/if \(!card[^\n]*\n/, '')),
  'calendar navigation repaints only its own card, so a half-filled admin form survives');
ok(/tabindex="' \+ \(iso === focusIso \? '0' : '-1'\)/.test(calMonthGrid)
  && /ArrowLeft/.test(calKeydown) && /ArrowRight/.test(calKeydown) && /ArrowUp/.test(calKeydown) && /ArrowDown/.test(calKeydown)
  && /Home/.test(calKeydown) && /End/.test(calKeydown) && /PageUp/.test(calKeydown) && /PageDown/.test(calKeydown)
  && /focus\(\{ preventScroll: true \}\)/.test(calFocusDate),
  'the month grid is one roving tab stop walked by arrow, boundary, and page keys');
ok(/key === 'Escape'/.test(calKeydown) && /_ptoCalClearDay\(here \? here\.getAttribute/.test(calKeydown)
  && /event\.key !== 'Escape'/.test(functionSource('_ptoCalDetailKeydown'))
  && /onkeydown="_ptoCalDetailKeydown\(event\)"/.test(calDetail),
  'Escape closes the selected day from the grid or the panel and leaves focus where it was');
ok(/pto-people-bar/.test(calPeopleGrid) && /<button type="button" class="pto-people-bar/.test(calPeopleGrid)
  && /aria-label="' \+ _ptoAttr\(label\)/.test(calPeopleGrid) && /_ptoCalPickDay\(/.test(calPeopleGrid),
  'every by-person leave is one focusable bar, so its hover tooltip has a keyboard and touch equal');
ok(/aria-current="date"/.test(calMonthGrid) && /aria-hidden="true" data-tip=/.test(calMonthGrid),
  'today is announced as the current date and its chips are not read twice');
ok(/input\[data-pto-decision-note\]'\) \|\| card\.querySelector\('button\.approve/.test(calReview),
  'Review request lands on the decision note, never on the irreversible Approve button');
ok(/@media \(max-width: 600px\)[\s\S]{0,600}\.pto-cal-view, \.pto-cal-today \{ min-height: 44px; \}/.test(source)
  && /\.pto-cal-controls \.pto-calendar-nav button \{ width: 44px; height: 44px; \}/.test(source),
  'calendar controls reach the 44px touch target on the phone breakpoint');
ok(/aria-pressed="' \+ \(iso === selected \? 'true' : 'false'\)/.test(calMonthGrid)
  && /outside[\s\S]{0,200}aria-hidden="true"/.test(calMonthGrid),
  'only in-month days are selectable and spill days stay out of the accessibility tree');
ok(/sr-only/.test(calMonthGrid) && /_ptoCalDaySummary/.test(calMonthGrid)
  && /sr-only/.test(calPeopleGrid) && /no time off in/.test(calPeopleGrid),
  'both calendar views speak each day and each person as text, not colour alone');
ok(/pto-cal-event' \+ \(chip\.tone/.test(calMonthGrid) && /pending/.test(calMonthGrid)
  && /\.pto-cal-admin \.pto-cal-event\.pending \{[^}]*border: 1px dashed currentColor/.test(source),
  'pending leave is marked by shape as well as colour');
ok(/_ptoCalReviewRequest\(/.test(calDetail) && /_ptoAdminCancel\(/.test(calDetail)
  && /event\.status === 'approved' && !!event\.id && event\.start > todayIso/.test(calDetail)
  && /data-pto-request-id="' \+ _ptoAttr\(row\.id\)/.test(admin),
  'the day panel reuses the server-backed review and lifecycle-bounded cancellation paths');
ok(/_ptoShowToast\(/.test(calReview) && /Refresh Time Off to reload it/.test(calReview),
  'a request that left the queue explains itself instead of silently doing nothing');
ok(/prefers-reduced-motion: reduce/.test(calReview) && /behavior: reduce \? 'auto' : 'smooth'/.test(calReview),
  'the jump to a pending request respects reduced-motion preferences');
ok(/pto-calendar-scroll" tabindex="0" aria-label="Scrollable team time off calendar/.test(calMonthGrid)
  && /pto-calendar-scroll" tabindex="0" aria-label="Scrollable by-person time off calendar/.test(calPeopleGrid)
  && /pto-cal-scroll-cue/.test(adminCalendar),
  'both calendar views are keyboard-scrollable and cue the horizontal scroll on mobile');
ok(/calView === 'people'/.test(adminCalendar) && /_ptoCalPeopleGridHtml/.test(adminCalendar)
  && /_ptoCalMonthGridHtml/.test(adminCalendar) && /aria-pressed="' \+ \(view === item\.key/.test(adminCalendar),
  'Kasper can switch between the month grid and the by-person timeline');
ok(/_ptoAdminState\.selectedDay = _ptoAdminState\.selectedDay === value \? '' : value/.test(calPickDay),
  'selecting the same day twice closes its panel');
ok(/_ptoAdminState\.selectedDay = '';/.test(calFocusDate) && /_ptoAdminState\.month = target;/.test(calFocusDate),
  'walking off the visible month by keyboard drops the day panel with it');
ok((calRepaint.match(/getElementById\('ptoAdminCalendarCard'\)/g) || []).length === 2
  && /requestAnimationFrame\(\(\) => \{\s*\/\/[\s\S]{0,260}const live = document\.getElementById\('ptoAdminCalendarCard'\)/.test(calRepaint)
  && /live\.querySelector\(selector\)/.test(calRepaint),
  'focus restore re-reads the mounted card instead of a node a concurrent re-render replaced');
ok(/_ptoCalResetView\(\)/.test(purgeSensitive) && /_ptoAdminState\.monthInitialized = false/.test(functionSource('_ptoCalResetView')),
  'signing out clears the calendar position so a new identity never inherits it');
ok(!/#[0-9a-fA-F]{3,8}\b/.test(adminCalendar + calMonthGrid + calPeopleGrid + calDetail),
  'the calendar renders no hardcoded colour literals');

if (failures) {
  console.error(`\n${failures} PTO UI wiring check(s) failed`);
  process.exit(1);
}
console.log('\nPTO UI wiring checks passed');

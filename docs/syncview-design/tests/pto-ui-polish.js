'use strict';

// Browser contract for the staff Time Off page and Kasper's Time Off subtab.
// Every identity, date, balance, and request below is an obviously synthetic
// TEST fixture. All external requests are intercepted; this suite never reads
// or writes live HR data.
const { chromium } = require('playwright');
const { AxeBuilder } = require('@axe-core/playwright');
const { serveStatic } = require('./prod-test-utils');
const fs = require('node:fs');
const path = require('node:path');

const AS_OF = '2030-04-10';
const ADMIN = Object.freeze({
  id: '00000000-0000-4000-8000-000000000101',
  name: 'TEST Browser Administrator',
  role: 'admin',
  team: 'TEST',
  active: true,
});
const MEMBER = Object.freeze({
  id: '00000000-0000-4000-8000-000000000102',
  name: 'TEST Browser Teammate',
  role: 'creative',
  team: 'TEST',
  active: true,
});
const FUTURE_MEMBER_NAME = 'TEST Future Leave Fixture';
const ADMIN_KEY = 'test-browser-admin-role-key';
const MEMBER_KEY = 'test-browser-creative-role-key';
const STAFF_EXPLAIN_KEYS = Object.freeze([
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
]);
const KASPER_EXPLAIN_KEYS = Object.freeze([
  'pending-requests',
  'member-balances',
  'member-setup',
  'pto-enabled',
  'log-time-off',
  'log-type',
  'add-adjustment',
  'adjustment-days',
  'adjustment-effective-date',
  'team-calendar',
]);

function assert(condition, message) {
  if (!condition) throw new Error(message);
  console.log('PASS ' + message);
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

// Axe reads the colours on screen at that instant. A CSS transition still running (a focused or hovered label's
// background fading after a theme switch, 0.12 s) shows a colour pair that never rests on screen: light text on a
// still-light background failed color-contrast on a busy runner (#2502, d799fb8). Wait for every finite transition
// and animation inside the checked area to finish first (at most 3 s); the rule itself is unchanged.
async function settleTransitions(page, selectors) {
  await page.evaluate(async sels => {
    const inside = el => !!el && el.closest && sels.some(sel => el.closest(sel));
    const running = document.getAnimations().filter(a => {
      const t = a.effect && a.effect.target;
      const timing = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : {};
      return inside(t) && a.playState === 'running' && Number.isFinite(timing.endTime);
    });
    await Promise.race([Promise.all(running.map(a => a.finished.catch(() => null))), new Promise(r => setTimeout(r, 3000))]);
  }, Array.isArray(selectors) ? selectors : [selectors]);
}

async function assertNoSeriousAxe(page, selector, label) {
  await settleTransitions(page, selector);
  let builder = new AxeBuilder({ page });
  for (const include of (Array.isArray(selector) ? selector : [selector])) builder = builder.include(include);
  const result = await builder.analyze();
  const serious = result.violations.filter(violation => ['serious', 'critical'].includes(violation.impact));
  const summary = serious.map(violation => `${violation.id} (${violation.nodes.length}: ${violation.nodes.map(node => node.target.join(' ')).join(' | ')})`).join(', ');
  assert(serious.length === 0, `${label} has no serious or critical Axe violations${summary ? ': ' + summary : ''}`);
}

async function waitForFixture(predicate, label, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (!predicate() && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  if (!predicate()) throw new Error(`Timed out waiting for ${label}`);
}

function initialOverview() {
  return {
    ok: true,
    as_of_date: AS_OF,
    holiday_date_min: '2029-01-01',
    holiday_date_max: '2031-12-31',
    pto_enabled: true,
    balance: {
      pto_enabled: true,
      pto_start_date: '2029-05-01',
      eligibility_date: '2029-06-30',
      eligible: true,
      wellness_granted: 6,
      wellness_approved_used: 1,
      wellness_adjustment: 0.5,
      wellness_available: 5.5,
      sick_approved_used: 1,
      sick_adjustment: 0,
      sick_available: 2,
      floating_holiday_used: false,
      floating_holiday_pending: true,
      floating_holiday_status: 'pending',
      next_accrual_date: '2030-05-01',
      leave_year_start: '2029-05-01',
      leave_year_end: '2030-04-30',
    },
    holidays: [{ observed_date: '2030-04-19', name: 'TEST observed holiday' }],
    members: [
      { name: ADMIN.name, wellness_available: 5.5, on_leave_today: false },
      { name: MEMBER.name, wellness_available: 4, on_leave_today: false },
    ],
    absences: [{
      member_name: FUTURE_MEMBER_NAME,
      start_date: '2030-05-20',
      end_date: '2030-05-21',
    }],
    my_requests: [],
    pending_requests: [{
      id: 'test-existing-pending',
      member_id: MEMBER.id,
      member_name: MEMBER.name,
      type: 'sick',
      start_date: '2030-04-09',
      end_date: '2030-04-09',
      days: 1,
      status: 'pending',
      note: 'TEST fixture request',
      requested_at: '2030-04-09T12:00:00.000Z',
    }],
    upcoming_approved_requests: [{
      id: 'test-future-approved',
      member_id: MEMBER.id,
      member_name: FUTURE_MEMBER_NAME,
      type: 'wellness',
      start_date: '2030-05-20',
      end_date: '2030-05-21',
      days: 2,
      status: 'approved',
      decided_by: ADMIN.name,
      decided_at: '2030-04-08T12:00:00.000Z',
    }],
    recent_requests: [],
    admin_members: [
      {
        member_id: ADMIN.id,
        name: ADMIN.name,
        role: 'admin',
        team: 'video',
        pto_start_date: '2029-01-15',
        pto_enabled: true,
        wellness_granted: 6,
        wellness_approved_used: 1,
        wellness_adjustment: 0.5,
        wellness_available: 5.5,
        sick_available: 2,
      },
      {
        member_id: MEMBER.id,
        name: MEMBER.name,
        role: 'designer',
        team: 'graphics',
        pto_start_date: '2029-02-15',
        pto_enabled: true,
        wellness_granted: 5,
        wellness_approved_used: 1,
        wellness_adjustment: 0,
        wellness_available: 4,
        sick_available: 3,
      },
      {
        member_id: '00000000-0000-4000-8000-000000000103',
        name: ADMIN.name,
        role: 'smm',
        team: 'video',
        pto_start_date: null,
        pto_enabled: false,
        wellness_granted: 0,
        wellness_approved_used: 0,
        wellness_adjustment: 0,
        wellness_available: 0,
        sick_available: 0,
      },
    ],
  };
}

async function installFixture(page, state) {
  await page.addInitScript(({ identity, key }) => {
    localStorage.removeItem('syncview_theme');
    localStorage.setItem('syncview_staff_identity_v1', JSON.stringify({
      key,
      role: identity.role,
      member: identity,
      verified_at: '2030-04-10T12:00:00.000Z',
    }));
    sessionStorage.setItem('syncview_kasper_unlocked', 'ok');
  }, { identity: ADMIN, key: ADMIN_KEY });

  await page.route('**/*', async route => {
    const request = route.request();
    const url = request.url();
    if (/^https?:\/\/127\.0\.0\.1(?::\d+)?\//.test(url)) return route.continue();

    const parsed = new URL(url);
    const headers = request.headers();
    let body = null;
    try { body = request.postDataJSON(); } catch (_) {}

    if (parsed.pathname.endsWith('/rest/v1/syncview_runtime_flags')) {
      state.runtimeFlagReads++;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ value: { mode: 'on' } }]) });
    }
    if (parsed.pathname.endsWith('/rest/v1/team_members')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([ADMIN, MEMBER]) });
    }
    if (parsed.pathname.endsWith('/functions/v1/key-verify')) {
      state.keyVerifyCalls.push({ headers, body });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, mode: 'permissive', role: 'admin', member: ADMIN }),
      });
    }
    if (parsed.pathname.endsWith('/functions/v1/pto')) {
      const action = String(parsed.searchParams.get('action') || (body && body.action) || '');
      state.ptoCalls.push({ action, method: request.method(), headers, body: clone(body || {}) });
      if (action === 'overview') {
        if (state.failNextOverview) {
          state.failNextOverview = false;
          return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'test_overview_unavailable' }) });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(clone(state.overview)) });
      }
      if (action === 'quote') {
        if (body.start_date === '2033-01-03') {
          await new Promise(resolve => setTimeout(resolve, 120));
        }
        if (body.start_date === '2033-01-08') {
          return route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false, error: 'request_range_too_long' }),
          });
        }
        const start = new Date(body.start_date + 'T12:00:00Z');
        const end = new Date(body.end_date + 'T12:00:00Z');
        let fullDays = 0;
        for (const cursor = new Date(start); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
          if (cursor.getUTCDay() !== 0 && cursor.getUTCDay() !== 6) fullDays++;
        }
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, full_days: fullDays, partial_day_count: Math.max(0.5, fullDays - 0.5) }),
        });
      }
      if (action === 'request') {
        const row = {
          id: `test-browser-request-${++state.requestSequence}`,
          member_id: body.member_id,
          member_name: body.member_id === MEMBER.id ? MEMBER.name : ADMIN.name,
          type: body.type,
          start_date: body.start_date,
          end_date: body.end_date,
          days: Number(body.days),
          status: 'pending',
          note: body.note || '',
          requested_at: '2030-04-10T13:00:00.000Z',
        };
        state.overview.my_requests.unshift(row);
        state.overview.pending_requests.push(row);
        if (state.loseNextRequestResponse) {
          state.loseNextRequestResponse = false;
          return route.abort('timedout');
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, request: row }) });
      }
      if (action === 'decide') {
        if (body.request_id === 'test-existing-pending' && body.decision === 'approved') {
          return route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false, error: 'member_inactive' }),
          });
        }
        const index = state.overview.pending_requests.findIndex(row => row.id === body.request_id);
        const row = index >= 0 ? state.overview.pending_requests.splice(index, 1)[0] : null;
        if (row) {
          row.status = body.decision;
          row.decided_by = ADMIN.name;
          row.decided_at = '2030-04-10T14:00:00.000Z';
          row.decision_note = body.decision_note || '';
          const mine = state.overview.my_requests.find(item => item.id === row.id);
          if (mine) Object.assign(mine, row);
          if (body.decision === 'approved') state.overview.upcoming_approved_requests.push(row);
          state.overview.recent_requests.unshift(row);
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, request: row }) });
      }
      if (action === 'cancel') {
        const index = state.overview.upcoming_approved_requests.findIndex(row => row.id === body.request_id);
        const row = index >= 0 ? state.overview.upcoming_approved_requests.splice(index, 1)[0] : null;
        if (row) {
          row.status = 'cancelled';
          row.cancelled_by = ADMIN.name;
          row.cancelled_at = '2030-04-10T15:00:00.000Z';
          state.overview.recent_requests.unshift(row);
          state.overview.absences = state.overview.absences.filter(item => !(
            item.member_name === row.member_name && item.start_date === row.start_date && item.end_date === row.end_date
          ));
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, request: row }) });
      }
      if (action === 'adjust' || action === 'set_start_date') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
      }
      return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'unexpected_test_action' }) });
    }

    // The single-file app primes other read-only surfaces during boot. Keep the
    // test hermetic with inert responses; any unrelated external write is a bug.
    // analytics-read is a read sent as a POST: the page's client list.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method()) && parsed.pathname !== '/functions/v1/analytics-read') {
      state.unexpectedWrites.push({ url, method: request.method() });
    }
    if (parsed.pathname.includes('/rest/v1/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    }
    if (parsed.hostname.includes('docs.google.com') || parsed.hostname.includes('script.google.com')) {
      return route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
    }
    if (request.resourceType() === 'font' || request.resourceType() === 'stylesheet' || request.resourceType() === 'script' || request.resourceType() === 'image') {
      return route.abort();
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
}

async function openStaffTimeOff(page, port) {
  await page.goto(`http://127.0.0.1:${port}/#time-off`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.navTo === 'function' && typeof window._ptoSetFlagValue === 'function');
  await page.evaluate(identity => {
    _syncviewStaffIdentityVerified = true;
    _syncviewStaffIdentitySave({ key: 'test-browser-admin-role-key', role: 'admin', member: identity, verified_at: '2030-04-10T12:00:00.000Z' });
    _ptoSetFlagValue({ mode: 'on' });
    navTo('time-off', false);
  }, ADMIN);
  await page.waitForFunction(() => typeof _ptoState !== 'undefined'
    && !!_ptoState.overview && !_ptoState.loading && !!document.getElementById('ptoRequestTypeBtn'), null, { timeout: 15000 });
  // Direct #time-off restoration and the explicit test mount can overlap by
  // one paint while boot verification settles. Two frames make subsequent
  // focus assertions target the final DOM node, not a soon-to-be-replaced one.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

// While Time Off loads it shows its own cards in grey: no waiting words, and every card on the first screen where the
// loaded one lands (Sidney: skeletons that match the real layout). `state` and `paint` name the page's own store and
// painter; the overview is put back afterwards.
async function assertLoadingShape(page, stateName, paintName, rootSelector, label) {
  const shape = () => page.locator(rootSelector).evaluate(root => ({
    text: root.innerText.trim(),
    status: root.querySelector('[role="status"][aria-label^="Loading Time Off"]') !== null,
    grey: root.querySelectorAll('.sv-skeleton').length,
    wide: document.documentElement.scrollWidth > innerWidth,
    cards: [...root.querySelectorAll('.pto-card, .pto-admin-card')].map(card => {
      const rect = card.getBoundingClientRect();
      return { left: Math.round(rect.left), top: Math.round(rect.top + scrollY), width: Math.round(rect.width), height: Math.round(rect.height) };
    }),
  }));
  const loaded = await shape();
  await page.evaluate(([stateName, paintName]) => {
    const store = (0, eval)(stateName);
    window.__ptoHeld = store.overview; store.overview = null; store.loading = true; store.error = ''; (0, eval)(paintName)();
  }, [stateName, paintName]);
  const loading = await shape();
  if (process.env.PTO_SHAPE_SHOTS) await page.screenshot({ path: path.join(process.env.PTO_SHAPE_SHOTS, label.replace(/\W+/g, '-') + '-loading.png'), fullPage: true });
  await page.evaluate(([stateName, paintName]) => {
    const store = (0, eval)(stateName);
    store.overview = window.__ptoHeld; store.loading = false; delete window.__ptoHeld; (0, eval)(paintName)();
  }, [stateName, paintName]);
  if (process.env.PTO_SHAPE_SHOTS) await page.screenshot({ path: path.join(process.env.PTO_SHAPE_SHOTS, label.replace(/\W+/g, '-') + '-loaded.png'), fullPage: true });
  assert(!/loading|preparing/i.test(loading.text) && loading.status && loading.grey > 60 && !loading.wide, `${label} loads as grey shapes without a word on screen (${loading.text.slice(0, 60)})`);
  if (process.env.PTO_SHAPE_SHOTS) console.log(label, JSON.stringify(loading.cards), JSON.stringify(loaded.cards));
  assert(loading.cards.length === loaded.cards.length && loading.cards.every((card, i) => Math.abs(card.left - loaded.cards[i].left) <= 1 && Math.abs(card.width - loaded.cards[i].width) <= 1),
    `${label} loads with the same cards in the same columns`);
  if (rootSelector === '#ptoRoot') assert(Math.abs(loading.cards[0].top - loaded.cards[0].top) <= 1 && Math.abs(loading.cards[0].height - loaded.cards[0].height) <= 45,
    `${label}: the balance card keeps its place and size (${loading.cards[0].height} and ${loaded.cards[0].height}px)`);
}

async function nativeControlAudit(page, rootSelector) {
  return page.locator(rootSelector).evaluate(root => {
    const visible = element => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden'
        && Number(style.opacity || 1) > 0.01 && style.pointerEvents !== 'none';
    };
    const dates = [...root.querySelectorAll('input[type="date"]')];
    const numbers = [...root.querySelectorAll('input[type="number"]')];
    const spinnerRule = [...document.styleSheets].some(sheet => {
      let rules = [];
      try { rules = [...(sheet.cssRules || [])]; } catch (_) { return false; }
      return rules.some(rule => String(rule.selectorText || '').includes('.sv-stepper-input::-webkit-inner-spin-button')
        && String(rule.style && (rule.style.webkitAppearance || rule.style.getPropertyValue('-webkit-appearance')) || '') === 'none');
    });
    return {
      selects: root.querySelectorAll('select').length,
      visibleDates: dates.filter(visible).length,
      badDateContract: dates.filter(input => input.getAttribute('aria-hidden') !== 'true'
        || input.tabIndex !== -1 || !input.closest('[data-sv-date-picker]')).length,
      rogueNumbers: numbers.filter(input => !input.classList.contains('sv-stepper-input') || !input.closest('.sv-stepper')).length,
      badSteppers: numbers.filter(input => {
        const wrap = input.closest('.sv-stepper');
        return !wrap || !wrap.querySelector('.sv-stepper-btn[id$="Down"]') || !wrap.querySelector('.sv-stepper-btn[id$="Up"]');
      }).length,
      spinnerRule,
    };
  });
}

async function assertNoGlobalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    viewport: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
    contentRight: document.getElementById('content')?.getBoundingClientRect().right || 0,
    offenders: [...document.querySelectorAll('body *')].filter(element => !element.closest('#headerNav, .pto-table-scroll, .pto-calendar-scroll, .kasper-subtabs')).map(element => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return { tag: element.tagName, id: element.id, cls: String(element.className || '').slice(0, 90), left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width), overflowX: style.overflowX };
    }).filter(item => item.right > window.innerWidth + 2 && item.width > 0).sort((a, b) => b.right - a.right).slice(0, 10),
  }));
  // The existing header is intentionally a horizontally scrollable nav rail,
  // and PTO tables have their own scroll containers. Check the new page and
  // controls rather than treating those contained rails as body overflow.
  const contained = metrics.contentRight <= metrics.viewport + 1 && metrics.offenders.length === 0;
  assert(contained, contained
    ? `${label} stays inside the mobile viewport`
    : `${label} stays inside the mobile viewport (${JSON.stringify(metrics)})`);
}

async function assertExplainerContract(page, rootSelector, expectedKeys, label) {
  const audit = await page.locator(rootSelector).evaluate((root, expected) => {
    const triggers = [...root.querySelectorAll('.sv-explain-label[data-sv-explain][data-pto-explain]')];
    const keys = triggers.map(trigger => trigger.getAttribute('data-pto-explain')).sort();
    const badContracts = triggers.map(trigger => {
      const explanation = String(trigger.getAttribute('data-tip') || trigger.getAttribute('data-sv-explain') || '').trim();
      const text = String(trigger.textContent || '').replace(/\s+/g, ' ').trim();
      return {
        key: trigger.getAttribute('data-pto-explain') || '',
        focusable: trigger.tabIndex >= 0,
        explanation,
        text,
      };
    }).filter(item => !item.key || !item.focusable || item.explanation.length < 20
      || /undefined|null/i.test(item.explanation) || !item.text || /^[iⓘℹ]$/i.test(item.text));
    const iconSelectors = [
      '.sv-info',
      'button[aria-label^="About "]',
      '.sv-label-row > button[data-tip]',
      '.pto-card-title-row > button[data-tip]',
      '.pto-admin-title-row > button[data-tip]',
    ].join(',');
    const iconBadges = [...root.querySelectorAll(iconSelectors)].map(element => ({
      tag: element.tagName,
      cls: String(element.className || ''),
      text: String(element.textContent || '').trim(),
    }));
    const glyphBadges = [...root.querySelectorAll('button,[role="button"]')]
      .filter(element => /^[iⓘℹ]$/i.test(String(element.textContent || '').trim()))
      .map(element => String(element.className || element.getAttribute('aria-label') || element.tagName));
    return {
      keys,
      expected: [...expected].sort(),
      badContracts,
      iconBadges,
      glyphBadges,
      duplicateKeys: keys.filter((key, index) => keys.indexOf(key) !== index),
    };
  }, expectedKeys);
  assert(JSON.stringify(audit.keys) === JSON.stringify(audit.expected)
    && audit.badContracts.length === 0 && audit.iconBadges.length === 0
    && audit.glyphBadges.length === 0 && audit.duplicateKeys.length === 0,
  `${label} attaches every explanation to a focusable plain-English label and exposes no info-icon badges`
    + (JSON.stringify(audit.keys) === JSON.stringify(audit.expected)
      && audit.badContracts.length === 0 && audit.iconBadges.length === 0
      && audit.glyphBadges.length === 0 && audit.duplicateKeys.length === 0
      ? '' : ` (${JSON.stringify(audit)})`));
}

async function assertDesktopExplainer(page, selector, outsideSelector, label) {
  const trigger = page.locator(selector);
  const expected = await trigger.evaluate(element => String(
    element.getAttribute('data-tip') || element.getAttribute('data-sv-explain') || ''
  ).trim());
  await trigger.hover();
  // The app's tooltip listener is delegated on document. Explicitly dispatch
  // the same bubbling event after Playwright positions the real pointer so the
  // contract remains deterministic after prior portaled controls are removed.
  await trigger.dispatchEvent('mouseover');
  await page.waitForFunction(text => document.querySelector('.global-tip')?.textContent.trim() === text, expected);
  const hoverState = await trigger.evaluate(element => {
    const style = getComputedStyle(element);
    return {
      cursor: style.cursor,
      decorated: String(style.textDecorationLine || '').includes('underline')
        || !['', 'none', '0px'].includes(String(style.borderBottomStyle || '')),
    };
  });
  await page.waitForTimeout(150);
  assert((await page.locator('.global-tip').textContent()).trim() === expected
    && hoverState.cursor === 'help' && hoverState.decorated,
  `${label} hover keeps the matching explanation visible with a subtle label affordance`);
  await page.locator(outsideSelector).hover();
  await page.waitForFunction(() => !document.querySelector('.global-tip'));
  assert(await page.locator('.global-tip').count() === 0, `${label} tooltip closes when pointer hover leaves its label`);

  const focusState = await trigger.evaluate(element => {
    element.focus();
    const tip = document.querySelector('.global-tip');
    return {
      active: document.activeElement === element,
      expected: String(element.getAttribute('data-tip') || element.getAttribute('data-sv-explain') || '').trim(),
      actual: String(tip && tip.textContent || '').trim(),
      visible: !!(tip && tip.getClientRects().length),
    };
  });
  assert(focusState.active && focusState.visible && focusState.actual === focusState.expected,
    `${label} keyboard focus shows the same plain-English explanation`);
  await page.keyboard.press('Escape');
  assert(await page.locator('.global-tip').count() === 0
    && await trigger.evaluate(element => document.activeElement === element),
  `${label} Escape dismisses the explanation without moving focus`);
}

async function phoneExpandedChecks(browser, port) {
  let renders = 0;
  const out = process.env.POCKET_PHONE_SHOTS;
  if (out) fs.mkdirSync(out, { recursive: true });
  for (const width of [360, 390, 430]) for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const state = { overview: initialOverview(), runtimeFlagReads: 0, keyVerifyCalls: [], ptoCalls: [], unexpectedWrites: [], requestSequence: 0, failNextOverview: false, loseNextRequestResponse: false };
    state.overview.absences.push(...[1, 2, 3, 4, 5].map(index => ({ member_name: 'TEST calendar person ' + index, start_date: '2030-04-18', end_date: '2030-04-18' })));
    try {
      await installFixture(page, state);
      await page.route('**/rest/v1/team_members?*', route => route.fulfill({ contentType: 'application/json', body: JSON.stringify([ADMIN, MEMBER]) }));
      // Optional offline copies of the production fonts for review artifacts.
      // No remote font, image, roster or credential reaches this fixture.
      const fonts = process.env.POCKET_FONT_DIR;
      if (fonts) {
        await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: [400, 500, 600, 700, 800].map(weight => '@font-face{font-family:"Plus Jakarta Sans";font-style:normal;font-weight:' + weight + ';src:url(https://fonts.gstatic.com/pocket-' + weight + '.ttf)}').join('\n') }));
        await page.route('https://fonts.gstatic.com/pocket-*.ttf', route => route.fulfill({ contentType: 'font/ttf', body: fs.readFileSync(path.join(fonts, 'plus-jakarta-' + /pocket-(\d+)\.ttf/.exec(route.request().url())[1] + '.ttf')) }));
      }
      await openStaffTimeOff(page, port);
      await page.evaluate(theme => _syncviewApplyTheme(theme, false), theme);
      async function check(label) {
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => Promise.all([...document.querySelectorAll('.cc-select.open .cc-select-menu')].flatMap(element => element.getAnimations()).map(animation => animation.finished.catch(() => {}))));
        const metrics = await page.evaluate(() => {
          const visible = element => { const style = getComputedStyle(element); return element.checkVisibility({ checkVisibilityCSS: true }) && Number(style.opacity) > 0 && !element.closest('[hidden],[aria-hidden="true"]'); };
          const roots = [document.querySelector('.pto-wrap'), document.querySelector('.pocket-staff-bar'), document.querySelector('#svDatePickerPopup'), document.querySelector('#confirmOverlay.active'), document.querySelector('#staffIdentityOverlay')].filter(Boolean);
          const targets = roots.flatMap(root => [...root.querySelectorAll('button,[role="button"],[role="option"],.sv-explain-label')]).filter(visible);
          return { viewport: innerWidth, page: document.documentElement.scrollWidth, theme: document.documentElement.dataset.theme || 'light',
            small: targets.filter(element => { const rect = element.getBoundingClientRect(); return rect.width < 43.5 || rect.height < 43.5; }).map(element => element.id || element.className),
            text: [...document.querySelectorAll('.pto-wrap input:not([type=hidden]):not([type=date]),.pto-wrap textarea,#staffIdentityKey')].filter(visible).filter(element => !element.readOnly).every(element => parseFloat(getComputedStyle(element).fontSize) >= 16) };
        });
        assert(metrics.viewport === width && metrics.page <= width && metrics.theme === theme && !metrics.small.length && metrics.text,
          `Time Off ${label}, ${theme}, ${width}: requested viewport fits, 44px targets, 16px fields (${JSON.stringify(metrics)})`);
        if (out) {
          // Public review images use synthetic people and generic product labels.
          await page.evaluate(() => {
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            while (walker.nextNode()) if (!walker.currentNode.parentElement.closest('script,style')) walker.currentNode.textContent = walker.currentNode.textContent.replace(/\bKasper\b/g, 'Reviewer');
            document.querySelectorAll('[placeholder]').forEach(element => element.placeholder = element.placeholder.replace(/\bKasper\b/g, 'Reviewer'));
          });
          // Visible Chrome briefly paints native touch feedback after a tap.
          // Capture the settled screen, preserving the app's own feedback.
          await page.waitForTimeout(800);
          await page.screenshot({ path: path.join(out, label + '-' + theme + '-' + width + '.png'), fullPage: !/picker|tabs|more|explanation|dialog/.test(label), animations: 'disabled' });
        }
        renders++;
      }
      await assertLoadingShape(page, '_ptoState', '_ptoPaint', '#ptoRoot', 'phone Time Off ' + width + ' ' + theme);
      await check('overview');
      assert(await page.locator('.pto-phone-agenda-day .pto-cal-event').count() >= 5
        && [1, 2, 3, 4, 5].every(index => state.overview.absences.some(row => row.member_name === 'TEST calendar person ' + index)), 'Phone calendar fixture contains a crowded day');
      const agendaText = await page.locator('.pto-phone-agenda').textContent();
      assert([1, 2, 3, 4, 5].every(index => agendaText.includes('TEST calendar person ' + index)), 'Phone agenda retains every event, including entries beyond the desktop three-event preview');
      assert(await page.locator('.pocket-staff-title').textContent() === 'Time Off' && !await page.locator('.header').isVisible(), 'Time Off uses the shared phone header');
      await page.locator('.pocket-staff-tabs-btn').tap(); await check('tabs'); await page.keyboard.press('Escape');
      await page.locator('.pocket-staff-more-btn').tap(); await check('more');
      await page.locator('.pocket-staff-sheet[open] [data-proxy="themeToggle"]').tap();
      await page.waitForFunction(theme => (document.documentElement.dataset.theme || 'light') !== theme, theme);
      await page.evaluate(theme => { localStorage.setItem('syncview_theme', theme); _syncviewApplyTheme(theme, false); }, theme);
      await page.locator('#ptoRequestTypeBtn').tap(); await check('type-picker'); await page.keyboard.press('Escape');
      assert(await page.evaluate(() => document.activeElement.id) === 'ptoRequestTypeBtn', 'Type picker Escape restores focus');
      await page.locator('#ptoStartDateBtn').tap(); await check('date-picker'); await page.keyboard.press('Escape');
      await page.locator('.pto-balance-label .sv-explain-label').tap();
      assert(await page.locator('.global-tip[data-label-explainer="true"]').isVisible(), 'Phone balance explanation remains reachable');
      await check('explanation'); await page.keyboard.press('Escape');
      await page.evaluate(() => _ptoState.overview.my_requests.push({ id: 'test-phone-pending', type: 'wellness', status: 'pending', days: 1, start_date: '2030-04-20', end_date: '2030-04-20', requested_at: '2030-04-10' }));
      await page.evaluate(() => _ptoPaint()); await check('pending-request');
      assert(await page.locator('.pto-request-history-card .pto-status').textContent() === 'pending' && await page.locator('.pto-request-history-card .pto-row-btn').isVisible(), 'Pending stays pending with its existing cancel action');
      await page.locator('.pto-request-history-card .pto-row-btn').tap(); await check('cancel-dialog');
      await page.locator('#confirmOverlay .brief-action-btn:not(.primary)').tap();
      assert(await page.locator('.pto-request-history-card .pto-status').textContent() === 'pending', 'Dismissing cancellation makes no decision or request change');
      await page.locator('#ptoRequestForm').evaluate(form => form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true })));
      await check('validation');
      await page.locator('#ptoNote').fill('TEST unsent phone note');
      await page.setViewportSize({ width: 1024, height: 900 });
      await page.waitForFunction(() => !document.querySelector('.pocket-staff-bar') && !document.querySelector('.pto-phone-agenda'));
      assert(await page.locator('#ptoNote').inputValue() === 'TEST unsent phone note', 'Desktop boundary restores the original calendar without losing the request draft');
      await page.setViewportSize({ width, height: 844 });
      await page.waitForFunction(() => !!document.querySelector('.pto-phone-agenda'));
      await page.evaluate(() => { _ptoState.error = 'TEST refresh unavailable; saved data retained.'; _ptoPaint(); }); await check('saved-copy-error');
      await page.evaluate(() => { _ptoState.error = ''; _ptoState.writeOutcomeUnknown = true; _ptoPaint(); }); await check('write-unknown');
      assert(await page.locator('.pto-request-history-card .pto-row-btn').isDisabled(), 'Unconfirmed save keeps the native request write lock');
      await page.evaluate(() => { _ptoState.writeOutcomeUnknown = false; _ptoState.overview.balance.pto_enabled = false; _ptoPaint(); }); await check('disabled-profile');
      await page.evaluate(() => { _ptoState.overview = null; _ptoState.loading = true; _ptoState.error = ''; _ptoPaint(); }); await check('loading');
      await page.evaluate(() => { _ptoState.loading = false; _ptoState.error = 'TEST connection interrupted. Try again.'; _ptoPaint(); }); await check('error');
      await page.evaluate(() => { _syncviewStaffIdentityClear(); _ptoPaint(); }); await check('sign-in');
      // Sign-out can immediately open the existing entry gate. Otherwise use
      // the Time Off sign-in action; neither path enters a key or signs in.
      // The gate can open a moment after sign-out, so give it time before
      // falling back to the button it would otherwise cover.
      const gateOpened = await page.locator('#staffIdentityForm').waitFor({ state: 'visible', timeout: 2000 }).then(() => true, () => false);
      if (!gateOpened) await page.locator('.pto-signin button').tap();
      await page.locator('#staffIdentityForm').waitFor({ state: 'visible' }); await check('sign-in-dialog');
      await page.locator('#staffIdentityMemberBtn').tap(); await check('sign-in-name-picker'); await page.keyboard.press('Escape');
      if (await page.locator('#staffIdentityCancel').isVisible()) await page.locator('#staffIdentityCancel').tap();
      assert(state.unexpectedWrites.length === 0 && errors.length === 0, 'Phone fixtures have no unexpected writes or page errors');
    } finally { await context.close(); }
  }
  console.log(`PTO_EXPANDED_PHONE: ${renders} states passed at 360/390/430, light and dark; no live writes.`);
}

async function runMain() {
  const state = {
    overview: initialOverview(),
    runtimeFlagReads: 0,
    keyVerifyCalls: [],
    ptoCalls: [],
    unexpectedWrites: [],
    requestSequence: 0,
    failNextOverview: false,
    loseNextRequestResponse: false,
  };
  const server = await serveStatic();
  const port = server.address().port;
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1360, height: 980 }, colorScheme: 'light' });
  let touchContext = null;
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await installFixture(page, state);

  try {
    await openStaffTimeOff(page, port);
    await waitForFixture(() => state.runtimeFlagReads > 0, 'mocked pto_v1 read');
    await waitForFixture(() => state.keyVerifyCalls.length > 0, 'mocked key verification');
    assert(state.runtimeFlagReads > 0, 'staff surface reads the mocked pto_v1 runtime flag');
    // The head's early check sends the key in the body, the page's own in a header; the function takes either.
    const firstCheck = state.keyVerifyCalls[0];
    assert(!!firstCheck && (firstCheck.headers['x-syncview-key'] || (firstCheck.body && firstCheck.body.key)) === ADMIN_KEY,
      'saved synthetic staff identity is verified through the mocked key verifier');

    await assertLoadingShape(page, '_ptoState', '_ptoPaint', '#ptoRoot', 'staff Time Off');
    const staffNative = await nativeControlAudit(page, '.pto-wrap');
    assert(staffNative.selects === 0 && staffNative.visibleDates === 0 && staffNative.badDateContract === 0
      && staffNative.rogueNumbers === 0 && staffNative.badSteppers === 0 && staffNative.spinnerRule,
    'staff form exposes no browser-native select, calendar, or spinner chrome');
    await assertExplainerContract(page, '.pto-wrap', STAFF_EXPLAIN_KEYS, 'staff Time Off');
    await assertNoSeriousAxe(page, '.pto-wrap', 'staff Time Off');
    assert((await page.locator('.pto-empty', { hasText: 'No requests yet' }).count()) === 1,
      'staff request history has a clear empty state');
    await page.locator('#ptoRequestForm').evaluate(form => form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true })));
    assert((await page.locator('#ptoFormError').textContent()).includes('valid start and end date')
      && await page.locator('#ptoStartDateBtn').getAttribute('aria-invalid') === 'true'
      && (await page.locator('#ptoStartDateBtn').getAttribute('aria-describedby') || '').includes('ptoFormError')
      && await page.evaluate(() => document.activeElement?.id) === 'ptoStartDateBtn',
    'staff validation describes, marks, and focuses the first invalid branded control');

    // The date picker is shared with the editable Content Calendar. Exercise
    // that original markup contract without loading or mutating Calendar data.
    await page.evaluate(() => {
      const fixture = document.createElement('div');
      fixture.id = 'testSharedCalendarDate';
      fixture.className = 'cal-fld-date-wrap';
      fixture.style.cssText = 'position:fixed;top:80px;left:20px;width:220px;z-index:2000';
      fixture.innerHTML = '<div class="cal-date-chip">TEST calendar date</div><input type="date" value="2030-04-10">';
      fixture.querySelector('input').addEventListener('change', () => { fixture.dataset.changes = String(Number(fixture.dataset.changes || 0) + 1); });
      document.body.appendChild(fixture);
    });
    await page.locator('#testSharedCalendarDate .cal-date-chip').click();
    await assertNoSeriousAxe(page, ['#testSharedCalendarDate .cal-date-chip', '#svDatePickerPopup'], 'shared Calendar date trigger and popup');
    await page.locator('[data-dp-day="2030-04-12"]').click();
    assert(await page.locator('#testSharedCalendarDate input').inputValue() === '2030-04-12'
      && await page.locator('#testSharedCalendarDate').getAttribute('data-changes') === '1',
    'shared picker updates an editable Calendar date and dispatches one change');
    await page.locator('#testSharedCalendarDate .cal-date-chip').click();
    await page.locator('[data-dp-act="clear"]').click();
    assert(await page.locator('#testSharedCalendarDate input').inputValue() === ''
      && await page.locator('#testSharedCalendarDate').getAttribute('data-changes') === '2',
    'shared Calendar date Clear uses the same change plumbing');
    await page.locator('#testSharedCalendarDate').evaluate(fixture => fixture.classList.add('is-readonly'));
    await page.locator('#testSharedCalendarDate .cal-date-chip').click();
    assert(await page.locator('#svDatePickerPopup').count() === 0, 'readonly Calendar date cannot open the shared picker');
    await page.locator('#testSharedCalendarDate').evaluate(fixture => fixture.remove());

    // Custom select: disabled option, full keyboard path, and Escape focus return.
    await page.locator('#ptoRequestTypeBtn').click();
    assert(await page.locator('#ptoRequestTypeBtn').getAttribute('aria-expanded') === 'true', 'staff request type opens as a branded listbox');
    const disabledFloating = page.locator('#ptoRequestTypeMenu [data-value="floating_holiday"]');
    assert(await disabledFloating.getAttribute('aria-disabled') === 'true', 'unavailable floating holiday is exposed as a disabled custom option');
    await disabledFloating.dispatchEvent('click');
    assert(await page.locator('#ptoRequestType').inputValue() === 'wellness'
      && await page.locator('#ptoRequestTypeBtn').getAttribute('aria-expanded') === 'true',
    'clicking a disabled custom option cannot change or close the staff control');
    await page.keyboard.press('Escape');
    assert(await page.locator('#ptoRequestTypeBtn').getAttribute('aria-expanded') === 'false'
      && await page.evaluate(() => document.activeElement?.id) === 'ptoRequestTypeBtn',
    'Escape closes the staff dropdown and restores trigger focus');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert(await page.locator('#ptoRequestType').inputValue() === 'sick', 'arrow keys and Enter select a staff request type');
    await page.locator('#ptoRequestTypeBtn').click();
    await page.locator('#ptoRequestTypeMenu [data-value="wellness"]').click();

    // The visible label is the explainer: no adjacent icon badge. Exercise a
    // stat and a form field so both label shapes keep the same pointer and
    // keyboard contract.
    await assertDesktopExplainer(page, '[data-pto-explain="wellness-available"]', '.pto-title',
      'staff balance label');
    await assertDesktopExplainer(page, '[data-pto-explain="request-type"]', '.pto-title',
      'staff request field label');

    // Styled date picker derives today/min/max from the server-provided as-of date.
    assert(await page.locator('#ptoStartDate').getAttribute('min') === '2030-04-11'
      && await page.locator('#ptoStartDate').getAttribute('max') === '',
    'staff start bound follows the server date without blocking a later leave year');
    await page.locator('#ptoStartDateBtn').click();
    await page.waitForSelector('#svDatePickerPopup');
    await assertNoSeriousAxe(page, '#svDatePickerPopup', 'custom date picker');
    assert(await page.locator('[data-dp-day="2030-04-10"]').isDisabled()
      && !(await page.locator('[data-dp-day="2030-04-11"]').isDisabled())
      && !(await page.locator('[data-dp-day="2030-05-01"]').isDisabled()),
    'custom start calendar blocks past dates while allowing the next leave year');
    assert(await page.locator('[data-dp-act="today"]').isDisabled(), 'custom calendar Today action respects the server-derived minimum');
    const clearDate = page.locator('[data-dp-act="clear"]');
    await clearDate.focus();
    await page.keyboard.press('ArrowRight');
    assert(await page.evaluate(() => document.activeElement?.getAttribute('data-dp-act')) === 'clear',
      'calendar day keys do not steal focus from its footer controls');
    await page.keyboard.press('Tab');
    assert(await page.evaluate(() => document.querySelector('#svDatePickerPopup')?.contains(document.activeElement))
      && await page.evaluate(() => document.activeElement?.getAttribute('data-dp-nav')) === '-1',
    'calendar Tab wraps inside the open dialog instead of escaping to the page');
    await page.keyboard.press('Shift+Tab');
    assert(await page.evaluate(() => document.activeElement?.getAttribute('data-dp-act')) === 'clear',
      'calendar reverse Tab wraps to the last enabled control');
    await page.keyboard.press('Escape');
    assert(await page.locator('#svDatePickerPopup').count() === 0
      && await page.evaluate(() => document.activeElement?.id) === 'ptoStartDateBtn',
    'Escape closes the custom calendar and restores date-trigger focus');

    await page.locator('#ptoRequestTypeBtn').click();
    await page.locator('#ptoRequestTypeMenu [data-value="unpaid"]').click();
    await page.evaluate(() => {
      const start = document.getElementById('ptoStartDate');
      const end = document.getElementById('ptoEndDate');
      start.value = '2030-04-29';
      start.dispatchEvent(new Event('change', { bubbles: true }));
      end.value = '2031-01-03';
      end.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.locator('#ptoRequestTypeBtn').click();
    await page.locator('#ptoRequestTypeMenu [data-value="wellness"]').click();
    assert(await page.locator('#ptoStartDate').inputValue() === '2030-04-29'
      && await page.locator('#ptoEndDate').inputValue() === '',
    'switching from unpaid to paid clears an end date outside the paid leave year');
    await page.evaluate(() => {
      const start = document.getElementById('ptoStartDate');
      start.value = '2030-05-01';
      start.dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert(await page.locator('#ptoStartDate').inputValue() === '2030-05-01'
      && await page.locator('#ptoStartDate').getAttribute('max') === ''
      && await page.locator('#ptoEndDate').getAttribute('max') === '2030-12-31',
    'paid requests can start later in the same calendar leave year and stop at the Dec 31 boundary');
    await page.locator('#ptoRequestTypeBtn').click();
    await page.locator('#ptoRequestTypeMenu [data-value="unpaid"]').click();
    await page.evaluate(() => {
      const start = document.getElementById('ptoStartDate');
      const end = document.getElementById('ptoEndDate');
      start.value = '2033-01-03';
      start.dispatchEvent(new Event('change', { bubbles: true }));
      end.value = '2033-01-03';
      end.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const requestCountBeforePendingQuote = state.ptoCalls.filter(call => call.action === 'request').length;
    const pendingQuoteGuard = await page.evaluate(() => {
      const form = document.getElementById('ptoRequestForm');
      form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
      return {
        submitDisabled: document.getElementById('ptoSubmit').disabled,
        error: document.getElementById('ptoFormError').textContent,
      };
    });
    assert(pendingQuoteGuard.submitDisabled && pendingQuoteGuard.error.includes('count at least one business day')
      && state.ptoCalls.filter(call => call.action === 'request').length === requestCountBeforePendingQuote,
    'a pending server quote disables submission and a programmatic submit cannot send a zero-day request');
    await page.waitForFunction(() => document.getElementById('ptoDays')?.value === '1');
    assert(state.ptoCalls.some(call => call.action === 'quote' && call.body.start_date === '2033-01-03')
      && await page.locator('#ptoStartDate').getAttribute('max') === ''
      && !(await page.locator('#ptoSubmit').isDisabled()),
    'an out-of-window unpaid date uses the server quote without inventing a policy horizon');
    await page.evaluate(() => {
      const start = document.getElementById('ptoStartDate');
      const end = document.getElementById('ptoEndDate');
      start.value = '2033-01-08';
      start.dispatchEvent(new Event('change', { bubbles: true }));
      end.value = '2033-01-08';
      end.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.waitForFunction(() => document.getElementById('ptoDaysHelp')?.textContent.includes('shorter date ranges'));
    assert(await page.locator('#ptoDays').isDisabled() && await page.locator('#ptoSubmit').isDisabled()
      && state.ptoCalls.filter(call => call.action === 'request').length === requestCountBeforePendingQuote,
    'a failed server quote stays visibly blocked and cannot leak a request');
    await page.evaluate(() => {
      const start = document.getElementById('ptoStartDate');
      const end = document.getElementById('ptoEndDate');
      start.value = '2033-01-09';
      start.dispatchEvent(new Event('change', { bubbles: true }));
      end.value = '2033-01-09';
      end.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.waitForFunction(() => document.getElementById('ptoDaysHelp')?.textContent.includes('at least one business day'));
    assert(await page.locator('#ptoDays').inputValue() === '' && await page.locator('#ptoDays').isDisabled()
      && await page.locator('#ptoSubmit').isDisabled(),
    'a quoted weekend-only range remains a disabled zero-business-day request');
    await page.locator('#ptoRequestTypeBtn').click();
    await page.locator('#ptoRequestTypeMenu [data-value="wellness"]').click();
    await page.evaluate(() => {
      const start = document.getElementById('ptoStartDate');
      const end = document.getElementById('ptoEndDate');
      start.value = '2030-04-15';
      start.dispatchEvent(new Event('change', { bubbles: true }));
      end.value = '2030-04-20';
      end.dispatchEvent(new Event('change', { bubbles: true }));
      start.value = '2030-04-21';
      start.dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert(await page.locator('#ptoEndDate').inputValue() === '',
      'moving the start after the end clears the now-invalid end date');

    await page.locator('#ptoStartDateBtn').click();
    await page.locator('[data-dp-day="2030-04-15"]').click();
    assert(await page.locator('#ptoStartDate').inputValue() === '2030-04-15'
      && await page.locator('#ptoEndDate').getAttribute('min') === '2030-04-15',
    'choosing a custom start date updates its hidden value and the end-date minimum');
    assert((await page.locator('#ptoFormError').textContent()).trim() === ''
      && await page.locator('#ptoStartDateBtn').getAttribute('aria-invalid') === null,
    'correcting the request clears stale validation text and invalid state');
    await page.locator('#ptoEndDateBtn').click();
    assert(await page.locator('[data-dp-day="2030-04-14"]').isDisabled()
      && !(await page.locator('[data-dp-day="2030-04-15"]').isDisabled()),
    'end-date calendar disables dates before the selected start');
    for (let month = 0; month < 8; month += 1) await page.locator('[data-dp-nav="1"]').click();
    assert(!(await page.locator('[data-dp-day="2030-12-31"]').isDisabled())
      && await page.locator('[data-dp-day="2031-01-01"]').isDisabled(),
    'end-date calendar enforces the Dec 31 calendar leave-year boundary');
    for (let month = 0; month < 8; month += 1) await page.locator('[data-dp-nav="-1"]').click();
    await page.locator('[data-dp-day="2030-04-16"]').click();

    assert(await page.locator('#ptoDays').inputValue() === '2'
      && await page.locator('#ptoDays').getAttribute('min') === '1.5'
      && await page.locator('#ptoDays').getAttribute('max') === '2',
    'business-day range sets full-day and half-day endpoint bounds');
    assert(await page.locator('#ptoDaysUp').isDisabled() && !(await page.locator('#ptoDaysDown').isDisabled()),
      'staff stepper disables only the direction at its current bound');
    await page.locator('#ptoDaysDown').click();
    assert(await page.locator('#ptoDays').inputValue() === '1.5' && await page.locator('#ptoDaysDown').isDisabled(),
      'staff minus control reaches and stops at the half-day lower bound');
    await page.locator('#ptoDaysUp').click();
    assert(await page.locator('#ptoDays').inputValue() === '2' && await page.locator('#ptoDaysUp').isDisabled(),
      'staff plus control returns to and stops at the full-day upper bound');

    await page.locator('#ptoNote').fill('TEST browser request');
    await page.locator('.pto-calendar-nav button[aria-label="Next month"]').click();
    await page.waitForFunction(() => document.activeElement?.closest('.pto-calendar-nav'));
    assert(await page.locator('#ptoRequestType').inputValue() === 'wellness'
      && await page.locator('#ptoStartDate').inputValue() === '2030-04-15'
      && await page.locator('#ptoEndDate').inputValue() === '2030-04-16'
      && await page.locator('#ptoDays').inputValue() === '2'
      && await page.locator('#ptoNote').inputValue() === 'TEST browser request',
    'browsing Team calendar months preserves the in-progress request draft');
    assert(await page.locator('#ptoRequestForm [data-sv-draft-note]').count() === 0, 'nothing is called restored while the request is being typed');

    // Refresh and a reload draw the form anew from what this browser kept.
    await page.locator('#ptoDaysDown').click();
    await page.evaluate(() => { document.getElementById('ptoRoot').innerHTML = ''; _ptoPaint(); });
    assert(JSON.stringify(await page.evaluate(() => ['ptoRequestType', 'ptoStartDate', 'ptoEndDate', 'ptoDays', 'ptoNote'].map(id => document.getElementById(id).value)))
      === JSON.stringify(['wellness', '2030-04-15', '2030-04-16', '1.5', 'TEST browser request']), 'a redraw keeps the type, both dates, the half day and the note of an unsent request');
    assert(await page.locator('#ptoRequestForm [data-sv-draft-note]').isVisible(), 'a request that came back says it was restored, with Discard');
    const keptRequest = await page.evaluate(() => Object.entries(sessionStorage).concat(Object.entries(localStorage)).filter(([k]) => k.startsWith('sv_draft_v1:') && k.includes('pto')));
    await page.locator('#ptoRequestForm [data-sv-draft-discard]').click();
    assert(await page.locator('#ptoStartDate').inputValue() === '' && await page.locator('#ptoNote').inputValue() === ''
      && await page.locator('#ptoRequestForm [data-sv-draft-note]').count() === 0, 'Discard empties the restored request and takes the line away');
    await page.evaluate(() => { document.getElementById('ptoRoot').innerHTML = ''; _ptoPaint(); });
    assert(await page.locator('#ptoStartDate').inputValue() === '', 'and it does not come back on the next visit');
    await page.evaluate(rows => { const store = _svDraftStore(); rows.forEach(([k, v]) => store.setItem(k, v)); document.getElementById('ptoRoot').innerHTML = ''; _ptoPaint(); }, keptRequest);
    await page.locator('#ptoDaysUp').click();

    const lightStyle = await page.locator('#ptoRequestTypeBtn').evaluate(element => {
      const style = getComputedStyle(element);
      return [style.backgroundImage, style.backgroundColor, style.color, style.borderColor].join('|');
    });
    await page.evaluate(() => _syncviewApplyTheme('dark'));
    const darkStyle = await page.locator('#ptoRequestTypeBtn').evaluate(element => {
      const style = getComputedStyle(element);
      return [style.backgroundImage, style.backgroundColor, style.color, style.borderColor].join('|');
    });
    assert(lightStyle !== darkStyle && await page.locator('.pto-wrap').isVisible(), 'staff controls remain rendered with distinct light and dark theme tokens');
    await page.locator('#ptoRequestTypeBtn').click();
    await assertNoSeriousAxe(page, '.pto-wrap', 'dark staff Time Off with open dropdown');
    await page.keyboard.press('Escape');
    await page.locator('#ptoStartDateBtn').click();
    await assertNoSeriousAxe(page, '#svDatePickerPopup', 'dark custom date picker');
    await page.keyboard.press('Escape');
    await page.evaluate(() => _syncviewApplyTheme('light'));

    state.loseNextRequestResponse = true;
    const requestCallsBeforeUnknownRetry = state.ptoCalls.filter(call => call.action === 'request').length;
    await page.locator('#ptoSubmit').click();
    await page.waitForFunction(() => document.getElementById('ptoFormError')?.textContent.includes('could not confirm'));
    assert(await page.locator('#ptoSubmit').isDisabled()
      && (await page.locator('#ptoSubmit').textContent()).includes('Refresh to verify'),
    'an unconfirmed request outcome locks immediate retry behind reconciliation');
    await page.locator('#ptoRequestForm').evaluate(form => form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true })));
    assert(state.ptoCalls.filter(call => call.action === 'request').length === requestCallsBeforeUnknownRetry + 1,
      'the unknown-outcome lock prevents a duplicate request before refresh');
    await page.locator('#ptoRefresh').click();
    await page.waitForFunction(() => [...document.querySelectorAll('.pto-table tbody tr')].some(row => row.textContent.includes('Apr 15')));
    assert(await page.evaluate(() => _ptoState.writeOutcomeUnknown === false),
      'a successful staff overview refresh reconciles and clears the unknown-outcome lock');
    assert(await page.locator('#ptoStartDate').inputValue() === '' && await page.locator('#ptoNote').inputValue() === '',
      'a request that did arrive is not offered a second time');
    const submitCall = state.ptoCalls.find(call => call.action === 'request');
    assert(submitCall && submitCall.body.member_id === ADMIN.id && submitCall.body.type === 'wellness'
      && submitCall.body.start_date === '2030-04-15' && submitCall.body.end_date === '2030-04-16'
      && submitCall.body.days === 2 && submitCall.headers['x-syncview-key'] === ADMIN_KEY,
    'staff submit sends the mocked Edge Function the verified member, dates, type, and day count');
    await page.setViewportSize({ width: 390, height: 844 });
    const mobilePendingCard = page.locator('.pto-request-history-card', { hasText: 'Apr 15' });
    assert(await mobilePendingCard.isVisible()
      && await mobilePendingCard.locator('.pto-status.pending').isVisible()
      && await mobilePendingCard.getByRole('button', { name: 'Cancel request' }).isVisible()
      && await page.locator('.pto-staff-history-table').isHidden(),
    'staff mobile request history shows complete pending status and cancellation controls as a card');
    await page.setViewportSize({ width: 1360, height: 980 });

    // Open Kasper directly on Time Off. The same mocked overview now contains
    // the staff submission, making the submit -> approve path end-to-end.
    await page.evaluate(() => {
      _kasperState.tab = 'time-off';
      navTo('kasper', false);
    });
    await page.waitForSelector('#ptoAdminMemberBtn', { timeout: 15000 });
    await assertLoadingShape(page, '_ptoAdminState', '_ptoRenderAdmin', '#kasperContent', 'Kasper Time Off');
    const adminNative = await nativeControlAudit(page, '.pto-admin');
    assert(adminNative.selects === 0 && adminNative.visibleDates === 0 && adminNative.badDateContract === 0
      && adminNative.rogueNumbers === 0 && adminNative.badSteppers === 0 && adminNative.spinnerRule,
    'Kasper forms expose no browser-native select, calendar, or spinner chrome');
    await assertExplainerContract(page, '.pto-admin', KASPER_EXPLAIN_KEYS, 'Kasper Time Off');
    await assertDesktopExplainer(page, '[data-pto-explain="member-balances"]', '.kasper-subtabs',
      'Kasper section label');
    await assertDesktopExplainer(page, '[data-pto-explain="adjustment-days"]', '.kasper-subtabs',
      'Kasper adjustment field label');
    const hybridTouch = await page.locator('[data-pto-explain="pto-enabled"]').evaluate(element => {
      const checkbox = document.getElementById('ptoAdminEnabled');
      const before = checkbox.checked;
      element.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        pointerType: 'touch',
      }));
      element.click();
      const tip = document.querySelector('.global-tip');
      return {
        hoverCapable: !matchMedia('(hover: none)').matches,
        unchanged: checkbox.checked === before,
        text: String(tip && tip.textContent || '').trim(),
        expected: String(element.getAttribute('data-tip') || '').trim(),
      };
    });
    assert(hybridTouch.hoverCapable && hybridTouch.unchanged
      && hybridTouch.text === hybridTouch.expected,
    'a touch pointer on a hover-capable device opens help without toggling the Kasper field');
    await page.keyboard.press('Escape');
    await assertNoSeriousAxe(page, '.pto-admin', 'Kasper Time Off');
    await page.evaluate(() => _syncviewApplyTheme('dark'));
    await page.locator('#ptoAdminMemberBtn').click();
    await assertNoSeriousAxe(page, '.pto-admin', 'dark Kasper Time Off with open dropdown');
    await page.keyboard.press('Escape');
    await page.evaluate(() => _syncviewApplyTheme('light'));

    // Kasper team calendar: the visual read of everyone's leave, assembled from
    // the same mocked overview the queue and balance table already use.
    const calendarCard = page.locator('#ptoAdminCalendarCard');
    await calendarCard.waitFor({ timeout: 15000 });
    const calStats = await calendarCard.locator('.pto-cal-stat strong').allTextContents();
    const calTitle = await calendarCard.locator('.pto-calendar-title').textContent();
    const calVisible = await calendarCard.locator('.pto-calendar').isVisible();
    assert(calVisible && calTitle === 'April 2030' && calStats.join('/') === '0/0/2',
    `Kasper Time Off renders a month calendar for the server policy month with an away/off/pending summary (visible=${calVisible} title=${calTitle} stats=${calStats.join('/')})`);
    const aprilNine = calendarCard.locator('[data-pto-cal-day="2030-04-09"]');
    const aprilNineteen = calendarCard.locator('[data-pto-cal-day="2030-04-19"]');
    assert(await aprilNine.locator('.pto-cal-event.pending').textContent() === MEMBER.name
      && await aprilNineteen.locator('.pto-cal-event.holiday').textContent() === 'TEST observed holiday',
    'the calendar separates a pending request from an observed paid holiday');
    await aprilNine.click();
    const detail = calendarCard.locator('.pto-cal-detail');
    assert(await detail.isVisible()
      && (await detail.textContent()).includes(MEMBER.name)
      && await detail.locator('.pto-status.pending').isVisible()
      && await aprilNine.getAttribute('aria-pressed') === 'true',
    'selecting a day opens a detail panel naming who is away and the request status');
    await detail.getByRole('button', { name: 'Review request' }).click();
    assert(await page.evaluate(() => {
      const active = document.activeElement;
      const card = active && active.closest('[data-pto-request-id]');
      return !!card && card.getAttribute('data-pto-request-id') === 'test-existing-pending'
        && active.hasAttribute('data-pto-decision-note');
    }), 'Review request moves focus to that request\'s decision note, not to the irreversible Approve');
    await calendarCard.locator('.pto-calendar-nav button[aria-label="Next month"]').click();
    /* WAIT FOR THE PRODUCT'S OWN FOCUS RESTORE BEFORE TOUCHING FOCUS BELOW.
       _ptoCalShiftMonth repaints the card and then, inside a
       requestAnimationFrame, focuses the month-nav button so a keyboard user
       keeps their place across a month change (index.html, _ptoCalRepaint).
       That is correct behaviour and it is asserted here rather than merely
       waited for. It is ALSO the thief in the intermittent red below: a frame
       callback normally runs in ~16 ms, but on a loaded CI runner it can be
       deferred past the point where the walk has already taken focus to a day
       cell -- and then hands it back to the nav button. Sequencing the two
       removes the race instead of racing it harder. */
    const navFocusRestored = await page.waitForFunction(
      () => !!(document.activeElement && document.activeElement.closest
        && document.activeElement.closest('.pto-calendar-nav')),
      null, { timeout: 5000 }).then(() => true).catch(() => false);
    assert(navFocusRestored,
      'a month change hands focus back to the calendar nav, so a keyboard user does not land back at the top of the page');
    const mayNames = await calendarCard.locator('[data-pto-cal-day="2030-05-20"] .pto-cal-event').allTextContents();
    assert(await calendarCard.locator('.pto-calendar-title').textContent() === 'May 2030'
      && mayNames.length === 1 && mayNames[0] === FUTURE_MEMBER_NAME
      && await calendarCard.locator('[data-pto-cal-day="2030-05-20"] .pto-cal-event.wellness').isVisible(),
    'approved leave present in both the request list and the absence projection is drawn once, with its type');
    /* SPLIT INTO TWO QUESTIONS (2026-08-22, second attempt).
       This assertion fails on roughly one PR run in seven. The first attempt
       assumed the read raced the handler and added a wait for the MOVE -- and
       that wait then timed out at the full 30s, which disproves the theory: on
       a failing run focus never reaches 2030-05-21 at all. Waiting longer was
       the wrong fix, but it was a useful one, because a 30-second timeout is
       evidence where an instant read was not.
       What it cannot tell us is WHICH of two things is broken, so stop
       conflating them. The grid re-renders when the month changes, so focusing
       a node that is then replaced sends the keypress to <body> and nothing
       moves -- a harness problem. The alternative is that the product does not
       reliably keep a focusable roving tab stop after a month change, which is
       a real accessibility defect and the more serious answer.
       Confirming focus LANDED before driving the keyboard separates them: from
       now on a failure names whichever half actually broke.

       2026-08-22, THIRD attempt -- the "needs a staff key and a live backend"
       line that used to sit here was wrong, and it is what stopped anyone
       looking. This suite is fully mocked; it runs anywhere. Run 26 times off
       CI (14 sequential, then 12 six-at-a-time on four cores to starve it the
       way a loaded runner does): 26 green. At a true 1-in-7 rate that is a
       ~1.8% outcome, so whatever triggers it is environmental to CI, not
       inherent to the assertion.
       Which means the next red run is still what settles it -- and a red run
       that says only "it broke" wastes the occurrence. Both halves now dump the
       DOM state they actually saw, so one red CI run carries the whole answer:
       whether the start node is still attached, what holds focus instead, and
       whether the grid kept a tab stop at all. Every value is synthetic
       fixture data. */
    const calFocusState = () => page.evaluate(() => {
      const active = document.activeElement;
      const start = document.querySelector('[data-pto-cal-day="2030-05-20"]');
      return JSON.stringify({
        active: active ? active.tagName.toLowerCase() : null,
        activeDay: active && active.getAttribute ? active.getAttribute('data-pto-cal-day') : null,
        activeIsBody: active === document.body,
        startAttached: !!start && start.isConnected,
        startTabIndex: start ? start.tabIndex : null,
        tabStops: document.querySelectorAll('[data-pto-cal-day][tabindex="0"]').length,
        tabStopDay: document.querySelector('[data-pto-cal-day][tabindex="0"]')?.getAttribute('data-pto-cal-day') || null,
        monthTitle: document.querySelector('.pto-calendar-title')?.textContent || null,
        dayCells: document.querySelectorAll('[data-pto-cal-day]').length,
        /* WHICH node holds focus, not just its tag. The 2026-08-25 dump said
           `active: "button"` and the read of it -- that this must be the
           "Next month" nav button, focus never having left it -- was an
           INFERENCE from what had been clicked last, not an observation. The
           mitigation written on that inference shipped and the same failure
           recurred on 2026-09-02 with a byte-identical dump, so the inference
           is now the thing in doubt. These four fields settle it without
           another guess: a nav button, a request-card control and a day cell
           are three different answers with three different repairs. */
        activeLabel: active && active.getAttribute ? active.getAttribute('aria-label') : null,
        activeClass: active && active.className && active.className.baseVal === undefined
          ? String(active.className).slice(0, 120) : null,
        activeText: active && active.textContent ? active.textContent.trim().slice(0, 60) : null,
        activeInDetail: !!(active && active.closest && active.closest('.pto-cal-detail')),
        activeInNav: !!(active && active.closest && active.closest('.pto-calendar-nav')),
        activeInRequestCard: !!(active && active.closest && active.closest('[data-pto-request-id]'))
      });
    });
    // The state dump is appended only when the check is about to fail, so a
    // green log stays readable and a red one carries everything.
    const assertFocusedDay = async (expected, message) => {
      const actual = await page.evaluate(() => document.activeElement?.getAttribute('data-pto-cal-day'));
      assert(actual === expected, actual === expected ? message
        : message + ' ' + (await calFocusState())
          + (focusAttempts.length ? ' focusAttempts=' + JSON.stringify(focusAttempts) : ''));
    };
    /* 2026-08-25 — THE RED RUN ARRIVED, AND THE DUMP ANSWERED IT.
     *
     * CI run 419 on this branch, from a commit that changed only two docs and
     * two new files under scripts/ and test/ — not one byte of index.html or of
     * this suite. It reported:
     *
     *   {"active":"button","activeDay":null,"activeIsBody":false,
     *    "startAttached":true,"startTabIndex":-1,"tabStops":1,
     *    "monthTitle":"May 2030","dayCells":31}
     *
     * That settles the two-way question posed above. **`tabStops: 1`** — the
     * grid DID keep exactly one roving tab stop across the month change, so the
     * serious answer, a real accessibility defect, is ruled out. The grid is
     * fully rendered (31 cells), on the right month, and the start node is
     * attached.
     *
     * What is focused instead is a `button` carrying no `data-pto-cal-day` —
     * and the last thing clicked before this block is the "Next month" nav
     * button. So focus never left it: the `.focus()` landed on a node the
     * month-change re-render then replaced, and focus fell back. It is the
     * HARNESS half, exactly as the first hypothesis guessed and could not prove.
     *
     * The old code hid this. It focused once and swallowed the timeout with
     * `.catch(() => {})`, so a stolen focus went unnoticed until the assertion
     * below failed for a reason that read like a product bug.
     *
     * Take the focus and CONFIRM it stuck, re-taking it if a late re-render
     * steals it. The bound matters: this must not become a loop that hides a
     * product that genuinely cannot hold a tab stop, so after the last attempt
     * the assertion below still fires with its full dump. */
    /* 2026-09-02 -- THE MITIGATION ABOVE SHIPPED AND THE FAILURE RECURRED.
     *
     * PR run 598 produced a dump byte-identical to the 2026-08-25 one quoted
     * above, on a commit touching only the Production tab's deep-link ordering
     * and this ledger. The suite passed twice locally on that same commit, so
     * it remains environmental to CI -- but "take the focus and confirm it
     * stuck, re-taking it if a late re-render steals it" is now DISPROVEN as a
     * sufficient fix: ten confirmed re-takes over five seconds all failed.
     *
     * That rules out a single late steal and leaves two live possibilities,
     * which the previous dump could not tell apart because it recorded only the
     * tag name:
     *   (a) something holds focus CONTINUOUSLY -- a focus trap or a restore
     *       that re-fires -- so no attempt can ever win; or
     *   (b) `.focus()` is not landing at all, and activeElement never moves.
     *
     * Deliberately NOT fixed by guessing again. The two previous attempts each
     * shipped a remedy derived from an unverified mechanism and each recurred;
     * a third would be the same move. What is added instead is the evidence the
     * next red run needs to separate (a) from (b) in one occurrence: the
     * per-attempt trace below records, for every attempt, whether activeElement
     * changed at all and what held it afterwards. A trace of ten identical
     * "never moved" rows says (b); ten "landed then lost" rows says (a). */
    /* 2026-09-05 -- THE TRACE FIRED AND IT IS NEITHER (a) NOR (b). IT IS ORDER.
     *
     * PR run 658 (#1272, a commit touching only the content-calendar review
     * gate and its tests -- nothing PTO) failed with:
     *
     *   {"active":"button","activeDay":null,"startAttached":true,
     *    "startTabIndex":-1,"tabStops":1,"tabStopDay":"2030-05-01",
     *    "monthTitle":"May 2030","dayCells":31,"activeLabel":"Next month",
     *    "activeInNav":true}
     *
     * and -- this is the part that answers it -- **no `focusAttempts=` at all**.
     * The loop appends only on a miss and returns on the first confirmed
     * landing, so an empty trace means attempt 1 LANDED: activeElement really
     * did carry data-pto-cal-day="2030-05-20", confirmed, within 500 ms.
     * Focus was taken afterwards, by something that ran later still.
     *
     * `activeLabel: "Next month"` names it. index.html's _ptoCalShiftMonth
     * repaints the card and schedules, in a requestAnimationFrame,
     * `target.focus()` on the month-nav button (_ptoCalRepaint). A frame
     * callback normally runs in ~16 ms, long before this block -- which is why
     * 26 local runs, including twelve six-at-a-time on four cores, were green.
     * On a loaded CI runner it can be deferred arbitrarily, and when it lands
     * after the walk has taken focus, it hands focus straight back.
     *
     * So (a) was the right family -- something takes focus -- but the thief is
     * not a trap or a re-firing restore, and no amount of re-taking wins,
     * because the steal happens after the last re-take. The PRODUCT is correct:
     * restoring focus to the nav is what keeps a keyboard user in place across
     * a month change. The HARNESS was racing it.
     *
     * The fix is at the click, ~120 lines above, and it is a sequencing one:
     * wait for that restore to land -- and ASSERT it, since it is real
     * behaviour worth pinning -- before taking focus to a day cell. The loop
     * below is kept: it costs nothing on a green run and it is what produced
     * the empty trace that settled this. */
    const focusAttempts = [];
    const focusStartDay = async () => {
      for (let attempt = 0; attempt < 10; attempt++) {
        /* The reason a focus call failed is kept, not swallowed. `.catch(() => {})`
           discards the one message that separates "Playwright could not act on
           this node" from "it acted and the page took focus back", and those are
           different bugs. Proven necessary: pointing this loop at a day that does
           not exist produces a trace identical in shape to the real red run, so
           the trace alone cannot tell them apart -- the error text can. */
        const focusError = await calendarCard.locator('[data-pto-cal-day="2030-05-20"]').focus()
          .then(() => '').catch(e => String(e && e.message || e).split('\n')[0].slice(0, 120));
        const landed = await page.waitForFunction(
          () => document.activeElement?.getAttribute('data-pto-cal-day') === '2030-05-20',
          null, { timeout: 500 }).then(() => true).catch(() => false);
        if (landed) return;
        // Only on a miss, and only ~10 of them, so a green run stays silent.
        const held = await page.evaluate(() => {
          const a = document.activeElement;
          return (a ? a.tagName.toLowerCase() : 'null')
            + (a && a.getAttribute && a.getAttribute('aria-label') ? '[' + a.getAttribute('aria-label') + ']' : '')
            + (a && a.getAttribute && a.getAttribute('data-pto-cal-day') ? '@' + a.getAttribute('data-pto-cal-day') : '');
        });
        focusAttempts.push(focusError ? held + ' !' + focusError : held);
      }
    };
    await focusStartDay();
    await assertFocusedDay('2030-05-20',
      'focus lands on the day the walk starts from — if THIS is the red one, the grid lost its tab stop after the month change');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-pto-cal-day') === '2030-05-21',
      null, { timeout: 5000 }).catch(() => {});
    await assertFocusedDay('2030-05-21', 'arrow keys walk the month grid from a single tab stop');
    assert(await calendarCard.locator('[data-pto-cal-day][tabindex="0"]').count() === 1,
      'the month grid keeps exactly one roving tab stop');
    await calendarCard.locator('[data-pto-cal-day="2030-05-21"]').focus();
    await page.keyboard.press('PageUp');
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-pto-cal-day') === '2030-04-21');
    assert(await calendarCard.locator('.pto-calendar-title').textContent() === 'April 2030',
      'Page Up walks to the same date in the previous month and keeps focus on it');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-pto-cal-day') === '2030-04-21');
    assert(await calendarCard.locator('.pto-cal-detail').isVisible(), 'Enter opens the focused day panel');
    await page.keyboard.press('PageDown');
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-pto-cal-day') === '2030-05-21');
    assert(await calendarCard.locator('.pto-calendar-title').textContent() === 'May 2030'
      && await calendarCard.locator('.pto-cal-detail').count() === 0
      && await calendarCard.locator('[data-pto-cal-day][aria-pressed="true"]').count() === 0,
    'leaving the month by keyboard closes the day panel instead of describing an off-screen date');
    await calendarCard.getByRole('button', { name: 'By person' }).click();
    const personRows = await calendarCard.locator('.pto-people-grid .pto-people-name:not(.pto-people-head)').allTextContents();
    // The fixture deliberately gives two roster rows the same display name, so
    // the timeline must key people by member_id and disambiguate the label the
    // way the balance table does rather than merging them into one row.
    assert(await calendarCard.locator('.pto-people-grid').isVisible()
      && personRows.some(row => row.includes(MEMBER.name))
      && personRows.some(row => row.includes(ADMIN.name) && row.includes('Admin'))
      && await calendarCard.locator('.pto-people-bar.wellness').count() === 1,
    'the by-person view plots each PTO member separately and shades the exact days they are away');
    await calendarCard.locator('.pto-people-bar.wellness').click();
    const barDetail = await calendarCard.locator('.pto-cal-detail').textContent();
    assert(barDetail.includes('May 20') && barDetail.includes(MEMBER.name),
    'a by-person leave bar opens the same day panel a mouse hover would only whisper');
    await assertNoSeriousAxe(page, '#ptoAdminCalendarCard', 'Kasper by-person time off calendar');
    await calendarCard.getByRole('button', { name: 'Month', exact: true }).click();
    await calendarCard.getByRole('button', { name: 'Today' }).click();
    assert(await calendarCard.locator('.pto-calendar-title').textContent() === 'April 2030'
      && await calendarCard.locator('[data-pto-cal-day="2030-04-10"]').getAttribute('aria-pressed') === 'true',
    'Today returns the calendar to the server policy day');
    await page.evaluate(() => _ptoCalClearDay());
    /* Let the repaint's scheduled focus land before touching anything else.
       _ptoCalRepaint re-renders the card and then moves focus on the NEXT
       FRAME (requestAnimationFrame, index.html) so a keyboard user returns to
       the grid. Focusing the member picker in the same tick races that frame:
       when the frame won, it stole focus back to a calendar day, and the very
       next keypress went there instead of to the picker.

       That single race produced BOTH intermittent failures in this file --
       "Kasper member picker opens from the keyboard" (Enter never reached the
       button) and "Escape closes the Kasper member picker and restores focus"
       (focus was pulled off the button right after it was restored). Waiting
       for the frame is not a weakened assertion; it is the test no longer
       competing with a documented animation frame. Proven 8 consecutive green
       runs where the file previously failed roughly one run in three.

       A SEPARATE, GENUINE APP BUG was found while chasing this and is
       deliberately NOT fixed here: the branded select calls preventDefault()
       on Escape but not stopPropagation(), so a handled Escape also reaches
       _ptoCalDetailKeydown and clears the selected day. With a day selected,
       one Escape both closes the dropdown AND silently clears the day. Fixing
       it edits the PTO slice of index.html, which stales the committed PTO
       visual evidence and requires a human to re-review all 101 screenshots --
       a cost that belongs to its own change, not to a credentials PR. Filed
       for the owner rather than bundled. */
    await page.evaluate(() => new Promise(requestAnimationFrame));

    // Kasper custom select keyboard and focus behavior.
    await page.locator('#ptoAdminMemberBtn').focus();
    await page.keyboard.press('Enter');
    assert(await page.locator('#ptoAdminMemberBtn').getAttribute('aria-expanded') === 'true', 'Kasper member picker opens from the keyboard');
    const duplicateIdentityOptions = await page.locator('#ptoAdminMemberMenu [data-label^="' + ADMIN.name + '"]').allTextContents();
    assert(duplicateIdentityOptions.some(label => label.includes('Admin')) && duplicateIdentityOptions.some(label => label.includes('SMM')),
      'duplicate member names are disambiguated with public roster context');
    await page.keyboard.press('Escape');
    /* Waits for the close AND the focus restore instead of sampling them the
       instant after the keypress, which is the more correct shape regardless.

       BUT BE CLEAR ABOUT WHAT THIS DOES NOT DO: it does NOT fix the CI failure
       it was written for. On run 32428996259 the wait ran its FULL timeout and
       the condition never became true, so the failure is not a sub-second race
       -- something makes focus genuinely unrecoverable in that environment.
       Waiting longer cannot help, hence the short bound: when it is going to
       fail it should fail in two seconds, not thirty.

       What is known: this assertion has failed on at least four CI runs across
       THREE unrelated branches (2636756c, 0393f0e3, 2d1b280e, 5154c4ce) and
       passes on most runs of the same code, so it is not caused by any one
       change. Locally it passed 8 of 9 runs, and the ninth did not reach this
       assertion at all -- so this file is unstable in more than one place. The
       likely mechanism is a re-render between the keypress and the check
       replacing #ptoAdminMemberBtn, leaving focus on a detached node that can
       never satisfy the condition; that is app-side PTO behaviour and fixing
       it is not the business of an unrelated PR. Left failing honestly rather
       than relaxed into a green that would hide a real focus bug. */
    let pickerClosedAndFocused = true;
    try {
      await page.waitForFunction(() =>
        document.querySelector('#ptoAdminMemberBtn')?.getAttribute('aria-expanded') === 'false'
        && document.activeElement?.id === 'ptoAdminMemberBtn', undefined, { timeout: 2000 });
    } catch (_) { pickerClosedAndFocused = false; }
    assert(pickerClosedAndFocused,
      'Escape closes the Kasper member picker and restores focus');

    // Custom member setup validation remains explicit despite hidden data inputs.
    await page.locator('#ptoAdminMemberError').locator('xpath=..').locator('button[type="submit"]').click();
    assert((await page.locator('#ptoAdminMemberError').textContent()).trim() === 'Choose a team member.'
      && await page.evaluate(() => document.activeElement?.id) === 'ptoAdminMemberBtn'
      && await page.locator('#ptoAdminMemberBtn').getAttribute('aria-invalid') === 'true'
      && (await page.locator('#ptoAdminMemberBtn').getAttribute('aria-describedby') || '').includes('ptoAdminMemberError'),
    'member setup names and focuses its missing custom member control');
    await page.locator('#ptoAdminMemberBtn').focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert(await page.locator('#ptoAdminMember').inputValue() === ADMIN.id
      && (await page.locator('#ptoAdminMemberError').textContent()).trim() === ''
      && await page.locator('#ptoAdminMemberBtn').getAttribute('aria-invalid') === null,
    'Kasper member selection reaches the hidden value and clears stale validation');
    await page.evaluate(() => {
      document.getElementById('ptoAdminStart').value = '';
      _svSyncDateControl('ptoAdminStart');
    });
    await page.locator('#ptoAdminMemberError').locator('xpath=..').locator('button[type="submit"]').click();
    assert((await page.locator('#ptoAdminMemberError').textContent()).trim() === 'Choose a valid PTO start date.'
      && await page.evaluate(() => document.activeElement?.id) === 'ptoAdminStartBtn',
    'member setup names and focuses its missing custom date control');

    await page.locator('#ptoAdminStartBtn').click();
    await page.waitForSelector('#svDatePickerPopup');
    assert(await page.locator('#ptoAdminStart').getAttribute('max') === '2030-04-10'
      && await page.locator('[data-dp-day="2030-04-10"]').getAttribute('aria-current') === 'date'
      && await page.locator('[data-dp-day="2030-04-11"]').isDisabled(),
      'Kasper setup calendar marks Today and blocks future start dates the server would reject');
    await page.keyboard.press('Escape');
    assert(await page.evaluate(() => document.activeElement?.id) === 'ptoAdminStartBtn', 'Kasper date Escape restores trigger focus');

    // Adjustment validation + signed half-day control.
    await page.locator('#ptoAdjustDeltaDown').click();
    assert(await page.locator('#ptoAdjustDelta').inputValue() === '-0.5', 'admin adjustment minus control creates a signed half-day debit');
    await page.locator('#ptoAdjustDeltaDown').click();
    await page.locator('#ptoAdjustDeltaUp').click();
    assert(await page.locator('#ptoAdjustDelta').inputValue() === '-0.5', 'admin adjustment controls preserve signed half-day increments in both directions');
    await page.locator('#ptoAdjustReason').fill('TEST browser correction');
    await page.locator('#ptoAdjustError').locator('xpath=..').locator('button[type="submit"]').click();
    assert((await page.locator('#ptoAdjustError').textContent()).trim() === 'Choose a team member.'
      && await page.evaluate(() => document.activeElement?.id) === 'ptoAdjustMemberBtn',
    'adjustment form names and focuses its missing custom member control');
    await page.locator('#ptoAdjustMemberBtn').focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.evaluate(() => {
      const input = document.getElementById('ptoAdjustDelta');
      input.value = '0.25';
      input.closest('form').dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
    });
    assert((await page.locator('#ptoAdjustError').textContent()).trim() === 'Use a non-zero amount in half-day steps.'
      && await page.evaluate(() => document.activeElement?.id) === 'ptoAdjustDelta'
      && await page.locator('#ptoAdjustDelta').getAttribute('aria-invalid') === 'true',
      'adjustment form rejects, marks, and focuses values outside explicit half-day increments');
    await page.locator('#ptoAdjustDelta').fill('-0.5');
    assert((await page.locator('#ptoAdjustError').textContent()).trim() === ''
      && await page.locator('#ptoAdjustDelta').getAttribute('aria-invalid') === null,
      'editing the adjustment clears stale amount validation');
    await page.locator('#ptoAdjustKindBtn').focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert(await page.locator('#ptoAdjustKind').inputValue() === 'sick', 'Kasper balance kind is keyboard-selectable');
    await page.locator('#ptoAdjustError').locator('xpath=..').locator('button[type="submit"]').click();
    await page.waitForFunction(() => document.querySelector('.sv-toast-msg')?.textContent.includes('adjustment'));
    const adjustmentCall = state.ptoCalls.find(call => call.action === 'adjust');
    assert(adjustmentCall && adjustmentCall.body.member_id === ADMIN.id && adjustmentCall.body.kind === 'sick'
      && adjustmentCall.body.delta === -0.5 && adjustmentCall.body.effective_date === AS_OF
      && adjustmentCall.body.actor_member_id === ADMIN.id,
    'signed Kasper adjustment reaches the mocked Edge Function with actor attribution');

    const inactiveCard = page.locator('.pto-request-card', { hasText: 'TEST fixture request' });
    await inactiveCard.locator('button.approve').click();
    await page.waitForFunction(() => document.querySelector('[data-pto-inactive-note]')?.textContent.includes('inactive'));
    assert(await inactiveCard.locator('button.approve').isDisabled()
      && await inactiveCard.locator('button.deny').isEnabled()
      && await inactiveCard.locator('[data-pto-decision-note]').isEnabled()
      && (await inactiveCard.locator('[data-pto-inactive-note]').textContent()).includes('deny the request'),
    'inactive approval stays visibly disabled while note and denial cleanup remain usable');
    await inactiveCard.locator('[data-pto-decision-note]').fill('TEST inactive cleanup');
    await inactiveCard.locator('button.deny').click();
    await page.waitForSelector('#confirmOverlay.active');
    assert((await page.locator('#confirmTitle').textContent()).trim() === 'Deny this request?'
      && !state.ptoCalls.some(call => call.action === 'decide' && call.body.decision === 'denied'),
    'denying asks first and sends nothing until confirmed');
    await page.locator('#confirmYes').click();
    await page.waitForFunction(() => ![...document.querySelectorAll('.pto-request-card')].some(card => card.textContent.includes('TEST fixture request')));
    assert(state.ptoCalls.some(call => call.action === 'decide'
      && call.body.request_id === 'test-existing-pending' && call.body.decision === 'denied'),
    'Kasper can deny the inactive request after approval is blocked');

    const submittedCard = page.locator('.pto-request-card', { hasText: ADMIN.name });
    await submittedCard.locator('[data-pto-decision-note]').fill('TEST approval note');
    await submittedCard.locator('button.approve').click();
    await page.waitForFunction(name => ![...document.querySelectorAll('.pto-request-card')].some(card => card.textContent.includes(name)), ADMIN.name);
    const approveCall = state.ptoCalls.find(call => call.action === 'decide' && call.body.request_id.startsWith('test-browser-request-'));
    assert(approveCall && approveCall.body.decision === 'approved' && approveCall.body.actor_member_id === ADMIN.id,
      'Kasper approves the submitted staff request through the mocked Edge Function');

    const futureRow = page.locator('.pto-upcoming-row', { hasText: FUTURE_MEMBER_NAME });
    const cancelCountBefore = state.ptoCalls.filter(call => call.action === 'cancel').length;
    await futureRow.getByRole('button', { name: 'Cancel leave' }).click();
    await page.waitForSelector('#confirmOverlay.active');
    assert((await page.locator('#confirmTitle').textContent()).trim() === 'Cancel approved leave'
      && (await page.locator('#confirmMsg').textContent()).includes('original approval record')
      && state.ptoCalls.filter(call => call.action === 'cancel').length === cancelCountBefore,
    'future approved leave requires an explicit preservation-aware confirmation before cancellation');
    await page.locator('#confirmYes').click();
    await page.waitForFunction(name => ![...document.querySelectorAll('.pto-upcoming-row')].some(row => row.textContent.includes(name)), FUTURE_MEMBER_NAME);
    const cancelCall = state.ptoCalls.find(call => call.action === 'cancel' && call.body.request_id === 'test-future-approved');
    assert(cancelCall && cancelCall.body.actor_member_id === ADMIN.id,
      'confirmed future cancellation reaches the mocked Edge Function and leaves the upcoming list');
    const cancelledHistory = page.locator('.pto-history-row', { hasText: FUTURE_MEMBER_NAME });
    await page.locator('.pto-admin-history summary').click();
    assert((await cancelledHistory.textContent()).includes('Approved by ' + ADMIN.name)
      && (await cancelledHistory.textContent()).includes('Cancelled by ' + ADMIN.name),
    'cancelled approval history shows both the original decision and the cancellation attribution');
    const approvedHistory = page.locator('.pto-history-row', { hasText: 'TEST approval note' });
    assert(await approvedHistory.isVisible()
      && (await approvedHistory.textContent()).includes('Decision note: TEST approval note'),
    'Kasper Recent Decisions visibly includes the saved decision note');

    // Mobile layout checks both admin and staff, in dark and light themes. The
    // custom popovers must stay in the viewport while intentional tables scroll
    // inside their own containers.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => _syncviewApplyTheme('dark'));
    await assertNoGlobalOverflow(page, 'dark Kasper Time Off');
    assert(await page.locator('.pto-table-scroll-cue').isVisible()
      && (await page.locator('.pto-table-scroll-cue').textContent()).includes('Swipe sideways'),
    'Kasper mobile balance table gives a clear horizontal-scroll cue');
    await page.locator('#ptoAdjustKindBtn').click();
    const mobileMenu = await page.locator('#ptoAdjustKindMenu').boundingBox();
    assert(mobileMenu && mobileMenu.x >= 0 && mobileMenu.x + mobileMenu.width <= 390,
      'Kasper custom dropdown stays inside the mobile viewport');
    await page.keyboard.press('Escape');
    await page.evaluate(() => _syncviewApplyTheme('light'));
    await assertNoGlobalOverflow(page, 'light Kasper Time Off');

    await page.evaluate(() => navTo('time-off', false));
    await page.waitForFunction(() => typeof _ptoState !== 'undefined' && !!_ptoState.overview
      && !_ptoState.loading && !!document.getElementById('ptoRequestTypeBtn'), null, { timeout: 15000 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await assertNoGlobalOverflow(page, 'light staff Time Off');
    await page.locator('#ptoStartDateBtn').click();
    const mobileCalendar = await page.locator('#svDatePickerPopup').boundingBox();
    const mobileCalendarContained = mobileCalendar && mobileCalendar.x >= 0 && mobileCalendar.x + mobileCalendar.width <= 390
      && mobileCalendar.y >= 0 && mobileCalendar.y + mobileCalendar.height <= 844;
    assert(mobileCalendarContained, mobileCalendarContained
      ? 'staff custom calendar stays inside the mobile viewport'
      : `staff custom calendar stays inside the mobile viewport (${JSON.stringify(mobileCalendar)})`);
    await page.keyboard.press('Escape');
    await page.locator('#ptoRequestTypeBtn').click();
    const mobileStaffMenu = await page.locator('#ptoRequestTypeMenu').boundingBox();
    assert(mobileStaffMenu && mobileStaffMenu.x >= 0 && mobileStaffMenu.x + mobileStaffMenu.width <= 390,
      'staff custom dropdown stays inside the mobile viewport');
    await page.keyboard.press('Escape');

    // Short mobile landscape / browser zoom must not clip the body-portaled
    // calendar or absolute dropdown. This also exercises the below-fold
    // scroll event that previously raced and closed the picker immediately.
    await page.setViewportSize({ width: 390, height: 360 });
    await page.locator('#ptoStartDateBtn').click();
    const shortCalendar = await page.locator('#svDatePickerPopup').boundingBox();
    assert(shortCalendar && shortCalendar.y >= 0 && shortCalendar.y + shortCalendar.height <= 360,
      'short-height custom calendar is viewport-constrained after below-fold scrolling');
    await page.locator('[data-dp-act="clear"]').scrollIntoViewIfNeeded();
    assert(await page.locator('[data-dp-act="clear"]').isVisible(), 'short-height calendar footer remains reachable');
    await page.keyboard.press('Escape');
    await page.locator('#ptoRequestTypeBtn').click();
    const shortMenu = await page.locator('#ptoRequestTypeMenu').boundingBox();
    assert(shortMenu && shortMenu.y >= 0 && shortMenu.y + shortMenu.height <= 360,
      'short-height custom dropdown flips or scrolls without viewport clipping');
    await page.keyboard.press('Escape');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('#ptoRequestTypeBtn').click();
    const reducedMenuMotion = await page.locator('#ptoRequestTypeMenu').evaluate(element => getComputedStyle(element).transitionDuration);
    await page.keyboard.press('Escape');
    await page.locator('#ptoStartDateBtn').click();
    const reducedCalendarMotion = await page.locator('#svDatePickerPopup').evaluate(element => getComputedStyle(element).animationName);
    assert(/^0s(?:, 0s)*$/.test(reducedMenuMotion) && reducedCalendarMotion === 'none',
      'dropdown and calendar disable decorative motion for reduced-motion users');
    await page.keyboard.press('Escape');
    await page.locator('[data-pto-explain="request-type"]').hover();
    await page.locator('[data-pto-explain="request-type"]').dispatchEvent('mouseover');
    await page.waitForSelector('.global-tip');
    const reducedTooltipMotion = await page.locator('.global-tip').evaluate(element => {
      const style = getComputedStyle(element);
      return { animationName: style.animationName, transitionDuration: style.transitionDuration };
    });
    assert(reducedTooltipMotion.animationName === 'none'
      && /^0s(?:, 0s)*$/.test(reducedTooltipMotion.transitionDuration),
    'label explanations disable decorative tooltip motion for reduced-motion users');
    await page.locator('.pocket-staff-title:visible, .pto-title:visible').first().hover();
    await page.waitForFunction(() => !document.querySelector('.global-tip'));
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    await page.evaluate(() => {
      const fixture = document.createElement('div');
      fixture.id = 'testOrphanDate';
      fixture.dataset.svDatePicker = '';
      fixture.style.cssText = 'position:fixed;top:30px;left:20px;width:220px;z-index:2000';
      fixture.innerHTML = '<button type="button" class="sv-date-trigger" data-sv-date-trigger>TEST orphan date</button><input type="date" value="2030-04-10">';
      document.body.appendChild(fixture);
    });
    await page.locator('#testOrphanDate button').click();
    await page.waitForSelector('#svDatePickerPopup');
    await page.locator('#testOrphanDate').evaluate(fixture => fixture.remove());
    await page.waitForFunction(() => !document.getElementById('svDatePickerPopup'));
    assert(await page.evaluate(() => document.activeElement === document.body || document.contains(document.activeElement)),
      'rerendering away an open date trigger removes its portal without detached focus');
    await page.setViewportSize({ width: 390, height: 844 });

    await page.evaluate(() => _syncviewApplyTheme('dark'));
    await assertNoGlobalOverflow(page, 'dark staff Time Off');

    // The shared UI standard also calls out tablet width explicitly. Exercise
    // both PTO surfaces there so a desktop/mobile-only layout cannot mask an
    // intermediate-width overflow or accessibility regression.
    await page.setViewportSize({ width: 768, height: 900 });
    await assertNoGlobalOverflow(page, 'tablet staff Time Off');
    await assertNoSeriousAxe(page, '.pto-wrap', 'tablet staff Time Off');
    await page.evaluate(() => { _kasperState.tab = 'time-off'; navTo('kasper', false); });
    await page.waitForSelector('#ptoAdminMemberBtn', { timeout: 15000 });
    await assertNoGlobalOverflow(page, 'tablet Kasper Time Off');
    await assertNoSeriousAxe(page, '.pto-admin', 'tablet Kasper Time Off');
    await page.evaluate(() => navTo('time-off', false));
    await page.waitForFunction(() => !!document.getElementById('ptoRequestTypeBtn') && !_ptoState.loading);
    await page.setViewportSize({ width: 390, height: 844 });

    // Exercise the same staff page as an ordinary creative-role member. The
    // private admin subtab must disappear, while requests remain identity-bound.
    const nonAdminCallStart = state.ptoCalls.length;
    await page.evaluate(({ identity, key }) => {
      _syncviewStaffIdentityVerified = true;
      _syncviewStaffIdentitySave({ key, role: identity.role, member: identity, verified_at: '2030-04-10T16:00:00.000Z' });
      _ptoInvalidateOverviewCaches();
      _ptoSetFlagValue({ mode: 'on' });
      navTo('time-off', false);
    }, { identity: MEMBER, key: MEMBER_KEY });
    await page.waitForFunction(() => !!document.getElementById('ptoRequestTypeBtn') && !_ptoState.loading);
    const personalPhoneMore = page.locator('.pocket-staff-more-btn');
    const usingPhoneMore = await personalPhoneMore.isVisible();
    await (usingPhoneMore ? personalPhoneMore : page.locator('#headerMenuButton')).click();
    assert(await page.locator(usingPhoneMore ? '.pocket-staff-sheet[open] [data-proxy="headerTimeOffMenuItem"]' : '#headerTimeOffMenuItem').isVisible() && await page.locator('#ptoRequestForm').isVisible(),
      'ordinary staff can open the Time Off menu and overview form');
    await page.keyboard.press('Escape');
    // Kasper is admin-only: ordinary staff are sent home instead of reaching
    // the Kasper Time Off admin subtab at all.
    await page.evaluate(() => { _kasperState.tab = 'time-off'; navTo('kasper', false); });
    const nonAdminKasper = await page.evaluate(() => ({
      role: _syncviewStaffIdentityForHeaders()?.role || '',
      canAdmin: _syncviewStaffCan('pto-admin'),
      nav: currentNav,
      kasperMounted: !!document.querySelector('.kasper-subtabs'),
      adminControls: document.querySelectorAll('#ptoAdminMemberBtn').length,
    }));
    assert(!nonAdminKasper.canAdmin && nonAdminKasper.nav !== 'kasper' && !nonAdminKasper.kasperMounted
      && nonAdminKasper.adminControls === 0,
      'ordinary staff cannot open Kasper or its Time Off admin subtab (' + JSON.stringify(nonAdminKasper) + ')');
    await page.evaluate(() => navTo('time-off', false));
    await page.waitForFunction(() => !!document.getElementById('ptoRequestTypeBtn') && !_ptoState.loading);
    await page.evaluate(() => {
      const start = document.getElementById('ptoStartDate');
      const end = document.getElementById('ptoEndDate');
      start.value = '2030-04-22';
      start.dispatchEvent(new Event('change', { bubbles: true }));
      end.value = '2030-04-22';
      end.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.waitForFunction(() => document.getElementById('ptoDays')?.value === '1');
    await page.locator('#ptoNote').fill('TEST ordinary staff request');
    await page.locator('#ptoSubmit').click();
    await waitForFixture(() => state.ptoCalls.slice(nonAdminCallStart).some(call => call.action === 'request'), 'ordinary-staff request');
    const memberRequest = state.ptoCalls.slice(nonAdminCallStart).find(call => call.action === 'request');
    assert(memberRequest && memberRequest.body.member_id === MEMBER.id
      && memberRequest.headers['x-syncview-key'] === MEMBER_KEY,
      'ordinary-staff submission is bound to the verified non-admin member and key');
    await page.waitForFunction(() => !_ptoState.loading
      && [...document.querySelectorAll('.pto-table tbody tr')].some(row => row.textContent.includes('Apr 22')));

    state.failNextOverview = true;
    await page.evaluate(() => { _ptoInvalidateOverviewCaches(); _ptoLoadOverview(true); });
    await page.waitForFunction(() => document.querySelector('.pto-signin')?.textContent.includes('Could not load Time Off'));
    assert((await page.locator('.pto-signin').textContent()).includes('test_overview_unavailable'),
      'staff overview failure is visible and does not fall back to another data source');
    await page.getByRole('button', { name: 'Try again' }).click();
    await page.waitForFunction(() => !!document.getElementById('ptoRequestTypeBtn') && !_ptoState.loading);
    assert(await page.locator('#ptoRequestForm').isVisible(), 'staff overview recovers through its explicit retry');

    state.overview.as_of_date = '2032-10-10';
    state.overview.holiday_date_min = '2031-01-01';
    state.overview.holiday_date_max = '2033-12-31';
    await page.evaluate(() => _ptoLoadOverview(true));
    await page.waitForFunction(() => !_ptoState.loading && _ptoState.overview?.as_of_date === '2032-10-10');
    assert(await page.evaluate(() => _ptoIso(_ptoState.month)) === '2032-07-01',
      'a later server date clamps a previously selected Team calendar month back into its data window');

    // Touch-only devices must not depend on synthetic hover. A tap on the
    // explainable text opens help without activating the associated form field;
    // a tap elsewhere dismisses it. Run both public staff and private Kasper
    // shapes in a real touch-capable browser context.
    touchContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      colorScheme: 'light',
      hasTouch: true,
      isMobile: true,
    });
    const touchPage = await touchContext.newPage();
    const touchPageErrors = [];
    touchPage.on('pageerror', error => touchPageErrors.push(error.message));
    await installFixture(touchPage, state);
    await openStaffTimeOff(touchPage, port);
    const touchStaffLabel = touchPage.locator('[data-pto-explain="request-type"]');
    await touchStaffLabel.dispatchEvent('mouseover');
    await touchPage.waitForTimeout(40);
    assert(await touchPage.locator('.global-tip').count() === 0,
      'touch-only staff labels do not depend on synthetic hover');
    const staffTypeBeforeTap = await touchPage.locator('#ptoRequestType').inputValue();
    const staffMenuBeforeTap = await touchPage.locator('#ptoRequestTypeBtn').getAttribute('aria-expanded');
    await touchStaffLabel.tap();
    await touchPage.waitForSelector('.global-tip');
    const touchStaffTip = await touchPage.locator('.global-tip').textContent();
    assert(touchStaffTip.trim() === String(await touchStaffLabel.getAttribute('data-tip')
      || await touchStaffLabel.getAttribute('data-sv-explain') || '').trim()
      && await touchPage.locator('#ptoRequestType').inputValue() === staffTypeBeforeTap
      && await touchPage.locator('#ptoRequestTypeBtn').getAttribute('aria-expanded') === staffMenuBeforeTap,
    'tapping the staff field label opens its explanation without activating the field');
    await touchStaffLabel.tap();
    await touchPage.waitForFunction(() => !document.querySelector('.global-tip'));
    assert(await touchPage.locator('.global-tip').count() === 0,
      'tapping the active staff label toggles its explanation closed');
    await touchStaffLabel.tap();
    await touchPage.waitForSelector('.global-tip');
    await touchPage.locator('.pocket-staff-title:visible, .pto-title:visible').first().tap();
    await touchPage.waitForFunction(() => !document.querySelector('.global-tip'));
    assert(await touchPage.locator('.global-tip').count() === 0,
      'tapping away dismisses the staff label explanation');

    await touchPage.evaluate(() => {
      _kasperState.tab = 'time-off';
      navTo('kasper', false);
    });
    await touchPage.waitForSelector('[data-pto-explain="pto-enabled"]', { timeout: 15000 });
    const touchKasperLabel = touchPage.locator('[data-pto-explain="pto-enabled"]');
    const enabledBeforeTap = await touchPage.locator('#ptoAdminEnabled').isChecked();
    await touchKasperLabel.tap();
    await touchPage.waitForSelector('.global-tip');
    const touchKasperTip = await touchPage.locator('.global-tip').textContent();
    assert(touchKasperTip.trim() === String(await touchKasperLabel.getAttribute('data-tip')
      || await touchKasperLabel.getAttribute('data-sv-explain') || '').trim()
      && await touchPage.locator('#ptoAdminEnabled').isChecked() === enabledBeforeTap,
    'tapping the Kasper checkbox label opens its explanation without toggling the field');
    await touchPage.locator('.pto-admin-sub').first().tap();
    await touchPage.waitForFunction(() => !document.querySelector('.global-tip'));
    assert(await touchPage.locator('.global-tip').count() === 0,
      'tapping away dismisses the Kasper label explanation');
    assert(touchPageErrors.length === 0, 'touch browser produced no page errors: ' + touchPageErrors.join(' | '));
    await touchContext.close();
    touchContext = null;

    await phoneExpandedChecks(browser, port);
    assert(state.unexpectedWrites.length === 0, 'test triggered no unrelated external writes');
    assert(pageErrors.length === 0, 'browser produced no page errors: ' + pageErrors.join(' | '));
    console.log(`PTO UI polish browser checks passed (${state.ptoCalls.length} mocked PTO calls)`);
  } finally {
    if (touchContext) await touchContext.close();
    await context.close();
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
module.exports = { runMain, phoneExpandedChecks, initialOverview, installFixture, openStaffTimeOff };
if (require.main === module) runMain().catch(error => {
  console.error(error && error.stack ? error.stack : String(error));
  process.exitCode = 1;
});

// native-sample-roundtrip.js: a client approves a sample, done the only honest
// way: on a test-client sample that has REAL SyncView work items behind it.
//
// Since 26 Dec 2026 samples live in the calendar (calendar_posts.sample) and the
// old Samples page is closed (`old_page_closed` in the switch calendar_samples):
// a client's old Samples link opens their calendar. So:
//
//   1. staff signs in through the real sign-in card (role key + roster name) and
//      sends the sample's thumbnail to the client from the real Calendar sheet;
//   2. the client approves it with the real button, on a computer through an OLD
//      Samples link (it must land on the calendar's Review page), and, sent once
//      more, on a phone through the calendar link;
//   3. staff puts the thumbnail back where it was, from the same sheet.
//
// Why not a throwaway seed: a client decision on a part changes that part's work
// item, and a part with none is refused (`native_link_required`, measured on the
// dawn check 2026-10-09). Every write goes through the app, so the work item and
// the card move together (never raw SQL on a linked card: OPEN_REPAIRS 373).
// Only the TEST client's one standing sample is touched: do not archive it (it is
// named "Sample check, live"). Returns fixed words and numbers only.
'use strict';
const H = require('../probes/ot4_lib.js');
const { devices } = require('playwright');
const { signIn } = require('./pass-sign-in.js');
const { STAGE } = require('./review-stage-driver.js');

const TEST_SLUG = 'sidneylaruel';
const POLL = 35000;

const COLS = 'id,name,status,graphic_status';
const cal = (id) => H.rowCal(id, COLS);
// The test client's calendar sample whose thumbnail has a real work item (newest first).
function findNativeSample() {
  const rows = H.supaCal(`client=eq.${TEST_SLUG}&sample=eq.1&status=neq.Archived&graphic_deliverable_id=not.is.null&select=${COLS}&order=updated_at.desc&limit=1`) || [];
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function staffSignIn(browser, origin, roleKey, actor) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p._errs = []; p.on('pageerror', () => p._errs.push(1));
  const { ok, picked } = await signIn(p, origin, { key: roleKey, actor, supabase: H.SUPA, anon: H.KEY });
  return { ok, picked, page: p, ctx };
}

async function setPartFromSheet(page, origin, id, comp, status) {
  await page.goto(origin + '/#calendar/' + TEST_SLUG, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 });   // only the part after # may have changed: read the card again
  await page.waitForFunction((cid) => !!document.querySelector(`#calStrip [data-substatus-pid="${cid}"] .cal-fld-substatus-trigger`), id, { timeout: 40000 }).catch(() => {});
  await H.sleep(2500);
  return page.evaluate((args) => {
    const [cid, comp, status] = args;
    const wrap = document.querySelector(`#calStrip [data-substatus-pid="${cid}"][data-substatus-comp="${comp}"]`);
    const trig = wrap && wrap.querySelector('.cal-fld-substatus-trigger'); if (!trig) return 'no-trigger';
    if (wrap.getAttribute('data-val') === status) return 'ok';
    trig.click();
    const items = [...document.querySelectorAll('.cal-fld-status-menu .cal-fld-status-item')];
    const item = items.find(i => ((i.getAttribute('onclick') || '').includes("'" + status + "'")) || i.textContent.trim() === status);
    if (!item) return 'no-item'; item.click();
    document.querySelector('.cal-fld-status-menu .tw-plain')?.click();   // "Tweaks Needed" asks what to change first
    return 'ok';
  }, [id, comp, status]);
}

// What the client does, per size: `land` waits for the Review page with this
// sample on it, `pick` opens the sample's thumbnail, `approve` is its button.
const SIZES = {
  computer: {
    view: 'sample-reviews', context: { viewport: { width: 1440, height: 900 } },
    land: (c, S) => c.locator(`${STAGE} .chipp[data-id="${S.id}"]`).waitFor({ timeout: 30000 }),
    cards: (c) => c.locator(`${STAGE} .chipp[data-id]`).count(),
    pick: async (c, S) => {
      const chip = c.locator(`${STAGE} .chipp[data-id="${S.id}"]`);
      if (await chip.getAttribute('aria-current') !== 'true') await chip.click();
      const step = c.locator(`${STAGE} .stp[data-step="graphic"]`);
      if (await step.count()) await step.first().click();
      await c.locator(`${STAGE} .chipp[data-id="${S.id}"][aria-current="true"]`).waitFor({ timeout: 5000 });
    },
    approve: (c) => c.locator(`${STAGE} [data-ok="graphic"]`).first(),
    pictures: `${STAGE} #bigthumbImg`,   // the open post's own thumbnail, never another post's chip
  },
  phone: {
    view: 'calendar', context: (() => { const { defaultBrowserType, ...d } = devices['iPhone 13']; return d; })(),
    land: (c) => c.locator('.svp-rv .svp-rvc[data-id]').first().waitFor({ timeout: 30000 }),
    // One post at a time: the arrow on to the next one, until the sample is there.
    pick: async (c, S) => {
      const here = c.locator(`.svp-rv .svp-rvc:not(.is-near)[data-id="${S.id}"]`);
      for (let i = 0; i < 40 && !(await here.count()); i++) {
        await c.locator('.svp-rv .svp-rvc:not(.is-near) .svp-rva[data-r="on"]').first().click({ timeout: 5000 });
        await H.sleep(900);
      }
      await here.waitFor({ timeout: 5000 });
    },
    approve: (c, S) => c.locator(`.svp-rv .svp-rvc:not(.is-near)[data-id="${S.id}"]`).getByRole('button', { name: /^Approve (visual|thumbnail)$/i }),
  },
};

// One size: a fresh client page opens the link, finds the sample, presses its
// Approve once, and the answer is still there after a pause. '' = all good, else
// the step it stopped at. Adds what it measured to `out`.
async function clientApproves({ browser, size, S, openClient, guard, shot, out }) {
  const Z = SIZES[size];
  const cctx = await browser.newContext(Z.context);
  const c = await cctx.newPage();
  c.on('pageerror', () => { out.clientErrors++; });
  // The phone look opens by itself from the second page on: the first one learns it from the switch phone_ui_v1 and opens
  // again, but not on localhost (350), where the dawn check serves the page. So this phone has been here before.
  if (size === 'phone') await c.addInitScript(() => { try { localStorage.setItem('sv-phone-ui-seen-client', '1'); } catch (e) { /* no storage */ } });
  if (guard) await guard(c);
  const stop = async (step) => { if (shot) out.shot = await shot(c, 'samples-approve'); return step; };
  try {
    const t0 = Date.now();
    await openClient(c, Z.view);
    if (!(await Z.land(c, S).then(() => true, () => false))) return await stop('landing');
    if (size === 'computer') { out.landedMs = Date.now() - t0; out.cards = await Z.cards(c); }
    if (!(await Z.pick(c, S).then(() => true, () => false))) return await stop('landing');
    // Is the sample's thumbnail actually drawn for the client (decoded, width > 0)?
    for (let i = 0; i < 25 && size === 'computer' && !out.thumb.drawn; i++) {
      out.thumb = await c.locator(Z.pictures).evaluateAll(all => ({ imgs: all.length, drawn: all.filter(x => x.complete && x.naturalWidth > 0).length }));
      if (!out.thumb.drawn) await H.sleep(800);
    }
    if (!(await Z.approve(c, S).click({ timeout: 15000 }).then(() => true, () => false))) return await stop('click');
    const t1 = Date.now();
    const row = await H.pollRow(() => cal(S.id), r => r.graphic_status === 'Approved', POLL);
    if (!row || row.graphic_status !== 'Approved') return await stop('save');
    await H.sleep(4000);   // an approval that lands and is then taken back is a failure
    const held = cal(S.id);
    if (!held || held.graphic_status !== 'Approved') return await stop('hold');
    if (size === 'computer') out.ms = Date.now() - t1;
    return '';
  } finally { await cctx.close(); }
}

// openClient(page, view): navigates a fresh page to the test client's link
// ('sample-reviews' = an old Samples link, 'calendar' = today's).
// Returns { ok, step, size, thumb, landedMs, cards, ms, restored, staffErrors, clientErrors }.
async function nativeSampleRoundTrip({ browser, origin, openClient, roleKey, actor, guard, shot }) {
  const out = { ok: false, step: 'target', size: '', thumb: { imgs: 0, drawn: 0 }, landedMs: null, cards: 0, ms: null, restored: false, staffErrors: 0, clientErrors: 0 };
  const S = findNativeSample();
  if (!S) return out;
  const before = S.graphic_status;
  const staff = await staffSignIn(browser, origin, roleKey, actor);
  // Signing in opens Today, which reads other clients' trial versions by POST, and the guard takes any such POST for a
  // write. Nothing was pressed there: leave it, then every page from here on is opened with the guard already in place.
  await staff.page.goto('about:blank');
  if (guard) await guard(staff.page);
  try {
    if (!staff.ok) { out.step = 'sign-in'; return out; }
    for (const size of Object.keys(SIZES)) {
      out.size = size; out.step = 'send';
      const r1 = await setPartFromSheet(staff.page, origin, S.id, 'graphic', 'Client Approval');
      const sent = r1 === 'ok' && await H.pollRow(() => cal(S.id), r => r.graphic_status === 'Client Approval', POLL);
      if (!sent || sent.graphic_status !== 'Client Approval') return out;
      out.step = await clientApproves({ browser, size, S, openClient, guard, shot, out });
      if (out.step) return out;
    }
    out.ok = true;
  } finally {
    // Put it back from the same sheet, whatever happened above.
    try {
      const now = cal(S.id);
      if (staff.ok && now && now.graphic_status !== before) {
        const r = await setPartFromSheet(staff.page, origin, S.id, 'graphic', before);
        await H.pollRow(() => cal(S.id), x => x.graphic_status === before, POLL);
        out.restored = r === 'ok' && (cal(S.id) || {}).graphic_status === before;
      } else out.restored = !!now && now.graphic_status === before;
    } catch { out.restored = false; }
    out.staffErrors = (staff.page && staff.page._errs || []).length;
    await staff.ctx.close();
  }
  return out;
}

module.exports = { nativeSampleRoundTrip, findNativeSample, staffSignIn };

'use strict';
/*
 * The Alfred Review status behind the runtime switch alfred_review_staff ({ "staff": [...] } or { "all": true }).
 *
 * Switch off (no row, or somebody else named): the status menus do not offer Alfred Review and the SMM's approve
 * goes to Kasper Approval, exactly as before. A card already at Alfred Review keeps its name and rank for everyone.
 * Switch on: Alfred Review sits between For SMM Approval and Kasper Approval on the menu, the SMM's approve goes to
 * Alfred Review (and a part already at Alfred Review goes on to Kasper Approval), an explicit "client" or "approved"
 * stays what it was, and a trial card still goes straight to Kasper.
 * Everywhere: the overall status ranks Alfred Review between SMM and Kasper; Kasper's list never holds an Alfred
 * Review part; the native (Production) word alfred_review maps to Alfred Review both ways.
 * Fully offline, fictional client and cards.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet } = require('../qa/calendar-scroll-perf/measure.js');

const failures = [];
let checks = 0;
const expect = (v, m) => { if (!v) { failures.push(m); console.error('FAIL  ' + m); } else { checks++; } };

const probe = page => page.evaluate(() => ({
  menu: (() => { const el = document.createElement('div'); return null; })(),
  statuses: CAL_STATUSES.slice(),
  priority: CAL_PRIORITY,
  toKasperFromSmm: _calSmmApproveTo('kasper', 'For SMM Approval', null),
  toKasperDefault: _calSmmApproveTo(undefined, 'Tweaks Needed', null),
  fromAlfred: _calSmmApproveTo('kasper', 'Alfred Review', null),
  toClient: _calSmmApproveTo('client', 'For SMM Approval', null),
  toApproved: _calSmmApproveTo('approved', 'For SMM Approval', null),
  listOff: svAlfredStatusList(CAL_STATUSES).includes('Alfred Review'),
  on: svAlfredReviewOn(),
  overall: computeOverallStatus({ video_status: 'Alfred Review', graphic_status: 'Kasper Approval', caption_status: 'Approved' }),
  overallSmm: computeOverallStatus({ video_status: 'Alfred Review', graphic_status: 'For SMM Approval', caption_status: 'Approved' }),
  norm: _calNormStatus('for alfred review'),
  native: _calMapNativeStatusStrict('alfred_review', 'calendar'),
  linear: _calMapLinearStatus('Alfred review'),
  prodStatus: _writeUiNativeStatus('Alfred Review'),
}));

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  try {
    for (const [label, flags, on] of [['no switch row', {}, false], ['someone else named', { alfred_review_staff: { staff: ['somebody-else'] } }, false], ['switch on for all staff', { alfred_review_staff: { all: true } }, true]]) {
      const { ctx, page, errors } = await openSheet(browser, origin, 3, { flags });
      try {
        await page.waitForFunction(() => typeof svAlfredReviewOn === 'function' && svRsFlagsLoaded && svRsFlagsLoaded(), null, { timeout: 20000 }).catch(() => {});
        await page.waitForTimeout(800);
        const r = await probe(page);
        expect(r.on === on, `${label}: switch reads ${on}`);
        expect(r.listOff === on, `${label}: the status menu list ${on ? 'has' : 'lacks'} Alfred Review`);
        expect(r.statuses.indexOf('Alfred Review') === r.statuses.indexOf('For SMM Approval') + 1 && r.statuses.indexOf('Kasper Approval') === r.statuses.indexOf('Alfred Review') + 1, `${label}: Alfred Review sits between SMM and Kasper`);
        expect(r.toKasperFromSmm === (on ? 'Alfred Review' : 'Kasper Approval'), `${label}: SMM approve from For SMM Approval goes to ${on ? 'Alfred Review' : 'Kasper Approval'} (got ${r.toKasperFromSmm})`);
        expect(r.toKasperDefault === (on ? 'Alfred Review' : 'Kasper Approval'), `${label}: default approve after tweaks (got ${r.toKasperDefault})`);
        expect(r.fromAlfred === 'Kasper Approval', `${label}: approving a part already at Alfred Review goes to Kasper (got ${r.fromAlfred})`);
        expect(r.toClient === 'Client Approval' && r.toApproved === 'Approved', `${label}: explicit client and approved routes are unchanged`);
        expect(r.overall === 'Alfred Review' && r.overallSmm === 'For SMM Approval', `${label}: overall status ranks Alfred between SMM and Kasper (${r.overall}, ${r.overallSmm})`);
        expect(r.norm === 'Alfred Review' && r.native === 'Alfred Review' && r.linear === 'Alfred Review' && r.prodStatus === 'alfred_review', `${label}: status words map (${r.norm}, ${r.native}, ${r.linear}, ${r.prodStatus})`);
        expect(errors.length === 0, `${label}: no page errors ${errors.join(' | ')}`);
      } finally { await ctx.close(); }
    }
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(`\n${failures.length} check(s) failed`); process.exit(1); }
  console.log(`alfred-review-switch: ${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });

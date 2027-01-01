require('./helpers/closed-browser');
'use strict';
/*
 * A post archived while Kasper has it open stays archived when he answers it, and his note is still saved.
 * His save was refused as stale, read the card again and sent it with an overall status worked out from the parts,
 * which took it out of the archive. Real browser, fully offline, the shared mocked backend with fictional cards.
 * PHONE_NEW_ENGINE=webkit runs it in WebKit. Run: node test/kasper-archived-card-browser.js
 */
const playwright = require('playwright');
const { createEnv, sleep, SLUG } = require('../docs/syncview-design/tests/lost-work-lib.js');
// Never run with a browser that can reach outside this computer.
if (!playwright.chromium.closedBrowser || !playwright.webkit.closedBrowser) { console.error('the test browser is not closed'); process.exit(1); }

const failures = [];
let checks = 0;
function ok(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

async function review() {
  const S = await createEnv({ cardWrite: true, engine: process.env.PHONE_NEW_ENGINE || 'chromium', context: { viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true } });
  const at = '2026-10-01T09:00:00.000Z', parts = ['video', 'graphic', 'caption'];
  S.cards.length = 0; S.deliv.length = 0;
  const card = { id: 'k01', client: SLUG, name: 'Post one', status: 'Kasper Approval', order_index: 1, updated_at: at, scheduled_date: '2026-11-02', title_status: '', name_set: true,
    asset_url: 'https://example.invalid/video.mp4', thumbnail_url: 'https://example.invalid/t.jpg', caption: 'A caption.', platforms: 'instagram', video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]',
    comments: [], graphic_comments: [], caption_comments: [], title_comments: [], video_deliverable_id: 'dv_k01', graphic_deliverable_id: 'dg_k01' };
  parts.forEach(c => { card[c + '_status'] = 'Kasper Approval'; card[c + '_status_at'] = at; });
  S.cards.push(card);
  for (const [id, team, kind] of [['dv_k01', 'video', 'video'], ['dg_k01', 'graphics', 'graphic']]) S.deliv.push({ id, identifier: kind.slice(0, 3).toUpperCase() + '-1', raw_project_id: 'proj1', client_slug: SLUG, team, kind, title: card.name, status: 'kasper_approval', status_at: at, assignee_id: null, due_date: null, origin: 'calendar', card_id: 'k01', batch_id: 'b1', brief: '', created_at: at, updated_at: at });
  const errors = [];
  const page = await S.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => { try { localStorage.setItem('sv-phone-ui', 'new'); } catch (e) {} });
  await page.goto(S.origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof navTo === 'function' && typeof _syncviewStaffCan === 'function' && typeof showNotify === 'function' && document.querySelector('#svp'), null, { timeout: 30000 });
  await sleep(800);
  await page.evaluate(() => { _syncviewStaffIdentityVerified = true; navTo('kasper'); });
  const button = t => page.locator(`.svp-rvc:not([inert]) .svp-pair button:has-text("${t}")`);
  await button('Approve').waitFor({ timeout: 30000 });
  await sleep(1500);
  return { S, page, errors, button, row: () => S.cards[0] };
}
const archive = row => Object.assign(row, { status: 'Archived', updated_at: new Date().toISOString() });

async function change() {
  const t = await review();
  await t.button('Ask for a change').tap();
  await t.page.locator('.svp-askc textarea').fill('Trim the first two seconds');
  archive(t.row()); await sleep(1500);
  await t.page.locator('.svp-askc .svp-main1').tap(); await sleep(6000);
  ok(t.row().status === 'Archived', `a change asked on a post archived meanwhile leaves it archived (${t.row().status})`);
  ok(/Trim the first two seconds/.test(JSON.stringify(t.row().video_tweaks)), 'and the note is still saved on it');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.S.close();
}

async function approve() {
  const t = await review();
  archive(t.row()); await sleep(1500);
  await t.button('Approve').tap(); await sleep(6000);
  ok(t.row().status === 'Archived', `an approval of a post archived meanwhile leaves it archived (${t.row().status})`);
  ok(!t.errors.length, `no page errors (${t.errors})`);
  await t.S.close();
}

(async () => {
  for (const part of [change, approve]) { try { await part(); } catch (e) { ok(false, `${part.name}: ${String(e && e.stack || e).slice(0, 600)}`); } }
  console.log(failures.length ? `\n${failures.length} of ${checks} failed` : `\nall ${checks} checks passed`);
  process.exit(failures.length ? 1 : 0);
})();

'use strict';
/* The three review boards (the SMM's Review tab, Kasper's Review Session, the client link) on the repo's review fixture,
   with the trial answered by the same model as the staff walk. */
const path = require('path');
const PW = require('playwright');
const L = require('./lib');
const { serveStatic } = require(path.join(L.REPO, 'docs/syncview-design/tests/prod-test-utils.js'));
const FX = require(path.join(L.REPO, 'test/fixtures/review-stage-fixture.js'));
const ENGINE = process.env.ENGINE || 'chromium';
const W = +(process.env.W || 1440);
const tag = ENGINE.slice(0, 2) + W;
const T0 = new Date(Date.now() - 3600000).toISOString();
let server, origin, browser, R;
async function init() { R = await L.rules(); server = await serveStatic(); origin = 'http://127.0.0.1:' + server.address().port; browser = await PW[ENGINE].launch(); }
async function done() { await browser.close(); server.close(); }
const part = (...st) => Object.assign(R.V.emptyPart(), st.includes('smm') ? { smm_ok_at: T0 } : {}, st.includes('kasper') ? { kasper_ok_at: T0 } : {}, st.includes('client') ? { client_ok_at: T0 } : {});
const all = (...st) => ({ video: part(...st), thumbnail: part(...st), caption: part(...st) });
/* versions: [{ letter, parts, own }] ; mode: smm | kasper | client */
async function board({ mode, cardStatus, versions, scheduled, sw }) {
  const flagValues = { trial_reels_pages: { clients: [FX.SLUG] }, trial_versions_v2: { clients: [FX.SLUG] }, trial_versions_v2_start: { clients: [FX.SLUG] } };
  const t = await FX.open(browser, origin, Object.assign({ stage: mode, flags: 'on', flagValues, linkedParts: true, width: W, height: W < 600 ? 844 : 900 }, mode !== 'client' ? { staff: FX.STAFF } : {}));
  t.state.cards.forEach((c) => { const s = c.id === 'rs1' ? cardStatus : 'Approved'; c.status = s; c.video_status = s; c.graphic_status = s; c.caption_status = s; });
  const card = t.state.cards.find((c) => c.id === 'rs1');
  const io = { postId: 'rs1', slug: FX.SLUG, card: () => card, mainLink: () => String(card.asset_url || '') };
  const M = L.trialModel(R, io);
  M.enabled = true; Object.assign(M.sw, sw || {}); if (scheduled) M.sw.scheduled_at = T0;
  M.versions = versions.map((v, i) => M.row(v.letter, i === 0 ? card.asset_url : L.LINK(v.letter), Object.assign({ parts: v.parts, updated_at: T0 },
    v.own ? { thumbnail_url: 'https://media.fixture.test/poster-l.png', caption: 'Version ' + v.letter + ' own words, fixture.' } : {}, v.extra || {})));
  t.M = M; t.errors2 = [];
  t.page.on('pageerror', (e) => t.errors2.push(String(e && e.message || e).slice(0, 300)));
  await t.ctx.route('**/functions/v1/trial-reels', (route) => M.handle(route, mode === 'client' ? 'client' : 'staff'));
  if (mode === 'client') await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: FX.CLIENT, v: 'calendar', t: FX.TOKEN }), { waitUntil: 'domcontentloaded' });
  else if (mode === 'kasper') {
    await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
    await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
    await t.page.evaluate((name) => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, FX.CLIENT);
  } else {
    await t.page.goto(origin + '/index.html?v=calendar', { waitUntil: 'domcontentloaded' });
    await t.page.waitForFunction(() => typeof _calSavePins === 'function' && typeof navTo === 'function', null, { timeout: 30000 });
    await t.page.evaluate((name) => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} _calSavePins([name]); calState.client = name; navTo('calendar'); }, FX.CLIENT);
    await t.page.waitForFunction(() => typeof calState === 'object' && !calState.loading && (calState.posts || []).length > 0, null, { timeout: 30000 });
    await t.page.evaluate(() => onCalViewChange('smmreview'));
  }
  await t.page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); return !!(h && !h.hidden && h.shadowRoot && h.shadowRoot.textContent.length > 20); }, null, { timeout: 30000 }).catch(() => {});
  await L.sleep(3000);
  return t;
}
const text = (t) => t.page.evaluate(() => { const h = document.getElementById('svReviewStage'); if (!h || !h.shadowRoot) return '(no stage) ' + document.body.innerText.replace(/\s+/g, ' ').slice(0, 300); const r = h.shadowRoot; const out = []; const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) { const el = c.parentElement; if (el && el.getClientRects().length && el.tagName !== 'STYLE' && c.textContent.trim()) out.push(c.textContent.trim()); } else if (c.nodeType === 1 && c.tagName !== 'STYLE' && c.tagName !== 'SCRIPT') walk(c); } }; walk(r); return out.join(' | ').replace(/\s+/g, ' '); });
const buttons = (t) => t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; return [...r.querySelectorAll('button,[role=button],a[href],textarea,input')].filter((b) => b.getClientRects().length).map((b) => { const d = Object.entries(b.dataset).map(([k, v]) => k + '=' + v).join(','); return (b.tagName.toLowerCase() + (b.id ? '#' + b.id : '') + '.' + String(b.className).split(' ')[0] + '[' + d + '] "' + (b.getAttribute('aria-label') || b.textContent || b.placeholder || '').replace(/\s+/g, ' ').trim().slice(0, 60) + '"' + (b.disabled ? ' (off)' : '') + (b.getAttribute('aria-pressed') === 'true' ? ' (on)' : '')); }); });
const click = async (t, sel, nth) => { const ok = await t.page.evaluate(([s, n]) => { const r = document.getElementById('svReviewStage').shadowRoot; const els = [...r.querySelectorAll(s)].filter((b) => b.getClientRects().length); const el = els[n || 0]; if (!el) return false; el.scrollIntoView({ block: 'center' }); return true; }, [sel, nth || 0]); if (!ok) return false; await L.sleep(150); await t.page.locator('#svReviewStage').locator(sel).locator('visible=true').nth(nth || 0).click({ timeout: 5000 }).catch(async () => { await t.page.evaluate(([s, n]) => { const r = document.getElementById('svReviewStage').shadowRoot; [...r.querySelectorAll(s)].filter((b) => b.getClientRects().length)[n || 0].click(); }, [sel, nth || 0]); }); await L.sleep(900); return true; };
const calls = (t, n) => JSON.stringify(t.M.calls.slice(n || 0).map((c) => [c.action, c.kind, c.letter, c.part, c.stage, c.note, c.needs_client].filter((x) => x !== undefined).join(':')));
const wide = (t) => t.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
module.exports = { init, done, board, part, all, text, buttons, click, calls, wide, tag, W, ENGINE, shot: L.shot, sleep: L.sleep, FX };

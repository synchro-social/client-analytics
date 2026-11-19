'use strict';
const L = require('./lib');
const C = '.cal-card[data-pid="p_t1"]';
const ENGINE = process.env.ENGINE || 'chromium';
const W = +(process.env.W || 1440), H = W < 600 ? 844 : 900;
const tag = ENGINE.slice(0, 2) + W;
const btns = (page, root) => page.evaluate((root) => { let c; if (root) c = [...document.querySelectorAll(root)].filter((x) => x.getClientRects().length).pop(); else { const cs = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((c) => c.offsetParent); c = cs[cs.length - 1]; } if (!c) return ['(none)'];
  return [...c.querySelectorAll('button,[role=button],[role=menuitem],a,input,textarea,[contenteditable=true]')].filter((b) => b.getClientRects().length).map((b) => (b.tagName.toLowerCase() + '.' + String(b.className).split(' ').slice(0, 2).join('.') + ' "' + (b.getAttribute('aria-label') || b.getAttribute('title') || b.getAttribute('placeholder') || b.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 90) + '"' + (b.disabled ? ' (off)' : ''))); }, root || null);
const vis = (page, sel) => page.locator(sel).locator('visible=true').last();
const log = (...a) => console.log(...a);
async function start(opts) {
  if (opts && opts.seed) { const sd = opts.seed; opts = Object.assign({}, opts, { pre: (E) => seed(E, sd, opts.seedOpts) }); }
  const E = await L.staffEnv(Object.assign({ engine: ENGINE }, opts || {}));
  if (opts && opts.pre) await opts.pre(E);
  const page = await E.open(W, H, opts && opts.view);
  if (W < 600 && !(opts && opts.view)) { await page.getByText(E.card.name).first().click().catch(() => {}); await L.sleep(1200); }
  return { E, page };
}
/* Seed versions straight into the model (as if added earlier), then reload the page. */
function seed(E, letters, o) {
  o = o || {};
  E.M.enabled = true;
  const okP = () => Object.assign(E.R.V.emptyPart(), { smm_ok_at: new Date().toISOString(), kasper_ok_at: new Date().toISOString(), client_ok_at: new Date().toISOString() });
  E.M.versions = letters.map((l, i) => E.M.row(l, L.LINK(l), { parts: o.approved ? { video: okP(), thumbnail: okP(), caption: okP() } : E.R.V.startParts({ first: i === 0, card: E.card, current: { video: L.LINK(l), thumbnail: E.card.thumbnail_url, caption: (E.card.caption || '') + '|' } }) }));
}
const tab = async (page, l) => { const t = page.locator(C + ' .trl-tabs .trl-tab:not(.trl-tab-add)').locator('visible=true').filter({ hasText: new RegExp('^' + l + '(Trial)?$') }).last(); await t.click(); await L.sleep(600); };
const menuItems = (page) => page.evaluate(() => [...document.querySelectorAll('.cal-fld-status-menu, .trl-strip-pop')].filter((m) => m.getClientRects().length).map((m) => [...m.querySelectorAll('button,[role=menuitem]')].map((b) => b.innerText.replace(/\s+/g, ' ').trim() + (b.disabled ? ' (off' + (b.getAttribute('data-tip') ? ': ' + b.getAttribute('data-tip') : '') + ')' : '')).join(' | ') + ' ## ' + m.innerText.replace(/\s+/g, ' ').slice(0, 300)));
const strip = async (page) => { await page.evaluate(() => { try { _calCloseStatusMenu(); } catch (e) {} const b = [...document.querySelectorAll('.cal-card[data-pid="p_t1"] .trl-strip-menu')].filter((x) => x.getClientRects().length).pop(); if (b) b.scrollIntoView({ block: 'center' }); }); await L.sleep(300); await vis(page, C + ' .trl-strip-menu').click(); await L.sleep(450); };
const dismiss = async (page, yes) => { if (await page.locator('#confirmOverlay.active').count()) { await page.click(yes === false ? '#confirmNo' : '#confirmYes').catch(() => {}); await L.sleep(500); } };
const die = (e) => { console.error(String(e && e.message || e).split('\n').slice(0, 6).join('\n')); process.exit(1); };
module.exports = Object.assign({ dismiss, die, C, ENGINE, W, H, tag, btns, vis, log, start, seed, tab, menuItems, strip }, L);

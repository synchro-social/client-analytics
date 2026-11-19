'use strict';
const { staffEnv, shot, cardText, seen, sleep, LINK } = require('./lib');
const ENGINE = process.env.ENGINE || 'chromium';
const W = +(process.env.W || 1440), H = W < 600 ? 844 : 900;
const tag = ENGINE.slice(0, 2) + W;
const C = '.cal-card[data-pid="p_t1"]';
const btns = (page, root) => page.evaluate((root) => { let c; if (root) c = [...document.querySelectorAll(root)].filter((x) => x.getClientRects().length).pop(); else { const cs = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((c) => c.offsetParent); c = cs[cs.length - 1]; } if (!c) return ['(none)'];
  return [...c.querySelectorAll('button,[role=button],a,input,textarea,[contenteditable=true]')].filter((b) => b.getClientRects().length).map((b) => (b.tagName.toLowerCase() + '.' + String(b.className).split(' ').slice(0, 2).join('.') + ' "' + (b.getAttribute('aria-label') || b.getAttribute('title') || b.getAttribute('placeholder') || b.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 70) + '"' + (b.disabled ? ' (off)' : ''))); }, root || null);
const log = (...a) => console.log(...a);
(async () => {
  const E = await staffEnv({ engine: ENGINE });
  const page = await E.open(W, H);
  const vis = (sel) => page.locator(sel).locator('visible=true').last();
  if (W < 600) { await page.getByText(E.card.name).first().click().catch(() => {}); await sleep(1200); }
  await vis(C + ' .trl-sw-slot').click(); await sleep(1500);
  // + : first add
  await vis(C + ' .trl-tab-add').click(); await sleep(600);
  log('PLUS1', JSON.stringify(await seen(page)));
  await shot(page, '03-plus-menu-' + tag);
  const paste = page.locator('.trl-add-item', { hasText: 'Paste a link' });
  if (await paste.count()) { await paste.click(); await sleep(500); }
  log('after paste pick:', await btns(page));
  await shot(page, '04-paste-field-' + tag);
  const inp = vis(C + ' input.trl-in, ' + C + ' .trl-add input, ' + C + ' input[placeholder*="link" i]');
  log('input count', await inp.count(), await inp.getAttribute('placeholder').catch(() => ''));
  // bad link first
  await inp.fill('not a link'); await inp.press('Enter'); await sleep(900);
  log('BAD LINK:', await cardText(page), JSON.stringify(await seen(page)));
  await shot(page, '05-bad-link-' + tag);
  const inp2 = vis(C + ' input.trl-in, ' + C + ' .trl-add input, ' + C + ' input[placeholder*="link" i]');
  await inp2.fill('https://www.youtube.com/watch?v=abc'); await inp2.press('Enter'); await sleep(900);
  log('WRONG HOST:', await cardText(page), JSON.stringify((await seen(page)).seen));
  await shot(page, '05b-wrong-host-' + tag);
  const inp3 = vis(C + ' input.trl-in, ' + C + ' .trl-add input, ' + C + ' input[placeholder*="link" i]');
  await inp3.fill(LINK('A')); await inp3.press('Enter'); await sleep(900);
  log('SAME LINK AS A:', await cardText(page), JSON.stringify((await seen(page)).seen));
  await shot(page, '05c-same-link-' + tag);
  const inp4 = vis(C + ' input.trl-in, ' + C + ' .trl-add input, ' + C + ' input[placeholder*="link" i]');
  await inp4.fill(LINK('B')); await inp4.press('Enter'); await sleep(1500);
  log('ADDED B:', await cardText(page));
  log(await btns(page));
  await shot(page, '06-added-b-' + tag);
  // folder import
  await vis(C + ' .trl-tab-add').click(); await sleep(500);
  await page.locator('.trl-add-item').last().click(); await sleep(800);
  log('IMPORT OPEN:', JSON.stringify(await seen(page)));
  await shot(page, '07-import-open-' + tag);
  log(await page.evaluate(() => [...document.querySelectorAll('[class*="trl-imp"]')].filter((e) => e.getClientRects().length).slice(0, 3).map((e) => e.className + ' :: ' + e.innerText.replace(/\s+/g, ' ').slice(0, 300))));
  log('calls', JSON.stringify(E.M.calls.map((c) => c.action + ':' + (c.link || c.letter || ''))), 'errors', E.errors);
  await E.S.close();
})().catch(require('./common').die);

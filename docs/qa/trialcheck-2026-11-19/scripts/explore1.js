'use strict';
const { staffEnv, shot, cardText, seen, sleep } = require('./lib');
const ENGINE = process.env.ENGINE || 'chromium';
const W = +(process.env.W || 1440), H = W < 600 ? 844 : 900;
const tag = ENGINE.slice(0, 2) + W;
const btns = (page) => page.evaluate(() => { const cs = [...document.querySelectorAll('.cal-card[data-pid="p_t1"]')].filter((c) => c.offsetParent); const c = cs[cs.length - 1]; if (!c) return [];
  return [...c.querySelectorAll('button,[role=button],a,input,textarea,[contenteditable=true]')].filter((b) => b.getClientRects().length).map((b) => (b.tagName.toLowerCase() + '.' + String(b.className).split(' ').slice(0, 2).join('.') + ' "' + (b.getAttribute('aria-label') || b.getAttribute('title') || b.getAttribute('placeholder') || b.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 50) + '"' + (b.disabled ? ' (off)' : ''))); });
(async () => {
  const E = await staffEnv({ engine: ENGINE });
  const page = await E.open(W, H);
  if (W < 600) { await page.getByText(E.card.name).first().click().catch(() => {}); await sleep(1200); }
  console.log('CARD0:', await cardText(page));
  console.log(await btns(page));
  await shot(page, '01-off-' + tag);
  await page.locator('.cal-card[data-pid="p_t1"] .trl-sw-slot').last().click();
  await sleep(1500);
  console.log('after switch:', JSON.stringify(await seen(page)));
  console.log('CARD1:', await cardText(page));
  console.log(await btns(page));
  await shot(page, '02-on-' + tag);
  console.log('calls', JSON.stringify(E.M.calls), 'errors', E.errors);
  await E.S.close();
})().catch(require('./common').die);

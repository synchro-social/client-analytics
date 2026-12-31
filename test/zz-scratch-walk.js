require('./helpers/closed-browser');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const m = require('../qa/calendar-scroll-perf/measure.js');
const PAGES = ['today','calendar','linear','production','workload','tiktok-upload','samples','templates','filming-plans','time-off','messages','smm-weekly-report','smm-weekly-reports','client-credentials','leads','staff-onboarding','home','kasper'];
(async () => {
  const server = await serveStatic(); const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const W = +(process.env.W||1440), H = +(process.env.H||800), DARK = !!process.env.DARK;
  const { page, errors, ctx } = await m.openSheet(browser, origin, 40, { width: W, height: H });
  if (DARK) { await page.evaluate(() => localStorage.setItem('syncview_theme','dark')); await page.reload(); await page.waitForTimeout(2500); }
  const out = [];
  for (const p of PAGES) {
    try {
    await page.evaluate(p => navTo(p), p);
    await page.waitForTimeout(1800);
    const info = await page.evaluate(() => {
      const c = document.getElementById('content');
      const vis = el => { const r = el.getBoundingClientRect(); return r.width>1 && r.height>1 && (!el.checkVisibility || el.checkVisibility({opacityProperty:true,visibilityProperty:true})); };
      const h = [...document.querySelectorAll('h1,h2,[class*="title"]')].filter(e => vis(e) && e.getBoundingClientRect().top < 230 && e.textContent.trim().length < 40 && !e.closest('header,nav'))[0];
      const hs = h && getComputedStyle(h); const hr = h && h.getBoundingClientRect();
      const cut = [...document.querySelectorAll('body *')].filter(e => vis(e) && e.children.length===0 && e.textContent.trim() && e.scrollWidth > e.clientWidth+1 && getComputedStyle(e).overflow!=='visible' && getComputedStyle(e).textOverflow!=='ellipsis').slice(0,5).map(e=>e.className+':'+e.textContent.trim().slice(0,30));
      return { title: h ? `${h.textContent.trim().slice(0,30)} ${hs.fontSize}/${hs.fontWeight} @${Math.round(hr.left)},${Math.round(hr.top)}` : '-', overX: document.documentElement.scrollWidth - innerWidth, cut, nav: location.pathname };
    });
    out.push([p, info]);
    await page.screenshot({ path: `/tmp/shots/${p}-${W}${DARK?'-d':''}.png` });
    } catch (e) { out.push([p, e.message.slice(0,150)]); }
  }
  console.log(out.map(x=>JSON.stringify(x)).join('\n')); console.log([...new Set(errors)].slice(0,8));
  await browser.close(); server.close();
})();

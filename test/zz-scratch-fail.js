require('./helpers/closed-browser');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const m = require('../qa/calendar-scroll-perf/measure.js');
const PAGES = ['today','calendar','linear','production','workload','tiktok-upload','samples','templates','filming-plans','time-off','messages','smm-weekly-reports','client-credentials','leads','staff-onboarding','kasper'];
(async () => {
  const server = await serveStatic(); const browser = await chromium.launch();
  for (const p of PAGES) {
    const { page, ctx } = await m.openSheet(browser, `http://127.0.0.1:${server.address().port}`, 5, {});
    const asks = {};
    await page.route(u => !u.toString().startsWith('http://127.0.0.1'), async r => { const req = r.request(); if (req.method()==='OPTIONS') return r.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}}); if (/key-verify|staff-usage/.test(req.url())) return r.fallback(); const k = req.url().replace(/\?.*/,'').split('/').slice(-1)[0]; asks[k]=(asks[k]||0)+1; await new Promise(x=>setTimeout(x,150)); return r.fulfill({status:500,headers:{'access-control-allow-origin':'*'},contentType:'application/json',body:'{}'}); });
    if (p==='calendar') await page.reload(); else await page.evaluate(p => navTo(p), p);
    await page.waitForTimeout(12000);
    const st = await page.evaluate(() => [...document.querySelectorAll('[class*="skeleton"],[class*="skel-"],[class*="-skel"]')].filter(el => { const r = el.getBoundingClientRect(); return r.width&&r.height&&r.top<innerHeight&&el.checkVisibility({opacityProperty:true,visibilityProperty:true}); }).length);
    console.log(p, 'greys after 12s:', st, 'asks:', JSON.stringify(Object.entries(asks).filter(e=>e[1]>2)));
    await page.screenshot({ path: `/tmp/shots/fail-${p}.png` }); await ctx.close();
  }
  await browser.close(); server.close();
})();

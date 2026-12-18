'use strict';
/*
 * One tip per hover (Sidney, 15 Dec: "I don't want any browser-hover repetition"). His screenshot: on a Production
 * batch page the "Missing" asset label showed the app's styled tip AND the browser's own plain tooltip, because the
 * label carried both data-prod-tip and title. The browser paints its tooltip from the nearest `title` on the hovered
 * element or any parent, so the rule checked here is: whenever a styled tip is on screen, nothing from the hovered
 * element up to the page carries a `title`; leaving keeps the hint and never restores a native tooltip.
 * Fully offline, in a real browser: every Production tip target on the list and on a batch page, every shared-tip
 * target on the Calendar, plus the two shapes that used to double (a titled tip target in Production, and a
 * styled tip inside a titled parent).
 */
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }

// Titles on the hovered element and every parent, right now.
const chainTitles = (page, sel, i) => page.evaluate(([s, n]) => {
  const out = [];
  for (let el = document.querySelectorAll(s)[n]; el && el.nodeType === 1; el = el.parentElement) if (el.hasAttribute('title')) out.push(el.tagName + '.' + el.className);
  return out;
}, [sel, i]);
const tipShown = (page) => page.evaluate(() => {
  const g = document.getElementById('globalTooltip');
  const p = document.getElementById('prodTip');
  return !!(g && g.isConnected && g.textContent.trim()) || !!(p && p.classList.contains('show'));
});

async function sweep(page, sel0, label, limit) {
  let sel = sel0;

  // Number the targets first: a hover takes `title` off, which would shift a live [title] list under the loop.
  const n = await page.evaluate((s) => {
    document.querySelectorAll('[data-sweep-i]').forEach((el) => el.removeAttribute('data-sweep-i'));
    const all = document.querySelectorAll(s);
    all.forEach((el, k) => el.setAttribute('data-sweep-i', String(k)));
    return all.length;
  }, sel);
  sel = '[data-sweep-i]';
  let checked = 0, shown = 0;
  const bad = [];
  for (let i = 0; i < n && checked < limit; i++) {
    const box = await page.evaluate(([s, k]) => {
      const el = document.querySelectorAll(s)[k];
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return null;
      const x = r.left + Math.min(r.width / 2, 6), y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      return hit && (hit === el || el.contains(hit)) ? { x, y } : null;
    }, [sel, i]);
    if (!box) continue;
    await page.mouse.move(box.x, box.y);
    await sleep(450);
    checked++;
    if (!(await tipShown(page))) continue;
    shown++;
    const t = await chainTitles(page, sel, i);
    if (t.length) bad.push(i + ': ' + t.join(' > '));
    await page.mouse.move(2, 2);
    await sleep(60);
  }
  ok(checked > 0 && shown > 0, label + ': hovered ' + checked + ' tip targets, ' + shown + ' showed a styled tip');
  ok(!bad.length, label + ': no browser tooltip title left while a styled tip shows' + (bad.length ? ' (' + bad.slice(0, 5).join('; ') + ')' : ''));
}

(async () => {
  const S = await createEnv();
  try {
    // 1. Production list and a batch page: every data-prod-tip target.
    const page = await S.newPage();
    await page.setViewportSize({ width: 1440, height: 900 });
    await S.openProduction(page);
    ok(!await page.locator('[title]').count(), 'Production initially has no native tooltips');
    await sweep(page, '[data-prod-tip]', 'Production list', 60);

    // The exact shape from the screenshot: a titled tip target. Hover permanently converts the legacy title.
    const made = await page.evaluate(() => {
      const root = document.getElementById('prodRoot');
      const host = root.querySelector('.prod-view') || root;
      const s = document.createElement('span');
      s.id = 'fxDouble';
      s.className = 'prod-asset-state';
      s.setAttribute('title', 'Not provided yet');
      s.setAttribute('data-prod-tip', 'Not provided yet');
      s.textContent = 'Missing';
      s.style.cssText = 'position:fixed;left:300px;top:300px;z-index:99999;padding:6px;background:#333;color:#fff';
      host.appendChild(s);
      return true;
    });
    ok(made, 'fixture: titled Production tip target placed');
    await page.mouse.move(310, 310);
    await sleep(500);
    ok(await page.evaluate(() => document.getElementById('prodTip').classList.contains('show')), 'titled Production label: the styled tip shows');
    ok(!(await page.evaluate(() => document.getElementById('fxDouble').hasAttribute('title'))), 'titled Production label: its title is set aside while hovered');
    await page.mouse.move(2, 2);
    await sleep(80);
    ok(await page.evaluate(() => !document.getElementById('fxDouble').hasAttribute('title') && document.getElementById('fxDouble').getAttribute('data-prod-tip') === 'Not provided yet'), 'titled Production label: leaving keeps only the branded hint');

    // A batch page.
    await page.evaluate(() => _prodOpenBatch('b1'));
    await sleep(1200);
    await sweep(page, '[data-prod-tip]', 'Production batch page', 40);
    ok(!page.errors.length, 'Production: no page errors' + (page.errors.length ? ' (' + page.errors[0] + ')' : ''));
    await page.close();

    // 2. Calendar: every shared-tip target, and a styled tip inside a titled parent.
    const cal = await S.newPage();
    await cal.setViewportSize({ width: 1440, height: 900 });
    await S.openCalendar(cal);
    ok(!await cal.locator('[title]').count(), 'Calendar initially has no native tooltips');
    await sweep(cal, '[data-tip]', 'Calendar', 60);
    await cal.evaluate(() => {
      const p = document.createElement('div');
      p.id = 'fxParent';
      p.setAttribute('title', 'Parent says this');
      p.style.cssText = 'position:fixed;left:400px;top:400px;z-index:99999;padding:20px;background:#444';
      const c = document.createElement('button');
      c.id = 'fxChild';
      c.setAttribute('data-tip', 'Child tip');
      c.textContent = 'child';
      p.appendChild(c);
      document.body.appendChild(p);
    });
    const r = await cal.evaluate(() => { const b = document.getElementById('fxChild').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
    await cal.mouse.move(r.x, r.y);
    await sleep(300);
    ok(await cal.evaluate(() => { const g = document.getElementById('globalTooltip'); return !!(g && g.isConnected && g.textContent === 'Child tip'); }), 'titled parent: the inner styled tip shows');
    ok(!(await cal.evaluate(() => document.getElementById('fxParent').hasAttribute('title'))), 'titled parent: the parent title is set aside while the inner tip shows');
    await cal.mouse.move(2, 2);
    await sleep(80);
    ok(await cal.evaluate(() => !document.getElementById('fxParent').hasAttribute('title') && document.getElementById('fxParent').getAttribute('data-tip') === 'Parent says this'), 'titled parent: leaving keeps only the branded hint');
    // A plain titled control with no other tip keeps working through the shared layer.
    await cal.evaluate(() => {
      const b = document.createElement('button');
      b.id = 'fxPlain';
      b.setAttribute('title', 'Plain title');
      b.textContent = 'plain';
      b.style.cssText = 'position:fixed;left:600px;top:400px;z-index:99999;padding:10px';
      document.body.appendChild(b);
    });
    const q = await cal.evaluate(() => { const b = document.getElementById('fxPlain').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
    await cal.mouse.move(q.x, q.y);
    await sleep(300);
    ok(await cal.evaluate(() => { const g = document.getElementById('globalTooltip'); return !!(g && g.isConnected && g.textContent === 'Plain title') && !document.getElementById('fxPlain').hasAttribute('title'); }), 'plain titled control: the shared tip shows its title and the browser one is off');
    await cal.mouse.move(2, 2);
    await sleep(80);
    ok(await cal.evaluate(() => !document.getElementById('fxPlain').hasAttribute('title') && document.getElementById('fxPlain').getAttribute('data-tip') === 'Plain title'), 'plain titled control: leaving keeps only the branded hint');
    ok(!cal.errors.length, 'Calendar: no page errors' + (cal.errors.length ? ' (' + cal.errors[0] + ')' : ''));
  } finally {
    await S.close();
  }
  console.log('\n' + passed + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

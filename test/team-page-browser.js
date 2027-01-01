'use strict';
require('./helpers/closed-browser');
/*
 * THE STAFF-ONLY TEAM PAGE (/team), in a real browser, fully offline. 2026-12-11.
 *
 * Serves the repository the way the site is published (scripts/pages-site.js), answers the
 * key-verify function locally, and proves on desktop and phone:
 *   - /team and /team/ load with no console errors and no failed requests;
 *   - with no SyncView sign-in in the browser, the visitor is sent to SyncView's own sign-in (/) with a
 *     note to come back to /team/, and no chapter, screenshot or video link is ever drawn or asked for;
 *   - a stored key the server refuses also goes to SyncView's sign-in;
 *   - someone signed in to SyncView (the app's stored key, accepted by the server) goes straight in:
 *     the chapters, the menu and the screenshots;
 *   - the video sits in SyncView's client review player (big round play, slim bar) and plays and pauses;
 *   - the onboarding video and the app screenshots are asked of team-media only after the key is accepted,
 *     with that key, and load from the signed links it returns (answered here locally); none of them is in
 *     the site or the repository;
 *   - the only outside requests are the font, the key check and the video link;
 *   - team/ is on the publish allow-list.
 * TEAM_PAGE_SHOTS=<dir> also writes screenshots (TEAM_PAGE_PICTURES=<dir> fills in the real app screenshots) (desktop 1440 and phone 390) for the merge request.
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const site = require('../scripts/pages-site.js');

const VERIFY = 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/key-verify';
const MEDIA = 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/team-media';
const SIGN_BASE = 'https://uzltbbrjidmjwwfakwve.supabase.co/storage/v1/object/sign/syncview-team-media/';
const SIGNED = SIGN_BASE + 'onboarding-720p.mp4?token=test';
const PICTURE = fs.readFileSync(path.join(__dirname, '..', 'team', 's', 'a4.jpg'));
const CLIP = fs.readFileSync(path.join(__dirname, 'fixtures/frameio-viewer-clip.webm'));
const GOOD_KEY = 'test-staff-key';
const SHOTS = process.env.TEAM_PAGE_SHOTS || '';
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

(async () => {
  const media = await import('../supabase/functions/team-media/logic.mjs');
  expect(site.PUBLISHED_DIRS.includes('team'), 'team/ is on the publish allow-list');
  const planned = site.plan().files;
  expect(['team/index.html', 'team/team.js', 'team/team.css', 'team/s/logo.png'].every(f => planned.includes(f)), 'the site build includes the page, its script and styles');
  expect(!planned.some(f => /^team\/(v[0-9]+\/|.*\.mp4$)/.test(f)), 'no app screenshot and no video is in the site or the repository (they live behind the login)');

  // The built site stamps team.js and team.css with a content hash, so a cached old copy is never used after a publish.
  {
    const os = require('node:os'), crypto = require('node:crypto');
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'team-site-'));
    site.build(path.join(out, 'site'));
    const built = fs.readFileSync(path.join(out, 'site', 'team', 'index.html'), 'utf8');
    for (const f of ['team.js', 'team.css']) {
      const v = crypto.createHash('sha256').update(fs.readFileSync(path.join(site.ROOT, 'team', f))).digest('hex').slice(0, 10);
      expect(built.includes('/team/' + f + '?v=' + v + '"'), 'the built page links ' + f + ' with its content hash');
    }
    expect(fs.readFileSync(path.join(site.ROOT, 'team', 'index.html'), 'utf8').includes('"/team/team.js"'), 'the repository page keeps the plain link');
    fs.rmSync(out, { recursive: true, force: true });
  }

  const server = await site.pagesServer(site.ROOT);
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.addInitScript(() => localStorage.setItem('syncview_staff_identity_v1', JSON.stringify({ key: 'k', member: { id: 'm-1', name: 'Test Person' } })));
      await ctx.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.request().url() === VERIFY ? undefined : route.abort());   // the key check never answers
      await page.goto(origin + '/team/', { waitUntil: 'domcontentloaded' });
      expect(await page.locator('.gate .wait i').count() === 3 && !/loading/i.test(await page.locator('#teamRoot').innerText()), 'while the key is checked: grey bars, never the word Loading');
      await ctx.close();
    }
    for (const view of [{ name: 'desktop', width: 1440, height: 900 }, { name: 'phone', width: 390, height: 844, isMobile: true, hasTouch: true }]) {
      console.log('— ' + view.name);
      const ctx = await browser.newContext({ viewport: { width: view.width, height: view.height }, isMobile: !!view.isMobile, hasTouch: !!view.hasTouch, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      const errors = [], foreign = [], failed = [], checks = [], mediaAsks = [];
      page.on('console', m => { if (m.type() === 'error' && !/401/.test(m.text())) errors.push(m.text()); });
      page.on('pageerror', e => errors.push(String(e)));
      page.on('response', r => { if (r.url().startsWith(origin) && r.status() >= 400) failed.push(r.status() + ' ' + r.url()); });
      await ctx.route('**/*', route => {
        const req = route.request(), u = req.url();
        if (u.startsWith(origin)) return route.continue();
        if (u === VERIFY) {
          const body = JSON.parse(req.postData() || '{}');
          checks.push(body);
          const ok = req.headers()['x-syncview-key'] === GOOD_KEY;
          return route.fulfill({
            status: ok ? 200 : 401, contentType: 'application/json',
            body: JSON.stringify(ok ? { ok: true, role: 'smm', member: { id: 'm-1', name: 'Test Person' } } : { ok: false, error: 'key_not_valid' })
          });
        }
        if (u === MEDIA) {
          const ok = req.headers()['x-syncview-key'] === GOOD_KEY;
          mediaAsks.push(ok);
          const asked = media.picturePaths(JSON.parse(req.postData() || '{}').pictures);   // the function's own rule
          const pictures = {};
          for (const p of asked) pictures[p] = SIGN_BASE + p + '?token=test';
          return route.fulfill({ status: ok ? 200 : 401, contentType: 'application/json', body: JSON.stringify(ok ? { ok: true, video: SIGNED, pictures } : { ok: false }) });
        }
        if (u === SIGNED) return process.env.TEAM_PAGE_VIDEO   // TEAM_PAGE_VIDEO=<mp4> shows the real video (for MR pictures only)
          ? route.fulfill({ status: 200, contentType: 'video/mp4', body: fs.readFileSync(process.env.TEAM_PAGE_VIDEO) })
          : route.fulfill({ status: 200, contentType: 'video/webm', body: CLIP });
        if (u.startsWith(SIGN_BASE) && /\.jpg\?token=test$/.test(u)) {
          // TEAM_PAGE_PICTURES=<folder with v3/ and v4/> shows the real screenshots (for MR pictures only).
          const real = process.env.TEAM_PAGE_PICTURES && path.join(process.env.TEAM_PAGE_PICTURES, u.slice(SIGN_BASE.length).replace(/\?.*$/, ''));
          return route.fulfill({ status: 200, contentType: 'image/jpeg', body: real && fs.existsSync(real) ? fs.readFileSync(real) : PICTURE });
        }
        if (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u)) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
        foreign.push(u);
        return route.abort();
      });

      // SyncView's own sign-in page is answered with a marker here; b4-staff-login covers that form.
      await ctx.route(origin + '/', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>SyncView sign-in</title><p id="svSignIn">sign in</p>' }));
      const seed = key => page.evaluate(k => { localStorage.clear(); if (k) localStorage.setItem('syncview_staff_identity_v1', JSON.stringify({ key: k, member: { id: 'm-1', name: 'Test Person' } })); }, key);
      const note = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('syncview_after_signin') || 'null'));

      for (const addr of ['/team', '/team/']) {
        await page.goto(origin + '/');
        await seed(null);
        await page.goto(origin + addr);
        await page.waitForURL(origin + '/', { timeout: 5000 }).catch(() => {});
        expect(page.url() === origin + '/', view.name + ' ' + addr + ': signed out goes to the SyncView sign-in');
        const n = await note();
        expect(n && n.to === '/team/' && Date.now() - n.at < 60000, view.name + ' ' + addr + ': with a note to come back to /team/');
      }
      expect(checks.length === 0 && mediaAsks.length === 0, view.name + ': signed out, no key check and no video link');

      await seed('wrong-key');
      await page.goto(origin + '/team/');
      await page.waitForURL(origin + '/', { timeout: 5000 }).catch(() => {});
      expect(page.url() === origin + '/', view.name + ': a refused stored key goes to the SyncView sign-in');
      expect(checks.length > 0 && checks[checks.length - 1].surface === 'team', view.name + ': the key check names the team surface');
      expect(mediaAsks.length === 0, view.name + ': no video link is asked for before a key is accepted');

      await seed(GOOD_KEY);
      await page.goto(origin + '/team/');
      await page.waitForSelector('.ch');
      const chapters = await page.locator('.ch').count();
      expect(chapters >= 10, view.name + ': a SyncView sign-in opens the page straight away (' + chapters + ' chapters)');
      expect(await page.locator('#menu a').count() === chapters, view.name + ': the chapter menu lists every chapter');
      await page.waitForFunction(() => { const v = document.getElementById('teamVideo'); return v && v.src && v.readyState >= 1; }, null, { timeout: 10000 }).catch(() => {});
      expect(await page.evaluate(s => document.getElementById('teamVideo').src === s, SIGNED), view.name + ': the video plays from the signed link');
      expect(mediaAsks.length > 0 && mediaAsks.every(Boolean), view.name + ': the video link is asked for with the accepted key');
      expect(await page.locator('.player .big-play').count() === 1 && await page.locator('.player .ctrls .scrub').count() === 1 && await page.evaluate(() => !document.getElementById('teamVideo').hasAttribute('controls')), view.name + ': the video uses the SyncView review player (big play button, slim bar), not the browser one');
      await page.click('.player .big-play');
      await page.waitForFunction(() => !document.getElementById('teamVideo').paused, null, { timeout: 5000 }).catch(() => {});
      expect(await page.evaluate(() => !document.getElementById('teamVideo').paused), view.name + ': the big play button plays the video');
      await page.click('.player .vctl.pp');
      expect(await page.evaluate(() => document.getElementById('teamVideo').paused), view.name + ': the bar button pauses it');
      const lay = await page.evaluate(() => {
        const v = document.getElementById('teamVideo').getBoundingClientRect(), bar = document.querySelector('.player .ctrls').getBoundingClientRect();
        const mid = el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
        const row = ['.player .time', '.player .vctl.speed', '.player .vctl.pp', '.player .vctl.full'].map(s => mid(document.querySelector(s)));
        const btns = [...document.querySelectorAll('#ex, #co')].map(b => b.getBoundingClientRect());
        return { below: bar.top >= v.bottom - 1, spread: Math.max(...row) - Math.min(...row), sameLine: Math.abs(btns[0].top - btns[1].top) < 2 && btns[0].right <= btns[1].left, wide: btns.every(r => r.width > 60) };
      });
      expect(lay.below, view.name + ': the control bar sits under the picture, so it never covers the video captions');
      expect(lay.spread <= 2, view.name + ': time, speed, play and full screen sit on one line (' + lay.spread.toFixed(1) + ' px apart)');
      expect(lay.sameLine && lay.wide, view.name + ': "Open all chapters" and "Close all chapters" sit side by side at full width');
      expect(await page.evaluate(() => [...document.querySelectorAll('.pic img')].every(i => i.loading === 'lazy')), view.name + ': every picture loads lazily');
      expect(await page.evaluate(() => !document.documentElement.innerHTML.includes('onboarding-720p.mp4') || document.getElementById('teamVideo').src.includes('token=')), view.name + ': the page holds no plain address of the video');
      await page.click('#ex');
      const imgs = page.locator('.pic img');
      const n = await imgs.count();
      expect(n > 20, view.name + ': the screenshots are drawn (' + n + ')');
      expect(await page.evaluate(b => [...document.querySelectorAll('.pic img[data-pic]')].every(i => i.src.startsWith(b)), SIGN_BASE), view.name + ': every app screenshot comes from a signed link');
      const missing = await page.evaluate(() => [...document.querySelectorAll('.pic img[data-pic]')].filter(i => !i.src).map(i => i.getAttribute('data-pic')));
      expect(missing.length === 0, view.name + ': the function signs every picture the page asks for' + (missing.length ? ' (missing ' + missing.join(', ') + ')' : ''));
      for (let i = 0; i < n; i++) await imgs.nth(i).scrollIntoViewIfNeeded();
      await page.waitForFunction(() => [...document.querySelectorAll('.pic img')].every(i => i.complete && i.naturalWidth > 0), null, { timeout: 15000 }).catch(() => {});
      expect(await page.evaluate(() => [...document.querySelectorAll('.pic img')].every(i => i.naturalWidth > 0)), view.name + ': every screenshot loads');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), view.name + ': nothing spills sideways');
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.click('#co');
        await page.evaluate(() => { const v = document.getElementById('teamVideo'); v.currentTime = 3; v.closest('.player').classList.remove('started'); window.scrollTo(0, 0); });
        await page.waitForTimeout(600);
        await page.screenshot({ path: path.join(SHOTS, `team-${view.name}-top.png`) });
        await page.evaluate(() => { const d = document.getElementById('c2'); d.open = true; d.scrollIntoView(); });
        await page.waitForTimeout(600);
        await page.screenshot({ path: path.join(SHOTS, `team-${view.name}-talking-to-clients.png`) });
        await page.evaluate(() => { const d = document.getElementById('c4'); d.open = true; d.scrollIntoView(); });
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(SHOTS, `team-${view.name}-chapter.png`) });
      }

      expect(errors.length === 0, view.name + ': no console errors' + (errors.length ? ' (' + errors.join(' | ') + ')' : ''));
      expect(failed.length === 0, view.name + ': no failed requests' + (failed.length ? ' (' + failed.join(' | ') + ')' : ''));
      expect(foreign.length === 0, view.name + ': no outside request except the font, the key check and the video link' + (foreign.length ? ' (' + foreign.join(' | ') + ')' : ''));
      await ctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.error(failures.length + ' check(s) failed'); process.exit(1); }
  console.log('team page: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });

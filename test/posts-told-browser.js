'use strict';
// A post made from a file, or one nobody ever answered for, is told on Today, and its row leads to it
// (supabase/functions/_shared/posts-told.mjs has the rule; here is the page). Opens the real page offline and proves:
//   1. Today lists it under "Didn't go out", with See it and Done, and nothing that needs a card;
//   2. Done is sent for that post, and the row goes when the server says so; one that was not saved stays and says so;
//   3. See it opens the Post page on that network, on Failed;
//   4. there, an Instagram post three hours past its time without an answer stands under Failed, not Upcoming, and one
//      still to go out stays in Upcoming.
// Nothing is ever posted: every function is answered here. POSTS_TOLD_SHOT_DIR saves a picture.
const assert = require('assert/strict');
const path = require('path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity } = require('../qa/staff-gate-seed.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const H = 3600000, at = (h) => new Date(Date.now() + h * H).toISOString();
const NO = 'No answer about this post, so it could not be confirmed. Look at the account before you post it again.';
const net = (name, side, error) => ({ name, side, id: 'x', status: 'failed', due: at(-5), tz: 'UTC', posted: '', error, made: at(-50) });
const LOOSE = [
  { client: 'fixtureclient', id: 'silent', side: 'instagram', name: 'A silent <b>reel', nets: [net('instagram', 'instagram', NO)] },
  { client: 'fixtureclient', id: 'refused', side: 'tiktok', name: 'A refused one', nets: [net('tiktok', 'tiktok', 'Too long')] },
];
const row = (id, title, h) => ({ id, client: 'Fixture client', title, status: 'scheduled', kind: 'reel', scheduled_for: at(h), timezone: 'UTC', created_at: at(-50), error: '', instagram_url: '' });

(async () => {
  const server = await serveStatic(), browser = await chromium.launch();
  let checks = 0;
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const seen = [];
    let list = LOOSE, refuse = true;
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
      const req = route.request(), url = req.url(), json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (/key-verify/.test(url)) return json({ ok: true, role: 'admin', member: ADMIN });
      if (/\/rest\/v1\/clients/.test(url)) return json([{ slug: 'fixtureclient', display_name: 'Fixture client', active: true, kind: 'client' }]);
      if (/\/instagram-upload$/.test(url)) {
        const b = JSON.parse(req.postData() || '{}');
        if (b.action === 'failed_cards') return json({ ok: true, cards: [], changed: [], loose: list });
        if (b.action === 'post_seen') { seen.push(b.side + ':' + b.id); if (refuse) return json({ ok: false }, 500); list = list.filter((f) => f.id !== b.id); return json({ ok: true }); }
        if (b.action === 'list') return json({ ok: true, rows: [row('silent', 'A silent reel', -5), row('later', 'Tomorrow', 20)] });
        assert.ok(!/create|cancel/.test(b.action), 'the page must not post or cancel');
      }
      return json(/\/rest\/v1\//.test(url) ? [] : {});
    });
    await seedStaffIdentity(context, ADMIN);
    const page = await context.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/#today`, { waitUntil: 'domcontentloaded' });

    const rows = page.locator('.tdy-rw[data-k^="f:"]');
    await rows.first().waitFor({ timeout: 20000 });
    assert.equal(await rows.count(), 2); checks++;
    const first = rows.filter({ hasText: 'A silent <b>reel' });
    assert.match(await first.innerText(), /Fixture client[\s\S]*Instagram[\s\S]*could not be confirmed/, 'whose, where and why'); checks++;
    assert.deepEqual(await first.locator('.tdy-pair button').allInnerTexts(), ['See it', 'Done']); checks++;
    if (process.env.POSTS_TOLD_SHOT_DIR) await page.screenshot({ path: path.join(process.env.POSTS_TOLD_SHOT_DIR, 'posts-told-today.png') });

    const other = rows.filter({ hasText: 'A refused one' });
    await other.getByRole('button', { name: /^Done/ }).click();
    await page.getByText('That was not saved').waitFor(); checks++;
    assert.equal(await rows.count(), 2, 'not saved: it stays'); checks++;
    await page.evaluate(() => document.querySelectorAll('dialog[open], .cal-confirm-overlay, .confirm-overlay').forEach((n) => (n.close ? n.close() : n.remove())));
    refuse = false;
    await other.locator('.tdy-pair button').nth(1).evaluate((b) => b.click());
    await other.waitFor({ state: 'detached', timeout: 10000 });
    assert.deepEqual(seen, ['tiktok:refused', 'tiktok:refused']); checks++;

    await first.locator('.tdy-pair button').first().evaluate((b) => b.click());
    await page.locator('#igQueueCol .tk-q-tab.on', { hasText: 'Failed' }).waitFor({ timeout: 20000 }); checks++;
    const item = page.locator('#igQueueCol .tk-queue-item');
    await item.first().waitFor();
    assert.match(await item.innerText(), /A silent reel[\s\S]*No result from Post For Me/, 'the silent one is there, and says so'); checks++;
    assert.equal(await item.locator('button:has-text("Cancel")').count(), 0, 'nothing left to cancel'); checks++;
    await page.click('#igQueueCol .tk-q-tab:has-text("Upcoming")');
    assert.deepEqual(await page.locator('#igQueueCol .tk-queue-title').allInnerTexts(), ['Tomorrow'], 'and only the one still to go out is Upcoming'); checks++;
    assert.deepEqual(errors, [], 'no page errors'); checks++;
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`posts-told-browser: ${checks} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });

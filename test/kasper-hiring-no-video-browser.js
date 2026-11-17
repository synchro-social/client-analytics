'use strict';
// Sidney, 17 Nov 2026: a hiring application reaches Kasper even when the applicant pasted no video.
// Drives the REAL page in a headless browser, fully offline (every backend call answered locally,
// fixture applicants only): the Kasper hiring list holds one application without a video and one
// with, and opening each must render cleanly -- a plain "No video" label for the first, never a
// broken link or an error, and the usual "Open applicant video" link for the second.
const assert = require('assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity } = require('../qa/staff-gate-seed.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS' };
const NO_VIDEO_ID = '11111111-1111-4111-8111-111111111111';
const WITH_VIDEO_ID = '22222222-2222-4222-8222-222222222222';
const listItem = (id, name, videoPresent) => ({ id, name, email: 'fixture@example.invalid', location: 'Remote', status: 'new',
  role_slug: 'client-success-content-manager', state_version: 1, submitted_at: '2026-11-17T10:00:00Z', updated_at: '2026-11-17T10:00:00Z',
  video_present: videoPresent, invite_state: null, practical_test_state: null });
const detail = (id, name, videoUrl) => Object.assign(listItem(id, name, !!videoUrl), {
  when_can_start: 'Soon', video_url: videoUrl, iclosed_preview_url: null, invites_enabled: false, practical_tests_enabled: false,
  answers: Array.from({ length: 6 }, (_, i) => ({ question: 'Question ' + (i + 1), answer: 'Answer ' + (i + 1) })),
  invite_preview: { recipient: 'fixture@example.invalid', subject: 'Interview invitation', body: '' },
});

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  const pageErrors = [];
  let out;
  try {
    const context = await browser.newContext();
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const url = req.url();
      if (/\/functions\/v1\/key-verify/.test(url)) {
        return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ ok: true, role: 'admin', member: ADMIN }) });
      }
      if (/\/functions\/v1\/hiring-applications/.test(url)) {
        const body = JSON.parse(req.postData() || '{}');
        let payload = { ok: true };
        if (body.action === 'list') payload = { ok: true, applications: [listItem(NO_VIDEO_ID, 'Fixture No Video', false), listItem(WITH_VIDEO_ID, 'Fixture With Video', true)] };
        if (body.action === 'detail') payload = { ok: true, application: body.application_id === WITH_VIDEO_ID
          ? detail(WITH_VIDEO_ID, 'Fixture With Video', 'https://www.loom.com/share/fixture')
          : detail(NO_VIDEO_ID, 'Fixture No Video', null) };
        return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(payload) });
      }
      const empty = /\/rest\/v1\//.test(url) ? '[]' : '{}';
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: empty });
    });
    await seedStaffIdentity(context, ADMIN);
    const page = await context.newPage();
    page.on('pageerror', e => pageErrors.push(String(e && e.message || e)));
    await page.goto(`http://127.0.0.1:${server.address().port}/?Kasper=1#kasper/hiring-process`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.hp-row', { timeout: 20000 });
    const rows = await page.$$eval('.hp-row', els => els.map(el => ({ name: el.querySelector('.hp-name').textContent, tag: (el.querySelector('.hp-no-video-tag') || {}).textContent || '' })));

    await page.click(`.hp-row[data-hp-id="${NO_VIDEO_ID}"]`);
    await page.waitForSelector('.hp-person-name', { timeout: 15000 });
    const noVideo = await page.evaluate(() => ({
      name: document.querySelector('.hp-person-name').textContent,
      label: (document.getElementById('hpNoVideo') || {}).textContent || '',
      links: document.querySelectorAll('#hpDetailBody a.hp-video').length,
      error: (document.querySelector('#hpDetailBody .hp-error') || {}).textContent || '',
      answers: document.querySelectorAll('#hpDetailBody .hp-answer').length,
    }));

    await page.click(`.hp-row[data-hp-id="${WITH_VIDEO_ID}"]`);
    await page.waitForFunction(() => /With Video/.test((document.querySelector('.hp-person-name') || {}).textContent || ''), null, { timeout: 15000 });
    const withVideo = await page.evaluate(() => ({
      href: (document.querySelector('#hpDetailBody a.hp-video') || {}).href || '',
      label: !!document.getElementById('hpNoVideo'),
    }));
    out = { rows, noVideo, withVideo };
  } finally {
    await browser.close();
    server.close();
  }
  console.log(JSON.stringify(out));
  assert.deepEqual(out.rows, [{ name: 'Fixture No Video', tag: 'No video' }, { name: 'Fixture With Video', tag: '' }], 'the list tags only the application without a video');
  assert.equal(out.noVideo.name, 'Fixture No Video');
  assert.equal(out.noVideo.label, 'No video', 'the detail shows a plain "No video" label');
  assert.equal(out.noVideo.links, 0, 'and no video link');
  assert.equal(out.noVideo.error, '', 'and no error');
  assert.equal(out.noVideo.answers, 6, 'and the six short-form answers render');
  assert.equal(out.withVideo.href, 'https://www.loom.com/share/fixture', 'an application with a video still links to it');
  assert.equal(out.withVideo.label, false, 'and shows no "No video" label');
  assert.deepEqual(pageErrors, [], 'no page errors');
  console.log('kasper-hiring-no-video-browser: an application without a video renders cleanly ✅');
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });

'use strict';
// Collabs and Tag people on the Post page's Instagram side (post_people_v1). Opens the real page offline; every answer is local, nothing
// reaches Post for Me or a real account. Proves: switch off, no boxes and today's post; a name that cannot be one, a missing or a private
// one stops the press before anything is uploaded and says which; a look-up that does not answer holds nothing back; what a Reel and a
// carousel send; none on a trial reel; the draft after a refresh; gone with the client; the queue's words; the phone width.
// Set PEOPLE_SHOTS=<dir> to write screenshots.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity, analyticsReplyFromTable } = require('../qa/staff-gate-seed.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS' };
const NAMES = (fs.readFileSync(path.join(__dirname, '..', 'src', 'index', '070-core-client-names.js.part'), 'utf8').match(/'[^']+'/g) || []).map(q => q.slice(1, -1));
const TEST_CLIENT = NAMES.find(n => n.toLowerCase().replace(/[^a-z]/g, '') === 'sidneylaruel');
assert.ok(TEST_CLIENT, 'the test client is on the roster');
const csv = v => '"' + String(v).replace(/"/g, '""') + '"';
const CLIENTS_CSV = ['client_name,postforme_instagram_account_id', `${csv(TEST_CLIENT)},spc_fixtureInstagram01`].join('\r\n') + '\r\n';
const SHOTS = process.env.PEOPLE_SHOTS || '';
const WHO = { studio: 'ok', friend: 'ok', nobody_here: 'missing', shut: 'private' };
const VIDEO = { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not really a video') };
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  const open = async (flag, viewport, listed = true) => {
    const calls = { creates: [], mints: 0, asked: [], lookup: 'ok', rows: [] };
    const context = await browser.newContext({ viewport: viewport || { width: 1280, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1 });
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
      const req = route.request(), url = req.url();
      const reply = (status, obj) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: JSON.stringify(obj) });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (/key-verify/.test(url)) return reply(200, { ok: true, role: 'admin', member: ADMIN });
      if (/functions\/v1\/analytics-read/.test(url)) return route.fulfill(analyticsReplyFromTable(req, CLIENTS_CSV, cors));
      if (/\/rest\/v1\/syncview_runtime_flags/.test(url)) return reply(200, flag && /post_people_v1/.test(url) ? [{ key: 'post_people_v1', value: flag }] : []);
      if (/tiktok-upload/.test(url)) return reply(200, []);
      if (/functions\/v1\/instagram-upload/.test(url)) {
        const body = JSON.parse(req.postData() || '{}');
        if (body.action === 'list') return reply(200, { ok: true, rows: calls.rows });
        if (body.action === 'mint') { const n = ++calls.mints; return reply(200, { ok: true, upload_url: 'https://storage.fixture.test/put/' + n, media_url: 'https://data.postforme.dev/m/' + n }); }
        if (body.action === 'check_people') {
          calls.asked.push(body.names);
          if (calls.lookup === 'down') return reply(500, { ok: false, error: 'down' });
          return reply(200, { ok: true, people: Object.fromEntries(body.names.map(n => [n, WHO[n] || 'unknown'])) });
        }
        if (body.action === 'create') {
          calls.creates.push(body);
          const row = { id: body.idempotencyKey, client: body.clientName, title: body.title, status: 'processing', placement: 'reels', kind: body.kind || 'reel', items: (body.mediaUrls || [1]).length, trial: false, created_at: new Date().toISOString(), error: '', instagram_url: '', ...(body.collabs ? { collabs: body.collabs } : {}), ...(body.tags ? { tags: body.tags } : {}) };
          return reply(200, { ok: true, id: row.id, status: row.status, row });
        }
        return reply(200, { ok: true });
      }
      if (/write-diagnostics/.test(url)) return reply(200, { ok: true });
      if (/storage\.fixture\.test/.test(url)) return route.fulfill({ status: 200, headers: cors, body: '' });
      if (req.method() !== 'GET') return reply(400, { ok: false });
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: /\/rest\/v1\//.test(url) ? '[]' : '{}' });
    });
    await seedStaffIdentity(context, ADMIN);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/#tiktok-upload`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#tkPlatInstagram', { timeout: 20000 });
    await page.click('#tkPlatInstagram');
    await page.waitForSelector('#igClientBtn');
    if (listed) await page.waitForSelector('#igPeopleCard');
    return { page, context, calls, errors };
  };
  const pick = async page => { await page.click('#igClientBtn'); await page.click(`#igClientMenu [data-sv-select-option][data-value=${JSON.stringify(TEST_CLIENT)}]`); };
  const press = page => page.click('#igSubmit');
  const sent = page => page.waitForFunction(() => /Sent to Instagram/.test(document.querySelector('#igFormCol').innerText) && !igState.submitting);
  const says = (page, re) => page.waitForFunction(r => [...document.querySelectorAll('.tk-submit-bar .tk-error')].some(e => new RegExp(r).test(e.innerText)), re);
  const shot = async (page, name, sel) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.locator(sel).first().scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
  try {
    { // Switch off, or for somebody else: the page and the post of today.
      const { page, context, calls, errors } = await open({ staff: ['somebody_else'] }, null, false);
      await pick(page);
      eq(await page.locator('#igPeopleCard').count(), 0, 'no boxes without the switch');
      await page.setInputFiles('#igFile', VIDEO); await page.fill('#igTitle', 'Words'); await press(page); await sent(page);
      eq(Object.keys(calls.creates[0]).filter(k => /collab|tags|itemTypes/.test(k)), [], 'and nothing new is sent');
      eq(errors, [], 'no page errors'); await context.close();
    }
    { // The Reel.
      const { page, context, calls, errors } = await open({ staff: ['qa_admin'] });
      await pick(page);
      await page.setInputFiles('#igFile', VIDEO); await page.fill('#igTitle', 'Words');
      await press(page); await sent(page);
      eq([Object.keys(calls.creates[0]).filter(k => /collab|tags|itemTypes/.test(k)), calls.asked], [[], []], 'empty boxes: today\'s post, nobody looked up');

      await page.setInputFiles('#igFile', VIDEO); await page.fill('#igTitle', 'Our day at the studio');
      if (SHOTS) { await page.fill('#igCollabs', '@studio, @friend'); await page.fill('#igTags', '@guest.host'); await page.press('#igTags', 'Tab'); await shot(page, 'filled', '#igPeopleCard'); await page.fill('#igTags', ''); }
      const mints = calls.mints;
      await page.fill('#igCollabs', 'not-a-name'); await page.press('#igCollabs', 'Tab');
      ok(/"not-a-name" is not an Instagram username/.test(await page.innerText('#igCollabsHint')), 'said under the box');
      await press(page); await says(page, 'not an Instagram username');
      await page.fill('#igCollabs', 'John Smith'); await page.press('#igCollabs', 'Tab');
      ok(/"John Smith" looks like a name/.test(await page.innerText('#igCollabsHint')), 'a name is not read as two usernames');
      await press(page); await says(page, 'looks like a name');
      await page.fill('#igCollabs', 'a, b, c, d'); await press(page); await says(page, 'at most 3 collabs');
      for (const link of ['https://www.instagram.com/reel/DAbc_1/?igsh=x', 'instagram.com/p/DAbc/', 'https://instagram.com/stories/friend/123/', 'https://m.instagram.com/share/reel/x', 'https://www.instagram.com/explore/tags/art/', 'https://www.instagram.com/s/aGlnaGxpZ2h0OjE3?story_media_id=1']) {
        await page.fill('#igTags', link); await page.press('#igTags', 'Tab');
        ok(/link to a post, not a person/.test(await page.innerText('#igTagsHint')), 'a post link is not a person: ' + link);
      }
      await page.fill('#igCollabs', ''); await press(page); await says(page, 'link to a post, not a person');
      await page.fill('#igTags', 'tiktok.com/@friend'); await page.press('#igTags', 'Tab');
      ok(/is not an Instagram username/.test(await page.innerText('#igTagsHint')), 'nor is a link to another site');
      await page.fill('#igTags', '');
      eq(calls.asked, [], 'a name that cannot be one is never looked up');

      await page.fill('#igCollabs', '@studio, @friend');
      ok(/^Up to 3 usernames/.test(await page.innerText('#igCollabsHint')), 'the complaint goes as soon as the names are right');
      await page.fill('#igCollabs', '@studio, @nobody_here');
      await press(page); await says(page, 'no Instagram account called @nobody_here');
      await shot(page, 'wrong-name', '#igFormCol .tk-submit-bar');
      await page.fill('#igCollabs', '@Studio'); await page.fill('#igTags', 'shut'); await press(page); await says(page, '@shut is a private account');
      eq([calls.mints, calls.creates.length], [mints, 1], 'nothing was uploaded or posted');
      eq(await page.inputValue('#igTitle'), 'Our day at the studio', 'the caption is still there');
      eq(calls.asked, [['studio', 'nobody_here'], ['shut']], 'a name that was fine is not asked for again');

      // A refresh keeps them with the draft.
      await page.reload(); await page.waitForSelector('#tkPlatInstagram'); await page.click('#tkPlatInstagram'); await page.waitForSelector('#igPeopleCard');
      eq([await page.inputValue('#igCollabs'), await page.inputValue('#igTags')], ['@Studio', 'shut'], 'the names come back after a refresh');

      await page.setInputFiles('#igFile', VIDEO);
      await page.fill('#igTags', 'https://www.instagram.com/friend/?hl=en @studio'); await press(page); await sent(page);
      eq([calls.creates[1].collabs, calls.creates[1].tags], [['studio'], ['friend', 'studio']], 'a Reel sends plain names, a link works too');
      eq([await page.inputValue('#igCollabs'), await page.inputValue('#igTags')], ['', ''], 'the boxes are empty for the next post');
      ok(/Collab with @studio · Tags @friend, @studio/.test(await page.innerText('#igQueueCol')), 'the queue says who it was made with');
      await shot(page, 'queue', '#igQueueCol');

      // The look-up does not answer: the post goes.
      calls.lookup = 'down';
      await page.setInputFiles('#igFile', VIDEO); await page.fill('#igTitle', 'Words'); await page.fill('#igTags', 'unheard_of'); await press(page); await sent(page);
      eq(calls.creates[2].tags, ['unheard_of'], 'a look-up that is down holds nothing back');
      calls.lookup = 'ok';

      // A trial reel takes none, and says so.
      await page.setInputFiles('#igFile', VIDEO); await page.fill('#igTitle', 'Trial'); await page.fill('#igCollabs', 'studio');
      await page.click('.tk-toggle:has(#igTrial)');
      ok(/A trial reel takes no collabs or tags/.test(await page.innerText('#igPeopleCard')) && !await page.locator('#igCollabs').count(), 'no boxes on a trial reel');
      await press(page); await sent(page);
      eq([calls.creates[3].options.trial_reel_type, 'collabs' in calls.creates[3]], ['manual', false], 'and none are sent');

      // A carousel.
      await page.click('label:has(input[name="igKind"][value="carousel"])');
      ok(/first picture or video/.test(await page.innerText('#igTagsHint')), 'where the tags go is said');
      await page.setInputFiles('#igCarFile', [{ name: 'a.png', mimeType: 'image/png', buffer: PIXEL }, VIDEO]);
      await page.fill('#igTitle', 'Slides'); await page.fill('#igCollabs', 'studio'); await page.fill('#igTags', 'friend'); await press(page); await sent(page);
      const c = calls.creates[4];
      eq([c.kind, c.collabs, c.tags, c.itemTypes, 'alsoFacebook' in c], ['carousel', ['studio'], ['friend'], ['image', 'video'], false], 'a carousel sends them with what each item is');

      // Another client starts without this one's people.
      await page.fill('#igCollabs', 'studio');
      await page.click('#igClientBtn'); await page.locator('#igClientMenu [data-sv-select-option]').filter({ hasNotText: TEST_CLIENT }).filter({ hasNotText: 'Pick a client' }).first().click();
      eq(await page.inputValue('#igCollabs'), '', 'gone with the client');

      // A refusal by Instagram is said in words, not as a lost sign-in.
      calls.rows = [{ id: 'f1', client: TEST_CLIENT, title: 'Refused', status: 'failed', kind: 'reel', items: 1, created_at: new Date().toISOString(), error: 'Invalid user id {"type":"OAuthException","code":110}', instagram_url: '', collabs: ['studio'] }];
      await page.reload(); await page.waitForSelector('#tkPlatInstagram'); await page.click('#tkPlatInstagram'); await page.waitForSelector('[data-ig-tab="failed"]'); 
      await page.waitForFunction(() => /1/.test(document.querySelector('[data-ig-tab="failed"]').innerText)); await page.click('[data-ig-tab="failed"]');
      const why = await page.innerText('#igQueueCol');
      ok(/did not take one of the collabs or tagged people/.test(why) && !/Signed out/.test(why), 'why it failed');
      eq(errors, [], 'no page errors'); await context.close();
    }
    { // Phone width.
      const { page, context, errors } = await open({ all: true }, { width: 390, height: 844 });
      await page.fill('#igCollabs', '@studio');
      ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
      ok(await page.evaluate(() => ['igCollabs', 'igTags'].every(i => document.getElementById(i).getBoundingClientRect().height >= 40)), 'boxes a thumb can hit');
      await shot(page, 'phone', '#igPeopleCard');
      eq(errors, [], 'no page errors'); await context.close();
    }
  } finally { await browser.close(); server.close(); }
  console.log(`instagram-people-browser: ${checks} checks passed ✅`);
})().catch(e => { console.error(e); process.exit(1); });

'use strict';
/* Words typed on the smaller pages stay (second pass of the big test, 26 Dec 2026). Offline, made-up names only.
 *   A  Submit open in two tabs: each keeps its own words through a refresh and through a look at another page, also
 *      after the other tab sent its form; a third tab starts from the last one typed; signing out empties them.
 *   B  The TikTok form in two tabs, the same.
 *   C  Templates: a change for the brain survives a refresh, is sent once however often Send is pressed, and a send that
 *      failed after the page was drawn again says so. A spec comes back too.
 *   D  Filming plans: a link typed in an open form survives a refresh, and saving the notes keeps a link somebody else
 *      replaced meanwhile. */
const { chromium } = require('playwright');
const { serveStatic } = require('./prod-test-utils');
const { seedStaffGate } = require('../../../qa/staff-gate-seed');
const { CORS } = require('./client-link-fixture');

const NAME = 'Alex Morgan', SLUG = 'alexmorgan', OTHER = 'Robin Sample', OTHER_SLUG = 'robinsample';
const failures = [];
const check = (ok, msg, got) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg + (ok || got === undefined ? '' : ' (got ' + JSON.stringify(got) + ')')); if (!ok) failures.push(msg); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  const only = process.env.ONLY || 'ABCD';
  const brain = [], intake = [];
  let brainHold = null, brainFail = false;
  const plan = { client_name: NAME, client_slug: SLUG, doc_url: 'https://docs.google.com/document/d/old', notes: 'old notes', updated_at: '2026-12-20T10:00:00Z' };
  const planPosts = [];
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await seedStaffGate(context);   // first: the answers below win over its own
  await context.route(u => !/^http:\/\/127\.0\.0\.1/.test(u.toString()), async r => {
    const req = r.request(), url = new URL(req.url()), post = req.postData() || '';
    const say = (body, status = 200) => r.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS, body: '' });
    if (/functions\/v1\/key-verify/.test(url.pathname)) return r.fallback();
    if (/functions\/v1\/production-write/.test(url.pathname)) {
      const body = JSON.parse(post || '{}');
      if (body.operation !== 'intake_create') return say({ ok: true });
      intake.push(body);
      return say({ ok: true, native_committed: true, mirror_pending: false, batch: { id: 'batch-' + body.request_id },
        items: body.items.map((item, item_index) => ({ item_index, id: 'd-' + item_index + '-' + body.request_id, team: item.team, card_id: item.card_id })) }, 201);
    }
    if (url.pathname.endsWith('/syncview_runtime_flags')) return say([{ key: 'write_ui_reroute_clients', value: { clients: [SLUG] } }]);
    if (/functions\/v1\/brain/.test(url.pathname)) {
      if (/"change"/.test(post)) {
        brain.push(JSON.parse(post));
        if (brainHold) await brainHold;
        return brainFail ? say({ ok: false }, 500) : say({ ok: true });
      }
      return say({ ok: true, found: true, folder: 'sample', facts: [{ file: 'editing', id: 'client.sample.editing.look', heading: 'Look', status: 'written', owner: 'team', source: 'a', updated: '2026-12-09', spec: '', body: 'Warm shots.' }], brief: [], audience: [] });
    }
    if (/filming-plans/.test(url.pathname)) {
      if (req.method() === 'POST') { const sent = JSON.parse(post); planPosts.push(sent); return say({ ok: true, plan: { ...plan, doc_url: sent.docUrl, notes: sent.notes } }); }
      return say({ ok: true, plans: [plan] });
    }
    if (/functions\/v1\/|calendar-upsert/.test(url.pathname)) return say({ ok: true });
    if (url.pathname.endsWith('/clients')) return say([[SLUG, NAME], [OTHER_SLUG, OTHER]].map(([slug, display_name]) => ({ slug, display_name, kind: 'client', active: true })));
    return say([]);
  });
  const errors = [];
  const open = async nav => {
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', d => d.accept());
    await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
    await go(page, nav);
    return page;
  };
  const go = async (page, nav) => {
    await page.waitForFunction(() => typeof window.navTo === 'function', null, { timeout: 20000 });
    await wait(1200);
    await page.evaluate(n => navTo(n), nav);
  };
  const again = async (page, nav) => { await page.reload({ waitUntil: 'domcontentloaded' }); await go(page, nav); };
  try {
    if (only.includes('A')) {
      const notes = page => page.waitForSelector('#linearNotes').then(() => page.$eval('#linearNotes', e => e.value));
      const one = await open('linear'); await one.waitForSelector('#linearNotes');
      const two = await open('linear'); await two.waitForSelector('#linearNotes');
      await one.fill('#linearNotes', 'words of tab one');
      await two.fill('#linearNotes', 'words of tab two');
      await one.evaluate(() => navTo('templates')); await wait(400); await one.evaluate(() => navTo('linear'));
      check(await notes(one) === 'words of tab one', 'A: another page and back keeps this tab\'s own words', await notes(one));
      await again(one, 'linear');
      check(await notes(one) === 'words of tab one', 'A: so does a refresh', await notes(one));
      const three = await open('linear');
      check(/words of tab (one|two)/.test(await notes(three)), 'A: a new tab still starts from the last form typed', await notes(three));
      await three.close();
      // Tab two's form goes out: tab one keeps its own, and a copy of the sent one is not offered again.
      await two.evaluate(() => navTo('linear')); await two.waitForSelector('#linearClientSearch');
      const copy = await two.evaluate(() => sessionStorage.getItem('syncview_linear_form'));
      for (const [sel, v] of [['#linearClientSearch', NAME], ['#linearGeneralDrive', 'https://drive.invalid/x'], ['#vid_main_1', 'https://drive.invalid/a'], ['#linearNotes', 'words of tab two']]) await two.fill(sel, v);
      await two.waitForSelector('.linear-client-option, #linearClientResults *', { state: 'attached', timeout: 3000 }).catch(() => {});
      await two.fill('#linearVideoCount', '1');
      const last = await two.evaluate(() => sessionStorage.getItem('syncview_linear_form'));
      await two.click('#linearSubmitBtn'); await wait(2500);
      check(intake.length === 1, 'A: tab two sends its form', await two.$eval('#content', e => e.innerText.slice(-200)));
      check(copy !== null && await two.evaluate(() => sessionStorage.getItem('syncview_linear_form')) === null, 'A: and keeps no copy of it');
      await two.evaluate(raw => sessionStorage.setItem('syncview_linear_form', raw), last);
      await again(two, 'linear');
      check(await notes(two) !== 'words of tab two', 'A: a copy of a form that was sent is not offered again', await notes(two));
      await again(one, 'linear');
      check(await notes(one) === 'words of tab one', 'A: tab one still has its own words', await notes(one));
    }
    if (only.includes('B')) {
      const ready = page => page.waitForSelector('#tkTitle', { timeout: 15000 });
      const words = async page => { await ready(page); return page.$eval('#tkTitle', e => e.value); };
      await context.addInitScript(() => { try { localStorage.setItem('syncview_postPlatform_v1', 'tiktok'); } catch (e) {} });
      const one = await open('tiktok-upload'); await ready(one);
      const two = await open('tiktok-upload'); await ready(two);
      await one.fill('#tkTitle', 'caption of tab one'); await wait(600);
      await two.fill('#tkTitle', 'caption of tab two'); await wait(600);
      await one.evaluate(() => navTo('templates')); await wait(400); await one.evaluate(() => navTo('tiktok-upload'));
      check(await words(one) === 'caption of tab one', 'B: another page and back keeps this tab\'s own caption', await words(one));
      await again(one, 'tiktok-upload');
      check(await words(one) === 'caption of tab one', 'B: so does a refresh', await words(one));
      // The same caption with another video is another post: sent from tab two, tab one's stays. A copy of it goes.
      const pick = async (page, name) => {
        await page.fill('#tkTitle', 'one caption');
        await page.setInputFiles('#tkFile', { name, mimeType: 'video/mp4', buffer: Buffer.from(name) }); await wait(600);
        return page.evaluate(() => JSON.parse(sessionStorage.getItem('syncview_tiktokUploadForm_v1')));
      };
      await two.evaluate(() => navTo('tiktok-upload')); await ready(two);
      const [first, second] = [await pick(one, 'first.mp4'), await pick(two, 'second.mp4')];
      check(first.words === second.words && /first/.test(first.files) && /second/.test(second.files), 'B: the video is part of what a form is', JSON.stringify([first.files, second.files]));
      const sent = own => two.evaluate(note => { localStorage.setItem('syncview_tiktokUploadForm_v1:sent', note); localStorage.removeItem('syncview_tiktokUploadForm_v1'); }, own.words + '\n' + own.files);
      await sent(second); await again(one, 'tiktok-upload');
      check(await words(one) === 'one caption', 'B: the other tab sent another video with this caption: this form stays', await words(one));
      await sent(first); await again(one, 'tiktok-upload');
      check(await words(one) !== 'one caption', 'B: a copy of the post that was sent is not offered again', await words(one));
    }
    if (only.includes('C')) {
      const show = async page => { await page.waitForFunction(() => !!svAreaApi('templates')); await page.evaluate(n => openClientTemplate(n), NAME); await page.waitForSelector('.tpl-brain-change-btn', { state: 'attached' }); };
      const key = NAME + '::_new', other = NAME + '::client.sample.editing.look';
      const form = '.tpl-brain-form[data-brain-key="' + key + '"]';
      const page = await open('templates'); await show(page);
      await page.evaluate(k => tplBrainOpen(k), key);
      await page.locator(form + ' .tpl-brain-text').fill('They hate red, always use green.', { force: true });
      await page.click('.tpl-spec-btn');
      await page.fill('.tpl-spec-form [data-f=font]', 'Montserrat Bold');
      await again(page, 'templates'); await show(page);
      await page.evaluate(k => tplBrainOpen(k), key);
      const back = await page.$eval(form + ' .tpl-brain-text', e => e.value);
      check(back === 'They hate red, always use green.', 'C: a change for the brain is still there after a refresh', back);
      check(await page.$(form + ' [data-sv-draft-note]') !== null, 'C: with a line that says so');
      await page.click('.tpl-spec-btn');
      const font = await page.$eval('.tpl-spec-form [data-f=font]', e => e.value);
      check(font === 'Montserrat Bold', 'C: a spec is still there too', font);

      let free; brainHold = new Promise(r => { free = r; }); brainFail = true;
      const send = () => page.evaluate(k => tplBrainSend(k), key);
      await send();
      await page.evaluate(() => { switchTemplatesTab('info'); tplBrainSetTab('editing'); });   // drawn again while it is on its way
      await send();
      await wait(300);
      check(brain.length === 1, 'C: a second press while it is sending sends nothing more', brain.length);
      free(); brainHold = null; await wait(600);
      check(await page.$(form + ' .tpl-brain-err') !== null, 'C: a send that failed after a redraw says so');
      check(await page.$eval(form + ' .tpl-brain-send', e => !e.disabled && e.textContent.trim() === 'Send').catch(() => false), 'C: and can be tried again');
      brainFail = false; await send(); await wait(500);
      await again(page, 'templates'); await show(page);
      await page.evaluate(k => tplBrainOpen(k), key);
      check(await page.$eval(form + ' .tpl-brain-text', e => e.value) === '', 'C: once sent it does not come back');
      await page.close();
    }
    if (only.includes('D')) {
      const page = await open('filming-plans');
      const edit = '.fp-row .fp-row-actions button.fp-btn';
      await page.waitForSelector(edit); await page.click(edit);
      await page.fill('[data-fp-box=notes]', 'ask about the garden day');
      await again(page, 'filming-plans');
      await page.waitForSelector(edit); await page.click(edit);
      const kept = await page.$eval('[data-fp-box=notes]', e => e.value);
      check(kept === 'ask about the garden day', 'D: notes typed on a plan are still there after a refresh', kept);
      plan.doc_url = 'https://docs.google.com/document/d/new'; plan.updated_at = '2026-12-26T10:00:00Z';
      await page.waitForSelector('[data-fp-live-notice]', { timeout: 12000 });
      await page.click('.fp-edit .fp-btn.primary'); await wait(600);
      check(planPosts[0] && planPosts[0].docUrl === plan.doc_url && planPosts[0].notes === 'ask about the garden day', 'D: saving the notes keeps the link somebody else replaced', planPosts[0]);
    }
    check(!errors.length, 'no page errors', errors);
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error('smaller-pages-words-kept: ' + failures.length + ' failed'); process.exit(1); }
  console.log('smaller-pages-words-kept: all passed');
})().catch(e => { console.error(e); process.exit(1); });

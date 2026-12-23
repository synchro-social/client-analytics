'use strict';
// Batch description in Create Post (2026-12-10), driven in a real browser with
// every backend call answered locally. It checks what the owner asked for:
// writing with headings, lists and bold; the format bar on selected text;
// pasting an image; the text surviving a refresh; the text reaching the new
// batch (payload.batch.description); and, for an existing batch, the
// description being saved first, against the clock it was loaded at, with a
// refused save leaving the text in place and creating nothing.
const assert = require('assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity, markProductionWriteMocked } = require('../qa/staff-gate-seed.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const CLOCK0 = '2026-12-02T15:00:00.000000+00:00';
const CLOCK1 = '2026-12-10T10:00:00.000000+00:00';
const IMG_URL = 'https://example.invalid/desc/frame.png';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');

let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; console.log('  ok  ' + msg); };

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const base = `http://127.0.0.1:${server.address().port}/`;
  const writes = [];
  let descReply = 'ok';
  let descReadFails = false;
  let descHeld = { description: 'Old text', updated_at: CLOCK0 };
  // SHOTS=<dir> saves screenshots along the way; PHONE=1 and THEME=dark vary them.
  const shots = process.env.SHOTS || '';
  const phone = process.env.PHONE === '1';
  const context = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 900 } });
  const shot = async name => { if (shots) await page.screenshot({ path: require('path').join(shots, name + (phone ? '-phone' : '-desktop') + '-' + (process.env.THEME || 'light') + '.png') }); };
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
    const req = route.request(); const url = req.url();
    const json = (body, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (url === IMG_URL) return route.fulfill({ status: 200, contentType: 'image/png', headers: cors, body: PNG });
    if (/key-verify/.test(url)) return json({ ok: true, role: 'admin', member: ADMIN });
    if (/\/rest\/v1\/team_members/.test(url)) return json([{ ...ADMIN, active: true }]);
    if (/\/rest\/v1\/batches\?select=id%2Cdescription|\/rest\/v1\/batches\?select=id,description/.test(url)) {
      if (descReadFails) return json({ message: 'boom' }, 500);
      return json([Object.assign({ id: 'b1' }, descHeld)]);
    }
    if (/\/rest\/v1\/batches\?/.test(url)) {
      return json([{ id: 'b1', client_slug: 'fixtureclient', team: null, name: 'Fixture batch', status: 'active', purpose: 'calendar', created_at: CLOCK0, updated_at: CLOCK0, linear_parent_ids: {} }]);
    }
    if (/native_intake_epochs/.test(url)) return json([{ key: 'native_intake_epochs', value: { video: { enabled: true, epoch: 'e1' }, graphics: { enabled: true, epoch: 'e1' } } }]);
    if (/description-image-upload/.test(url)) { writes.push({ url, body: null }); return json({ ok: true, url: IMG_URL }); }
    if (/production-write/.test(url) && req.method() === 'POST') {
      let body = {}; try { body = JSON.parse(req.postData() || '{}'); } catch (e) {}
      writes.push({ url, body });
      if (body.operation === 'batch_description') {
        if (descReply === 'conflict') return json({ ok: false, error: 'write_conflict', batch: { id: 'b1', description: 'Theirs', updated_at: CLOCK1 } }, 409);
        return json({ ok: true, description: body.description, batch: { id: 'b1', updated_at: CLOCK1 } });
      }
      if (body.operation === 'intake_create') return json({ ok: false, error: 'test_stop' }, 500);
      return json({});
    }
    return json(/\/rest\/v1\//.test(url) ? [] : {});
  });
  markProductionWriteMocked(context);
  await seedStaffIdentity(context, ADMIN);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  if (process.env.THEME) await page.addInitScript(t => { window.__theme = t; }, process.env.THEME);

  const open = async () => {
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window._calOpenNativePost === 'function', null, { timeout: 30000 });
    await page.evaluate(() => {
      for (const id of ['calView']) { if (!document.getElementById(id)) { const d = document.createElement('div'); d.id = id; document.body.appendChild(d); } }
      calState.client = 'Fixture client';
      if (window.__theme) document.documentElement.setAttribute('data-theme', window.__theme);
      _calOpenNativePost('Fixture client', calClientSlug('Fixture client'), 'calendar');
    });
    await page.waitForSelector('input[name="calNativeBatchChoice"]', { timeout: 15000 });
  };
  const choose = async value => {
    await page.click(`input[name="calNativeBatchChoice"][value="${value}"]`);
    await page.waitForTimeout(150);
  };
  const draft = target => page.evaluate(t => { const e = _calNativePostState.descByTarget && _calNativePostState.descByTarget.get(t); return e ? e.draft : null; }, target);

  // ---- New batch: write, format, paste an image ----
  await open();
  if (!phone) {
    await require('./helpers/create-post-desktop')({ page, ok, cors, clock: CLOCK0 });
    await open();
  }
  await choose('new');
  ok(await page.isVisible('#calNativeDescAdd'), 'a new batch shows the compact "Add batch description" button');
  await shot('0-closed');
  await page.click('#calNativeDescAdd');
  await page.waitForSelector('#calNativeDesc');
  ok(await page.evaluate(() => document.activeElement && document.activeElement.id === 'calNativeDesc'), 'opening the description puts the cursor in it');
  await page.keyboard.type('# Hook');
  await page.keyboard.press('Enter');
  await page.keyboard.type('- First shot');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Second shot');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Plain line about the batch');
  let text = await draft('new');
  ok(/^# Hook\n/.test(text), '"# " at the start of a line makes a heading');
  ok(/- First shot\n- Second shot/.test(text), '"- " makes a list and Enter continues it');
  ok(/Plain line about the batch$/.test(text), 'Enter on an empty list line leaves the list');
  ok(await page.evaluate(() => Object.keys(localStorage).some(k => /cal-create/.test(k) && /new-post/.test(k))), 'every keystroke is kept as a draft on this device');
  ok(await page.isVisible('#calNativeDescSaved'), '"Saved on this device" shows once there is text');

  // Select a word: the format bar appears; Bold wraps it.
  await page.evaluate(() => {
    const root = document.getElementById('calNativeDesc');
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n; while ((n = walker.nextNode())) { const i = n.data.indexOf('Plain'); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 5); const s = getSelection(); s.removeAllRanges(); s.addRange(r); break; } }
    document.dispatchEvent(new Event('selectionchange'));
  });
  await page.waitForTimeout(150);
  ok(await page.isVisible('#calNativeDescBar'), 'selecting text shows the format bar');
  await shot('1-format-bar');
  await page.click('#calNativeDescBar [data-cmd="bold"]');
  await page.waitForTimeout(100);
  text = await draft('new');
  ok(/\*\*Plain\*\* line about the batch/.test(text), 'Bold on the bar makes the selected word bold');
  // Heading from the bar on the selected line.
  await page.evaluate(() => {
    const root = document.getElementById('calNativeDesc');
    const last = root.lastElementChild; const r = document.createRange(); r.selectNodeContents(last);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.dispatchEvent(new Event('selectionchange'));
  });
  await page.waitForTimeout(150);
  await page.click('#calNativeDescBar [data-cmd="heading"]');
  await page.waitForTimeout(100);
  text = await draft('new');
  ok(/\n# \*\*Plain\*\* line about the batch$/.test(text), 'Heading on the bar turns the selected line into a heading');
  await page.click('#calNativeDescBar [data-cmd="heading"]');
  await page.waitForTimeout(100);
  text = await draft('new');
  ok(/\n\*\*Plain\*\* line about the batch$/.test(text) && !/\n# \*\*Plain/.test(text), 'pressing Heading again turns it back into plain text');

  // Paste an image at the end.
  await page.evaluate(async () => {
    const root = document.getElementById('calNativeDesc');
    root.focus();
    const r = document.createRange(); r.selectNodeContents(root); r.collapse(false);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    const c = document.createElement('canvas'); c.width = 40; c.height = 30; c.getContext('2d').fillRect(0, 0, 40, 30);
    const blob = await new Promise(res => c.toBlob(res, 'image/png'));
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'shot.png', { type: 'image/png' }));
    root.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForFunction(u => { const e = _calNativePostState.descByTarget.get('new'); return e && e.draft.includes(u); }, IMG_URL, { timeout: 10000 });
  text = await draft('new');
  ok(text.includes('](' + IMG_URL + ')') && !/Uploading image/.test(text), 'a pasted image uploads and lands in the description as an image');
  ok(writes.some(w => /description-image-upload/.test(w.url)), 'the image went to the same upload service as Production');
  ok(await page.evaluate(() => !!document.querySelector('#calNativeDesc img.prod-desc-image')), 'the image shows inside the editor');
  await shot('2-image');
  const before = await draft('new');

  // ---- Refresh: nothing is lost ----
  await open();
  await choose('new');
  ok(await page.isVisible('#calNativeDesc'), 'after a refresh the description reopens by itself');
  ok((await draft('new')) === before, 'after a refresh the exact text, image included, is back');
  ok(await page.evaluate(() => /Restored/i.test(document.getElementById('calNativeDescSlot').textContent)), 'a "Restored" note says the text came back');

  // ---- Create post (new batch): the description is in the request ----
  await page.fill('#calNativeBatchName', 'Fixture batch two').catch(() => {});
  await page.evaluate(() => { const n = document.querySelector('.cal-native-post-name, [id^="calNativePostName"]'); if (n) { n.value = 'Fixture post'; n.dispatchEvent(new Event('input', { bubbles: true })); } });
  writes.length = 0;
  await page.click('#calNativePostCreate');
  await page.waitForFunction(() => true, null, { timeout: 1000 });
  await page.waitForTimeout(1500);
  const intake = writes.find(w => w.body && w.body.operation === 'intake_create');
  ok(!!intake, 'Create post sent the intake');
  ok(intake.body.batch && intake.body.batch.description === before.replace(/\s+$/, ''), 'the new batch carries the description (payload.batch.description)');
  ok(!writes.some(w => w.body && w.body.operation === 'batch_description'), 'a new batch needs no separate description save');
  ok((await draft('new')) === before || (await page.evaluate(() => Object.keys(localStorage).some(k => /cal-create/.test(k) && /new-post/.test(k)))), 'a failed create keeps the description');

  // ---- Existing batch: saved first, against the loaded clock ----
  await page.evaluate(() => { try { _calCloseNativePost(true); } catch (e) {} for (const k of Object.keys(localStorage)) if (/linearIntake|nativeIntake|intake/i.test(k)) localStorage.removeItem(k); });
  await open();
  await choose('batch');
  await page.waitForSelector('#calNativeDesc', { timeout: 10000 });
  ok((await draft('b1')) === 'Old text', 'an existing batch loads its current description into the editor');
  await page.click('#calNativeDesc');
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Added from Create Post');
  ok((await draft('b1')) === 'Old text\nAdded from Create Post', 'typing adds to the existing description');
  writes.length = 0;
  descReply = 'ok';
  await page.click('#calNativePostCreate');
  await page.waitForTimeout(1500);
  const descWrite = writes.find(w => w.body && w.body.operation === 'batch_description');
  ok(!!descWrite, 'Create post saves the batch description');
  ok(descWrite.body.expected_updated_at === CLOCK0 && descWrite.body.description === 'Old text\nAdded from Create Post' && descWrite.body.id === 'b1',
    'the save carries the text and the clock it was loaded at, so nobody else is overwritten silently');
  const order = writes.map(w => w.body && (w.body.operation === 'batch_description' ? 'desc' : (w.body.operation === 'intake_create' ? 'intake' : '?')));
  ok(order.indexOf('desc') >= 0 && order.indexOf('desc') < order.indexOf('intake'), 'the description is saved BEFORE the posts are created');
  const intake2 = writes.find(w => w.body && w.body.operation === 'intake_create');
  ok(intake2 && intake2.body.expected_batch_updated_at === CLOCK1, 'the posts are then added against the batch clock the description save returned');

  // ---- Existing batch, someone else changed it: nothing created, text kept ----
  await page.evaluate(() => { try { _calCloseNativePost(true); } catch (e) {} for (const k of Object.keys(localStorage)) if (/linearIntake|nativeIntake|intake/i.test(k)) localStorage.removeItem(k); });
  await open();
  await choose('batch');
  await page.waitForSelector('#calNativeDesc', { timeout: 10000 });
  await page.click('#calNativeDesc');
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' mine');
  const mine = await draft('b1');
  writes.length = 0;
  descReply = 'conflict';
  await page.click('#calNativePostCreate');
  await page.waitForTimeout(1500);
  ok(!writes.some(w => w.body && w.body.operation === 'intake_create'), 'when someone else changed the description, no posts are created');
  ok(/Someone changed this batch/.test(await page.textContent('#calNativePostError')), 'the dialog says what happened and what to do');
  ok((await draft('b1')) === mine, 'the text written is still there');
  await shot('3-conflict');
  await page.click('#calNativePostCreate');
  await page.waitForTimeout(1200);
  ok(!writes.some(w => w.body && w.body.operation === 'intake_create'), 'pressing again after a conflict still creates nothing (no loop into a refused append)');

  // ---- Opened again: the choice is asked every time, until it is made ----
  descHeld = { description: 'Theirs', updated_at: CLOCK1 };
  for (const round of ['first', 'second']) {
    await page.evaluate(() => { try { _calCloseNativePost(true); } catch (e) {} });
    await open();
    await choose('batch');
    await page.waitForSelector('#calNativeDesc', { timeout: 10000 });
    ok(/Someone changed this description/.test(await page.textContent('.cal-native-desc-warn').catch(() => '')) && /mine/.test(await draft('b1')),
      'the ' + round + ' time it is opened again, mine is back and the dialog says that it would replace theirs');
    await page.click('#calNativeDesc');
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' more');
  }
  await page.click('.cal-native-desc-warn button');
  ok((await draft('b1')) === 'Theirs' && await page.locator('.cal-native-desc-warn').count() === 0, 'Use theirs ends it');
  descHeld = { description: 'Old text', updated_at: CLOCK0 };

  // ---- Saved text for a batch whose description cannot be read: held, not dropped ----
  await page.evaluate(() => { try { _calCloseNativePost(true); } catch (e) {} for (const k of Object.keys(localStorage)) if (/cal-create|linearIntake|nativeIntake|intake/i.test(k)) localStorage.removeItem(k); });
  await open();
  await choose('batch');
  await page.waitForSelector('#calNativeDesc', { timeout: 10000 });
  await page.click('#calNativeDesc');
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' waiting');
  descReadFails = true;
  await open();
  await choose('batch');
  await page.waitForTimeout(1500);
  writes.length = 0;
  await page.click('#calNativePostCreate');
  await page.waitForTimeout(1200);
  ok(!writes.some(w => w.body && w.body.operation === 'intake_create'), 'saved text for a batch whose description could not load holds Create post');
  ok(/saved text for it is waiting/.test(await page.textContent('#calNativePostError')), 'and says why');
  ok(await page.evaluate(() => Object.keys(localStorage).some(k => /cal-create/.test(k) && /batch/.test(k))), 'and the saved text is still on this device');
  descReadFails = false;

  // ---- Existing batch whose description cannot be read: Create post still works ----
  await page.evaluate(() => { try { _calCloseNativePost(true); } catch (e) {} for (const k of Object.keys(localStorage)) if (/cal-create|linearIntake|nativeIntake|intake/i.test(k)) localStorage.removeItem(k); });
  descReadFails = true;
  await open();
  await choose('batch');
  await page.waitForTimeout(1500);
  writes.length = 0;
  await page.click('#calNativePostCreate');
  await page.waitForTimeout(1500);
  ok(writes.some(w => w.body && w.body.operation === 'intake_create') && !writes.some(w => w.body && w.body.operation === 'batch_description'),
    'when the description cannot be read, posts are still created and no description is written');
  descReadFails = false;

  ok(errors.length === 0, 'no page errors (' + errors.slice(0, 3).join(' | ') + ')');
  await browser.close();
  server.close();
  console.log(`\ncreate-post-batch-description-browser: ${passed} checks passed`);
})().catch(err => { console.error(err); process.exit(1); });

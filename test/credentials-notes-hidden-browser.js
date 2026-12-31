'use strict';
/* credentials-notes-hidden-browser.js -- Client Credentials (OPEN_REPAIRS 896), in a real browser, fully offline.
 *
 *   1  A note that holds a secret (the client's own words from the onboarding form, any note with the saved password
 *      in it, or one that speaks of a code and has a number, 913) is dots until the eye is pressed, and that press is recorded. An ordinary note is shown as before.
 *   2  Edit does not print it either, and saving without looking keeps the note exactly as it was.
 *   3  History shows a password, a note and the client's words as dots until its eye is pressed, recorded too.
 *   4  "Assign to client" and Add start with no client chosen, and refuse without one: nothing can move to the first
 *      client of the alphabet by one press.
 *
 * Every backend answer is local. Made-up words only.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffGate } = require('../qa/staff-gate-seed.js');

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const CLIENT = 'Fixture Client', SLUG = 'fixtureclient';
const row = (id, more) => Object.assign({ id, client_slug: SLUG, client_name: CLIENT, platform: 'instagram', label: '', handle: '@' + id, password: 'made-up-pass', status: 'active', notes: '', source: 'manual', raw_import: null }, more);
const ROWS = [
  row('import', { notes: 'fixture / made-up-pass, code goes to the assistant', raw_import: 'fixture / made-up-pass, code goes to the assistant', status: 'needs_review' }),
  row('unread', { password: '', notes: 'the word is made-up-other', raw_import: 'the word is made-up-other', status: 'needs_review' }),
  row('typed', { notes: 'Use made-up-pass on the phone' }),
  row('digits', { notes: 'Backup codes on file: 0000 1111' }),
  row('plain', { notes: 'Code goes to the assistant' }),
  row('number', { notes: 'Page has 12000 followers, set up in 2024' }),
];
const EVENTS = [
  { id: 'e1', credential_id: 'plain', action: 'update', field: 'password', old_value: 'made-up-old', new_value: 'made-up-pass', event_at: '2026-12-01T00:00:00Z', actor: 'QA' },
  { id: 'e2', credential_id: 'plain', action: 'update', field: 'handle', old_value: '@before', new_value: '@after', event_at: '2026-12-01T00:00:00Z', actor: 'QA' },
];
let failures = 0;
function ok(value, message) { if (value) console.log('  ok  ' + message); else { failures++; console.error('FAIL  ' + message); } }

(async () => {
  const server = await serveStatic(), browser = await chromium.launch(), calls = [], errors = [];
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })).newPage();
    page.on('pageerror', e => errors.push(e.message));
    await seedStaffGate(page);
    await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
      const r = route.request(), url = r.url(), reply = body => route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
      if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (/key-verify/.test(url)) return reply({ ok: true, role: 'admin', member: { id: 'qa', name: 'QA Admin', role: 'admin', team: null } });
      if (/\/functions\/v1\/client-credentials$/.test(url)) {
        const body = JSON.parse(r.postData() || '{}');
        if (body.action !== 'list') calls.push(body);
        return reply(body.action === 'list' ? { ok: true, credentials: ROWS } : body.action === 'history' ? { ok: true, events: EVENTS } : { ok: true });
      }
      return reply(/\/rest\/v1\//.test(url) ? [] : {});
    });
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.svArea === 'function', null, { timeout: 30000 });
    await page.evaluate(() => window.svArea('kasper'));
    await page.waitForFunction(() => typeof window._ccOpenModalNow === 'function' && _syncviewStaffCan('credentials'), null, { timeout: 30000 });
    await page.evaluate(c => { _ccOpenModalNow(c); }, CLIENT);
    await page.waitForSelector('.cc-row[data-cc-id=plain]');
    const at = id => page.locator(`.cc-row[data-cc-id=${id}]`), html = id => at(id).evaluate(el => el.outerHTML);
    const reveals = () => calls.filter(c => c.action === 'log_reveal').map(c => c.credential_id).join();

    for (const id of ['import', 'unread', 'typed', 'digits']) ok(!/made-up|0000/.test(await html(id)), `1: the note of "${id}" is not on the page, nor in its code`);
    ok(/Code goes to the assistant/.test(await at('plain').innerText()) && await at('plain').locator('[aria-label="Show note"]').count() === 0, '1: an ordinary note is shown as before');
    ok(/12000/.test(await at('number').innerText()), '1: and so is one with a number and no word of a code');
    await at('unread').locator('[aria-label="Show note"]').click();
    ok(/the word is made-up-other/.test(await at('unread').innerText()) && reveals() === 'unread', '1: the eye shows it, and the press is recorded (' + reveals() + ')');
    await at('unread').locator('[aria-label="Hide note"]').click();
    ok(!/made-up/.test(await html('unread')) && reveals() === 'unread', '1: pressed again it is hidden');

    await page.evaluate(() => _ccOpenEdit('import', 'modal'));
    ok(!await page.isVisible('#ccEditNotes') && await page.isVisible('#ccEditNotesShow'), '2: Edit does not print the note');
    await page.click('#ccEditSave');
    await page.waitForFunction(() => !document.getElementById('ccEditSave'));
    const saved = calls.find(c => c.action === 'upsert');
    ok(saved && saved.credential.notes === ROWS[0].notes && saved.credential.raw_import === ROWS[0].raw_import, '2: saving without looking keeps the note as it was');
    await page.waitForSelector('.cc-row[data-cc-id=plain]');
    await page.evaluate(() => _ccOpenEdit('import', 'modal'));
    await page.click('#ccEditNotesShow');
    ok(await page.inputValue('#ccEditNotes') === ROWS[0].notes && await page.isVisible('#ccEditNotes') && reveals() === 'unread,import', '2: "Show note" shows it, recorded (' + reveals() + ')');
    await page.click('#ccEditCancel');

    await page.evaluate(() => _ccOpenHistory('plain'));
    await page.waitForSelector('#ccHistBody .cc-event');
    const history = () => page.locator('#ccHistBody').evaluate(el => el.outerHTML);
    ok(!/made-up/.test(await history()) && /@before/.test(await history()), '3: History has dots for the password, words for the rest');
    await page.click('#ccHistBody [data-cc-ev]');
    ok(/made-up-old[^]*made-up-pass/.test(await history()) && reveals() === 'unread,import,plain', '3: its eye shows it, recorded (' + reveals() + ')');
    await page.click('#ccHistClose');

    const before = calls.length;
    await page.evaluate(r => { const box = document.createElement('div'); box.id = 'assignBox'; box.style.cssText = 'position:fixed;top:0;left:0;z-index:99999;background:#fff'; box.innerHTML = _ccReassignHtml(r); document.body.appendChild(box); }, ROWS[0]);
    ok(await page.inputValue('#ccReassign_import') === '' && /Choose client/.test(await page.locator('#assignBox').innerText()), '4: the list starts with no client chosen');
    await page.click('#assignBox button:has-text("Assign to client")');
    await page.waitForTimeout(150);
    ok(calls.length === before, '4: pressed without choosing, nothing is moved');
    await page.click('#ccReassign_importBtn');
    await page.locator('#ccReassign_importMenu [data-cc-select-option]').nth(1).click();
    await page.click('#assignBox button:has-text("Assign to client")');
    await page.waitForTimeout(150);
    ok(calls.length === before + 1 && calls[before].action === 'reassign' && calls[before].client_slug, '4: with a client chosen it is assigned');
    await page.evaluate(() => { document.getElementById('assignBox').remove(); _ccOpenEdit('', 'kasper'); });
    ok(await page.inputValue('#ccEditClient') === '', '4: Add starts with no client chosen too');
    await page.click('#ccEditSave');
    await page.waitForTimeout(150);
    ok(calls.length === before + 1 && await page.isVisible('#ccEditSave'), '4: and does not save without one');
    // The page at /client-credentials has its own look, as in Kasper's tab: title and buttons centred, buttons in one row.
    await page.evaluate(() => { document.querySelectorAll('.cal-import-overlay').forEach(el => el.remove()); navTo('client-credentials'); });
    await page.waitForSelector('#kasperContent .cc-topbar .cc-btn.primary');
    const tops = await page.$$eval('#kasperContent .cc-topbar .cc-actions > *', els => els.map(el => Math.round(el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2)));
    ok(tops.length >= 3 && Math.max(...tops) - Math.min(...tops) < 3, '5: search and buttons sit in one row (' + tops + ')');
    const off = await page.$eval('#kasperContent .cc-topbar .cc-actions', box => { const k = [...box.children].map(el => el.getBoundingClientRect()), b = box.getBoundingClientRect(); return Math.abs((Math.min(...k.map(r => r.left)) - b.left) - (b.right - Math.max(...k.map(r => r.right)))); });
    ok(off < 3, '5: and they are centred (' + Math.round(off) + ')');
    // Dark theme: the main button is not the page's own colour.
    await page.evaluate(() => _syncviewApplyTheme('dark', false));
    await page.waitForTimeout(600);   // the button's colour fades over
    const gap = await page.evaluate(() => { const light = c => c.match(/\d+/g).slice(0, 3).reduce((n, v) => n + Number(v), 0) / 3; return Math.abs(light(getComputedStyle(document.querySelector('#kasperContent .cc-btn.primary')).backgroundColor) - light(getComputedStyle(document.body).backgroundColor)); });
    ok(gap > 80, '6: in dark the main button stands out from the page (' + Math.round(gap) + ')');
    ok(!errors.length, 'no page errors ' + JSON.stringify(errors));
  } catch (e) { ok(false, 'stopped: ' + String(e.message || e).slice(0, 400)); }
  finally { await browser.close(); server.close(); }
  if (failures) { console.error(failures + ' failed'); process.exit(1); }
  console.log('all good');
})();

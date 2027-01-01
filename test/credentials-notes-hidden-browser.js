'use strict';
/* credentials-notes-hidden-browser.js -- Client Credentials (OPEN_REPAIRS 896), in a real browser, fully offline.
 *
 *   1  A note that holds a secret (the client's own words from the onboarding form, any note with the saved password
 *      in it, or one that speaks of a code and has a number, 913) is dots until the eye is pressed, and that press is recorded. An ordinary note is shown as before.
 *   2  Edit does not print it either, and saving without looking keeps the note exactly as it was.
 *   3  History shows a password, a note and the client's words as dots until its eye is pressed, recorded too.
 *   4  "Assign to client" and Add start with no client chosen, and refuse without one: nothing can move to the first
 *      client of the alphabet by one press.
 *   5  On the Client Credentials page, on a computer, every button of an opened client's logins stays inside its card
 *      (three narrow cards side by side used to cut Copy password, Edit and Archive off, 31 Dec 2026).
 *   6  Escape closes the Add, History and Import boxes, the keyboard starts inside them, and a changed box asks first.
 *   7  The client list in the Add box is worked from the keyboard: Enter opens it, the arrows walk it, Enter picks.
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
let failures = 0, wide = false;   // wide: step 5 needs several clients side by side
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
        return reply(body.action === 'list' ? { ok: true, credentials: wide ? ROWS.concat(['b', 'c', 'd'].map(k => row(k, { client_slug: 'other' + k, client_name: 'Other ' + k }))) : ROWS } : body.action === 'history' ? { ok: true, events: EVENTS } : { ok: true });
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
    wide = true;
    await page.goto(`http://127.0.0.1:${server.address().port}/?v=1#client-credentials`, { waitUntil: 'domcontentloaded' });
    for (const width of [1366, 1093]) {
      await page.setViewportSize({ width, height: 700 });
      await page.waitForSelector('#ccKasperBody .cc-card');
      await page.evaluate(() => document.querySelectorAll('#ccKasperBody .cc-card-toggle[aria-expanded=false]').forEach(b => b.click()));
      const cut = await page.evaluate(() => [...document.querySelectorAll('#ccKasperBody .cc-row button')].filter(b => {
        const r = b.getBoundingClientRect(), card = b.closest('.cc-card').getBoundingClientRect();
        return !r.width || r.left < card.left || r.right > card.right;
      }).length);
      ok(cut === 0 && await page.locator('#ccKasperBody .cc-row button').count() > 0, `5: at ${width} wide no button is cut off (${cut} cut)`);
    }
    const boxes = () => page.locator('.cc-sensitive-overlay').count(), focused = () => page.evaluate(() => document.activeElement.id);
    await page.getByRole('button', { name: 'Add credential' }).first().click();
    ok(await focused() === 'ccEditHandle', '6: Add starts with the keyboard in the box (' + await focused() + ')');
    await page.keyboard.type('@typed');
    await page.keyboard.press('Escape');
    ok(await page.locator('#confirmOverlay.active').count() === 1 && await boxes() === 1, '6: Escape on a changed box asks first');
    await page.keyboard.press('Escape');
    ok(await page.locator('#confirmOverlay.active').count() === 0 && await boxes() === 1, '6: Escape on the question keeps the box');
    await page.keyboard.press('Escape');
    await page.click('#confirmYes');
    ok(await boxes() === 0, '6: Discard closes it');
    await page.locator('#ccKasperBody .cc-row [aria-label=History]').first().click();
    await page.keyboard.press('Escape');
    ok(await boxes() === 0, '6: Escape closes History');
    await page.getByRole('button', { name: 'Import from onboarding' }).click();
    await page.keyboard.press('Escape');
    ok(await boxes() === 0, '6: and Import from onboarding');
    await page.getByRole('button', { name: 'Add credential' }).first().click();
    await page.focus('#ccEditClientBtn');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement.classList.contains('cc-select-option'), null, { timeout: 3000 }).catch(() => {});
    const first = await page.evaluate(() => document.activeElement.textContent.trim());
    await page.keyboard.press('ArrowDown');
    const second = await page.evaluate(() => document.activeElement.textContent.trim());
    await page.keyboard.press('Enter');
    ok(first && second && first !== second && await page.locator('#ccEditClientLabel').innerText() === second, '7: Enter, down arrow, Enter picks the second client (' + first + ' then ' + second + ')');
    ok(await focused() === 'ccEditClientBtn', '7: and the keyboard is back on the box');
    await page.keyboard.press('Escape');
    if (await page.locator('#confirmOverlay.active').count()) await page.click('#confirmYes');
    ok(!errors.length, 'no page errors ' + JSON.stringify(errors));
  } catch (e) { ok(false, 'stopped: ' + String(e.message || e).slice(0, 400)); }
  finally { await browser.close(); server.close(); }
  if (failures) { console.error(failures + ' failed'); process.exit(1); }
  console.log('all good');
})();

'use strict';
// Hiring Process, computer size: press a button on one applicant, open another before the save answers. The second
// application must still open and stay open (found by a desktop test, 28 Dec 2026). Offline, made-up applicants.
const assert = require('assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffIdentity } = require('../qa/staff-gate-seed.js');

const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const A = '00000000-0000-4000-8000-00000000000a', B = '00000000-0000-4000-8000-00000000000b';
const who = (id, name) => ({ id, name, email: name.split(' ')[1].toLowerCase() + '@example.invalid', status: 'new', submitted_at: new Date().toISOString(), role_slug: 'client-success-content-manager', state_version: 1, answers: [] });
const PEOPLE = { [A]: who(A, 'Applicant Alpha'), [B]: who(B, 'Applicant Beta') };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
      const req = route.request(), url = req.url();
      const reply = body => route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      if (/key-verify/.test(url)) return reply({ ok: true, role: 'admin', member: ADMIN });
      if (/functions\/v1\/hiring-applications/.test(url)) {
        const body = JSON.parse(req.postData() || '{}');
        if (body.action === 'list') return reply({ ok: true, applications: Object.values(PEOPLE) });
        if (body.action === 'detail') { await wait(900); return reply({ ok: true, application: PEOPLE[body.application_id] }); }
        await wait(600);   // the save: answers while the second application is still on its way
        PEOPLE[body.application_id].status = body.status;
        return reply({ ok: true });
      }
      if (/functions\/v1\//.test(url)) return reply({ ok: true, rows: [] });
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: /\/rest\/v1\//.test(url) ? '[]' : '{}' });
    });
    await seedStaffIdentity(context, ADMIN);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/kasper/hiring-process`, { waitUntil: 'domcontentloaded' });
    await page.click(`.hp-row[data-hp-id="${A}"]`);
    await page.waitForSelector('#hpDetailBody .hp-person-name');
    await page.click('#hpDetailBody button:has-text("On hold"), #hpDetailBody button:has-text("hold")');
    await page.click(`.hp-row[data-hp-id="${B}"]`);
    await wait(3000);
    const shown = await page.$eval('#hpDetailBody', el => el.querySelector('.hp-person-name')?.textContent || el.textContent.trim().slice(0, 60));
    assert.equal(shown, 'Applicant Beta', 'the second application is on screen');
    assert.equal(await page.$$eval('#hpDetailBody button.hp-action[disabled]', els => els.length), 0, 'its buttons can be pressed');
    assert.ok(!errors.length, errors.join(' | '));
    console.log('hiring-switch-while-saving-browser: passed');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(e => { console.error(e.message || e); process.exit(1); });

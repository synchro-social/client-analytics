'use strict';
/*
 * The Calendar's "More options" menu only offers what the signed-in role may do (29 Dec 2026).
 * The menu's rows are `display: flex`, which showed the rows marked `hidden`: editors and designers were offered
 * "Client credentials", and the client link was never marked at all. Offline, made-up data.
 */
const assert = require('assert/strict');
const { createEnv } = require('../docs/syncview-design/tests/lost-work-lib.js');
const { seedStaffIdentity } = require('../qa/staff-gate-seed.js');

(async () => {
  for (const [role, offered] of [['editor', 0], ['designer', 0], ['smm', 1]]) {
    const S = await createEnv();
    try {
      const member = { id: 'm1', name: 'Browser Staff', role, team: null, active: true };
      await seedStaffIdentity(S.ctx, member, 'rk-harness-7f3a9c');
      const page = await S.newPage();
      const json = body => ({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(body) });
      await page.route(/key-verify/, r => r.fulfill(json({ ok: true, role, member })));
      await page.route(/\/rest\/v1\/team_members/, r => r.fulfill(json([member])));
      await S.openCalendar(page);
      await page.locator('#calView [aria-label="More options"]').first().click();
      await page.getByText('Select cards', { exact: true }).waitFor();
      for (const label of ['Client credentials', 'Share with client']) {
        assert.equal(await page.getByText(label, { exact: true }).locator('visible=true').count(), offered, role + ': ' + label);
      }
      assert.deepEqual(page.errors, []);
      console.log('  ok  ' + role);
    } finally { await S.close(); }
  }
  console.log('calendar-menu-roles-browser: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });

'use strict';
// A day changed with no internet: once the connection is back and the change is saved, the Sheet card shows the new day.
require('./helpers/closed-browser');
const assert = require('node:assert/strict');
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');

(async () => {
  const S = await createEnv();
  try {
    const base = S.cards[0]; S.cards.length = 0;
    S.cards.push({ ...base, id: 'o1', name: 'Video 1', order_index: 1, scheduled_date: '2027-01-04', video_deliverable_id: '', graphic_deliverable_id: '', updated_at: new Date(Date.now() - 3600e3).toISOString() });  // fixed-date-ok: the Sheet shows every date
    const page = await S.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await S.openCalendar(page);
    let down = false;
    await page.route(u => /supabase|calendar-upsert|webhook/.test(u.href), r => down ? r.abort('internetdisconnected') : r.fallback());
    const card = () => page.locator('.cal-card[data-pid="o1"]').innerText();
    down = true; await page.context().setOffline(true);
    await page.evaluate(() => _calMovePostToDate('o1', '2027-01-20'));  // fixed-date-ok: the Sheet shows every date
    await sleep(6000);
    assert.match(await card(), /01\/04\/27/, 'not saved: back on its old day');
    down = false; await page.context().setOffline(false);
    await sleep(8000);
    assert.equal(S.cards[0].scheduled_date, '2027-01-20', 'saved by itself when the connection came back');  // fixed-date-ok: the Sheet shows every date
    assert.match(await card(), /01\/20\/27/, 'and the card shows that day');
    assert.deepEqual(errors, []);
    console.log('PASS: a day changed offline shows on the card once it saves');
  } finally { await S.close(); }
})().catch(e => { console.error(e); process.exit(1); });

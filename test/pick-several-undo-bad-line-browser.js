'use strict';
/* Undo of several posts at once on a bad line (26 Dec 2026), on the stateful mocked backend of the lost-work tests.
 *
 * Undo used to say "Undone on 0 of 3" while there was no internet, and the change went through once the line was back. And
 * pressed while the save it undoes was still on its way and then got lost, the posts went on offering the undone change.
 * Whatever happens on the way, the posts end as they were before the change, on the server and on screen.
 */
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');
const failures = [];
const check = (c, m) => { console.log((c ? '  ok  ' : 'FAIL  ') + m); if (!c) failures.push(m); };
const day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(1); d.setDate(n); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(n).padStart(2, '0')].join('-'); };

async function run(what, how) {
  const S = await createEnv(), tag = what + ', ' + how;
  try {
    S.card('p_t1').scheduled_date = day(10);
    for (const n of [2, 3]) S.cards.push({ ...S.card('p_t1'), id: 'p_t' + n, name: 'Test card ' + n, order_index: n, video_deliverable_id: '', graphic_deliverable_id: '', scheduled_date: day(9 + n) });
    const page = await S.newPage(); await S.openCalendar(page);
    const ids = how === 'no internet' ? ['p_t1', 'p_t2', 'p_t3'] : ['p_t2', 'p_t3'];
    const parts = c => [c.id, c.video_status, c.graphic_status, c.caption_status, c.scheduled_date].join(' ');
    const server = () => S.cards.map(parts).join(' | '), before = server();
    if (how === 'no internet') S.offline = true;
    else S.behave['cal-upsert'] = { delay: 3500, mode: 'reject', commit: how === 'the save arrived, its answer did not', times: 2 };
    await page.evaluate(([ids, what]) => {
      calState.selectMode = true; calState.selected = new Set(ids); _calRenderBody();
      if (what === 'days') _pickSetDays('1'); else _pickSetStatus('For SMM Approval');
    }, [ids, what]);
    await sleep(how === 'no internet' ? 3500 : 1500);
    check(await page.evaluate(before => calState.posts.some(p => p._calFailedIntent || !before.includes([p.id, p.video_status, p.graphic_status, p.caption_status, p.scheduled_date].join(' '))), before), tag + ': the change is made, or waits for the line');
    await page.evaluate(() => [...document.querySelectorAll('button')].filter(b => b.textContent.trim() === 'Undo').pop().click());
    await sleep(4500);
    S.offline = false; await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await sleep(6000);
    check(server() === before, tag + ': the server has the posts as they were (' + server() + ')');
    check(await page.evaluate(() => calState.posts.map(p => [p.id, p.video_status, p.graphic_status, p.caption_status, p.scheduled_date].join(' ')).join(' | ')) === before, tag + ': so has the page');
    check(await page.evaluate(() => calState.posts.every(p => !p._saveError && !p._calFailedIntent)), tag + ': and nothing offers the undone change again');
    check(!page.errors.length, tag + ': no page errors ' + JSON.stringify(page.errors));
  } finally { await S.close(); }
}
(async () => {
  const runs = [['status', 'no internet'], ['days', 'no internet'], ['status', 'the save got lost'], ['status', 'the save arrived, its answer did not']];
  await Promise.all([0, 1].map(async () => { for (let r; (r = runs.shift());) await run(...r).catch(e => check(false, r.join(', ') + ' stopped: ' + String(e.message || e).split('\n')[0])); }));
  if (failures.length) { console.error('\npick-several-undo-bad-line: ' + failures.length + ' FAILED'); process.exit(1); }
  console.log('\npick-several-undo-bad-line: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });

'use strict';
/* frame-notes-task-browser.js -- "What to change in the video" on the task in SyncLinear (Sidney, 23 Dec 2026). Fully
 * mocked: nothing reaches a live backend.
 *
 *   A the newest version that has notes is the list; Done shows at once, saves once and can be taken back
 *   B "Can't do it" asks why, Escape closes the question, the reason shows under the note
 *   C a refused tick is taken off again, says so, and Retry works
 *   D no list on a thumbnail task, on an approved task, or when Frame.io cannot be read; no buttons without the table
 *
 * SHOTS=<folder> saves a picture.
 */
const path = require('path');
const { createEnv, sleep } = require('./lost-work-lib');

const CORS = { 'access-control-allow-origin': '*' };
const SHOTS = process.env.SHOTS || '';
let failures = 0;
const ok = (c, m) => { if (c) console.log('  ok  ' + m); else { failures++; console.error('FAIL  ' + m); } };
const until = async (fn, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(40); } return false; };
const C = (id, text, s) => ({ id, author: 'Kasper', text, time_seconds: s, created_at: '2026-12-20T10:00:00.000Z', done: false });

async function world(opt = {}) {
  const S = await createEnv({ context: SHOTS ? { deviceScaleFactor: 2 } : {} });
  const net = { ticks: [], fail: [], reads: 0 };
  S.deliv.find(d => d.id === 'del_vid_1').status = opt.status || 'tweak';
  await S.ctx.route('**/functions/v1/production-write', r => {
    const b = JSON.parse(r.request().postData() || '{}');
    if (b.action !== 'asset_access_read') return r.fallback();
    const slot = (slot, url) => ({ slot, state: url ? 'available' : 'missing', url: url || null });
    return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ ok: true, complete: true, id: b.id, client_slug: b.client_slug, team: /gra/.test(b.id) ? 'graphics' : 'video', assets: [slot('filming_plan'), slot('raw_footage'), slot('delivery_folder'), slot('deliverable_file', 'https://f.io/FixtureTask')] }) });
  });
  await S.ctx.route('**/functions/v1/frame-notes', r => {
    if (r.request().method() === 'OPTIONS') return r.fallback();
    const b = JSON.parse(r.request().postData() || '{}');
    const send = (status, body) => r.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
    if (b.action === 'asked') {
      net.reads++;
      if (opt.down) return send(502, { ok: false, error: 'frame_unavailable' });
      if (opt.odd) return send(200, { ok: true });
      return send(200, { ok: true, can_tick: !opt.noTable, versions: 2, ticks: {}, current: { version: 2, file_id: 'f2', comments: [] },
        previous: { version: 1, file_id: 'f1', comments: [C('n1', 'Cut the pause after the hook.', 5), C('n2', 'Bigger subtitles <b>here</b>.', 13), C('n3', 'Warmer music.', null)] } });
    }
    net.ticks.push(b);
    const f = net.fail.shift();
    return f ? send(f, { ok: false, error: 'forbidden' }) : send(200, { ok: true });
  });
  const page = await S.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await S.openProduction(page);
  return { S, net, page, errors, task: async id => { await page.evaluate(id => _prodOpenDeliverable(id), id); await page.waitForSelector('.prod-activity', { timeout: 8000 }); } };
}
const row = (page, id) => page.locator('[data-fn-note="' + id + '"]');
const list = page => page.locator('.prod-frame-notes').innerText().catch(() => '');

(async () => {
  let w = await world();
  try {
    await w.task('del_vid_1');
    ok(await until(async () => /What to change in the video/.test(await list(w.page))), 'A: the task shows what to change');
    const text = (await list(w.page)).replace(/\s+/g, ' ');
    ok(/0 of 3 done\. The reviewer sees these ticks\./.test(text) && /0:05 Kasper Cut the pause/.test(text) && /Bigger subtitles <b>here<\/b>\./.test(text), 'A: every note, its second, who wrote it, as plain text: ' + text.slice(0, 120));
    await row(w.page, 'n1').getByRole('button', { name: 'Done', exact: true }).click();
    ok(/1 of 3 done/.test(await list(w.page)), 'A: Done shows at once');
    ok(await until(() => w.net.ticks.length === 1) && w.net.ticks[0].comment_id === 'n1' && w.net.ticks[0].state === 'done' && w.net.ticks[0].member_id === 'm1', 'A: and saves once');
    await row(w.page, 'n1').getByRole('button', { name: 'Done', exact: true }).click();
    ok(await until(() => w.net.ticks.length === 2) && w.net.ticks[1].state === '' && /0 of 3/.test(await list(w.page)), 'A: a second press takes it back');

    const cant = row(w.page, 'n3').getByRole('button', { name: 'Can’t do it' });
    await cant.click();
    await w.page.keyboard.press('Escape');
    ok(!await w.page.locator('.fv-ask-f').count() && await w.page.locator('.prod-activity').count(), 'B: Escape closes the question only');
    await cant.click();
    await w.page.keyboard.type('No music without words left');
    await row(w.page, 'n1').getByRole('button', { name: 'Done', exact: true }).click();
    await w.page.evaluate(() => _prodRender());
    ok(/1 of 3 done/.test(await list(w.page)) && await w.page.locator('.fv-ask-f input').inputValue() === 'No music without words left', 'B: a tick on another note and a redraw of the task keep the words being typed');
    await w.page.locator('.fv-ask-f input').press('Enter');
    ok(await until(() => w.net.ticks.some(t => t.comment_id === 'n3' && t.state === 'not_done' && t.reason === 'No music without words left')) && /Not done: No music without words left/.test(await list(w.page)), 'B: the reason is saved and shows under the note');
    if (SHOTS) await w.page.screenshot({ path: path.join(SHOTS, 'task.png') });

    w.net.fail = [403];
    await row(w.page, 'n2').getByRole('button', { name: 'Done', exact: true }).click();
    ok(await until(async () => /That tick was not saved/.test(await w.page.locator('body').innerText())) && !await row(w.page, 'n2').locator('.is-done').count(), 'C: a refused tick comes off and says so');
    await w.page.getByRole('button', { name: 'Retry' }).click();
    ok(await until(async () => await row(w.page, 'n2').locator('.is-done').count() === 1), 'C: Retry works');
    ok(w.net.reads === 1 && !w.errors.length, 'the notes were read once, no page errors ' + w.errors.join(' | '));

    await w.task('del_gra_1');
    await sleep(900);
    ok(!await w.page.locator('.fv-ask').count(), 'D: no list on a thumbnail task');
    await w.S.close();
    const D = await Promise.all([{ status: 'approved' }, { down: true }, { noTable: true }, { odd: true }].map(async o => { const x = await world(o); await x.task('del_vid_1'); await sleep(1800); await x.page.evaluate(() => _prodRender()).catch(e => x.errors.push(String(e))); const got = { errors: x.errors.length, list: await x.page.locator('.fv-ask-r').count(), buttons: await x.page.locator('.fv-ask-b').count() }; await x.S.close(); return got; }));
    ok(!D[0].list && !D[1].list, 'D: nothing on an approved task, nor when Frame.io cannot be read');
    ok(!D[3].list && !D[3].errors, 'D: an answer with a piece missing shows nothing and never breaks the task');
    ok(D[2].list === 3 && !D[2].buttons, 'D: before the database has the table the notes show without buttons');
  } catch (e) { failures++; console.error('FAIL  stopped: ' + (e && e.stack || e)); if (SHOTS) await w.page.screenshot({ path: path.join(SHOTS, 'task-stopped.png') }).catch(() => {}); await w.S.close().catch(() => {}); }
  console.log(failures ? failures + ' failed' : 'frame-notes-task: all passed');
  process.exit(failures ? 1 : 0);
})();

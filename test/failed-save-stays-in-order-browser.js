'use strict';
/* A SAVE THAT FAILED KEEPS ITS PLACE (27 Dec 2026). Fully mocked (lost-work-lib.js); nothing reaches a live backend.
 *
 * 1. A status whose card save is being tried again never goes over a newer pick.
 * 2. A, then B, then A again while the card save is being tried again: the last pick is what the server holds. On Samples too.
 * 3. A caption that did not save stays in its box, with "Save failed · Retry", when a teammate changes something else on
 *    the card and the page reads it. Retry sends that caption only.
 * 4. The same, and the teammate changed the caption itself: Retry asks whose to keep, and nothing is sent over theirs.
 * 5. The same two for a status the server refused.
 * 6. A caption that did not save and is typed back to what it was: the mark goes, and nothing is sent.
 * 7. As 3, just after another change on that card did save.
 * 8. The network of the other caption did not save, and the teammate picked another one: Retry asks.
 * 9. The same, and the first network is picked again: nothing goes over the teammate's.
 */
const { createEnv, sleep } = require('../docs/syncview-design/tests/lost-work-lib');
const failures = [];
const check = (c, m) => { console.log((c ? '  ok  ' : 'FAIL  ') + m); if (!c) failures.push(m); };
const ONLY = process.env.SAVE_CASE ? new RegExp('^(' + process.env.SAVE_CASE + ')$') : null;
const CARD = '.cal-card[data-pid="p_t1"] ', BOX = CARD + '[data-fld=caption]';
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(100); } return false; }

// A request the server already carried out is answered with the row as it is, and changes nothing.
async function repeats(S, row) {
  const got = new Set(); S.again = 0;
  await S.ctx.route('**/functions/v1/production-write*', async r => {
    const b = r.request().postDataJSON() || {};
    if (b.operation !== 'status' || b.reconcile_only) return r.fallback();
    if (!got.has(b.request_id)) { got.add(b.request_id); return r.fallback(); }
    S.again++;
    return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify({ ok: true, native_committed: true, replayed: true, row }) });
  });
}
const pick = async (page, pid, slug) => {
  await page.click(`.cal-card[data-pid="${pid}"] .cal-fld-substatus-trigger >> nth=0`);
  await page.click('.cal-fld-status-item.cal-fld-status-' + slug);
};
const closeNotice = page => page.evaluate(() => { if (document.getElementById('confirmOverlay').classList.contains('active')) document.getElementById('confirmYes').click(); });
const view = page => page.evaluate(() => {
  const p = calState.posts.find(x => x.id === 'p_t1'), c = document.querySelector('.cal-card[data-pid="p_t1"]');
  return { caption: c.querySelector('[data-fld=caption]').value, video: p.video_status, failed: /Save failed/.test((c.querySelector('[data-saving]') || {}).textContent || ''), asks: /Keep mine/.test(c.innerText) };
});
const sends = (S, from) => S.log.slice(from).filter(l => /^gw:status|^cal-upsert/.test(l.key)).map(l => l.summary);
const mate = async (S, page, patch) => { S.setCardField('p_t1', patch, 'mate'); await page.evaluate(() => loadCalendarPosts({ background: true })); await sleep(1500); await closeNotice(page); };
const retry = async page => { await page.evaluate(() => _calRetrySave('p_t1')); await sleep(2500); };

const CASES = {
  async 1() {
    const S = await createEnv(), page = await S.newPage(); await S.openCalendar(page);
    S.behave['cal-upsert'] = { mode: 'http', status: 500, commit: false, times: 2 };
    await pick(page, 'p_t1', 'for-smm-approval');
    const tries = () => S.log.filter(l => l.key === 'cal-upsert').length;
    await until(() => tries() >= 2, 10000);
    await sleep(7800);   // the third try is due half a second from now
    S.behave['read:calendar_posts'] = { delay: 900 };   // the newer pick is still being checked when it comes
    await pick(page, 'p_t1', 'client-approval');
    await sleep(5000); delete S.behave['read:calendar_posts']; await sleep(2500);
    check(S.card('p_t1').video_status === 'Client Approval' && S.deliv[0].status === 'client_approval', '1: the newer pick stands (' + S.card('p_t1').video_status + ', ' + S.deliv[0].status + ')');
    check((await view(page)).video === 'Client Approval', '1: and it is what the card shows');
    return S;
  },
  async 2() {
    const S = await createEnv(), page = await S.newPage(); await repeats(S, S.deliv[0]); await S.openCalendar(page);
    S.behave['cal-upsert'] = { mode: 'http', status: 500, commit: false, times: 3 };
    for (const s of ['for-smm-approval', 'client-approval', 'for-smm-approval']) { await pick(page, 'p_t1', s); await sleep(1300); }
    await until(() => S.card('p_t1').video_status === 'For SMM Approval', 14000); await sleep(1500);
    check(S.card('p_t1').video_status === 'For SMM Approval' && S.deliv[0].status === 'smm_approval', '2: the last pick stands (' + S.card('p_t1').video_status + ', ' + S.deliv[0].status + ')');
    return S;
  },
  async samples() {
    const S = await createEnv(), page = await S.newPage(); await repeats(S, S.sampleDeliv[0]); await S.openSamples(page);
    S.behave['sxr-upsert'] = { mode: 'http', status: 500, commit: false, times: 3 };
    for (const s of ['for-smm-approval', 'client-approval', 'for-smm-approval']) { await pick(page, 'sr_t1', s); await sleep(1300); }
    await page.evaluate(() => _sxrRetrySave('sr_t1')); await sleep(3000);
    check(S.card('sr_t1').video_status === 'For SMM Approval' && S.sampleDeliv[0].status === 'smm_approval', '2, Samples: the last pick stands (' + S.card('sr_t1').video_status + ', ' + S.sampleDeliv[0].status + ')');
    return S;
  },
  async 3() {
    const S = await createEnv(), page = await S.newPage(); await S.openCalendar(page);
    S.behave['cal-upsert'] = { mode: 'http', status: 500, commit: false, times: 1 };
    await page.fill(BOX, 'My long own caption.'); await page.locator(BOX).blur(); await sleep(2000);
    await mate(S, page, { name: 'New name by teammate' });
    const v = await view(page);
    check(v.caption === 'My long own caption.' && v.failed, '3: the words and their mark are still on the card (' + JSON.stringify(v) + ')');
    const from = S.log.length; await retry(page);
    const out = sends(S, from);
    check(S.card('p_t1').caption === 'My long own caption.' && S.card('p_t1').name === 'New name by teammate', '3: Retry saves the caption and leaves the new name alone');
    check(out.length === 1 && !/video_status|"name"/.test(out[0]), '3: and sends nothing else (' + out.join(' ') + ')');
    return S;
  },
  async 4() {
    const S = await createEnv(), page = await S.newPage(); await S.openCalendar(page);
    S.behave['cal-upsert'] = { mode: 'http', status: 500, commit: false, times: 1 };
    await page.fill(BOX, 'My long own caption.'); await page.locator(BOX).blur(); await sleep(2000);
    await mate(S, page, { caption: 'Teammate caption' });
    const from = S.log.length; await retry(page);
    const v = await view(page);
    check(v.asks && v.caption === 'My long own caption.' && !v.failed, '4: Retry asks whose caption to keep (' + JSON.stringify(v) + ')');
    check(S.card('p_t1').caption === 'Teammate caption' && !sends(S, from).length, '4: nothing went over the teammate\'s caption');
    return S;
  },
  async 5() {
    for (const [patch, what] of [[{ name: 'New name by teammate' }, 'something else'], [{ video_status: 'Kasper Approval' }, 'the same status']]) {
      const S = await createEnv(), page = await S.newPage(); await S.openCalendar(page);
      S.behave['gw:status'] = { mode: 'http', status: 409, body: { ok: false, error: 'write_failed_x' }, commit: false, times: 9 };
      await pick(page, 'p_t1', 'client-approval'); await sleep(2500); await closeNotice(page);
      await mate(S, page, patch);
      check((await view(page)).failed, '5: the refused status keeps its mark when a teammate changes ' + what);
      delete S.behave['gw:status'];
      await retry(page);
      const now = S.card('p_t1').video_status, v = await view(page);
      if (patch.name) check(now === 'Client Approval' && S.card('p_t1').name === patch.name, '5: Retry saves it (' + now + ')');
      else check(v.asks && now === 'Kasper Approval', '5: Retry asks, and nothing went over theirs (' + now + ')');
      check(!page.errors.length, '5: no page errors ' + page.errors.join(' '));
      await S.close();
    }
  },
  async 6() {
    const S = await createEnv(), page = await S.newPage(); await S.openCalendar(page);
    const was = S.card('p_t1').caption;
    S.behave['cal-upsert'] = { mode: 'http', status: 500, commit: false, times: 1 };
    await page.fill(BOX, 'My long own caption.'); await page.locator(BOX).blur(); await sleep(2000);
    check((await view(page)).failed, '6: the caption did not save');
    await page.fill(BOX, was); await page.locator(BOX).blur(); await sleep(2500);
    const v = await view(page);
    check(v.caption === was && !v.failed && S.card('p_t1').caption === was, '6: typed back, nothing is left to retry (' + JSON.stringify(v) + ')');
    return S;
  },
  async 7() {
    const S = await createEnv(), page = await S.newPage(); await S.openCalendar(page);
    await pick(page, 'p_t1', 'for-smm-approval'); await until(() => S.card('p_t1').video_status === 'For SMM Approval', 8000); await sleep(1500);
    S.behave['cal-upsert'] = { mode: 'http', status: 500, commit: false, times: 1 };
    await page.fill(BOX, 'My long own caption.'); await page.locator(BOX).blur(); await sleep(2000);
    await mate(S, page, { name: 'New name by teammate' });
    const v = await view(page);
    check(v.caption === 'My long own caption.' && v.failed, '7: the words and their mark are still on the card (' + JSON.stringify(v) + ')');
    const from = S.log.length; await retry(page);
    const out = sends(S, from);
    check(S.card('p_t1').caption === 'My long own caption.' && S.card('p_t1').name === 'New name by teammate', '7: Retry saves the caption and leaves the new name alone');
    check(out.length === 1 && !/video_status|"name"/.test(out[0]), '7: and sends nothing else (' + out.join(' ') + ')');
    return S;
  },
  async 8() {
    const S = await createEnv(); S.setCardField('p_t1', { caption_alt: 'The other caption.', caption_alt_platform: 'linkedin' }, 'mate');
    const page = await S.newPage(); await S.openCalendar(page);
    await page.click(CARD + '[data-captab="alt"]'); await sleep(300);
    S.behave['cal-upsert'] = { mode: 'http', status: 500, commit: false, times: 1 };
    await page.evaluate(() => _calCapPlatPick('p_t1', 'tiktok', 'change')); await sleep(2500);
    check((await view(page)).failed, '8: the network did not save');
    await mate(S, page, { caption_alt_platform: 'youtube' });
    const from = S.log.length; await retry(page);
    check((await view(page)).asks && S.card('p_t1').caption_alt_platform === 'youtube' && !sends(S, from).length, '8: Retry asks, and theirs stays (' + S.card('p_t1').caption_alt_platform + ')');
    check(!(await view(page)).failed, '8: once asked, no Retry is left beside the question to go around it');
    return S;
  },
  async 9() {
    const S = await createEnv(); S.setCardField('p_t1', { caption_alt: 'The other caption.', caption_alt_platform: 'linkedin' }, 'mate');
    const page = await S.newPage(); await S.openCalendar(page);
    await page.click(CARD + '[data-captab="alt"]'); await sleep(300);
    S.behave['cal-upsert'] = { mode: 'http', status: 500, commit: false, times: 1 };
    await page.evaluate(() => _calCapPlatPick('p_t1', 'tiktok', 'change')); await sleep(2500);
    S.setCardField('p_t1', { caption_alt_platform: 'youtube' }, 'mate');   // not read here yet
    await page.evaluate(() => _calCapPlatPick('p_t1', 'linkedin', 'change')); await sleep(3000);
    check(S.card('p_t1').caption_alt_platform === 'youtube', '9: the first network picked again does not go over theirs (' + S.card('p_t1').caption_alt_platform + ')');
    return S;
  },
};
(async () => {
  await Promise.all(['1 2', '3 4 samples', '5 6 7 8 9'].map(async lane => {
    for (const n of lane.split(' ')) {
      if (ONLY && !ONLY.test(n)) continue;
      try { const S = await CASES[n](); if (S) await S.close(); } catch (e) { check(false, n + ' threw ' + String(e && e.message || e).split('\n')[0]); }
    }
  }));
  console.log(failures.length ? '\n' + failures.length + ' FAILED' : '\nall passed');
  process.exit(failures.length ? 1 : 0);
})();

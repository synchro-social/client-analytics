'use strict';
/*
 * NOTHING A CLIENT DOES ON THE REVIEW TAB IS LOST, OR HELD UP (thread "Make the client's pages fast and solid",
 * 22 Dec 2026). Real browser, fully offline, the review page's own fixture (fictional client, cards and token), the
 * switches as they are live for every client.
 *   comment  a comment on its way holds no button: Approve works at once, and both land;
 *   line     a comment sent while the line is down goes by itself once it is back, once;
 *   leave    a comment, a change and a second change behind it, and the page gone right after: all three reach the team,
 *            each once, in the order they were written;
 *   hidden   the page only hidden (all a phone tells before it stops one): the change still waiting its turn goes now;
 *   words    Cancel or Escape in the caption editor offers the typed words back ("Edit discarded", Undo); a change box
 *            closed with Cancel still holds its words when it is opened again;
 *   place    a refresh opens on the post and the part the client was on;
 *   second   a second click that lands as the page moves to the next part does not approve that part;
 *   own      an answer the page had to hold and send again is never announced as somebody else's, and after a refresh
 *            the page says at once that nothing is lost.
 * Every part fails on main. Run one part: --only=words
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const F = require('./fixtures/review-stage-fixture.js');

const ONLY = (process.argv.find(a => a.startsWith('--only=')) || '').slice(7);
const run = k => !ONLY || ONLY.split(',').includes(k);
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const { inS, sleep } = F;
const url = origin => origin + '/index.html?' + new URLSearchParams({ c: F.CLIENT, v: 'calendar', tab: 'review', t: F.TOKEN });
const R = (t, fn, arg) => t.page.evaluate(([src, a]) => { const r = document.getElementById('svReviewStage').shadowRoot; return (0, eval)('(' + src + ')')(r, a); }, [fn.toString(), arg]);
const text = t => R(t, r => r.getElementById('rsApp').textContent.replace(/\s+/g, ' '));
const card = (t, id) => t.state.cards.find(c => c.id === (id || 'rs1'));
const notes = (t, col, id) => { try { return JSON.parse(String(card(t, id)[col] || '[]')); } catch (e) { return []; } };
const times = (t, col, words) => notes(t, col).filter(n => n.body === words).length;
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 15000)) { if (await fn()) return true; await sleep(60); } return false; }
async function openIt(browser, origin, o) {
  const t = await F.open(browser, origin, Object.assign({ stage: 'client', flags: 'on', polish: true, linkedParts: true, mergeComments: true, nativeReceipts: true, project: true, width: 1440, height: 900 }, o));
  await t.page.goto(url(origin), { waitUntil: 'domcontentloaded' });
  await F.waitNew(t); await sleep(1200);
  return t;
}
const again = async (t, origin) => { await t.page.goto(url(origin), { waitUntil: 'domcontentloaded' }); await F.waitNew(t); };
const at = t => R(t, r => ({ post: (r.querySelector('.chipp.cur') || { dataset: {} }).dataset.id, part: (r.querySelector('.stp.on') || { dataset: {} }).dataset.step }));
const goStep = async (t, part) => { await inS(t.page, '[data-step="' + part + '"]').click(); await until(async () => (await at(t)).part === part); await sleep(400); };
async function comment(t, words) { await inS(t.page, '#ta').fill(words); await F.openCmt(t.page); await inS(t.page, '#cmtBtn').click(); }
async function change(t, part, words) {
  await inS(t.page, '#ta').fill(words);
  const chip = inS(t.page, '[data-pc="' + part + '"]');
  if (await chip.getAttribute('aria-pressed') !== 'true') await chip.click();   // it stays picked for the next change
  await inS(t.page, '#sendBtn').click();
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const part = async (name, fn, o) => {
    if (!run(name)) return;
    console.log('--- ' + name + ' ---');
    const t = await openIt(browser, origin, o);
    try { await fn(t); expect(!t.errors.length, name + ': no page errors (' + t.errors.join(' | ') + ')'); } finally { await t.ctx.close(); }
  };
  try {
    await part('comment', async t => {
      Object.assign(t.state, { writeDelay: 1500 });
      const words = 'Lovely colours on this one.';
      await comment(t, words);
      await sleep(100);
      const ok = inS(t.page, '#dec [data-ok="video"]');
      expect(await ok.isEnabled() && !times(t, 'video_tweaks', words), 'comment: Approve can be pressed while the comment is on its way');
      await ok.click();
      const landed = await until(() => card(t).video_status === 'Approved' && times(t, 'video_tweaks', words) === 1);
      expect(landed, 'comment: the comment and the approval both land (' + card(t).video_status + ', ' + times(t, 'video_tweaks', words) + ')');
      expect(!notes(t, 'video_tweaks').some(n => n.body === words && n.is_tweak), 'comment: it asks for no change');
    });

    await part('line', async t => {
      const words = 'One thought for the next one.';
      t.state.writeOffline = true;
      await comment(t, words);
      await sleep(1500);
      expect((await text(t)).includes(words) && !times(t, 'video_tweaks', words), 'line: the comment stays in the conversation while the line is down');
      t.state.writeOffline = false;
      expect(await until(() => times(t, 'video_tweaks', words) === 1, 20000), 'line: it goes by itself once the line is back');
      await sleep(4000);
      expect(times(t, 'video_tweaks', words) === 1 && !/not sent|tap to retry/i.test(await text(t)), 'line: once, and nothing says it was not sent');
    });

    await part('leave', async t => {
      Object.assign(t.state, { writeDelay: 700 });
      const A = 'A comment first.', B = 'Brighter, please.', C = 'And a bigger logo.';
      await comment(t, A);
      await change(t, 'graphic', B);
      await change(t, 'graphic', C);
      await sleep(40);
      await t.page.goto('about:blank');
      t.state.writeDelay = 0;
      await sleep(900);
      await again(t, origin);
      const count = () => [times(t, 'video_tweaks', A), times(t, 'graphic_tweaks', B), times(t, 'graphic_tweaks', C)].join();
      await until(() => count() === '1,1,1', 20000);
      await sleep(4000);
      expect(count() === '1,1,1' && card(t).graphic_status === 'Tweaks Needed', 'leave: all three reach the team, each once (' + count() + ', ' + card(t).graphic_status + ')');
      const order = notes(t, 'graphic_tweaks').filter(n => n.body === B || n.body === C).sort((x, y) => x.created_at < y.created_at ? -1 : 1).map(n => n.body + n.round);
      expect(order.join() === [B + 1, C + 2].join(), 'leave: in the order they were written (' + order.join(' / ') + ')');
      const seen = await text(t);
      expect(seen.split(B).length === 2 && seen.split(C).length === 2 && !await inS(t.page, '#ta').inputValue(), 'leave: the conversation shows each change once and the box is empty');
    });

    await part('hidden', async t => {
      t.state.writeHang = true;   // the first change gets no answer
      await change(t, 'caption', 'Shorter, please.');
      await change(t, 'caption', 'And no hashtags.');
      await sleep(300);
      t.state.writeHang = false;
      expect(!times(t, 'caption_tweaks', 'And no hashtags.'), 'hidden: (control) the second change waits for the first');
      await t.page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
      expect(await until(() => times(t, 'caption_tweaks', 'And no hashtags.') === 1, 5000), 'hidden: it goes as soon as the page is hidden');
      expect(/And no hashtags\./.test(await text(t)), 'hidden: and stays in the conversation');
    });

    await part('words', async t => {
      const words = 'A caption the client typed for five minutes.';
      const toast = () => R(t, r => { const e = r.getElementById('rsToast'); return e && e.classList.contains('on') ? e.innerText.replace(/\s+/g, ' ').trim() : ''; });
      await goStep(t, 'caption');
      for (const how of ['Cancel', 'Escape']) {
        await inS(t.page, '#editBtn').click();
        await inS(t.page, '#capTa').fill(words);
        if (how === 'Cancel') await inS(t.page, '#capCancel').click(); else await inS(t.page, '#capTa').press('Escape');
        expect(await until(async () => /^Edit discarded Undo$/.test(await toast()), 1500), 'words: ' + how + ' says the edit was discarded, with Undo (' + await toast() + ')');
        await inS(t.page, '#toastUndo').click();
        expect(await until(async () => await inS(t.page, '#capTa').count() && await inS(t.page, '#capTa').inputValue() === words, 1500), 'words: Undo after ' + how + ' opens the editor with the words');
        await inS(t.page, '#capCancel').click();
        await sleep(200);
      }
      await inS(t.page, '#editBtn').click();
      expect(await inS(t.page, '#capTa').inputValue() === card(t).caption, 'words: without Undo the next edit starts from the caption');
      await inS(t.page, '#capCancel').click();
      await sleep(200);
      expect(!t.state.writeAttempts, 'words: nothing was sent');

      await goStep(t, 'video');
      await inS(t.page, '#drow [data-chg="video"]').click();
      await inS(t.page, '#drow #ta').fill('Start on the second shot.');
      await inS(t.page, '#cmpCancel').click();
      await sleep(200);
      await inS(t.page, '#drow [data-chg="video"]').click();
      expect(await inS(t.page, '#drow #ta').inputValue() === 'Start on the second shot.', 'words: a change box closed with Cancel still holds its words');
    });

    await part('place', async t => {
      await inS(t.page, '.chipp[data-id="rs3"]').click();
      await until(async () => (await at(t)).post === 'rs3');
      await sleep(400);
      const parts = await R(t, r => [...r.querySelectorAll('.stp[data-step]')].map(b => b.dataset.step));
      const last = parts[parts.length - 1];
      await goStep(t, last);
      await again(t, origin);
      const now = await at(t);
      expect(now.post === 'rs3' && now.part === last, 'place: a refresh opens on the same post and part (' + JSON.stringify(now) + ', was rs3 ' + last + ')');
      Object.assign(card(t, 'rs3'), { video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved' });
      await again(t, origin);
      expect((await at(t)).post === 'rs1', 'place: a post that is done by then gives way to the first one waiting (' + JSON.stringify(await at(t)) + ')');
    });

    await part('second', async t => {
      await R(t, r => {
        const was = r.querySelector('.stp.on').dataset.step;
        window.__second = 0;
        // The hand is already on its way when the next part takes the button's place.
        const look = () => { const on = r.querySelector('.stp.on'), b = r.querySelector('#dec [data-ok]'); if (on && on.dataset.step !== was && b && b.dataset.ok === on.dataset.step) { window.__second++; b.click(); return; } requestAnimationFrame(look); };
        look();
      });
      await inS(t.page, '#dec [data-ok="video"]').click();
      expect(await until(() => t.page.evaluate(() => window.__second), 6000), 'second: (control) a click landed as the next part appeared');
      await sleep(1500);
      expect(card(t).video_status === 'Approved' && card(t).graphic_status === 'Client Approval', 'second: the next part still waits (' + card(t).graphic_status + ')');
      await inS(t.page, '#dec [data-ok="graphic"]').click();
      expect(await until(() => card(t).graphic_status === 'Approved', 6000), 'second: a click on purpose approves it');
    });

    await part('own', async t => {
      const elsewhere = /another window|by your team/i;
      t.state.writeFail = 50;   // the server is down for a while
      await inS(t.page, '#dec [data-ok="video"]').click();
      await sleep(1200);
      await again(t, origin);
      expect(await until(async () => /Nothing is lost/.test(await text(t)), 3000), 'own: after a refresh the page says at once that nothing is lost');
      t.state.writeFail = 0;
      let said = false;
      const landed = await until(async () => { said = said || elsewhere.test(await text(t)); return card(t).video_status === 'Approved'; }, 30000);
      for (let i = 0; i < 20; i++) { said = said || elsewhere.test(await text(t)); await sleep(100); }
      expect(landed && !said, 'own: it lands by itself, and is not announced as somebody else\'s');
    });
  } finally {
    await browser.close(); server.close();
  }
  if (failures.length) { console.error('\nreview-client-never-lost-browser: ' + failures.length + ' failed'); process.exit(1); }
  console.log('\nreview-client-never-lost-browser: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });

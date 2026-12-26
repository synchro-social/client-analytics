'use strict';
/*
 * NOTHING A CLIENT DOES ON THE REVIEW TAB IS LOST, OR HELD UP (thread "Make the client's pages fast and solid",
 * 22 Dec 2026). Real browser, fully offline, the review page's own fixture (fictional client, cards and token), the
 * switches as they are live for every client.
 *   comment  a comment on its way holds no button: Approve works at once, and both land;
 *   line     a comment sent while the line is down goes by itself once it is back, once;
 *   drop     quick approvals in a row while the line is down: every one of them arrives once it is back;
 *   leave    a comment, a change and a second change behind it, and the page gone right after: all three reach the team,
 *            each once, in the order they were written;
 *   more     one more thing about a part they already asked a change on: that part is offered again, so the words never
 *            land on the only part that is left;
 *   box      after a change is sent under one part, the next part has its message box, and an approval there moves on;
 *            words typed and not sent under a part go on in the message box, still about that part;
 *   refused  a refused approval on one part never makes the next part's approval, which is saved, read as "Not saved";
 *   elsewhere  an answer refused while they look at another post: a message names the post (both, when two are refused);
 *   finish   "Finish reviewing" with words still in the box asks first: they are sent, or left out on purpose;
 *   hidden   the page only hidden (all a phone tells before it stops one): the change still waiting its turn goes now;
 *   switch   another app opened while an approved caption is being read against the team's: a newer one is not approved unseen;
 *   words    Cancel or Escape in the caption editor offers the typed words back ("Edit discarded", Undo); a change box
 *            closed with Cancel still holds its words when it is opened again;
 *   place    a refresh opens on the post and the part the client was on;
 *   second   a second click that lands as the page moves to the next part does not approve that part;
 *   picked   an Approve on a part the client picked themselves counts, also right after the page moved by itself;
 *   phone    on a phone the next step tapped at any moment around the page's own move: that Approve counts, and a part
 *            picked while the page was about to move stays on show; quick presses in a row that run over the page's own move approve nothing on the new part;
 *   own      an answer the page had to hold and send again is never announced as somebody else's, and after a refresh
 *            the page says at once that nothing is lost.
 *   half     a change half written under a part, then a refresh, another post or another part: back on it the box is open
 *            there again with the words, and Cancel gives Approve back (OPEN_REPAIRS 899). Words that went on in the
 *            conversation have "Write it here" under the part. On a phone too.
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
async function comment(t, words) { await inS(t.page, '#ta').fill(words); await inS(t.page, '#cmtBtn').click(); }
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

    // An Approve waits for the comment just sent; a refresh in that moment must not lose it, nor a line that is down.
    await part('waits', async t => {
      Object.assign(t.state, { writeDelay: 2500 });
      const words = 'Not before Friday, please.';
      await comment(t, words);
      await sleep(100);
      await inS(t.page, '#dec [data-ok="video"]').click();
      await sleep(150);
      expect(card(t).video_status === 'Client Approval', 'waits: the approve waits for the comment');
      await again(t, origin);
      const landed = await until(() => card(t).video_status === 'Approved' && times(t, 'video_tweaks', words) === 1);
      expect(landed, 'waits: after a refresh both land, once (' + card(t).video_status + ', ' + times(t, 'video_tweaks', words) + ')');
      t.state.writeDelay = 0;
      await goStep(t, 'graphic');
      await t.ctx.setOffline(true);
      await comment(t, 'And this one too.');
      await sleep(100);
      await inS(t.page, '#dec [data-ok="graphic"]').click();
      await sleep(600);
      await t.ctx.setOffline(false);
      const back = await until(() => card(t).graphic_status === 'Approved' && times(t, 'graphic_tweaks', 'And this one too.') === 1);
      expect(back, 'waits: pressed with no connection, both go when it is back (' + card(t).graphic_status + ', ' + times(t, 'graphic_tweaks', 'And this one too.') + ')');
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

    // Quick approvals in a row and the line drops under all of them. The next save took the failure mark off the card
    // before the first one was asked how it went: the page said "Approved", and that approval was forgotten.
    for (const order of [['caption', 'video'], ['caption', 'video', 'graphic'], ['video', 'caption', 'graphic']]) {
      await part('drop', async t => {
        Object.assign(t.state, { writeDelay: 1200, writeOffline: true });
        await R(t, async (r, parts) => {
          const wait = ms => new Promise(done => setTimeout(done, ms));
          for (const p of parts) { r.querySelector('[data-step="' + p + '"]').click(); await wait(60); r.querySelector('#dec [data-ok="' + p + '"]').click(); await wait(150); }
        }, order);
        await sleep(5000);
        const word = order.join(', ');
        expect(order.every(p => card(t)[p + '_status'] === 'Client Approval'), 'drop: ' + word + ': nothing arrived while the line was down');
        Object.assign(t.state, { writeDelay: 0, writeOffline: false });
        await t.page.evaluate(() => dispatchEvent(new Event('online')));
        const all = await until(() => order.every(p => card(t)[p + '_status'] === 'Approved'), 25000);
        expect(all, 'drop: ' + word + ': all of them arrive once it is back (' + order.map(p => card(t)[p + '_status']).join(', ') + ')');
      });
    }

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

    await part('more', async t => {
      const first = 'Brighter, please.', next = 'One more thing about the video.';
      await inS(t.page, '#dec [data-chg="video"]').click();
      await inS(t.page, '#ta').fill(first);
      await inS(t.page, '#sendBtn').click();
      await until(() => card(t).video_status === 'Tweaks Needed');
      await goStep(t, 'graphic');
      await inS(t.page, '#dec [data-ok="graphic"]').click();
      await until(() => card(t).graphic_status === 'Approved');
      await sleep(900);
      await inS(t.page, '#ta').fill(next);
      await inS(t.page, '#sendBtn').click();
      await sleep(400);
      const offered = await R(t, r => Array.from(r.querySelectorAll('#clPick [data-ask]')).map(b => b.dataset.ask).join());
      expect(offered === 'video,caption', 'more: it asks which part, the video among them (' + offered + ')');
      if (offered) await inS(t.page, '#clPick [data-ask="video"]').click();
      await until(() => times(t, 'video_tweaks', next) === 1, 6000);
      const sent = notes(t, 'video_tweaks').find(n => n.body === next);
      expect(!!sent && sent.is_tweak && sent.round === 2 && !times(t, 'caption_tweaks', next) && card(t).caption_status === 'Client Approval',
        'more: it goes on the video, and the caption still waits (' + card(t).caption_status + ', ' + times(t, 'caption_tweaks', next) + ')');
    });

    await part('box', async t => {
      const step = async () => (await at(t)).part;
      const open = async part => { await goStep(t, part); await inS(t.page, '#dec [data-chg="' + part + '"]').click(); };
      await open('video');
      await inS(t.page, '#ta').fill('Brighter, please.');
      await inS(t.page, '#sendBtn').click();
      await until(() => card(t).video_status === 'Tweaks Needed');
      await goStep(t, 'graphic');
      expect(await inS(t.page, '#chat #ta').count() === 1, 'box: the next part has its message box');
      await inS(t.page, '#dec [data-ok="graphic"]').click();
      expect(await until(async () => await step() === 'caption', 4000), 'box: an approval there moves on to the part that is left (' + await step() + ')');
      await open('caption');
      await inS(t.page, '#ta').fill('Half a thought');
      await goStep(t, 'video');
      const chat = await R(t, r => ({ words: (r.querySelector('#chat #ta') || {}).value, about: Array.from(r.querySelectorAll('#chat [data-pc][aria-pressed="true"]')).map(b => b.dataset.pc).join() }));
      expect(chat.words === 'Half a thought' && chat.about === 'caption', 'box: words not sent go on in the message box, still about the caption (' + JSON.stringify(chat) + ')');
    });

    await part('finish', async t => {
      const cur = async () => (await at(t)).post, ask = t.page.locator('#confirmOverlay.active');
      const approveAll = async () => {
        const id = await cur();
        for (const p of ['video', 'graphic', 'caption']) {
          await goStep(t, p);
          const b = inS(t.page, '#dec [data-ok="' + p + '"]');
          if (await b.count()) { await b.click(); await until(() => card(t, id)[p + '_status'] === 'Approved', 8000); }
        }
        await until(() => inS(t.page, '#finishBtn').isEnabled(), 8000);
      };
      const first = await cur(), words = 'Love it. A bigger logo next time.';
      await approveAll();
      await inS(t.page, '#ta').fill(words);
      await inS(t.page, '#finishBtn').click();
      expect(await until(() => ask.count(), 1500) && (await ask.innerText()).includes(words) && await cur() === first, 'finish: it asks, with the words, and the post stays');
      if (await ask.count()) await t.page.locator('#confirmYes').click();
      expect(await until(async () => await cur() !== first, 4000), 'finish: "Send and finish" goes on to the next post');
      expect(await until(() => ['video_tweaks', 'graphic_tweaks', 'caption_tweaks'].reduce((n, c) => n + times(t, c, words), 0) === 1, 4000), 'finish: and the words reach the team, once');
      const second = await cur();
      await approveAll();
      await inS(t.page, '#ta').fill('Never mind.');
      await inS(t.page, '#finishBtn').click();
      await until(() => ask.count(), 1500);
      if (await ask.count()) await ask.getByRole('button', { name: 'Finish without it' }).click();
      expect(await until(async () => await cur() !== second, 4000), 'finish: "Finish without it" goes on too');
      await sleep(1200);
      expect(!['video_tweaks', 'graphic_tweaks', 'caption_tweaks'].some(c => times(t, c, 'Never mind.') || notes(t, c, second).some(n => n.body === 'Never mind.')) && !await inS(t.page, '#ta').inputValue(),
        'finish: and nothing is sent, nor carried to the next post');
    }, { linkSecondVideo: true });

    for (const [name, o] of [['half', {}], ['half (phone)', { width: 390, height: 844, context: { hasTouch: true, isMobile: true } }]]) if (run('half')) {
      console.log('--- ' + name + ' ---');
      const t = await openIt(browser, origin, o), words = 'A little brighter, and';
      const now = () => R(t, r => {
        const vis = e => !!e && e.getClientRects().length > 0, tas = Array.from(r.querySelectorAll('#ta')).filter(vis);
        return { words: tas.map(e => e.value).join('|'), inChat: tas.some(e => e.closest('#chat')), buttons: Array.from(r.querySelectorAll('button')).filter(vis).map(b => b.textContent.trim()).filter(x => /^(Approve|Cancel|Write it here)/.test(x)).join() };
      });
      const open = async why => {
        let n; const ok = await until(async () => { n = await now(); return n.words === words && !n.inChat && /Cancel/.test(n.buttons); }, 4000);
        expect(ok, name + ': ' + why + ' the box is open under the part, with the words and Cancel (' + JSON.stringify(n) + ')');
      };
      // A phone has no strip of posts: the arrows beside the post's name turn to the next one and back.
      const turn = (id, right) => inS(t.page, o.width ? '.pl-go >> nth=' + right : '#skList .chipp[data-id="' + id + '"]').click();
      await inS(t.page, '[data-chg="video"]:visible').first().click();
      await inS(t.page, '#ta:visible').fill(words);
      await sleep(300);
      await again(t, origin); await sleep(600);
      await open('after a refresh');
      await turn('rs2', 1); await until(async () => (await at(t)).post === 'rs2'); await sleep(400);
      expect(!(await now()).words, name + ': another post does not get the words');
      await turn('rs1', 0); await until(async () => (await at(t)).post === 'rs1'); await sleep(400);
      await open('back from another post');
      if (!o.width) {
        await goStep(t, 'graphic');
        const there = await now();
        expect(there.words === words && there.inChat && /Approve/.test(there.buttons), name + ': on another part the words are in the conversation, and Approve is there (' + JSON.stringify(there) + ')');
        await goStep(t, 'video');
        await open('back from another part');
      }
      expect(!t.state.writeAttempts, name + ': nothing is sent by itself');
      await inS(t.page, 'button:visible').filter({ hasText: /^\s*Cancel/ }).first().click();
      expect(await until(async () => /Approve/.test((await now()).buttons), 3000), name + ': Cancel gives Approve back (' + JSON.stringify(await now()) + ')');
      if (!o.width) {
        await inS(t.page, '#chat #ta').fill(words);
        await inS(t.page, '#chat [data-pc="video"]').click();
        expect(await until(async () => /Write it here/.test((await now()).buttons), 3000), name + ': words about it in the conversation have "Write it here" under the part (' + JSON.stringify(await now()) + ')');
        await inS(t.page, 'button:visible').filter({ hasText: 'Write it here' }).click();
        await open('after "Write it here"');
        await inS(t.page, 'button:visible').filter({ hasText: /^\s*Cancel/ }).first().click();
      }
      await inS(t.page, '[data-ok="video"]:visible').first().click();
      expect(await until(() => card(t).video_status === 'Approved', 6000), name + ': and Approve approves (' + card(t).video_status + ')');
      expect(!t.errors.length, name + ': no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }

    await part('refused', async t => {
      const id = 'rs2';   // its video has no work item, so the server refuses an approval on it
      await inS(t.page, '#skList .chipp[data-id="' + id + '"]').click();
      await until(async () => (await at(t)).post === id); await sleep(500);
      await inS(t.page, '#dec [data-ok="video"]').click();
      expect(await until(async () => /Not saved\. This post is not ready for approval yet/.test(await text(t)), 6000), 'refused: (control) the video approval is refused, and the page says so');
      await goStep(t, 'caption');
      await inS(t.page, '#dec [data-ok="caption"]').click();
      expect(await until(() => card(t, id).caption_status === 'Approved', 6000), 'refused: the caption approval lands');
      await sleep(1500);
      const now = await R(t, r => ({ caption: r.querySelector('[data-step="caption"]').className + ' ' + r.querySelector('[data-step="caption"]').textContent, issues: Array.from(r.querySelectorAll('.err')).map(e => e.textContent.trim()) }));
      expect(!/Not saved yet/.test(now.issues.join()) && now.issues.length === 1 && / ok/.test(now.caption), 'refused: and shows as approved, with only the video called not saved (' + JSON.stringify(now) + ')');
    });

    // Refused while they look at another post: the part that says so is not on screen, so a message with the post's name.
    for (const [name, slow] of [['held', false], ['slow', true]]) await part('elsewhere', async t => {
      const box = () => t.page.evaluate(() => document.getElementById('confirmOverlay').classList.contains('active') ? document.getElementById('confirmTitle').textContent + ' | ' + document.getElementById('confirmMsg').textContent : '');
      const go = async id => { await inS(t.page, '#skList .chipp[data-id="' + id + '"]').click(); await until(async () => (await at(t)).post === id); };
      Object.assign(t.state, slow ? { writeDelay: 2500, writeRefuse: 9 } : { writeOffline: true });
      await inS(t.page, '#dec [data-ok="video"]').click();
      await sleep(slow ? 400 : 1500);
      await go('rs3');
      if (!slow) Object.assign(t.state, { writeOffline: false, refusal: { code: 'client_write_refused', status: 403 } });
      const post = card(t).name;
      expect(await until(box, 20000) && (await box()).startsWith('Your approval for "' + post + '" was not saved | '), 'elsewhere (' + name + '): the page says which post was not saved (' + await box() + ')');
      expect(!/code|owner|native/i.test(await box()), 'elsewhere (' + name + '): in plain words');
      await t.page.click('#confirmYes');
      await go('rs1');
      await goStep(t, 'video');
      expect(/Not saved/.test(await text(t)) && !(await box()), 'elsewhere (' + name + '): back on that post its part says it, with no message on top');
      if (slow) return;
      // Two posts refused before the message is read: it names both.
      Object.assign(t.state, { writeOffline: true, refusal: null });
      await inS(t.page, '#dec [data-ok="video"]').click(); await sleep(1500);
      await go('rs3');   // its video has no work item, so its caption
      await goStep(t, 'caption');
      await inS(t.page, '#dec [data-ok="caption"]').click(); await sleep(1500);
      await go('rs2');
      Object.assign(t.state, { writeOffline: false, writeRefuse: 9 });
      expect(await until(async () => (await box()).includes('"' + post + '"') && (await box()).includes('"' + card(t, 'rs3').name + '"'), 40000), 'elsewhere: two refused are both named (' + await box() + ')');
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

    await part('switch', async t => {
      const hide = to => t.page.evaluate(v => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); }, to);
      await goStep(t, 'caption');
      const was = card(t).caption_status;
      card(t).caption = 'The wording the team wrote a second ago.';
      t.state.postsDelay = 900;
      await inS(t.page, '#dec [data-ok]').click();
      await sleep(150); await hide('hidden'); await sleep(1600);
      expect(card(t).caption === 'The wording the team wrote a second ago.' && card(t).caption_status === was,
        'switch: another app opened while the caption is being checked: the team\'s new wording is neither replaced nor approved unseen');
      t.state.postsDelay = 0; await hide('visible');
      expect(await until(async () => /The wording the team wrote a second ago\./.test(await text(t)), 8000), 'switch: back on the page, the team\'s wording is there to read');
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

    await part('picked', async t => {
      // The page moves on by itself, the client picks another part in that same moment and approves it at once.
      await R(t, r => {
        const was = r.querySelector('.stp.on').dataset.step;
        const step = () => { const on = r.querySelector('.stp.on'); if (on && on.dataset.step !== was) { r.querySelector('[data-step="caption"]').click(); press(); return; } requestAnimationFrame(step); };
        const press = () => { const b = r.querySelector('#dec [data-ok="caption"]'); if (b) { window.__picked = 1; b.click(); return; } requestAnimationFrame(press); };
        step();
      });
      await inS(t.page, '#dec [data-ok="video"]').click();
      expect(await until(() => t.page.evaluate(() => window.__picked), 6000), 'picked: (control) the part they picked was approved right away');
      expect(await until(() => card(t).caption_status === 'Approved', 6000) && card(t).graphic_status === 'Client Approval', 'picked: that Approve counts (' + card(t).caption_status + ')');
    });

    // The page moves about 0.6 s after an approval, with a short fade. A tap on a step before, in and after that fade.
    for (const ms of [300, 420, 500, 620, 680, 740]) await part('phone', async t => {
      const got = await R(t, async (r, ms) => {
        const wait = n => new Promise(done => setTimeout(done, n)), on = () => (r.querySelector('.stp.on') || { dataset: {} }).dataset.step;
        r.querySelector('#dec [data-ok="video"]').click(); await wait(ms);
        r.querySelector('[data-step="graphic"]').click(); for (let i = 0; i < 100 && on() !== 'graphic'; i++) await wait(5);
        await wait(230);
        const b = r.querySelector('#dec [data-ok="graphic"]'); if (b) b.click(); return !!b;
      }, ms);
      expect(got && await until(() => card(t).graphic_status === 'Approved', 6000), 'phone: Approve counts on a step tapped ' + ms + ' ms after the last approval (' + card(t).graphic_status + ')');
    }, { width: 375, height: 667 });

    await part('phone', async t => {
      await R(t, async r => { r.querySelector('#dec [data-ok="video"]').click(); await new Promise(done => setTimeout(done, 420)); r.querySelector('[data-step="caption"]').click(); });
      await sleep(1500);
      expect((await at(t)).part === 'caption', 'phone: the part they picked stays on show (' + (await at(t)).part + ')');
    }, { width: 375, height: 667 });

    await part('phone', async t => {
      // Seven presses in the same place, 0.3 s apart: the browser numbers them on as one run (detail 1 to 7).
      const seen = await R(t, async r => {
        const on = [];
        for (let n = 1; n <= 7; n++) {
          const b = r.querySelector('#dec [data-ok]'); on.push(b ? b.dataset.ok : '');
          if (b) b.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: n }));
          await new Promise(done => setTimeout(done, 300));
        }
        return on;
      });
      await sleep(1000);
      expect(seen.filter(k => k === 'graphic').length >= 3, 'phone: (control) the run of presses goes on over the new part (' + seen.join(' ') + ')');
      expect(card(t).video_status === 'Approved' && card(t).graphic_status === 'Client Approval', 'phone: it approves nothing there (' + card(t).graphic_status + ')');
      await inS(t.page, '#dec [data-ok="graphic"]').click();
      expect(await until(() => card(t).graphic_status === 'Approved', 6000), 'phone: a press of its own approves it');
    }, { width: 375, height: 667 });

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

'use strict';
/*
 * A CLIENT'S PAGE THAT IS BEHIND THE TEAM WRITES NOTHING OVER A CLOSED POST (1 Jan 2027). The team archives, removes,
 * schedules or posts a post while the client has it open. An approval, a change request, a rewritten caption or a scrap
 * sent after that must not move it: not back onto the calendar, not back into review. The client is told. On a scheduled
 * or posted post the words of a change or a caption still reach the team as a note. A message is only a note and goes as
 * before, and a post the team did not touch is approved as before.
 * Real browser, fully offline, the review page's own fixture (fictional client, cards and token).
 * Run: node test/client-closed-post-browser.js
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const F = require('./fixtures/review-stage-fixture.js');

const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const sleep = F.sleep;
const WORDS = 'Please cut the first two seconds.';
const NEW_CAPTION = 'My own words for this post.';
const all = word => ({ status: word, video_status: word, graphic_status: word, caption_status: word });
const CLOSED = { archived: { status: 'Archived' }, scheduled: all('Scheduled'), posted: all('Posted') };
const S = (t, sel) => F.inS(t.page, sel);

const ACTS = {
  approve: async t => S(t, '[data-ok="video"]').first().click(),
  change: async t => { await S(t, '#chat #ta').fill(WORDS); await S(t, '#chat [data-pc="video"]').click(); await S(t, '#chat #sendBtn').click(); },
  caption: async t => { await S(t, '#capTa').fill(NEW_CAPTION); await S(t, '#capSave').click(); },
  scrap: async t => { await S(t, '#cScrapBtn').click(); await sleep(400); await t.page.locator('#confirmOverlay button', { hasText: 'Yes, scrap it' }).click(); },
  message: async t => { await S(t, '#chat #ta').fill(WORDS); await S(t, '#chat #cmtBtn').click(); },
};
const snapshot = card => JSON.stringify([card.status, card.video_status, card.graphic_status, card.caption_status, card.caption]);
const said = t => t.page.evaluate(() => { const o = document.getElementById('confirmOverlay'); return o && o.classList.contains('active') ? o.innerText.replace(/\s+/g, ' ').trim() : ''; });

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    async function one(width, how, act) {
      const t = await F.openClient(browser, origin, { flags: 'on', polish: true, tab: 'review', width, height: width < 800 ? 664 : 900,
        context: width < 800 ? { hasTouch: true, isMobile: true } : {} });
      const tag = width + ' ' + (how || 'open') + ' ' + act + ': ';
      await F.waitNew(t); await sleep(1500);
      if (act === 'caption') { await S(t, '.stp[data-step="caption"]').click(); await sleep(600); await S(t, '#editBtn').click(); }
      // The team, behind the page's back: nothing tells it (a sleeping phone, a lost connection to the live updates).
      const card = t.state.cards.find(c => c.id === 'rs1');
      if (how === 'removed') t.state.cards.splice(t.state.cards.indexOf(card), 1);
      else if (how) Object.assign(card, CLOSED[how], { updated_at: new Date().toISOString() });
      const before = snapshot(card), n0 = t.state.upserts.length;
      await ACTS[act](t);
      await sleep(3500);
      const wrote = t.state.upserts.slice(n0).filter(u => u.id === 'rs1');
      const moved = wrote.filter(u => Object.keys(u).some(k => /(^|_)status$|^caption$/.test(k)));
      const text = await said(t);
      if (!how) expect(card.video_status === 'Approved', tag + 'a post the team did not touch is approved as before');
      else if (act === 'message') expect(snapshot(card) === before && wrote.length > 0, tag + 'the message still goes, and changes no status');
      else if (how === 'scheduled' || how === 'posted') {
        expect(snapshot(card) === before && !moved.length, tag + 'the post stays as the team left it (' + snapshot(card) + ', ' + moved.length + ')');
        if (act === 'approve') expect(/post changed/.test(text) && !wrote.length, tag + 'the client is told (' + text.slice(0, 80) + ')');
        else {
          const words = act === 'change' ? WORDS : NEW_CAPTION;
          expect(JSON.stringify(wrote.map(u => [u.video_tweaks, u.caption_tweaks])).includes(words), tag + 'their words reach the team as a note');
          if (act === 'change') expect(/reached your team as a note/.test(text), tag + 'and they are told (' + text.slice(0, 80) + ')');
        }
      } else {
        expect(how === 'removed' ? !t.state.cards.some(c => c.id === 'rs1') : snapshot(card) === before, tag + 'the post stays gone (' + snapshot(card) + ')');
        expect(!wrote.length, tag + 'nothing is saved on it (' + wrote.length + ')');
        if (act !== 'scrap') expect(/no longer on your calendar/.test(text), tag + 'the client is told (' + text.slice(0, 80) + ')');
      }
      expect(!t.errors.length, tag + 'no page errors (' + t.errors.join(' | ') + ')');
      await t.ctx.close();
    }
    for (const width of [1440, 390]) {
      for (const act of ['approve', 'change', 'caption', 'scrap']) await one(width, 'archived', act);
    }
    for (const act of ['approve', 'change', 'caption']) await one(1440, 'posted', act);
    for (const act of ['approve', 'change']) await one(1440, 'removed', act);
    await one(390, 'scheduled', 'approve');
    await one(390, 'scheduled', 'change');
    await one(1440, 'archived', 'message');
    await one(1440, '', 'approve');
    // A YouTube title is answered on a post that is already scheduled: that stays their answer to give.
    {
      const t = await F.openClient(browser, origin, { flags: 'on', polish: true, youtube: true, tab: 'review', width: 1440, height: 900 });
      await F.waitNew(t); await sleep(1500);
      const card = t.state.cards.find(c => c.id === 'rs1');
      await S(t, '.stp[data-step="title"]').click(); await sleep(600);
      Object.assign(card, CLOSED.scheduled, { updated_at: new Date().toISOString() });
      await S(t, '[data-ok="title"]').first().click(); await sleep(3500);
      expect(card.title_status === 'Approved' && card.status === 'Scheduled', 'a title is approved on a post scheduled meanwhile (' + card.title_status + ', ' + card.status + ', ' + (await said(t)).slice(0, 60) + ')');
      await t.ctx.close();
    }
    // Approved and written to with the line down; the team schedules the post before it is back. The message still goes.
    {
      const t = await F.openClient(browser, origin, { flags: 'on', polish: true, tab: 'review', width: 1440, height: 900 });
      await F.waitNew(t); await sleep(1500);
      const card = t.state.cards.find(c => c.id === 'rs1');
      t.state.writeOffline = true; await t.page.context().setOffline(true); await sleep(800);
      await ACTS.approve(t); await sleep(1500);
      await ACTS.message(t); await sleep(1500);
      Object.assign(card, CLOSED.scheduled, { updated_at: new Date().toISOString() });
      t.state.writeOffline = false; await t.page.context().setOffline(false); await sleep(9000);
      const notes = String(card.video_tweaks || '') + String(card.graphic_tweaks || '');
      expect(card.status === 'Scheduled' && card.video_status === 'Scheduled' && notes.includes(WORDS), 'their message still reaches the team (' + card.status + ', ' + card.video_status + ', ' + notes.includes(WORDS) + ')');
      await t.ctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.error('\n' + failures.length + ' check(s) FAILED'); process.exit(1); }
  console.log('\nA closed post is left as the team left it: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });

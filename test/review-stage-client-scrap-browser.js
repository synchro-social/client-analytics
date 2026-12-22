'use strict';
/*
 * CLIENT SCRAP CLIP (owner's go 2026-12-21: a client asked for a way to delete what she does not want). Real browser,
 * fully offline, the shared mocked backend of the review-stage tests. On the client's Review board the card carries
 * "Scrap clip" at the top right; on the Sheet each card carries it at the top right of the preview. Pressing it opens
 * a confirm box and writes NOTHING; Cancel leaves the card alone; "Yes, scrap it" sends the note "Client scrapped this
 * clip." to the work item (that is what pings the team) and saves ONE row: video, thumbnail and caption N/A plus the
 * note. A refused save puts the card back and a second press sends the same note, not another. Never on a Scheduled or
 * Posted post (N/A would not take it off the platform), nor on Kasper's page.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const F = require('./fixtures/review-stage-fixture.js');
const { CLIENT, TOKEN, open, sleep, waitNew } = F;

const NOTE = 'Client scrapped this clip.';
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

async function openBoard(browser, origin, opt, prep) {
  const t = await open(browser, origin, Object.assign({ stage: 'client', flags: 'on', finished: true, linkedParts: true, mergeComments: true, nativeReceipts: true }, opt || {}));
  if (prep) prep(t.state);
  // The work items as the live table answers them, so the page can prove a card's link before it sends the client's note.
  Object.values(t.state.nativeRows).forEach(r => { r.origin = 'calendar'; });
  await t.page.route('**/rest/v1/deliverables*', route => route.fulfill({ status: 200, contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(Object.values(t.state.nativeRows).filter(r => route.request().url().includes(r.id))) }));
  await t.page.goto(origin + '/index.html?' + new URLSearchParams({ c: CLIENT, v: 'calendar', tab: 'review', t: TOKEN }), { waitUntil: 'domcontentloaded' });
  await waitNew(t); await sleep(1200);
  return t;
}
const RS = (page, fn, arg) => page.evaluate(([src, a]) => { const r = document.getElementById('svReviewStage').shadowRoot; return (0, eval)('(' + src + ')')(r, a); }, [fn.toString(), arg]);
const card = (t, id) => t.state.cards.find(c => c.id === id);
const notesOn = (c, part) => JSON.parse(c[part + '_tweaks'] || '[]').filter(n => String(n.body || '').includes(NOTE));
const noteOf = c => notesOn(c, 'video').concat(notesOn(c, 'graphic'));
const confirmOpen = page => page.evaluate(() => document.getElementById('confirmOverlay').classList.contains('active'));

// The note's sends to the work item, and any status sent there (a work item has no N/A, so there must be none).
const gate = t => t.state.gateway.map(x => { try { return JSON.parse(x); } catch (e) { return {}; } }).filter(b => !b.reconcile_only);
const gateNotes = t => gate(t).filter(b => b.operation === 'comment' && String(b.comment && b.comment.body || b.body || '').includes(NOTE));

async function checkScrap(t, label, id, press) {
  const before = t.state.upserts.length;
  await press(); await sleep(500);
  expect(await confirmOpen(t.page), label + ': one press opens the confirm box');
  expect(t.state.upserts.length === before, label + ': the first press writes nothing');
  expect(/Scrap this clip\?/.test(await t.page.locator('#confirmTitle').textContent()), label + ': the box asks "Scrap this clip?"');
  await t.page.locator('#confirmOverlay .brief-action-btn:not(.primary)').click(); await sleep(400);
  expect(!await confirmOpen(t.page) && t.state.upserts.length === before && card(t, id).video_status !== 'N/A', label + ': Cancel leaves the card alone');
  await press(); await sleep(500);
  await t.page.locator('#confirmYes').click();
  await sleep(2500);
  const c = card(t, id);
  expect(['video_status', 'graphic_status', 'caption_status'].every(k => c[k] === 'N/A'), label + ': video, thumbnail and caption are N/A (' + [c.video_status, c.graphic_status, c.caption_status] + ')');
  if (c.video_deliverable_id) expect(gateNotes(t).length === 1 && !gate(t).some(b => b.operation === 'status'), label + ': the note went to the work item once, which pings the team, and no status did (' + gateNotes(t).length + ')');
  expect(noteOf(c).length === 1, label + ': one note "' + NOTE + '" on the video');
  expect(t.state.upserts.length === before + 1, label + ': exactly one save (' + (t.state.upserts.length - before) + ')');
}

async function run(browser, origin) {
  console.log('--- Review board ---');
  {
    const t = await openBoard(browser, origin, { width: 1440, height: 900 });
    const b = await RS(t.page, r => { const x = r.querySelector('#cScrapBtn'); if (!x) return null; const q = x.getBoundingClientRect(), c = r.querySelector('.card').getBoundingClientRect(); return { label: x.textContent.trim(), hidden: x.hidden, right: c.right - q.right, top: q.top - c.top, h: q.height, vw: innerWidth, r: q.right, radius: getComputedStyle(x).borderRadius, stepRadius: getComputedStyle(r.querySelector('.stp')).borderRadius }; });
    expect(!!b && b.label === 'Scrap clip' && !b.hidden, 'board: Scrap clip shows on the card (' + JSON.stringify(b) + ')');
    expect(b && b.right < 40 && b.top < 30, 'board: it sits at the top right of the card');
    expect(b && b.radius === b.stepRadius, 'board: it has the same rounded corners as the step bars, no pill (' + (b && b.radius) + ' vs ' + (b && b.stepRadius) + ')');
    await checkScrap(t, 'board', 'rs1', () => RS(t.page, r => r.querySelector('#cScrapBtn').click()));
    const left = await RS(t.page, r => (r.querySelector('.sd-t h2') || {}).textContent || '');
    expect(left && !/Why the first second matters/.test(left), 'board: the board moved on to the next post (' + left.trim() + ')');
    await t.page.context().close();
  }
  console.log('--- Review board, phone ---');
  {
    const t = await openBoard(browser, origin, { width: 390, height: 844 });
    const b = await RS(t.page, r => { const x = r.querySelector('#cScrapBtn'); if (!x) return null; const q = x.getBoundingClientRect(); return { r: q.right, l: q.left, vw: innerWidth }; });
    expect(!!b && b.r <= b.vw && b.l >= 0, 'phone: the button fits inside the window (' + JSON.stringify(b) + ')');
    await t.page.context().close();
  }
  console.log('--- Sheet ---');
  {
    const t = await openBoard(browser, origin, { width: 1440, height: 900 });
    await t.page.evaluate(() => onCalViewChange('organizer')); await sleep(1500);
    const n = await t.page.locator('.cal-card-scrap').count();
    expect(n === 4, 'sheet: every card carries Scrap clip (' + n + ')');
    const geo = await t.page.evaluate(() => { const b = document.querySelector('.cal-card-scrap'), c = b.closest('.cal-card'), q = b.getBoundingClientRect(), k = c.getBoundingClientRect(); return { right: k.right - q.right, top: q.top - k.top, radius: getComputedStyle(b).borderRadius, cardH: k.height }; });
    expect(geo.right < 16 && geo.top < 16, 'sheet: it sits at the top right of the card (' + JSON.stringify(geo) + ')');
    expect(geo.radius === '9px', 'sheet: rounded like the status bars (' + geo.radius + ')');
    await checkScrap(t, 'sheet', 'rf1', () => t.page.locator('.cal-card-scrap').first().click());
    const left = await t.page.locator('.cal-card-scrap').count();
    expect(left === 3, 'sheet: the scrapped card has left the Sheet (' + left + ' left)');
    await t.page.context().close();
  }
  for (const [view, width] of [['month', 1440], ['week', 1440], ['month', 390]]) {
    const label = view + ' ' + width;
    console.log('--- ' + label + ' ---');
    const today = new Date().toLocaleDateString('en-CA');
    const t = await openBoard(browser, origin, { width, height: 900 }, st => {
      st.cards.forEach(c => { if (c.id === 'rf1' || c.id === 'rf2') c.scheduled_date = today; });
      const p = st.cards.find(c => c.id === 'rf2'); p.status = p.video_status = p.graphic_status = p.caption_status = 'Posted';
    });
    await t.page.evaluate(v => onCalViewChange(v), view); await sleep(1500);
    const mini = id => t.page.locator('[data-preview-post="' + id + '"]').first();
    expect(await mini('rf1').count() === 1 && await mini('rf2').locator('.cal-mini-scrap').count() === 0, label + ': a posted card has no bin');
    const box = () => t.page.evaluate(() => document.querySelector('#calPreviewOverlay').classList.contains('open'));
    if (width > 600) {
      const bin = mini('rf1').locator('.cal-mini-scrap');
      expect(await bin.evaluate(e => getComputedStyle(e).opacity) === '0', label + ': the bin is hidden until the mouse is on the card');
      await mini('rf1').hover(); await sleep(300);
      expect(await bin.evaluate(e => getComputedStyle(e).opacity) === '1', label + ': and shows on hover');
      await checkScrap(t, label, 'rf1', async () => { await mini('rf1').hover(); await bin.click(); });
      expect(!await box(), label + ': the bin does not open the card');
    } else {
      await checkScrap(t, label, 'rf1', async () => { await t.page.evaluate(() => openCalPreview('rf1')); await sleep(600); await RS(t.page, r => r.querySelector('#cScrapBtn').click()); });
      await t.page.evaluate(() => openCalPreview('rf2')); await sleep(600);
      expect(await RS(t.page, r => { const b = r.querySelector('#cScrapBtn'); return r.querySelector('#rsApp').classList.contains('one') && (!b || b.hidden); }), label + ': a posted card\'s box has no Scrap clip');
    }
    expect(await mini('rf1').count() === 0, label + ': the scrapped card has left it');
    await t.page.context().close();
  }
  console.log('--- A refused save puts the card back ---');
  {
    const t = await openBoard(browser, origin, { width: 1440, height: 900 }, st => { st.cards.find(c => c.id === 'rf1').video_deliverable_id = ''; });
    await t.page.evaluate(() => onCalViewChange('organizer')); await sleep(1500);
    t.state.writeRefuse = 1;
    await t.page.locator('.cal-card-scrap').first().click(); await sleep(400);
    await t.page.locator('#confirmYes').click(); await sleep(2500);
    expect(/was not scrapped/.test(await t.page.locator('#confirmTitle').textContent()) && await confirmOpen(t.page), 'refused: the client is told it was not scrapped');
    await t.page.locator('#confirmYes').click(); await sleep(300);
    expect(await t.page.locator('.cal-card-scrap').count() === 4, 'refused: the card is back on the Sheet');
    await sleep(3000);
    expect(noteOf(card(t, 'rf1')).length === 0 && card(t, 'rf1').video_status === 'Approved', 'refused: the server row is untouched, and nothing re-sends it later');
    await t.page.locator('.cal-card-scrap').first().click(); await sleep(400);
    await t.page.locator('#confirmYes').click(); await sleep(2500);
    expect(card(t, 'rf1').video_status === 'N/A' && noteOf(card(t, 'rf1')).length === 1, 'refused: pressing again scraps it, with one note');
    const sent = gateNotes(t);
    expect(notesOn(card(t, 'rf1'), 'graphic').length === 1 && sent.length > 0 && sent.every(x => x.id === card(t, 'rf1').graphic_deliverable_id || JSON.stringify(x).includes(card(t, 'rf1').graphic_deliverable_id)), 'thumbnail-only card: the note went to the thumbnail\'s work item, so the team is still pinged (' + sent.length + ')');
    await t.page.context().close();
  }
  console.log('--- The note lands, the row is refused, then a second press ---');
  {
    const t = await openBoard(browser, origin, { width: 1440, height: 900 });
    t.state.writeRefuse = 1;
    for (let i = 0; i < 2; i++) {
      await RS(t.page, r => r.querySelector('#cScrapBtn').click()); await sleep(400);
      await t.page.locator('#confirmYes').click(); await sleep(2500);
      if (i) break;
      expect(card(t, 'rs1').video_status === 'Client Approval', 'half saved: the card is unchanged after the refusal');
      expect(/“Why the first second matters” is still on your calendar/.test(await t.page.locator('#confirmMsg').textContent()), 'half saved: the notice names the clip, because the board is on the next post by now');
      await t.page.locator('#confirmYes').click(); await sleep(400);
      // The clip is back in the list; the client opens it again.
      await RS(t.page, r => r.querySelector('.chipp[data-id="rs1"]').click()); await sleep(800);
      expect(/Why the first second matters/.test(await RS(t.page, r => (r.querySelector('.sd-t h2') || {}).textContent || '')), 'half saved: the clip is back in the list and opens');
    }
    const ids = new Set(gateNotes(t).map(b => b.comment.native_comment_id));
    expect(card(t, 'rs1').video_status === 'N/A' && ids.size === 1 && noteOf(card(t, 'rs1')).length === 1, 'half saved: the second press scraps it with the same note (' + ids.size + ' note id)');
    await t.page.context().close();
  }
  console.log('--- Scheduled while the note is sending; a YouTube title in review ---');
  {
    const t = await openBoard(browser, origin, { width: 1440, height: 900 });
    const before = t.state.upserts.length;
    // Hold the note's request, flip the card as a background refresh would, then let the note through.
    await t.page.evaluate(() => {
      const real = window.fetch;
      window.fetch = async function (u, o) {
        if (/production-write/.test(String((u && u.url) || u)) && /Client scrapped/.test(String((o && o.body) || ''))) {
          const p = calState.posts.find(x => x.id === 'rs1');
          p.video_status = p.graphic_status = p.caption_status = p.status = 'Scheduled'; window.__flipped = true;
        }
        return real.apply(this, arguments);
      };
    });
    await RS(t.page, r => r.querySelector('#cScrapBtn').click()); await sleep(400);
    await t.page.locator('#confirmYes').click(); await sleep(2500);
    expect(await t.page.evaluate(() => window.__flipped === true), 'scheduled meanwhile: the card was flipped during the note');
    expect(t.state.upserts.length === before && await t.page.evaluate(() => calState.posts.find(x => x.id === 'rs1').video_status) === 'Scheduled', 'scheduled meanwhile: nothing is saved over it');
    expect(/was not scrapped/.test(await t.page.locator('#confirmTitle').textContent()), 'scheduled meanwhile: the client is told');
    await t.page.context().close();
  }
  {
    const t = await openBoard(browser, origin, { width: 1440, height: 900 }, st => { const c = st.cards.find(x => x.id === 'rs1'); c.platforms = 'Instagram, YouTube'; c.youtube_title = 'A title'; c.title_status = 'Client Approval'; });
    await RS(t.page, r => r.querySelector('#cScrapBtn').click()); await sleep(400);
    await t.page.locator('#confirmYes').click(); await sleep(2500);
    const c = card(t, 'rs1');
    expect(c.title_status === 'N/A' && c.video_status === 'N/A', 'title: a YouTube title in review is N/A too (' + c.title_status + ')');
    expect(await t.page.evaluate(() => _calClientScrapped(calState.posts.find(x => x.id === 'rs1'))), 'title: the scrapped card is off the calendar');
    expect(!await RS(t.page, r => /Why the first second matters/.test(r.textContent)), 'title: and out of the review queue');
    await t.page.context().close();
  }
  console.log('--- Scheduled, Posted and scrapped posts ---');
  {
    const t = await openBoard(browser, origin, { width: 1440, height: 900 }, st => {
      const set = (id, v) => { const c = st.cards.find(x => x.id === id); c.status = c.video_status = c.graphic_status = c.caption_status = v; };
      set('rf1', 'Scheduled'); set('rf2', 'Posted'); set('rf3', 'N/A');
    });
    await t.page.evaluate(() => onCalViewChange('organizer')); await sleep(1500);
    const has = id => t.page.evaluate(i => { const c = document.querySelector('.cal-card[data-pid="' + i + '"]'); return c ? !!c.querySelector('.cal-card-scrap') : null; }, id);
    expect(await has('rf1') === false && await has('rf2') === false && await has('rf4') === true, 'only the approved post can be scrapped (scheduled ' + await has('rf1') + ', posted ' + await has('rf2') + ', approved ' + await has('rf4') + ')');
    await t.page.evaluate(() => { const p = calState.posts.find(x => x.id === 'rf4'); p.video_status = p.graphic_status = p.caption_status = 'In Progress'; });
    expect(await t.page.evaluate(() => _calClientScrapOffered(calState.posts.find(x => x.id === 'rf4'))), 'a post still in progress can be scrapped (Collaborative mode shows those)');
    expect(await has('rf3') === null, 'a scrapped post is not on the client Sheet');
    await t.page.evaluate(() => { calState.collabMode = true; }); 
    const hidden = await t.page.evaluate(() => { const p = calState.posts.find(x => x.id === 'rf3'); return { p: !!p, hidden: _calClientScrapped(p) }; }).catch(e => ({ err: String(e).slice(0, 120) }));
    expect(hidden.hidden === true, 'in Collaborative mode too (' + JSON.stringify(hidden) + ')');
    await t.page.context().close();
  }
  console.log('--- Team pages never show it ---');
  {
    const t = await open(browser, origin, { stage: 'kasper', flags: 'on', staff: F.STAFF, layout2: true, linkedParts: true, mergeComments: true, nativeReceipts: true, width: 1440, height: 900 });
    await t.page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
    await t.page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
    await t.page.evaluate(name => { try { _syncviewStaffIdentityVerified = true; } catch (e) {} try { wlMergeClientsFromSheet([name]); } catch (e) {} navTo('kasper'); }, CLIENT);
    await sleep(3000);
    const has = await t.page.evaluate(() => { const r = document.getElementById('svReviewStage'); const s = r && r.shadowRoot; return !!(s && s.querySelector('#cScrapBtn')) || !!document.querySelector('.cal-card-scrap'); });
    expect(!has, 'team: Kasper\'s page has no client Scrap button');
    await t.page.context().close();
  }
}

(async () => {
  const server = await serveStatic();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try { await run(browser, origin); } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error('\n' + failures.length + ' failure(s)'); process.exit(1); }
  console.log('\nall passed');
})().catch(e => { console.error(e); process.exit(1); });

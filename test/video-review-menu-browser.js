'use strict';
/*
 * Video Review on the Calendar card's status menu (Sidney, 2026-12-22): it is offered on the video part only when that
 * video is the edit bot's. The card does not know whose video it is, so the first menu opened on a calendar may ask;
 * then the choice joins at the end of the open menu, and from there on it sits in its place. A thumbnail, a caption and
 * Set all never offer it, and a card already there shows its name. Fully offline, fictional client and cards.
 */
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet } = require('../qa/calendar-scroll-perf/measure.js');

let checks = 0; const failures = [];
const expect = (v, m) => { if (!v) { failures.push(m); console.error('FAIL  ' + m); } else { checks++; console.log('  ok  ' + m); } };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const card = (id, over) => Object.assign({ id, client: 'fixtureclient', name: 'Card ' + id, status: 'In Progress', order_index: 1, updated_at: '2026-12-20T12:00:00.000Z', scheduled_date: '',
  video_status: 'In Progress', graphic_status: 'In Progress', caption_status: 'Approved', caption: 'Words', asset_url: 'https://example.invalid/v.mp4', thumbnail_url: 'https://example.invalid/thumb.png',
  video_deliverable_id: 'v_' + id, graphic_deliverable_id: 'g_' + id, comments: [], graphic_comments: [], caption_comments: [] }, over);

(async () => {
  const { EDITOR_BOT_ID } = await import('../supabase/functions/edit-bot-wake/logic.mjs');
  const server = await serveStatic();
  const browser = await chromium.launch();
  try {
    const cards = [card('bot'), card('person'), card('there', { status: 'Video Review', video_status: 'Video Review', graphic_status: 'Approved' })];
    const { ctx, page, errors } = await openSheet(browser, `http://127.0.0.1:${server.address().port}`, 3, { cards });
    let release; const held = new Promise(r => { release = r; });
    await page.route('**/rest/v1/production_deliverables_browser_v1?*', async r => {
      if (!/assignee_id/.test(r.request().url())) return r.fallback();
      await held;
      return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(cards.flatMap(c => [
        { id: c.video_deliverable_id, status: 'in_progress', assignee_id: c.id === 'person' ? 'someone' : EDITOR_BOT_ID },
        { id: c.graphic_deliverable_id, status: 'in_progress', assignee_id: 'someone' }])) });
    });
    const words = () => page.$$eval('.cal-fld-status-item', b => b.map(x => x.textContent.trim()));
    const menu = async (id, part) => {
      await page.keyboard.press('Escape');
      await page.locator(`.cal-card[data-pid="${id}"] .cal-fld-substatus-trigger[onclick*="'${part}'"]`).first().click();
      await page.locator('.cal-fld-status-item').first().waitFor();
      return words();
    };
    await menu('person', 'video');   // starts the one read; the bot's menu, opened while it runs, must still get its own answer
    const first = await menu('bot', 'video');
    expect(!first.includes('Video Review'), 'before the answer is in, the menu opens at once without it');
    release();
    await page.locator('.cal-fld-status-item', { hasText: 'Video Review' }).waitFor();
    expect(JSON.stringify(await words()) === JSON.stringify([...first, 'Video Review']), 'then it joins at the end and nothing moves');
    const again = await menu('bot', 'video');
    expect(again.indexOf('Video Review') === again.indexOf('In Progress') + 1 && again.length === first.length + 1, 'from then on it follows In Progress');
    expect(!(await menu('person', 'video')).includes('Video Review'), 'a person\'s video does not offer it');
    expect(!(await menu('bot', 'graphic')).includes('Video Review'), 'the thumbnail of the same card does not offer it');
    expect(!(await menu('bot', 'caption')).includes('Video Review'), 'neither does the caption');
    const pill = page.locator('.cal-card[data-pid="there"] .cal-fld-substatus-trigger.cal-fld-status-video-review');
    expect(await pill.count() === 1 && /video review/i.test(await pill.innerText()), 'a card at Video Review shows it by name');
    expect(await pill.evaluate(el => getComputedStyle(el).backgroundColor) !== 'rgba(0, 0, 0, 0)', 'and in its own colour');
    if (process.env.SHOTS) { await menu('bot', 'video'); await page.screenshot({ path: process.env.SHOTS }); }
    expect(errors.length === 0, 'no page errors ' + errors.join(' | '));
    await ctx.close();
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(`\n${failures.length} check(s) failed`); process.exit(1); }
  console.log(`video-review-menu: ${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });

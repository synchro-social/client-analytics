'use strict';
/* The YouTube title is added to one card at a time (owner, 21 Dec 2026): the caption box's + menu adds the tab, the x
   takes it away with its review status, and the client's switch still starts every card with it. Mocked, offline. */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { openSheet } = require('../qa/calendar-scroll-perf/measure.js');

const base = { client: 'fixtureclient', status: 'In Progress', updated_at: '2026-12-10T12:00:00Z', scheduled_date: '', video_status: 'Approved',
  graphic_status: 'N/A', caption_status: 'Approved', title_status: '', youtube_title: '', platforms: '', caption: 'A caption.', cta: '',
  thumbnail_url: '', asset_url: 'https://f.io/abc', comments: [], graphic_comments: [], caption_comments: [] };
const cards = [
  { ...base, id: 'c1', name: 'No platforms', order_index: 1 },
  { ...base, id: 'c2', name: 'Instagram only', order_index: 2, platforms: 'instagram' },
  { ...base, id: 'c3', name: 'Title in review', order_index: 3, youtube_title: 'A saved title', title_status: 'For SMM Approval' },
  { ...base, id: 'c4', name: 'Has another caption', order_index: 4, caption_alt: 'Second caption', caption_alt_platform: 'linkedin' },
  { ...base, id: 'c5', name: 'Two people', order_index: 5, youtube_title: 'A saved title', title_status: 'For SMM Approval' },
  { ...base, id: 'c6', name: 'Not in review yet', order_index: 6, youtube_title: 'A saved title' },
  { ...base, id: 'c7', name: 'TikTok only', order_index: 7, platforms: 'tiktok' },
];

(async () => {
  const server = await serveStatic();
  const browser = await chromium.launch();
  try {
    const { page, errors } = await openSheet(browser, `http://127.0.0.1:${server.address().port}`, cards.length, { cards, width: 1500, height: 1000, flags: { calendar_upsert_ef_clients: { clients: ['fixtureclient', 'testclient'] }, calendar_card_write_clients: { clients: ['fixtureclient', 'testclient'] } } });
    const saves = [];
    page.on('request', q => { if (q.method() === 'POST' && /calendar-card-write|calendar-upsert/.test(q.url())) { const post = q.postDataJSON().post; saves.push({ post });
      Object.assign(cards.find(c => c.id === post.id) || {}, post); } });   // the mocked reads answer with what was saved
    // As the real writers do, a save is answered with the saved card. With no card in the answer the page reads its own, which may
    // already hold newer typing, and the next save then looks like no change.
    await page.route(/functions\/v1\/(calendar-card-write|calendar-upsert)/, route => {
      const post = route.request().postDataJSON().post;
      return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { ok: true, post: { ...cards.find(c => c.id === post.id), ...post } } });
    });
    const card = id => page.locator(`.cal-card[data-pid="${id}"]`);
    const tab = id => card(id).locator('.cal-yt-tab');
    const add = id => card(id).locator('.cal-altcap-add');
    const item = page.locator('.cal-yt-title-add');
    const saved = async (id, want) => {
      await page.waitForFunction(id => !_calPendingEdits[id] && !_calSaveInFlight[id], id);
      const of = () => saves.map(s => s.post).filter(p => p.id === id);
      for (let i = 0; i < 100 && !of().some(want); i++) await new Promise(r => setTimeout(r, 100));   // the save starts a moment after the press
      const mine = of();
      assert(mine.some(want), 'the save carries it: ' + JSON.stringify(mine).slice(0, 600));
    };

    // Switch off: no tab until it is asked for.
    assert.equal(await tab('c1').count(), 0);
    await add('c2').click();
    assert.equal(await item.count(), 1, 'a card marked for other platforms is offered it too');
    await item.click();
    await card('c2').locator('[data-fld="youtube_title"]').fill('Only on Instagram so far');
    await card('c2').locator('[data-fld="youtube_title"]').blur();
    await saved('c2', p => p.youtube_title === 'Only on Instagram so far');
    assert(!saves.some(s => 'platforms' in s.post && s.post.platforms !== 'instagram'), 'adding a title changes no platform');
    await page.evaluate(() => { _calYtTitleAdded.clear(); _calRenderBody(); });
    assert.equal(await tab('c2').count(), 1, 'its text keeps the tab');
    await page.evaluate(() => { calState.posts.find(p => p.id === 'c2').title_status = 'Client Approval'; });
    assert(await page.evaluate(() => _calComponentsFor(calState.posts.find(p => p.id === 'c2')).includes('title')), 'and it can be reviewed');
    await page.evaluate(() => { calState.posts.find(p => p.id === 'c2').title_status = ''; });
    saves.length = 0;

    // An empty tab opens on its box and closes without a save.
    await add('c1').click();
    await item.click();
    assert.equal(await tab('c1').getAttribute('aria-pressed'), 'true');
    const box = card('c1').locator('[data-fld="youtube_title"]');
    assert(await box.evaluate(el => el === document.activeElement), 'ready to type');
    const x = id => card(id).locator('.cal-yt-tab-x');
    await x('c1').click();
    assert.equal(await tab('c1').count(), 0);
    assert.equal(saves.length, 0, 'an empty tab never saves');

    // Title text that is only on screen (a recovered draft) survives adding another caption.
    await add('c1').click();
    await item.click();
    await page.evaluate(() => { document.querySelector('.cal-card[data-pid="c1"] [data-fld="youtube_title"]').value = 'Recovered'; });
    await card('c1').locator('[data-captab="main"]').click();
    await add('c1').click();
    await page.locator('.cal-cap-tab-menu-item', { hasText: 'LinkedIn' }).click();
    assert.equal(await tab('c1').count(), 1);
    assert.equal(await card('c1').locator('[data-fld="youtube_title"]').inputValue(), 'Recovered');
    await card('c1').locator('.cal-cap-tab-x:not(.cal-yt-tab-x)').click();
    await tab('c1').click();
    await x('c1').click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    assert.equal(await tab('c1').count(), 0);

    // Typed text is saved and keeps the tab; clearing it to retype does too.
    await add('c1').click();
    await item.click();
    await box.fill('How to rest');
    await box.blur();
    await saved('c1', p => p.youtube_title === 'How to rest');
    await page.evaluate(() => _calRenderBody());
    assert.equal(await tab('c1').count(), 1);
    await box.fill('');
    await box.blur();
    await saved('c1', p => p.youtube_title === '');
    await page.evaluate(() => _calRenderBody());
    assert.equal(await tab('c1').count(), 1, 'clearing the box does not take the tab away');

    // The arrow keys walk the tabs that exist.
    await tab('c1').press('ArrowLeft');
    assert.equal(await card('c1').locator('[data-captab="main"]').getAttribute('aria-pressed'), 'true');
    assert(await x('c1').isHidden(), 'the x shows with its own tab only');
    await card('c1').locator('[data-captab="main"]').press('ArrowRight');
    assert.equal(await tab('c1').getAttribute('aria-pressed'), 'true');

    // A title in review shows by itself; removing it asks, then clears the text and the review status.
    assert.equal(await tab('c3').count(), 1);
    await tab('c3').click();
    await x('c3').click();
    const confirm = page.getByRole('button', { name: 'Remove', exact: true });
    await confirm.waitFor();
    await confirm.click();
    await saved('c3', p => p.youtube_title === '' && p.title_status === '');
    assert.equal(await tab('c3').count(), 0);

    // Somebody else changed the title meanwhile: nothing of theirs is cleared until the person has chosen.
    const before = saves.length;
    await tab('c5').click();
    await x('c5').click();
    await confirm.waitFor();
    Object.assign(cards.find(c => c.id === 'c5'), { youtube_title: 'Colleague title', title_status: 'Kasper Approval' });
    await confirm.click();
    await card('c5').locator('.cal-conflict').waitFor();
    await page.waitForFunction(() => !_calPendingEdits.c5 && !_calSaveInFlight.c5);
    assert(!saves.slice(before).some(s => s.post.id === 'c5' && 'title_status' in s.post), 'their review status is left alone');
    await card('c5').locator('[data-conflict-theirs]').click();
    assert.equal(await card('c5').locator('[data-fld="youtube_title"]').inputValue(), 'Colleague title');

    // "Keep mine" takes both away, theirs included.
    await tab('c5').click();
    await x('c5').click();
    await confirm.waitFor();
    Object.assign(cards.find(c => c.id === 'c5'), { youtube_title: 'Third title', title_status: 'Client Approval' });
    await confirm.click();
    await card('c5').locator('[data-conflict-mine]').click();
    await page.waitForFunction(() => !_calPendingEdits.c5 && !_calSaveInFlight.c5 && !_calSaveTimers.c5);
    const last = cards.find(c => c.id === 'c5');
    assert.deepEqual([last.youtube_title, last.title_status], ['', ''], 'keeping the removal clears the text and the review status');

    // The same when this page showed no review status and somebody sent the unchanged title for review since.
    await tab('c1').click();
    const count = saves.length;
    await tab('c6').click();
    await x('c6').click();
    await confirm.waitFor();
    Object.assign(cards.find(c => c.id === 'c6'), { title_status: 'Kasper Approval' });
    await confirm.click();
    await card('c6').locator('.cal-conflict').waitFor();
    assert(!saves.slice(count).some(s => s.post.id === 'c6'), 'nothing is cleared before the choice');

    // A live refresh that lands while the question is open does not count as having seen it.
    await card('c6').locator('[data-conflict-theirs]').click();
    Object.assign(cards.find(c => c.id === 'c6'), { title_status: '' });
    await page.evaluate(() => { calState.posts.find(p => p.id === 'c6').title_status = ''; _calRenderBody(); });
    await tab('c6').click();
    await x('c6').click();
    await confirm.waitFor();
    const refreshed = { youtube_title: 'Retitled by a colleague', title_status: 'Kasper Approval' };
    Object.assign(cards.find(c => c.id === 'c6'), refreshed);
    await page.evaluate(v => Object.assign(calState.posts.find(p => p.id === 'c6'), v), refreshed);
    const held = saves.length;
    await confirm.click();
    await card('c6').locator('.cal-conflict').waitFor();
    assert(!saves.slice(held).some(s => s.post.id === 'c6'), 'what arrived while the question was open is not cleared');

    // Marking platforms never takes an added title away.
    await page.evaluate(() => _calTogglePostPlatform(new Event('click'), 'c1', 'instagram'));
    assert.equal(await tab('c1').count(), 1);
    await page.evaluate(() => _calTogglePostPlatform(new Event('click'), 'c1', 'youtube'));
    assert.equal(await tab('c1').count(), 1);

    // With a second caption already there, + offers the title alone.
    await add('c4').click();
    assert.equal(await page.locator('.cal-cap-tab-menu-item').count(), 1);
    await item.click();
    assert.equal(await card('c4').locator('.cal-cap-tab[data-captab]').count(), 3);
    assert.equal(await add('c4').count(), 0, 'nothing left to add');

    // The same for a second caption: one that arrived while the question was open is not deleted unseen.
    await card('c4').locator('[data-captab="alt"]').click();
    await card('c4').locator('.cal-cap-tab-x:not(.cal-yt-tab-x)').click();
    await confirm.waitFor();
    Object.assign(cards.find(c => c.id === 'c4'), { caption_alt: 'Rewritten by a colleague' });
    await page.evaluate(() => { calState.posts.find(p => p.id === 'c4').caption_alt = 'Rewritten by a colleague'; _calRenderBody(); });
    const kept = saves.length;
    await confirm.click();
    await card('c4').locator('.cal-conflict').waitFor();
    assert(!saves.slice(kept).some(s => s.post.id === 'c4' && 'caption_alt' in s.post), 'the new caption is not cleared');
    // While that question is open Remove does nothing: a deletion queued then would go out with the next save, unasked.
    await page.waitForFunction(() => !_calPendingEdits.c4 && !_calSaveInFlight.c4 && !_calSaveTimers.c4);
    await page.evaluate(() => _calAltCapRemove(null, 'c4'));
    assert.equal(await confirm.isVisible(), false, 'no question while the other one is open');
    assert.equal(await page.evaluate(() => _calPendingEdits.c4?.caption_alt), undefined, 'and nothing is queued');

    // Switch on: every card for YouTube, or with no platforms, starts with the tab and has no x. Others still use the +.
    await page.evaluate(() => { calState.settings = { ...calState.settings, title_review: true }; _calRenderBody(); });
    assert.equal(await tab('c3').count(), 1);
    assert.equal(await tab('c3').count() + await x('c3').count(), 1);
    assert.equal(await tab('c7').count(), 0);
    await add('c7').click();
    await item.click();
    await x('c7').click();
    assert.equal(await tab('c7').count(), 0, 'and there the x takes it off again');
    // "Post it" asks first too: a status that arrives while its question is open is asked about, not written over.
    await page.evaluate(() => _calMarkPosted('c7'));
    const post = page.getByRole('button', { name: 'Post it', exact: true });
    await post.waitFor();
    const pulled = { caption_status: 'Tweaks Needed', status: 'Tweaks Needed', updated_at: new Date(Date.now() + 1e8).toISOString() };
    Object.assign(cards.find(c => c.id === 'c7'), pulled);
    await page.evaluate(() => loadCalendarPosts({ background: true }));
    await page.waitForFunction(() => calState.posts.find(p => p.id === 'c7').caption_status === 'Tweaks Needed');
    const unposted = saves.length;
    await post.click();
    await card('c7').locator('.cal-conflict').waitFor();
    assert(!saves.slice(unposted).some(s => s.post.id === 'c7' && s.post.caption_status === 'Posted'), 'their status is left alone');

    // A status pick not sent yet is this page's own, not "somebody else": Post it right after it asks nothing.
    await card('c7').locator('[data-conflict-theirs]').click();
    await page.waitForFunction(() => !_calPendingEdits.c7 && !_calSaveInFlight.c7 && !_calSaveTimers.c7);
    await page.evaluate(() => { const p = calState.posts.find(x => x.id === 'c7'); _calSetAllStage(p, 'c7', ['caption'], 'Approved'); _calRenderBody(); _calMarkPosted('c7'); });
    await post.click();
    await saved('c7', p => p.caption_status === 'Posted');
    assert.equal(await card('c7').locator('.cal-conflict').count(), 0, 'no false conflict over a pick still queued');

    // A title typed while its own removal is still on the way is saved: the removal is not "somebody else".
    await page.evaluate(() => { calState.settings = { ...calState.settings, title_review: false }; _calRenderBody(); });
    await page.waitForFunction(() => !_calPendingEdits.c2 && !_calSaveInFlight.c2 && !_calSaveTimers.c2);
    await page.evaluate(() => {
      const real = window.fetch, slow = new Promise(r => { window.__release = r; });
      window.fetch = async (url, init) => { if (/calendar-card-write|calendar-upsert/.test(String(url))) await slow; return real(url, init); };
    });
    await tab('c2').click();
    await x('c2').click();
    await confirm.click();
    await page.waitForFunction(() => !!_calSaveInFlight.c2);
    await add('c2').click();
    await item.click();
    await card('c2').locator('[data-fld="youtube_title"]').fill('Second try');
    await card('c2').locator('[data-fld="youtube_title"]').blur();
    await page.evaluate(() => window.__release());
    await saved('c2', p => p.youtube_title === 'Second try');
    assert.equal(await card('c2').locator('.cal-conflict').count(), 0, 'no choice to make');

    assert.deepEqual(errors, []);
    console.log('PASS the YouTube title is added and removed per card');
  } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });

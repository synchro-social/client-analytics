'use strict';
// Notes per version; a staff member not on the switch list; an editor; refusals and a pick that stops half way.
const X = require('./common');
const { C, tag, btns, vis, log, shot, cardText, seen, sleep, menuItems, LINK } = X;
const acts = (E, n) => JSON.stringify(E.M.calls.slice(n).map((c) => c.action + (c.step ? ':' + c.step : '') + (c.letter ? ':' + c.letter : '') + (c.direction ? ':' + c.direction : '')));
const only = process.env.ONLY || 'notes,gate,refuse,half';
(async () => {
  if (only.includes('notes')) {
    const { E, page } = await X.start({ seed: ['A', 'B', 'C'] });
    await X.tab(page, 'B');
    await vis(page, C + ' .cal-comments-btn').click(); await sleep(1500);
    const notes = () => page.evaluate(() => { const els = [...document.querySelectorAll('.cal-notes-modal, .cal-comments-modal, [class*="notes-overlay"], [class*="comments-overlay"], .svu-notes-panel, [role=dialog]')].filter((x) => x.getClientRects().length); return els.map((x) => x.className + ' :: ' + x.innerText.replace(/\s+/g, ' ').slice(0, 500)).slice(0, 3); });
    log('NOTES on B:', await notes()); await shot(page, '100-notes-B-' + tag);
    log(await page.evaluate(() => [...document.querySelectorAll('[class*="trl-n"], [onclick*="svTrialNotesPick"]')].filter((x) => x.getClientRects().length).map((x) => x.tagName + '.' + x.className + ' "' + x.innerText.replace(/\s+/g, ' ').slice(0, 80) + '"' + (x.getAttribute('aria-pressed') ? ' pressed=' + x.getAttribute('aria-pressed') : ''))));
    log('errors', E.errors); await E.S.close();
  }
  if (only.includes('gate')) {
    // a staff member who is not on trial_reels_switch_staff: a normal card, then a card that is on
    for (const on of [false, true]) {
      const { E, page } = await X.start(Object.assign({ flags: { trial_reels_switch_staff: { staff: ['someone-else'] } } }, on ? { seed: ['A', 'B'] } : {}));
      log('NOT ON LIST, trial ' + (on ? 'on' : 'off') + ':', await cardText(page));
      log((await btns(page)).filter((b) => /trl|Trial|Version/.test(b)));
      await shot(page, '101-not-on-list-' + (on ? 'on' : 'off') + '-' + tag);
      await E.S.close();
    }
  }
  if (only.includes('refuse')) {
    const { E, page } = await X.start({ seed: ['A', 'B', 'C'], seedOpts: { approved: true } });
    for (const code of ['conflict', 'forbidden', 'swap_in_progress', 'schedule_date_missing', 'write_failed']) {
      E.M.refuse = (b) => (b.action === 'schedule' ? { status: code === 'write_failed' ? 500 : 409, error: code } : null);
      await X.strip(page); await page.locator('.trl-strip-pop .trl-sbtn', { hasText: /^Schedule$/ }).last().click(); await sleep(700); await X.dismiss(page); await sleep(1200);
      const s = await seen(page); log('REFUSED ' + code + ':', JSON.stringify(s.modal), JSON.stringify(s.seen.slice(-1)), '|', (await cardText(page)).slice(-140));
      if (code === 'conflict') await shot(page, '102-schedule-refused-' + tag);
      await X.dismiss(page);
    }
    // offline
    E.M.refuse = null;
    await E.S.ctx.route('**/functions/v1/trial-reels', (route) => { let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) {} return b.action === 'schedule' ? route.abort('internetdisconnected') : route.fallback(); });
    await X.strip(page); await page.locator('.trl-strip-pop .trl-sbtn', { hasText: /^Schedule$/ }).last().click(); await sleep(700); await X.dismiss(page); await sleep(2500);
    const s = await seen(page); log('OFFLINE schedule:', JSON.stringify(s.modal), JSON.stringify(s.seen.slice(-1)), '|', (await cardText(page)).slice(-140)); await shot(page, '103-schedule-offline-' + tag);
    log('errors', E.errors); await E.S.close();
  }
  if (only.includes('half')) {
    // Pick the winner, and the card's own save fails after the marker is written.
    const { E, page } = await X.start({ pre: (E) => { X.seed(E, ['A', 'B', 'C'], { approved: true }); E.M.versions.forEach((v) => { v.status = 'on trial'; }); E.M.sw.scheduled_at = new Date().toISOString(); E.M.versions[1].caption = 'B words'; Object.assign(E.card, { video_status: 'Scheduled', graphic_status: 'Scheduled', caption_status: 'Scheduled', status: 'Scheduled' }); } });
    await E.S.ctx.route('**/functions/v1/production-write{,?*}', (route) => { let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) {} return b.operation === 'attachment' ? route.fulfill({ status: 500, contentType: 'application/json', headers: X.CORS, body: JSON.stringify({ ok: false, error: 'native_write_failed' }) }) : route.fallback(); });
    const n = E.M.calls.length;
    await X.strip(page); await page.locator('.trl-strip-pop .trl-sbtn', { hasText: /^Pick the winner$/ }).last().click(); await sleep(500);
    await page.locator('.cal-fld-status-menu .cal-fld-status-item', { hasText: /^Version B$/ }).last().click(); await sleep(700); await X.dismiss(page); await sleep(3500);
    const s = await seen(page); log('HALF PICK:', acts(E, n), JSON.stringify(s.modal), JSON.stringify(s.seen.slice(-2)), '|', await cardText(page)); await shot(page, '104-pick-half-' + tag);
    await X.dismiss(page);
    log('swap:', JSON.stringify(E.M.sw.swap_record && { state: E.M.sw.swap_record.state, dir: E.M.sw.swap_record.direction, steps: E.M.sw.swap_record.steps_done }));
    await X.strip(page).catch(() => {}); log('STRIP after half pick:', await menuItems(page)); await shot(page, '105-pick-half-menu-' + tag);
    log('errors', E.errors); await E.S.close();
  }
})().catch(X.die);

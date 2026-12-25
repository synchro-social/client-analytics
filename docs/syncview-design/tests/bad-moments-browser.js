'use strict';
/* Every save, the same bad moments, in a real browser and fully offline (idea 1 of the 23 Dec 2026 testing review).
 *
 * Lost saves were found one at a time, each with its own test for the one button it was found on. Here every save is a
 * row and every bad moment a column, so a new save gets all of them by adding a row to SAVES:
 *
 *   normal            nothing goes wrong
 *   refresh at once   the page is loaded again right after the press
 *   refresh, slow     the same half a second later, while the server is still busy
 *   answer lost       the server saved it, the page never heard so, then a refresh
 *   refused once      the server breaks on the first try
 *   no internet       the press is made offline, then a refresh, then the line is back
 *   changed again     the same thing gets another value while the first is still being saved: the second one counts
 *   next press        the next save in the list is pressed while this one is still being saved: both count
 *
 * A cell passes when the server ends up with the change exactly once and the page shows it. Typed words may also be back
 * in their box with the line that says they are not saved yet, and after "refused once" the page may say so instead.
 * Anything else is a lost, doubled or hidden save.
 *
 * test/save-moments-coverage.js holds the list of every save on the site and what covers it.
 *
 *   node docs/syncview-design/tests/bad-moments-browser.js [part/parts]     ONLY=<regex on "save | moment">   LOG=1
 */
const sleep = ms => new Promise(r => setTimeout(r, ms));

const CARD = '.cal-card[data-pid="p_t1"] ';
const card = S => S.card('p_t1');
const work = S => S.deliv[0];
const SAMPLE = '.cal-card[data-pid="sr_t1"] ';
const sample = S => S.card('sr_t1');
const type = sel => (page, value) => page.fill(sel, value);
const inBox = sel => page => page.inputValue(sel);
const day = ahead => { const d = new Date(); d.setDate(d.getDate() + ahead); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); };
// SyncLinear counts its days in Guatemala, wherever the browser is (220): at six in the evening there it is tomorrow in UTC.
const workDay = ahead => new Date(Date.now() + ahead * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Guatemala' });
const notes = (S, words) => S.comments.filter(c => String(c.body || '').includes(words)).length
  + ['comments', 'graphic_comments', 'caption_comments'].reduce((n, k) => n + (card(S)[k] || []).filter(c => JSON.stringify(c).includes(words)).length, 0);

const cardStatus = (nth, field) => ({
  values: ['Tweaks Needed', 'In Progress'],
  async press(page, value) {
    await page.click(CARD + '.cal-fld-substatus-trigger >> nth=' + nth);
    await page.click('.cal-fld-status-item.cal-fld-status-' + value.toLowerCase().replace(/ /g, '-'));
    if (value === 'Tweaks Needed') await page.locator('.tw-plain').click({ timeout: 3000 }).catch(() => {});   // asked when it is one part of a card (199-ask-tweak)
  },
  stored: S => card(S)[field],
  shown: page => page.locator(CARD + '.cal-fld-substatus-trigger').nth(nth).textContent().then(t => t.trim().split(/\s{2,}/).pop()),
});
const cardText = (sel, field) => ({ values: ['First words', 'Second words'], typed: true, press: type(CARD + sel), stored: S => card(S)[field], shown: inBox(CARD + sel) });
const sampleStatus = (nth, field) => ({
  values: ['Tweaks Needed', 'In Progress'],
  async press(page, value) {
    await page.click(SAMPLE + '.cal-fld-substatus-trigger >> nth=' + nth);
    await page.click('.cal-fld-status-item.cal-fld-status-' + value.toLowerCase().replace(/ /g, '-'));
    if (value === 'Tweaks Needed') await page.locator('.tw-plain').click({ timeout: 3000 });   // it asks what to change first (199-ask-tweak)
  },
  stored: S => sample(S)[field],
  shown: page => page.locator(SAMPLE + '.cal-fld-substatus-label').nth(nth).textContent().then(t => t.trim()),
});
const sampleText = field => ({ values: ['First words', 'Second words'], typed: true, press: type(SAMPLE + '[data-fld=' + field + ']'), stored: S => sample(S)[field], shown: inBox(SAMPLE + '[data-fld=' + field + ']') });
// The Samples Review tab: a part waits for the account manager, the thumbnail with an open change request on it.
const samplesView = async (page, view) => { if (!await page.locator('#sxrView [data-cal-view=' + view + '].active').count()) await page.click('#sxrView [data-cal-view=' + view + ']'); };
const reviewPart = async (page, part) => {
  await samplesView(page, 'smmreview');
  const draft = page.locator('#sxrBody [data-cal-review-draft="sr_t1|' + part + '"]');
  if (!await draft.count()) await page.click('#sxrBody .kcard-expand-btn');
  await draft.waitFor();
};
const reviewApprove = (nth, part) => ({
  values: ['Kasper Approval'],
  async press(page) { await reviewPart(page, part); await page.click('#sxrBody [onclick*="_sxrReviewApprove(\'sr_t1\',\'' + part + '\',\'kasper\')"]'); },
  stored: S => sample(S)[part + '_status'] + (JSON.parse(sample(S)[part + '_tweaks'] || '[]').some(c => c.is_tweak && !c.done) ? ', change still open' : ''),
  async shown(page) { await samplesView(page, 'organizer'); return page.locator(SAMPLE + '.cal-fld-substatus-label').nth(nth).textContent().then(t => t.trim()); },
});
const issuePick = (prop, words, stored) => ({
  values: Object.keys(words),
  // The menu is opened while the line is up: a list of people that never arrived cannot be picked from, and says so.
  async ready(page) { await this.open(page); await page.keyboard.press('Escape'); await sleep(200); },
  async open(page) { await page.click('[data-prod-prop=' + prop + ']'); await page.waitForSelector('.prod-pop-list > *'); await sleep(300); },
  async press(page, value) {
    await this.open(page);
    await page.locator('.prod-pop-list > *:not([aria-disabled="true"])').filter({ hasText: words[value] }).first().click();
  },
  stored,
  shown: page => page.locator('[data-prod-prop=' + prop + ']').textContent().then(t => Object.keys(words).find(value => words[value].test(t)) || t),
});

const SAVES = {
  Sheet: {
    'video status': cardStatus(0, 'video_status'),
    title: cardText('[data-fld=name]', 'name'),
    'thumbnail status': cardStatus(1, 'graphic_status'),
    caption: cardText('textarea.cal-fld-cap', 'caption'),
    'caption status': cardStatus(2, 'caption_status'),
    'call to action': cardText('[data-fld=cta]', 'cta'),
    color: {
      values: ['amber', 'indigo'],
      async press(page, value) { await page.click(CARD + '.cal-card-color-tag'); await page.click('.cal-card-color-pick[data-color="' + value + '"]'); },
      stored: S => card(S).color,
      shown: page => page.getAttribute(CARD + '.cal-card-color-tag', 'data-color'),
    },
    platforms: {
      values: ['instagram,tiktok', 'instagram,tiktok,youtube'],
      press: (page, value) => page.click(CARD + '[data-platform="' + value.split(',').pop() + '"]'),
      stored: S => card(S).platforms,
      shown: page => page.locator(CARD + '.cal-card-platform-btn.is-active').evaluateAll(all => all.map(b => b.dataset.platform).join(',')),
    },
    date: {
      values: ['2026-10-20', '2026-10-21'],
      press: (page, value) => page.locator(CARD + 'input[type=date]').evaluate((box, day) => {
        box.value = day;
        box.dispatchEvent(new Event('input', { bubbles: true }));
        box.dispatchEvent(new Event('change', { bubbles: true }));
      }, value),
      stored: S => String(card(S).scheduled_date || '').slice(0, 10),
      shown: page => page.locator(CARD + '.cal-date-chip').textContent().then(t => { const m = /(\d+)\/(\d+)/.exec(t); return m ? '2026-' + m[1].padStart(2, '0') + '-' + m[2].padStart(2, '0') : t; }),
    },
    note: {
      values: ['First note', 'Second note'], adds: true, typed: true,
      async press(page, value) {
        if (!await page.locator('#calCommentComposer').isVisible().catch(() => false)) {
          await page.click(CARD + '.cal-comments-btn');
          await page.waitForSelector('#calCommentComposer');
          await sleep(500);
        }
        await page.fill('#calCommentComposer', value);
        await page.keyboard.press('Enter');
      },
      stored: notes,
      leave: page => page.click('.cal-comments-close'),   // the window covers the card
      async shown(page, value) {
        if (!await page.locator('#calCommentComposer').isVisible().catch(() => false)) await page.click(CARD + '.cal-comments-btn');
        await sleep(700);
        return page.evaluate(words => document.body.innerText.includes(words) || [...document.querySelectorAll('textarea')].some(t => t.value.includes(words)), value);
      },
    },
  },
  Samples: {
    'video status': sampleStatus(0, 'video_status'),
    title: sampleText('name'),
    'thumbnail status': sampleStatus(1, 'graphic_status'),
    'creative direction': sampleText('creative_direction'),
    'hidden from the client': {
      values: ['1', ''],
      press: page => page.click(SAMPLE + '.sxr-cd-eye'),
      stored: S => sample(S).hide_creative_direction,
      shown: page => page.locator(SAMPLE + '.sxr-cd-eye').evaluate(eye => (eye.classList.contains('is-hidden') ? '1' : '')),
    },
    'video link': {
      values: ['https://example.invalid/first.mp4', 'https://example.invalid/second.mp4'], typed: true,
      async press(page, value) {
        const box = SAMPLE + 'input[data-fld=asset_url]';
        if (!await page.locator(box).isVisible()) { await page.hover(SAMPLE + '[data-fld-wrap=asset_url]'); await page.click(SAMPLE + '[data-fld-wrap=asset_url] .cal-link-edit'); }
        await page.fill(box, value);
        await page.press(box, 'Enter');
      },
      stored: S => sample(S).asset_url,
      shown: inBox(SAMPLE + 'input[data-fld=asset_url]'),
    },
    note: {
      values: ['First note', 'Second note'], adds: true, typed: true,
      async press(page, value) {
        if (!await page.locator('#sxrCommentComposer').isVisible().catch(() => false)) {
          await page.click(SAMPLE + '.cal-comments-btn');
          await page.waitForSelector('#sxrCommentComposer');
          await sleep(500);
        }
        await page.fill('#sxrCommentComposer', value);
        await page.keyboard.press('Enter');
      },
      stored: (S, words) => Math.max(S.comments.filter(c => String(c.body || '').includes(words)).length, ['video_tweaks', 'graphic_tweaks'].reduce((n, k) => n + JSON.parse(sample(S)[k] || '[]').filter(c => JSON.stringify(c).includes(words)).length, 0)),
      leave: page => page.click('#sxrCommentsOverlay .cal-comments-close'),
      async shown(page, value) {
        if (!await page.locator('#sxrCommentComposer').isVisible().catch(() => false)) await page.click(SAMPLE + '.cal-comments-btn');
        await sleep(700);
        return page.evaluate(words => document.body.innerText.includes(words) || [...document.querySelectorAll('textarea')].some(t => t.value.includes(words)), value);
      },
    },
  },
  'Samples review': {
    'approve the video': reviewApprove(0, 'video'),
    'approve the thumbnail, its change request done': reviewApprove(1, 'graphic'),
  },
  SyncLinear: {
    status: issuePick('status', { tweak: /Tweak/, in_progress: /In Progress/ }, S => work(S).status),
    assignee: issuePick('assignee', { none: /Unassigned|No assignee/, ed1: /Fixture Editor/ }, S => work(S).assignee_id || 'none'),
    'due date': Object.assign(issuePick('due', { [workDay(1)]: /Tomorrow/, [workDay(7)]: /In one week/ }, S => work(S).due_date), {
      shown: page => page.locator('[data-prod-prop=due]').textContent().then(t => [workDay(1), workDay(7)].find(d => t.includes(String(Number(d.slice(8))))) || t),
    }),
    description: {
      values: ['First text', 'Second text'],
      async press(page, value) {
        await page.click('.prod-description-action');
        await sleep(300);
        await page.click('.prod-description-action[onclick*="source"]');
        await page.fill('.prod-description-textarea', value);
        await page.click('.prod-description-save');
      },
      stored: S => work(S).brief,
      shown: page => page.evaluate(() => (document.querySelector('.prod-description-textarea') || {}).value || document.querySelector('.prod-description').innerText.split('\n').pop().trim()),
    },
    comment: {
      values: ['First comment', 'Second comment'], adds: true, typed: true,
      async press(page, value) { await page.fill('[data-prod-comment-input]', value); await page.click('.prod-composer-submit'); },
      stored: notes,
      shown: (page, value) => page.evaluate(words => document.body.innerText.includes(words) || [...document.querySelectorAll('textarea')].some(t => t.value.includes(words)), value),
    },
  },
};

const KEYS = ['cal-upsert', 'sxr-upsert', 'gw:status', 'gw:comment', 'gw:due', 'gw:assignee', 'gw:description'];
const every = (S, how) => KEYS.forEach(key => { S.behave[key] = { ...how }; });
// before: right before the press. after: once it is pressed. told: a clear "not saved" with the change kept is fine too.
const MOMENTS = {
  normal: {},
  'refresh at once': { after: t => t.reload() },
  'refresh, slow server': { before: t => every(t.S, { delay: 2500 }), async after(t) { await sleep(500); await t.reload(); } },
  'answer lost, then refresh': { before: t => every(t.S, { mode: 'reject', commit: true, times: 1 }), async after(t) { await sleep(1500); await t.reload(); } },
  'refused once': { before: t => every(t.S, { mode: 'http', status: 500, commit: false, times: 1 }), told: true },
  'no internet, then refresh': { before: t => { t.S.offline = true; }, async after(t) { await sleep(1500); await t.reload(() => { t.S.offline = false; }); } },
  'no internet, and it is back': { before: t => { t.S.offline = true; }, async after(t) { await sleep(2500); await t.page.evaluate(() => { try { dismissConfirm(); } catch (e) {} }); t.S.offline = false; await t.page.evaluate(() => { window.dispatchEvent(new Event('online')); }); } },
  'changed again while saving': {
    before: t => every(t.S, { delay: 1500 }),
    async after(t) { await sleep(400); await t.save.press(t.page, t.save.values[1]); t.also.push([t.save, t.save.values[1]]); },
  },
  'next press while saving': {
    before: t => every(t.S, { delay: 1500 }),
    async after(t) { await sleep(400); if (t.save.leave) await t.save.leave(t.page); await t.next.press(t.page, t.next.values[0]); t.also.push([t.next, t.next.values[0]]); },
  },
};
// What the server holds before the page opens, where the everyday cards are not enough.
const BEFORE = {
  'Samples review'(S) {
    Object.assign(sample(S), { status: 'For SMM Approval', video_status: 'For SMM Approval', graphic_status: 'For SMM Approval',
      graphic_tweaks: JSON.stringify([{ id: 'cm_open', parent_id: null, author: 'Fixture Lead', role: 'smm', is_tweak: true, audience: 'internal', round: 1, body: 'Brighter, please', created_at: '2026-12-01T10:00:00.000Z', updated_at: '2026-12-01T10:00:00.000Z', done: false, done_at: '', done_by: '' }]) });
    S.sampleDeliv.forEach(d => { d.status = 'smm_approval'; });
  },
};
const landed = (S, save, value) => (save.adds ? save.stored(S, value) === 1 : String(save.stored(S)) === value);

async function cell(where, name, moment) {
  const rows = Object.values(SAVES[where]), save = SAVES[where][name];
  const S = await require('./lost-work-lib.js').createEnv();
  try {
    await S.ctx.addInitScript(() => { try { localStorage.setItem('syncview_cal_enabled_platforms_v1', JSON.stringify({ fixtureclient: ['instagram', 'tiktok', 'youtube'] })); } catch (e) {} });   // about:blank has no storage
    if (BEFORE[where]) BEFORE[where](S);
    const page = await S.newPage();
    page.setDefaultTimeout(9000);
    const open = async () => {
      if (where === 'Sheet') return S.openCalendar(page);
      if (/^Samples/.test(where)) return S.openSamples(page);
      await S.openProduction(page);
      await page.evaluate(() => _prodOpenDeliverable('del_vid_1'));
      await sleep(1200);
    };
    await open();
    if (save.ready) await save.ready(page);
    const t = {
      S, page, save, also: [[save, save.values[0]]], next: rows[(rows.indexOf(save) + 1) % rows.length],
      async reload(meanwhile) { await page.goto('about:blank'); await sleep(300); if (meanwhile) meanwhile(); await open(); },
    };
    const how = MOMENTS[moment];
    if (how.before) how.before(t);
    await save.press(page, save.values[0]);
    if (how.after) await how.after(t);
    // The last value of a box or a pick counts; a note or a comment stays beside the next one.
    const expected = t.also.filter(([one, value], i) => one.adds || !t.also.slice(i + 1).some(([later]) => later === one));
    for (const end = Date.now() + 9000; Date.now() < end && !expected.every(([one, value]) => landed(S, one, value));) await sleep(200);
    await sleep(700);
    const wrong = [];
    for (const [one, value] of expected) {
      const what = one === save ? '' : 'the next one: ';
      const stored = one.adds ? one.stored(S, value) : String(one.stored(S));
      const shown = one.adds ? await one.shown(page, value) : await one.shown(page);
      const seen = one.adds ? shown === true : shown === value;
      if (landed(S, one, value) && seen) continue;
      // Typed words that wait in their box, marked as not saved, are not lost.
      if (one.typed && seen && !(one.adds && stored) && await page.locator('[data-sv-draft-note]').count()) continue;
      const said = await page.evaluate(() => [...document.querySelectorAll('.cal-save-error, .cal-foot-err, [data-sv-save-ind].is-error, [role=alert], .prod-toast, .sv-toast, #confirmOverlay.active')]
        .filter(el => el.getClientRects().length).map(el => (el.getAttribute('aria-label') || el.textContent).trim().replace(/\s+/g, ' ')).join(' ; ').slice(0, 200));
      if (how.told && !landed(S, one, value) && (one.adds ? stored === 0 : true) && /not saved|fail|again|retry|could not/i.test(said) ) continue;
      wrong.push(what + (one.adds ? 'saved ' + stored + ' times' : 'the server has "' + stored + '", wanted "' + value + '"') + ', the page shows ' + JSON.stringify(shown) + (said ? ', and says "' + said + '"' : ', and says nothing'));
    }
    if (page.errors.length) wrong.push('page error: ' + page.errors[0]);
    if (process.env.LOG && wrong.length) wrong.push(S.log.filter(l => /gw:|(cal|sxr)-up|OFFLINE-ABORT POST/.test(l.key)).map(l => l.t + ' ' + l.key + ' ' + l.summary.slice(0, 160) + ' ' + (l.outcome || '')).join('\n        '));
    return wrong;
  } finally { await S.close().catch(() => {}); }
}

module.exports = { SAVES };
if (require.main === module) (async () => {
  const [part, parts] = (process.argv[2] || '1/1').split('/').map(Number);
  const only = process.env.ONLY && new RegExp(process.env.ONLY);
  const cells = [];
  for (const where of Object.keys(SAVES)) for (const name of Object.keys(SAVES[where])) for (const moment of Object.keys(MOMENTS)) {
    if (moment === 'changed again while saving' && SAVES[where][name].values.length < 2) continue;   // a press that has no second value
    cells.push([where, name, moment]);
  }
  const mine = cells.filter((c, i) => i % parts === part - 1 && (!only || only.test(c.join(' | '))));
  let failed = 0;
  const walk = async () => {
    for (let c; (c = mine.shift());) {
      let wrong;
      try { wrong = await cell(...c); } catch (e) { wrong = ['the walk stopped: ' + String(e.message).split('\n').slice(0, 3).join(' ')]; }
      if (wrong.length) failed++;
      console.log((wrong.length ? 'FAIL  ' : '  ok  ') + c.join(' | ') + wrong.map(w => '\n        ' + w).join(''));
    }
  };
  const total = mine.length;
  await Promise.all([walk(), walk(), walk()]);
  console.log((total - failed) + ' of ' + total + ' passed');
  process.exit(failed ? 1 : 0);
})();

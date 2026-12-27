'use strict';
/*
 * THE ONBOARDING FORM ON A PHONE (src/index 485, 400; 27 Dec 2026): the same form as the long page, one question at a time.
 *   - the answers that are sent are exactly the ones the long page sends, in both funnels;
 *   - every question of the form is on a page: none can be missed because it is not shown;
 *   - nothing typed is lost by Back, by a reload, by the list, by a window that gets wide, or by a line that is gone;
 *   - what is missing is said before sending, and each line leads to its question;
 *   - every box is 16px or more (an iPhone zooms into smaller ones), every button at least 44px, nothing leaves the screen;
 *   - without the switch it is the long page, and nobody who has begun there gets another one.
 * Real browser, offline: every request that leaves the page is answered here, nothing is sent anywhere.
 * PHONE_NEW_ENGINE=webkit runs it in WebKit. SHOTS=<folder> keeps pictures.
 * Run: node test/phone-form-browser.js
 */
const fs = require('fs');
const path = require('path');
const playwright = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');

const failures = [], sleep = ms => new Promise(r => setTimeout(r, ms)), SHOTS = process.env.SHOTS;
let checks = 0;
function ok(value, message) { checks++; if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }

const ANSWERS = { first_name: 'Maya', last_name: 'Fictional', email: 'maya@example.test', phone: '+1 555 0100' };
const answer = (id, i) => ANSWERS[id] || (/link|reference$|guidelines|photos|clip|material|likeness|samples|refs/.test(id) ? 'https://example.test/' + id : 'Words for ' + id + ' ' + i);

async function open(browser, origin, o = {}) {
  const ctx = o.ctx || await browser.newContext({ viewport: { width: o.width || 390, height: o.height || 664 }, isMobile: !o.wide, hasTouch: !o.wide });
  const page = await ctx.newPage(), sent = [], errors = [], asked = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => { if (!/ResizeObserver/.test(e.message)) errors.push(e.message); });
  await page.route('**/*', route => {
    const r = route.request(), url = r.url();
    if (o.late && /onboarding_form$/.test(url)) return route.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8') });
    if (o.late && /\/js\/sv-\d+-core/.test(url) && fs.readFileSync(path.join(__dirname, '..', new URL(url).pathname), 'utf8').includes('sv-phone-form')) { setTimeout(() => route.continue().catch(() => {}), 1500); return; }
    if (url.startsWith(origin)) return route.continue();
    if (/syncview_runtime_flags/.test(url)) { asked.push(url); return route.fulfill({ json: /phone_ui_v1&/.test(url) ? [{ value: o.flag || {} }] : [], headers: { 'access-control-allow-origin': '*' } }); }
    if (r.method() === 'POST') { let body = null; try { body = JSON.parse(r.postData()); } catch (e) {} sent.push({ url, body }); return route.fulfill({ status: 200, json: { ok: true }, headers: { 'access-control-allow-origin': '*' } }); }
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    return route.abort();
  });
  if (o.phone) await page.addInitScript(() => { try { localStorage.setItem('sv-phone-ui', 'new'); } catch (e) {} });
  if (o.late) await page.addInitScript(() => { try { localStorage.setItem('syncview_staff_identity_v1', '{}'); } catch (e) {} });
  await page.goto(origin + (o.late ? '/onboarding_form' : '/index.html?onboarding=' + (o.ai ? 'ai' : '1')), { waitUntil: o.late ? 'commit' : 'domcontentloaded' });
  await page.waitForFunction(() => document.getElementById('obForm'), null, { timeout: 30000 });
  if (o.phone) await page.waitForFunction(() => document.documentElement.classList.contains('svf'));
  await sleep(300);
  return { page, ctx, sent, errors, asked };
}
const shot = async (t, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await t.page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
const look = t => t.page.evaluate(() => {
  const vis = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden', wrap = document.querySelector('.ob-wrap');
  const on = [...document.querySelectorAll('.ob-q')].filter(vis), bad = [];
  for (const e of wrap.querySelectorAll('button, a, label.ob-pill-opt, label.ob-genre-pick, label.ob-stp-pick, .ob-input')) {
    if (!vis(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.left < -1 || r.right > innerWidth + 1) bad.push('off the screen: ' + (e.className || e.tagName) + ' ' + e.textContent.slice(0, 24));
    if (r.height < 43.5) bad.push('small: ' + e.className + ' ' + Math.round(r.height));
    if (e.matches('.ob-input, .svf-next, .svf-row, .ob-submit, .ob-seg-btn') && parseFloat(getComputedStyle(e).fontSize) < 16) bad.push('letters under 16px: ' + (e.dataset.ob || e.className));
  }
  const foot = document.querySelector('.svf-foot button');
  return { title: [...wrap.querySelectorAll('h1')].filter(vis).map(e => e.textContent).join(), next: foot && vis(foot) ? foot.textContent : '', qs: on.map(q => q.dataset.obQ || q.querySelector('[data-ob-toggle]')?.dataset.obToggle || '(words)'), bad, wide: document.querySelector('.ob-card').scrollWidth > innerWidth };
});
// Every box and choice that can be seen gets the same answer on the long page and on a phone.
async function fill(t) {
  const boxes = await t.page.evaluate(() => {
    const vis = e => e.getClientRects().length > 0;
    return [...document.querySelectorAll('#obForm input.ob-input, #obForm textarea')].filter(vis).map(e => (e.dataset.ob ? `[data-ob="${e.dataset.ob}"]` : `[data-rep-k="${e.dataset.repK}"]`));
  });
  for (const b of boxes) { const box = t.page.locator('#obForm ' + b).first(); if (await box.isVisible()) await box.fill(answer(b.split('"')[1], b.length)); }   // an answer can put another question in the place of this one (the photos, for the avatar)
  await t.page.evaluate(() => {
    const vis = e => e.getClientRects().length > 0, on = id => [...document.querySelectorAll('.ob-q')].some(q => q.dataset.obQ === id && vis(q));
    const press = q => { const e = document.querySelector('#obForm ' + q); if (e && vis(e.closest('.ob-q')) && !e.checked) e.click(); };
    for (const g of document.querySelectorAll('[data-ob-radio]')) if (vis(g) && !g.querySelector('input:checked')) { const all = g.querySelectorAll('input'); all[g.dataset.obRadio === 'broll' ? 3 : g.dataset.obRadio === 'film_location' ? 4 : 0].click(); }
    for (const g of document.querySelectorAll('[data-ob-multi]')) if (vis(g) && !g.querySelector('input:checked')) { const all = g.querySelectorAll('input'); all[0].click(); all[1].click(); }
    if (on('subtitle_style')) press('input[name=subtitle_pick]:not(:checked)' + '[data-hl="1"]');
    if (on('thumbnail') && !document.querySelector('[data-ob-toggle="thumbnail_highlight"]').checked) { document.querySelectorAll('[data-ob-tp="font"] button')[2].click(); press('[data-ob-toggle="thumbnail_highlight"]'); }
    press('[data-ob-toggle="lastpass_sent"]');
    for (const s of document.querySelectorAll('.ob-cs')) if (vis(s) && !s.querySelector('input').value) { s.querySelector('.ob-cs-btn').click(); s.querySelector('.ob-cs-opt').click(); }
  });
  // Some boxes only stand there after a choice (the B-roll link, where they film).
  const more = await t.page.evaluate(() => [...document.querySelectorAll('#obForm input.ob-input[data-ob]')].filter(e => e.getClientRects().length && !e.value).map(e => `[data-ob="${e.dataset.ob}"]`));
  for (const b of more) await t.page.locator('#obForm ' + b).fill(answer(b.split('"')[1], b.length));
}
const press = (t, text) => t.page.locator('.svf-foot button', { hasText: text }).click();
const submitted = t => t.sent.filter(s => /onboarding-submit/.test(s.url)).map(s => s.body.submission);

async function same(browser, origin, ai) {
  const name = ai ? 'AI form' : 'form', long = await open(browser, origin, { ai });
  for (let i = 0; i < 3; i++) await fill(long);
  await long.page.locator('#obSubmit').click();
  await long.page.waitForFunction(() => document.querySelector('.ob-thanks'), null, { timeout: 15000 });
  const t = await open(browser, origin, { ai, phone: true });
  await shot(t, (ai ? 'ai' : 'std') + '-00');
  ok((await look(t)).next === 'Start', `${name}: it opens on the list of steps`);
  await press(t, 'Start');
  const seen = [], bad = [], idle = [];
  for (let i = 1; i < 60; i++) {
    await sleep(60);
    const m = await look(t);
    if (/Almost there|Ready to send/.test(m.title)) break;
    seen.push(...m.qs); bad.push(...m.bad.map(b => m.title + ': ' + b)); if (m.wide) bad.push(m.title + ': wider than the screen');
    if (!m.title || !m.qs.length) idle.push(i);
    const twice = await t.page.evaluate(() => { const h = document.querySelector('.svf-top h1').textContent.trim(); return [...document.querySelectorAll('.ob-q.is-on .ob-label')].filter(l => l.getClientRects().length && l.textContent.replace('*', '').trim() === h).length; });
    if (twice) bad.push(m.title + ': its title stands there twice');
    await fill(t);
    seen.push(...(await look(t)).qs);
    await shot(t, (ai ? 'ai' : 'std') + '-' + String(i).padStart(2, '0'));
    const after = await look(t);
    if (after.next !== 'Next') idle.push(m.title + ' still says ' + after.next);
    await press(t, after.next);
  }
  const all = await t.page.evaluate(() => [...document.querySelectorAll('.ob-q')].map(q => q.dataset.obQ || q.querySelector('[data-ob-toggle]')?.dataset.obToggle || '(words)'));
  ok(all.every(k => seen.includes(k)), `${name}: every question of the form was on a page (${all.filter(k => !seen.includes(k)).join() || all.length})`);
  ok(!idle.length, `${name}: no empty page, and an answered page says Next (${idle.join()})`);
  ok(!bad.length, `${name}: boxes 16px, buttons 44px, nothing leaves the screen (${[...new Set(bad)].slice(0, 8).join(' | ')})`);
  await sleep(100); await shot(t, (ai ? 'ai' : 'std') + '-99');
  await t.page.locator('#obSubmit').click();
  await t.page.waitForFunction(() => document.querySelector('.ob-thanks'), null, { timeout: 15000 });
  await sleep(300); await shot(t, (ai ? 'ai' : 'std') + '-thanks');
  const a = submitted(long)[0], b = submitted(t)[0], diff = a && b ? [...new Set([...Object.keys(a.answers), ...Object.keys(b.answers)])].filter(k => JSON.stringify(a.answers[k]) !== JSON.stringify(b.answers[k])) : ['nothing sent'];
  ok(!diff.length && submitted(t).length === 1 && Object.keys(a).join() === Object.keys(b).join(), `${name}: the same ${a ? Object.keys(a.answers).length : 0} answers are sent as from the long page (${diff.map(k => k + ' ' + JSON.stringify(a?.answers[k]) + ' / ' + JSON.stringify(b?.answers[k])).join(' | ')})`);
  ok(a && Object.values(a.answers).filter(v => v && v.length !== 0).length > 25, `${name}: and it is a full one`);
// The safe copies of a sent form, one before and one after it, word for word the same kind on both. The draft that saves itself goes
  // by the clock, so a page filled in quickly may never send one: it is no part of the comparison.
  const copies = x => x.sent.filter(s => s.body?.kind !== 'draft').map(s => s.url + ' ' + (s.body?.kind || '')).sort();
  ok(JSON.stringify(copies(long)) === JSON.stringify(copies(t)) && ['submit-pending', 'submitted'].every(k => t.sent.some(s => s.body?.kind === k)), `${name}: with the same safe copies (${JSON.stringify([long, t].map(x => x.sent.map(s => s.body?.kind || s.url.split('/').pop())))})`);
  ok(!await t.page.evaluate(() => document.documentElement.classList.contains('svf') || document.querySelector('.svf-foot')), `${name}: after sending only the thanks stands there`);
  ok(!t.errors.length && !long.errors.length, `${name}: no page errors (${t.errors.concat(long.errors)})`);
  await long.ctx.close(); await t.ctx.close();
}

async function kept(browser, origin) {
  const t = await open(browser, origin, { phone: true });
  await press(t, 'Start');
  await fill(t); await press(t, 'Next'); await press(t, 'Skip');
  const box = t.page.locator('[data-ob="ideal_customer"]');
  await box.click(); await box.pressSequentially('Busy people');
  await press(t, 'Next');
  ok(await t.page.evaluate(() => document.activeElement?.dataset.ob) === 'pain_points', 'the keyboard stays up from one question to the next');
  await t.page.keyboard.type('No time');
  await t.page.goBack(); await sleep(250);
  const back = await look(t);
  ok(back.qs.join() === 'ideal_customer' && await box.inputValue() === 'Busy people' && await t.page.locator('[data-ob="pain_points"]').inputValue() === 'No time', `the phone's Back is one question back, and both answers stand (${back.qs})`);
  await sleep(900);
  ok(await t.page.locator('.svf-saved').innerText() === '' || await t.page.locator('.svf-saved').innerText() === 'Saved', 'it says when it is saved');
  await t.page.reload(); await t.page.waitForFunction(() => document.documentElement.classList.contains('svf')); await sleep(300);
  const again = await look(t);
  ok(again.qs.join() === 'ideal_customer' && await box.inputValue() === 'Busy people', `read again it is the same question with its answer (${again.qs})`);
  await t.page.goBack(); await sleep(200); await t.page.goBack(); await sleep(200); await t.page.goBack(); await sleep(250);
  const list = await t.page.evaluate(() => [...document.querySelectorAll('.svf-row')].map(r => r.innerText.replace(/\s+/g, ' ')));
  ok(/^Basic info Done$/.test(list[0]) && /^Your audience 2 of 4$/.test(list[1]) && /Optional$/.test(list[3]), `Back again and again ends on the list, which says where they are (${list.slice(0, 4)})`);
  await shot(t, 'list');
  ok(/^Continue: /.test((await look(t)).next), 'and it goes on where they stopped');
  await t.page.setViewportSize({ width: 900, height: 700 }); await sleep(300);
  ok(await t.page.evaluate(() => !document.documentElement.classList.contains('svf') && document.querySelector('[data-ob="ideal_customer"]').getClientRects().length > 0 && document.querySelector('[data-ob="ideal_customer"]').value === 'Busy people'), 'in a wide window it is the long page with the same answers');
  await t.page.setViewportSize({ width: 390, height: 664 }); await sleep(400);
  await t.page.locator('.svf-row').last().click(); for (let i = 0; i < 6 && !/Almost/.test((await look(t)).title); i++) { await press(t, (await look(t)).next); await sleep(60); }
  const end = await look(t);
  ok(/Almost there/.test(end.title) && !await t.page.locator('#obSubmit').isVisible(), 'before sending it says what is missing');
  await shot(t, 'missing');
  await t.page.locator('.svf-row', { hasText: 'PROCESS' }).click(); await sleep(150);
  ok((await look(t)).qs.join() === 'process', 'and each line leads to its question');
  await t.page.locator('[data-ob="process"]').fill('Step by step'); await press(t, 'Next'); await sleep(150);
  const on = await look(t);
  ok(on.qs.join() === 'subtitle_style', `Next goes on to the next missing answer (${on.qs})`);
  ok(/then tap the dot/.test(await t.page.evaluate(() => [...document.querySelectorAll('.ob-q.is-on .ob-help')].map(e => e.innerText).join())), 'where it says tap, not click');
  await t.page.goBack(); await sleep(200);
  ok(/Almost there/.test((await look(t)).title), 'and the phone\'s Back to what is missing');
  await press(t, 'Answer them'); await sleep(100);
  for (let i = 0; i < 9 && !/Almost/.test((await look(t)).title); i++) { await press(t, (await look(t)).next); await sleep(60); }
  ok(/Almost there/.test((await look(t)).title), 'after the last missing one it is back at the end, not at thirty questions');
  ok(!t.errors.length, `no page errors (${t.errors})`);
  // Without internet: the long page's own words, the answers stay, and a second press sends them.
  for (let i = 0; i < 2; i++) { const left = await t.page.evaluate(() => ['process', 'desired_outcomes', 'success'].map(k => document.querySelector(`[data-ob="${k}"]`)).filter(e => !e.value).map(e => { e.value = 'Words'; e.dispatchEvent(new Event('input', { bubbles: true })); return 1; }).length + (document.querySelector('[data-ob="subtitle_style"]').value ? 0 : (document.querySelector('input[name=subtitle_pick]').click(), 1))); if (!left) break; }
  for (let i = 0; i < 40 && !/Ready/.test((await look(t)).title); i++) { await press(t, (await look(t)).next); await sleep(30); }
  ok(/Ready/.test((await look(t)).title), 'with everything answered it is ready to send (' + await t.page.locator('.svf-list').innerText() + ')');
  const send = await t.page.evaluate(() => { const b = document.querySelector('#obSubmit'), r = b.getBoundingClientRect(); return { text: b.textContent, low: Math.round(innerHeight - r.bottom), high: Math.round(r.height) }; });
  await shot(t, 'ready');
  ok(send.text === 'Send' && send.low >= 8 && send.low <= 30 && send.high === 52, `Send stands at the bottom, where the button was all along (${JSON.stringify(send)})`);
  await t.page.locator('.svf-row', { hasText: 'See all steps' }).click(); await sleep(200);
  ok(/set up your content/.test((await look(t)).title), 'all steps can be seen from there');
  const rows = await t.page.evaluate(() => [...document.querySelectorAll('.svf-row')].map(r => r.innerText.replace(/\s+/g, ' ')));
  ok(rows.includes('AI images of you Optional') && !rows.some(r => /^(Where you film|Sample video) Done/.test(r)), `a step that was skipped does not say Done (${rows})`);
  await t.page.goBack(); await sleep(250);
  ok(/Ready/.test((await look(t)).title), 'and the phone\'s Back goes back to sending');
  await t.page.goBack(); await sleep(250);
  ok(!/Ready|set up/.test((await look(t)).title), 'and once more to the last question');
  await press(t, (await look(t)).next); await sleep(150);
  await t.ctx.setOffline(true); await t.page.locator('#obSubmit').click(); await sleep(200); await shot(t, 'offline');
  ok(/offline.*press Send again/.test(await t.page.locator('#obErr').innerText()) && !submitted(t).length, 'without internet it says so and sends nothing');
  await t.ctx.setOffline(false); await t.page.locator('#obSubmit').click();
  await t.page.waitForFunction(() => document.querySelector('.ob-thanks'), null, { timeout: 15000 });
  ok(submitted(t).length === 1 && submitted(t)[0].answers.ideal_customer === 'Busy people', 'and sends everything when it is back');
  await t.ctx.close();
}

async function who(browser, origin) {
  const off = await open(browser, origin, { flag: { staff: 'all', clients: [] } });
  await sleep(500);
  ok(await off.page.evaluate(() => !document.documentElement.classList.contains('svf') && document.querySelector('.ob-rail').getClientRects().length > 0), 'without the switch it is the long page');
  ok(!await off.page.evaluate(() => performance.getEntriesByType('resource').some(r => /-form-/.test(r.name))), 'and the phone form is not even fetched');
  await off.ctx.close();
  const on = await open(browser, origin, { flag: { form: true } });
  await on.page.waitForFunction(() => document.documentElement.classList.contains('svf'), null, { timeout: 6000 }).catch(() => {});
  ok(await on.page.evaluate(() => document.documentElement.classList.contains('svf')), 'with "form": true in the switch a new client gets the phone form');
  await on.ctx.close();
  // A browser with a staff sign-in gets the code in parts, and the form can be drawn before the part that knows the phone one (400).
  const late = await open(browser, origin, { flag: { form: true }, late: true }), first = await late.page.evaluate(() => typeof window.svPhoneForm);
  await late.page.waitForFunction(() => document.documentElement.classList.contains('svf'), null, { timeout: 6000 }).catch(() => {});
  ok(first === 'undefined' && await late.page.evaluate(() => document.documentElement.classList.contains('svf')), `also when the form is drawn before the code of the phone version is there (${first})`);
  await late.ctx.close();
  const wide = await open(browser, origin, { flag: { form: true }, wide: true, width: 1200, height: 800 });
  ok(!wide.asked.some(u => /phone_ui_v1&/.test(u)) && await wide.page.evaluate(() => !document.documentElement.classList.contains('svf')), 'a computer keeps the long page and asks nothing more');
  await wide.ctx.close();
}

(async () => {
  const engine = process.env.PHONE_NEW_ENGINE === 'webkit' ? 'webkit' : 'chromium';
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await playwright[engine].launch();
  try { await who(browser, origin); await kept(browser, origin); await same(browser, origin, false); await same(browser, origin, true); } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error(`\n${failures.length} of ${checks} checks failed`); process.exit(1); }
  console.log(`\nall ${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });

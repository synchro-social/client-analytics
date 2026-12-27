'use strict';
require('../../../test/helpers/closed-browser');
// Generated product, fictional client and intercepted backend. Optional
// --capture-before records the unchanged source without claiming acceptance.
// --headed uses visible Chrome; the local transport adapter can preserve focus.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { serve, installFixture, BASE_ROW } = require('./client-phone-review-browser');
const phoneThumbnailComparison = require('./phone-thumbnail-comparison');
const { heightFor } = require('../../../qa/client-phone/profiles');
const { analyticsShown } = require('../../../test/fixtures/analytics-shown.js');
const arg = key => process.argv.find(x => x.startsWith('--' + key + '='))?.slice(key.length + 3);
const widths = (arg('widths') || '360,390,430').split(',').map(Number);
const themes = (arg('themes') || 'light,dark').split(',');
assert(widths.every(w => Number.isInteger(w) && w > 0), 'Invalid widths');
assert(themes.every(t => ['light', 'dark'].includes(t)), 'Invalid themes');
let requestedTheme = 'light';
const captures = [];
const before = process.argv.includes('--capture-before');
const headed = process.argv.includes('--headed');
const beforeRoot = process.argv.find(a => a.startsWith('--before-root='))?.slice(14);
const shots = process.env.POCKET_PHONE_SHOTS;
const measurements = [];
let checks = 0;
if (process.argv.includes('--list')) {
  const names = [
    ...['list','review','long-content','many','tabs','lightbox','save-error','sending','approve-sending','sheet','notes','notes-unlinked','more','confirm','queue','loading','read-error','invalid-link','verify-error','retry-restored',
      ...['loading','pending','retry-loading','empty','error','denied','ready','image-error'].map(state => 'comparison-' + state)].map(state => ({lane:'client-links-expanded',name:'samples-'+state,tab:'samples'})),
    ...['single','tabs','more','about','empty','loading','read-error','invalid-link','verify-error','retry-restored'].map(state => ({lane:'client-links-expanded',name:'analytics-'+state,tab:'analytics'})),
  ];
  console.log(JSON.stringify(names));
  process.exit(0);
}
const ok = (value, message) => { assert(value, message); checks++; };
async function measure(page, label) {
  const m = await page.evaluate(() => {
    const visible = node => node.checkVisibility({ checkVisibilityCSS: true });
    const root = document.querySelector('[data-pocket-client-phone], [data-client-entry-state]');
    return {
      width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
      controls: [...root.querySelectorAll('button, a[href], input:not([type=hidden]), textarea'), ...document.querySelectorAll('#confirmOverlay.active button, .detail-info-overlay.open button, .thumb-compare-overlay.open button')].filter(visible).map(node => {
        const r = node.getBoundingClientRect();
        return { what: node.getAttribute('aria-label') || node.className, w: r.width, h: r.height };
      }),
      fields: [...root.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea')].filter(visible).map(node => parseFloat(getComputedStyle(node).fontSize)),
    };
  });
  ok(m.scrollWidth <= m.width + 1, label + ': sideways page scroll');
  for (const c of m.controls) ok(c.w >= 43.5 && c.h >= 43.5, label + ': target under 44px: ' + JSON.stringify(c));
  for (const font of m.fields) ok(font >= 16, label + ': editable field under 16px');
  measurements.push({ label, requestedTheme, effectiveTheme: await page.evaluate(() => document.documentElement.getAttribute('data-theme') || 'light'), width: m.width, scrollWidth: m.scrollWidth, controls: m.controls.length, fields: m.fields.length });
}
async function shot(page, label) {
  if (!shots) return;
  fs.mkdirSync(shots, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => Promise.all(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished.catch(() => {}))));
  const overlay = await page.locator('dialog[open], .cal-comments-overlay.open, .cal-lightbox.open, .thumb-compare-overlay.open, #confirmOverlay.active, .detail-info-overlay.open').count();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const name = label + '-' + requestedTheme;
  const dimensions = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, fullHeight: document.documentElement.scrollHeight }));
  await page.screenshot({ path: path.join(shots, name + '-viewport.png'), animations: 'disabled' });
  await require('../../../qa/client-phone/native-captures').capture(page,{ path: path.join(shots, name + '.png'), fullPage: !overlay && dimensions.fullHeight > dimensions.height, animations: 'disabled' });
  captures.push({ label, requestedTheme, effectiveTheme: await page.evaluate(() => document.documentElement.getAttribute('data-theme') || 'light'), ...dimensions, file: name + '.png', viewportFile: name + '-viewport.png' });
}
async function entryErrors(page, width, prefix) {
  await page.evaluate(() => _syncviewInvalidClientLinkScreen());
  await page.locator('[data-client-entry-state=invalid]').waitFor();
  if (!before) {
    await measure(page, prefix + '-invalid-link-' + width);
    ok(await page.locator('[data-pocket-client-phone]').count() === 0, 'invalid link kept verified-client navigation');
  }
  await shot(page, prefix + '-invalid-link-' + width);
  await page.evaluate(() => _syncviewInvalidClientLinkScreen({ retryable: true }));
  await page.locator('[data-client-entry-state=retry]').waitFor();
  if (!before) await measure(page, prefix + '-verify-error-' + width);
  await shot(page, prefix + '-verify-error-' + width);
  await page.locator('[data-client-entry-state=retry] button').click();
  await page.waitForFunction(() => !!_syncviewClientEntryCapability?.verified);
  await (prefix === 'samples' ? page.locator('#sxrView') : page.getByText('No analytics yet', { exact: true })).waitFor();
  if (!before) {
    await page.locator('[data-pocket-client-phone]').waitFor();
    await measure(page, prefix + '-retry-restored-' + width);
  }
  await shot(page, prefix + '-retry-restored-' + width);
}
async function fixture(browser, origin, width) {
  const ctx = await browser.newContext({ viewport: { width, height: heightFor(width, arg('height')) }, isMobile: width < 768, hasTouch: width < 768, reducedMotion: 'reduce', colorScheme: requestedTheme, locale: 'en-US', timezoneId: 'America/Guatemala' });
  const writes = [];
  const row = { ...BASE_ROW, id: 's_phone_fixture_1', name: 'Make room for a better day.', thumbnail_url: 'https://drive.google.com/file/d/pocket_fixture_thumb/view' };
  const videoId = '00000000-0000-4000-a000-000000000001', graphicId = '00000000-0000-4000-a000-000000000002';
  await installFixture(ctx, origin, row, writes, 'samples');
  await ctx.addInitScript(theme => localStorage.setItem('syncview_theme', theme), requestedTheme);
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  // A successful source write must be visible to the native confirmation read.
  // The generic fixture's {ok:true} without persistence leaves this request pending.
  await ctx.route('**/functions/v1/sample-review-upsert',route=>{
    if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
    const body=route.request().postDataJSON();
    assert(body.sample?.id===row.id,'Source write stays on the fictional sample');
    writes.push({method:route.request().method(),path:new URL(route.request().url()).pathname,body:route.request().postData()});
    Object.assign(row,body.sample,{updated_at:new Date().toISOString()});
    // The writer stores tweak JSON; browser-only parsed aliases are not columns.
    for(const component of ['video','graphic']) if(Object.hasOwn(body.sample,component+'_tweaks')) delete row[component+'_comments'];
    return route.fulfill({status:200,headers:cors,json:{ok:true,sample:row}});
  });
  await ctx.route('**/rest/v1/deliverables?**', route => route.fulfill({ status: 200, headers: cors, json: [
    { id: videoId, card_id: row.id, client_slug: row.client, team: 'video', origin: 'samples' },
    { id: graphicId, card_id: row.id, client_slug: row.client, team: 'graphics', origin: 'samples' },
  ] }));
  await ctx.route('**/functions/v1/production-comments', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const body = route.request().postDataJSON();
    assert(body.source_surface === 'sxr' && body.card_id === row.id && [videoId, graphicId].includes(body.deliverable_id), 'canonical Notes read must bind to the exact fictional sample');
    return route.fulfill({ status: 200, headers: cors, json: { ok: true, canonical_thread: true, audience_scope: 'client', comments: [], next_cursor: null } });
  });
  await ctx.route('**/functions/v1/thumbnail-revision-read', route => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"ok":true,"items":[]}' }));
  await ctx.route('https://lh3.googleusercontent.com/d/pocket_fixture_thumb*', route => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200"><rect width="900" height="1200" fill="#dedccf"/><circle cx="480" cy="500" r="260" fill="#aaa88d"/><text x="80" y="1030" font-size="54" fill="#32352c" font-family="sans-serif">A better day.</text></svg>' }));
  // Use the production chart implementation, never a chart-shaped test stub.
  await ctx.route('https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js', async route => {
    if (process.env.POCKET_CHART_JS) return route.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(process.env.POCKET_CHART_JS) });
    // The page can close while this fetch is still in flight; that must end the
    // route quietly rather than crash the run (a missing chart still fails the checks).
    try { await route.fulfill({ response: await route.fetch() }); }
    catch (e) { await route.abort().catch(() => {}); }
  });
  if (process.env.POCKET_FONT_DIR) {
    const css = [400, 500, 600, 700, 800].map(weight => `@font-face{font-family:'Plus Jakarta Sans';font-weight:${weight};src:url(data:font/ttf;base64,${fs.readFileSync(path.join(process.env.POCKET_FONT_DIR, 'plus-jakarta-' + weight + '.ttf')).toString('base64')}) format('truetype');font-display:block}`).join('\n');
    await ctx.route('https://fonts.googleapis.com/**', route => route.fulfill({ status: 200, contentType: 'text/css', body: css }));
  }
  if (before) {
    const root = path.resolve(beforeRoot);
    await ctx.route(origin + '/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith('/__fixture')) return route.fallback();
      const file = path.resolve(root, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
      if (!file.startsWith(root + path.sep)) return route.abort();
      return route.fulfill({ status: 200, contentType: file.endsWith('.html') ? 'text/html' : 'text/javascript', body: fs.readFileSync(file) });
    });
  }
  return { ctx, row, writes, cors };
}
async function samples(browser, origin, width) {
  const { ctx, row, writes } = await fixture(browser, origin, width);
  const page = await ctx.newPage();
  require('../../../qa/client-phone/native-captures').prepareCaptures(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin + '/index.html?c=Phone%20Fixture%20Client&t=synthetic-phone-token&v=sample-reviews&sxr=1', { waitUntil: 'domcontentloaded' });
  const card = page.locator('[data-cal-review-pid="' + row.id + '"]');
  await card.waitFor();
  await shot(page, 'samples-list-' + width);
  await card.locator('.kcard-expand-btn').click();
  await shot(page, 'samples-review-' + width);
  const originalPosts=await page.evaluate(()=>sxrState.posts);
  for(const kind of ['long-content','many']) {
    await page.evaluate(({kind,original})=>{
      const row={...original[0],name:'A longer fictional sample title about making a calmer start to the day with enough room for every important detail'};
      sxrState.posts=kind==='many'?Array.from({length:12},(_,i)=>({...row,id:i?row.id+'-fixture-'+i:row.id,name:row.name+' '+(i+1)})):[row];
      _sxrReviewState.drafts[row.id+'|graphic']='A longer fictional change request that must retain all its words and leave its action reachable. '.repeat(16);
      _sxrRenderBody();
    },{kind,original:originalPosts});
    await measure(page,'samples-'+kind+'-'+width);await shot(page,'samples-'+kind+'-'+width);
  }
  await page.evaluate(posts=>{sxrState.posts=posts;delete _sxrReviewState.drafts[posts[0].id+'|graphic'];_sxrRenderBody();},originalPosts);
  if (!before) {
    await measure(page, 'samples-review-' + width);
    ok(await card.locator('.cal-review-panel:visible').count() === 2, 'Video and Thumbnail must both remain visible');
    ok(await page.locator('html[data-theme=dark]').count() === 0, 'client link became dark');
    const note = card.locator('[data-comp=graphic] textarea');
    await note.fill('Please simplify the thumbnail text.');
    ok(await card.locator('[data-comp=graphic] .cal-review-approve-btn').isDisabled(), 'draft must disable approval');
    ok(!await card.locator('[data-comp=graphic] .cal-review-tweak-btn').isDisabled(), 'draft must enable Request change');
    await page.locator('[data-pocket-open=tabs]').click();
    await measure(page, 'samples-tabs-' + width);
    await shot(page, 'samples-tabs-' + width);
    await page.keyboard.press('Escape');
    ok(await page.locator('[data-pocket-open=tabs]').evaluate(node => document.activeElement === node), 'Tabs did not restore focus');
    ok(await note.inputValue() === 'Please simplify the thumbnail text.', 'Tabs lost the note');
    await note.fill('');
    await card.locator('.cal-review-preview-thumb-btn').click();
    await page.locator('#sxrLightbox.open').waitFor();
    await measure(page, 'samples-lightbox-' + width);
    await shot(page, 'samples-lightbox-' + width);
    await page.locator('.cal-lightbox-close').click();
    await page.evaluate(id => { _sxrReviewState.errors[id + '|graphic'] = 'Synthetic save refusal'; _sxrReviewRepaintCard(id); }, row.id);
    ok((await card.innerText()).includes('Synthetic save refusal'), 'save failure disappeared');
    await measure(page, 'samples-save-error-' + width);
    await shot(page, 'samples-save-error-' + width);
    await page.evaluate(id => { delete _sxrReviewState.errors[id + '|graphic']; _sxrReviewState.saving[id + '|graphic'] = true; _sxrReviewRepaintCard(id); }, row.id);
    ok(await card.locator('[data-comp=graphic] .cal-review-approve-btn').isDisabled(), 'pending save permits another approval');
    ok(await card.locator('[data-comp=graphic] .pocket-client-phone-saving').isVisible(), 'pending decision has no visible saving label');
    await measure(page, 'samples-sending-' + width);
    await shot(page, 'samples-sending-' + width);
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.locator('[data-pocket-client-phone]').waitFor({ state: 'detached' });
    ok(await page.locator('.pocket-client-phone-saving').count() === 0, 'phone saving label leaked to desktop');
    await page.setViewportSize({ width, height: heightFor(width, arg('height')) });
    await page.locator('[data-pocket-client-phone=samples]').waitFor();
    ok(await card.locator('[data-comp=graphic] .pocket-client-phone-saving').isVisible(), 'pending save lost its label on return to phone');
    await page.evaluate(id => { sxrState.posts.find(row => row.id === id).graphic_status = 'Approved'; _sxrReviewRepaintCard(id); }, row.id);
    ok(await card.locator('[data-comp=graphic] .pocket-client-phone-saving').isVisible(), 'uncommitted approval looked finished');
    ok(!await card.locator('[data-comp=graphic] .cal-review-mini-sub').isVisible(), 'pending approval said Locked in');
    ok((await card.locator('[data-comp-pill=graphic]').innerText()).includes('Saving'), 'pending approval pill looked finished');
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.locator('[data-pocket-client-phone]').waitFor({ state: 'detached' });
    ok((await card.locator('[data-comp-pill=graphic]').innerText()).toLowerCase().includes('approved'), 'desktop retained the phone saving pill');
    await page.setViewportSize({ width, height: heightFor(width, arg('height')) });
    await page.locator('[data-pocket-client-phone=samples]').waitFor();
    ok(await card.locator('[data-comp=graphic] .pocket-client-phone-saving').isVisible(), 'pending approval lost its phone label');
    await measure(page, 'samples-approve-sending-' + width);
    await shot(page, 'samples-approve-sending-' + width);
    await page.evaluate(id => { sxrState.posts.find(row => row.id === id).graphic_status = 'Client Approval'; }, row.id);
    await page.evaluate(id => { _sxrReviewState.saving[id + '|graphic'] = false; _sxrReviewRepaintCard(id); }, row.id);
    ok(writes.length === 0, 'navigation or disclosure sent a write');
  }
  if (!before) await phoneThumbnailComparison(page, ctx, { surface: 'samples', id: row.id, measure, shot, suffix: width, prefix: 'samples-' });
  await page.locator('[data-cal-view=organizer]').click();
  await shot(page, 'samples-sheet-' + width);
  if (!before) {
    await measure(page, 'samples-sheet-' + width);
    ok(await page.locator('.cal-card input:not([readonly]):not([type=hidden]), .cal-card textarea:not([readonly])').count() === 0, 'client sample fields became editable');
    await page.locator('.cal-comments-btn').first().click();
    await page.locator('#sxrCommentsModal').waitFor({ state: 'visible' });
    ok((await page.locator('#sxrCommentsModal').innerText()).includes('Notes are not available'), 'unlinked Notes must refuse safely');
    ok(await page.locator('#sxrCommentsModal .cal-comments-feed').isHidden(), 'unavailable empty Notes must not invite typing');
    const unavailableSheet = await page.locator('#sxrCommentsModal').boundingBox();
    ok(unavailableSheet && unavailableSheet.height <= 360, 'unavailable empty Notes must fit its message instead of leaving a screen of blank space');
    ok(await page.locator('#sxrCommentsModal textarea').count() === 0, 'unlinked Notes must not acquire a composer');
    ok(!(await page.locator('#sxrCommentsModal').innerText()).includes('Production deliverable'), 'phone Notes must explain unavailable setup in plain language');
    await measure(page, 'samples-notes-unlinked-' + width);
    await shot(page, 'samples-notes-unlinked-' + width);
    await page.setViewportSize({width:1440,height:900});
    await page.waitForFunction(() => !document.querySelector('#sxrCommentsModal[data-phone-notes-unavailable]'));
    ok(await page.locator('#sxrCommentsModal .cal-comments-feed').isVisible(), 'desktop Notes feed must restore');
    ok((await page.locator('#sxrCommentsModal').innerText()).includes('on this sample, open Review'), 'desktop Notes copy must restore');
    await page.setViewportSize({width,height:heightFor(width,arg('height'))});
    await page.waitForFunction(() => !!document.querySelector('#sxrCommentsModal[data-phone-notes-unavailable]'));
    // A native copy change must not disable the phone presentation. A fresh
    // marked element avoids relying on an earlier cached English text node.
    await page.evaluate(() => {
      const blocked = document.querySelector('#sxrCommentsModal > [data-notes-unavailable]');
      const replacement = blocked.cloneNode(true);
      [...replacement.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim()).textContent = 'This fictional thread is still being prepared.';
      blocked.replaceWith(replacement);
      _svPhoneNotesPresentation();
    });
    ok((await page.locator('#sxrCommentsModal > [data-notes-unavailable]').innerText()).includes('Your team needs to finish setting up notes for this card.'), 'marked unavailable Notes works with changed native wording');
    ok(await page.locator('#sxrCommentsModal .cal-comments-feed').isHidden(), 'changed unavailable wording retains the compact phone state');
    await page.setViewportSize({width:1440,height:900});
    await page.waitForFunction(() => !document.querySelector('#sxrCommentsModal[data-phone-notes-unavailable]'));
    ok((await page.locator('#sxrCommentsModal > [data-notes-unavailable]').innerText()).includes('This fictional thread is still being prepared.'), 'desktop restores the actual native wording after a copy change');
    await page.setViewportSize({width,height:heightFor(width,arg('height'))});
    await page.waitForFunction(() => !!document.querySelector('#sxrCommentsModal[data-phone-notes-unavailable]'));
    await page.locator('.cal-comments-close').click();
    await page.evaluate(id => {
      const post = sxrState.posts.find(post => post.id === id);
      post.video_deliverable_id = '00000000-0000-4000-a000-000000000001';
      post.graphic_deliverable_id = '00000000-0000-4000-a000-000000000002';
    }, row.id);
    await page.locator('.cal-comments-btn').first().click();
    await page.locator('#sxrCommentsModal .cal-cm-composer textarea').waitFor({ state: 'visible' });
    ok(!(await page.locator('#sxrCommentsModal').innerText()).includes('Notes are not available'), 'linked sample must show the normal Notes composer');
    ok(await page.locator('#sxrCommentsModal .cal-comments-feed').isVisible(), 'opening linked Notes after an unavailable card must restore its feed');
    ok((await page.locator('#sxrCommentsModal .cal-comments-feed').innerText()).includes('No notes yet'), 'available Notes must retain its empty conversation guidance');
    const composer = page.locator('#sxrCommentComposer');
    const labels = page.locator('#sxrCommentsModal [data-cm-toggle=comp] .cal-cm-audience-cap, #sxrCommentsModal [data-cm-toggle=tweak] .cal-cm-audience-cap');
    ok(JSON.stringify(await labels.allTextContents()) === JSON.stringify(['About','Type']), 'phone Notes labels must be complete');
    ok(await labels.evaluateAll(nodes => nodes.every(n => parseFloat(getComputedStyle(n).fontSize) >= 13)), 'Notes labels must be readable');
    await composer.fill('Fixture draft survives a viewport change.');
    await composer.evaluate(node => window.__notesComposer = node);
    await page.setViewportSize({width:1440,height:900});
    await page.waitForFunction(() => document.querySelector('#sxrCommentsModal [data-cm-toggle=comp] .cal-cm-audience-cap').textContent === 'About the…');
    ok((await labels.allTextContents()).includes('This is a…'), 'desktop native label must restore');
    await page.setViewportSize({width,height:heightFor(width,arg('height'))});
    await page.waitForFunction(() => document.querySelector('#sxrCommentsModal [data-cm-toggle=comp] .cal-cm-audience-cap').textContent === 'About');
    ok(await composer.evaluate(node => node === window.__notesComposer), 'Notes presentation must preserve the native composer node');
    ok(await composer.inputValue() === 'Fixture draft survives a viewport change.', 'Notes draft lost during viewport change');
    await page.locator('#sxrCommentsModal [data-comp=graphic]').tap();
    await composer.waitFor({state:'visible'});
    ok(await composer.inputValue() === 'Fixture draft survives a viewport change.', 'Notes component choice lost its draft');
    await page.locator('#sxrCommentsModal [data-tweak="1"]').tap();
    ok(await page.locator('#sxrCommentsModal [data-tweak="1"]').evaluate(n=>n.classList.contains('is-active')), 'native Notes change-request choice did not activate');
    ok(await composer.inputValue() === 'Fixture draft survives a viewport change.', 'Notes type choice lost its draft');
    await page.locator('#sxrCommentsModal [data-comp=video]').tap();
    await page.locator('#sxrCommentsModal [data-tweak="0"]').tap();
    ok(writes.length === 0, 'Notes presentation and choices must not send a write');
    await composer.fill('');
    await measure(page, 'samples-notes-' + width);
    await shot(page, 'samples-notes-' + width);
    await page.locator('.cal-comments-close').click();
    await page.evaluate(id => {
      const post = sxrState.posts.find(post => post.id === id);
      delete post.video_deliverable_id; delete post.graphic_deliverable_id;
    }, row.id);
    await page.locator('[data-pocket-open=more]').click();
    ok(await page.locator('[data-pocket-menu=more] #sxrZoomCtl').count() === 1, 'card size is outside More');
    ok((await page.locator('[data-pocket-menu=more]').innerText()).includes('All available actions'), 'More opened an empty sheet for unavailable card sizing');
    await measure(page, 'samples-more-' + width);
    await shot(page, 'samples-more-' + width);
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.locator('[data-pocket-client-phone]').waitFor({ state: 'detached' });
    ok(await page.locator('.pocket-client-phone-heading, .pocket-client-phone-menu, .pocket-client-phone-action, .pocket-client-phone-saving').count() === 0, 'phone nodes leaked to desktop');
    ok(await page.locator('.cal-toolbar-mid > #sxrZoomCtl').count() === 1, 'native card size was not restored');
    await page.setViewportSize({ width, height: heightFor(width, arg('height')) });
    await page.locator('[data-pocket-client-phone=samples]').waitFor();
    await page.locator('[data-cal-view=review]').click();
    if (await card.locator('.kcard-expand-btn').getAttribute('aria-expanded') !== 'true') await card.locator('.kcard-expand-btn').click();
    await card.locator('[data-comp=video] .cal-review-approve-btn').click();
    if (await page.locator('#confirmOverlay.active').count()) {
      await measure(page, 'samples-confirm-' + width);
      await shot(page, 'samples-confirm-' + width);
      await page.locator('#confirmYes').click();
    }
    await page.waitForFunction(() => !_sxrReviewState.saving['s_phone_fixture_1|video']);
    ok(writes.some(write => /Approved/.test(write.body)), 'Approve did not reach the native writer');
    await card.locator('[data-comp=graphic] textarea').fill('Please simplify the thumbnail text.');
    await card.locator('[data-comp=graphic] .cal-review-tweak-btn').click();
    await page.waitForFunction(() => !_sxrReviewState.saving['s_phone_fixture_1|graphic']);
    await page.waitForFunction(() => _writeUiLegacyOutboxItems('sxr').length===0);
    ok(!(await page.locator('#confirmOverlay.active').count()),'The exact saved tweak must confirm without a late refusal');
    ok(writes.some(write => /Please simplify the thumbnail text/.test(write.body)), 'Request change did not send the exact note');
  }
  // This is a separate seeded state; let the preceding action toast finish.
  await page.waitForFunction(()=>!document.querySelector('.sv-toast.show'));
  await page.evaluate(() => { sxrState.posts = []; sxrState.view = 'review'; _sxrRenderShell(); _sxrRenderBody(); });
  await shot(page, 'samples-queue-' + width);
  if (!before) {
    await measure(page, 'samples-queue-' + width);
    ok((await page.locator('#sxrBody').innerText()).includes('Nothing to review'), 'empty queue lost its native meaning');
    await page.evaluate(() => { sxrState.loading = true; _sxrRenderBody(); });
    ok(await page.locator('.cal-skeleton-loader').count() > 0, 'Samples skeleton removed');
    await measure(page, 'samples-loading-' + width);
    await shot(page, 'samples-loading-' + width);
    await page.evaluate(() => { sxrState.loading = false; sxrState.error = new Error('Synthetic read failure'); _sxrRenderBody(); });
    ok(await page.locator('.cal-error').count() === 1, 'read failure became an empty queue');
    await measure(page, 'samples-read-error-' + width);
    await shot(page, 'samples-read-error-' + width);
    ok(errors.length === 0, 'Samples page errors: ' + errors.join(' | '));
  }
  ok(!(await page.locator('#confirmOverlay.active').count()), 'unexpected confirmation after fixture review: ' + await page.locator('#confirmOverlay').innerText());
  await entryErrors(page, width, 'samples');
  if (!before) ok(errors.length === 0, 'Samples retry page errors: ' + errors.join(' | '));
  await ctx.close();
}
async function analytics(browser, origin, width, emptyCase = false) {
  const { ctx, cors, writes } = await fixture(browser, origin, width);
  const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  await ctx.route('**/rest/v1/syncview_runtime_flags?**', route => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify([{ key: 'analytics_mirror_read_enabled', value: { enabled: true } }]) }));
  // Analytics is hidden unless analytics_hidden says shown (session Curtain Seven); this test opens it.
  await analyticsShown(ctx);
  await ctx.route('**/functions/v1/analytics-read', route => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({
    ok: true, slug: 'phonefixtureclient', principal: 'client',
    receipts: Object.fromEntries(['metrics', 'top_videos', 'market_research_briefs', 'content_summaries', 'client_profiles'].map(key => [key, { complete: true, created_at: new Date().toISOString() }])),
    data: { metrics: emptyCase ? [] : [{ date: day, client_name: 'Phone Fixture Client', ig_followers: '2450', ig_avg_views: '16300', ig_avg_likes: '620', tiktok_followers: '8100', tiktok_avg_plays: '9600', yt_subscribers: '12800', yt_total_views: '390000' }], top_videos: [], market_research_briefs: [], content_summaries: [], client_profile: { slug: 'phonefixtureclient', display_name: 'Phone Fixture Client', content_description: 'A fictional account for phone layout checks.' } },
  }) }));
  const page = await ctx.newPage();
  require('../../../qa/client-phone/native-captures').prepareCaptures(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const url = origin + '/index.html?c=Phone%20Fixture%20Client&t=synthetic-phone-token';
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  if (!emptyCase) {
  await page.locator('.platform-section').first().waitFor();
  await page.waitForFunction(() => _analyticsExtrasApplied);
  await shot(page, 'analytics-single-' + width);
  if (!before) {
    await page.locator('[data-pocket-client-phone=analytics]').waitFor();
    await measure(page, 'analytics-' + width);
    ok(await page.locator('html[data-theme=dark]').count() === 0, 'client Analytics became dark');
    ok(await page.evaluate(() => document.querySelector('.m-value').textContent.trim() === fmt('2450')), 'phone layout changed native analytics formatting');
    // One note about the missing earlier day, a header that agrees with the page, one-row chips and a short empty chart.
    ok(await page.evaluate(() => (document.body.innerText.match(/2\+ days/g) || []).length === 1), 'The 2+ days note must appear once');
    ok(await page.evaluate(() => !/no previous day yet/i.test(document.body.innerText)), 'No repeated no-previous-day note');
    ok(await page.evaluate(() => { const m = document.querySelector('.detail-meta'); return !!m && !/no analytics yet/i.test(m.textContent) && /1 data point$/.test(m.textContent.trim()); }), 'Header must read plainly with one data point');
    ok(await page.evaluate(() => [...document.querySelectorAll('.chart-plat-toggle')].every(t => new Set([...t.children].map(b => Math.round(b.getBoundingClientRect().top))).size === 1)), 'Chart switches must stay on one row');
    ok(await page.evaluate(() => [...document.querySelectorAll('.chart-plat-toggle')].every(t => t.scrollWidth <= t.clientWidth + 1)), 'Chart switches must fit without being cut off');
    ok(await page.evaluate(() => _analyticsAxisDate('2026-10-05') === '5 Oct'), 'Chart dates must read 5 Oct on a phone');
    // The charts draw only once the chart library has loaded (renderChart retries every 150 ms), so wait
    // for both short notes before measuring them; a slow runner used to check before they existed.
    await page.waitForFunction(() => document.querySelectorAll('.chart-wrap.chart-wrap-empty').length === 2, null, { timeout: 8000 }).catch(() => {});
    ok(await page.evaluate(() => [...document.querySelectorAll('.chart-wrap.chart-wrap-empty')].length === 2 && [...document.querySelectorAll('.chart-wrap.chart-wrap-empty')].every(w => w.getBoundingClientRect().height < 120)), 'A one-point chart is a short note, not an empty grid');
    await page.locator('[data-pocket-open=tabs]').click();
    await measure(page, 'analytics-tabs-' + width);
    await shot(page, 'analytics-tabs-' + width);
    await page.keyboard.press('Escape');
    await page.locator('[data-pocket-open=more]').click();
    await measure(page, 'analytics-more-' + width);
    await shot(page, 'analytics-more-' + width);
    await page.locator('.pocket-client-phone-menu .detail-info-btn').click();
    await page.locator('.detail-info-overlay.open').waitFor();
    ok(await page.locator('dialog[open]').count() === 0, 'About opened behind the More dialog');
    await measure(page, 'analytics-about-' + width);
    await shot(page, 'analytics-about-' + width);
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.locator('[data-pocket-client-phone]').waitFor({ state: 'detached' });
    ok(await page.locator('.client-view > .view-tab-toggle').count() === 1, 'desktop Analytics tabs were not restored');
    await page.setViewportSize({ width, height: heightFor(width, arg('height')) });
    await page.locator('[data-pocket-client-phone=analytics]').waitFor();
    ok(writes.length === 0, 'Analytics navigation wrote data');
    ok(errors.length === 0, 'Analytics page errors: ' + errors.join(' | '));
  }
    await ctx.close();
    // A populated session deliberately keeps its saved copy during refresh.
    // Prove first-use empty separately, without changing that product rule.
    return analytics(browser, origin, width, true);
  }
  await page.getByText('No analytics yet', { exact: true }).waitFor().catch(async error => {
    console.error('Synthetic empty-state diagnostic:', await page.locator('#content').innerText());
    throw error;
  });
  await shot(page, 'analytics-empty-' + width);
  if (!before) {
    await page.locator('[data-pocket-client-phone=analytics]').waitFor();
    await measure(page, 'analytics-empty-' + width);
    await page.evaluate(() => _syncviewClientEntryLoader({ client: _syncviewClientEntryCapability.client, view: 'analytics' }, { extras: true }));
    await page.locator('[data-pocket-client-phone=analytics]').waitFor();
    await measure(page, 'analytics-loading-' + width);
    await shot(page, 'analytics-loading-' + width);
    await page.evaluate(() => _syncviewClientExtrasErrorScreen({ client: _syncviewClientEntryCapability.client, view: 'analytics' }));
    await page.locator('[data-pocket-client-phone=analytics]').waitFor();
    await measure(page, 'analytics-read-error-' + width);
    await shot(page, 'analytics-read-error-' + width);
    ok(errors.length === 0, 'Analytics page errors: ' + errors.join(' | '));
  }
  await entryErrors(page, width, 'analytics');
  if (!before) ok(errors.length === 0, 'Analytics retry page errors: ' + errors.join(' | '));
  await ctx.close();
}
(async () => {
  const server = await serve();
  const browser = await chromium.launch({ headless: !headed, ...(headed ? { channel: 'chrome' } : {}) });
  const origin = 'http://127.0.0.1:' + server.address().port;
  // Serial contexts keep the review quiet while the owner uses other apps.
  try {
    for (const theme of themes) { requestedTheme = theme; for (const width of widths) {
      await samples(browser, origin, width);
      await analytics(browser, origin, width);
    } }
  }
  finally { await browser.close(); server.close(); }
  if (shots) fs.writeFileSync(path.join(shots, 'measurements.json'), JSON.stringify(measurements, null, 2) + '\n');
  if (shots) fs.writeFileSync(path.join(shots, 'captures.json'), JSON.stringify(captures, null, 2) + '\n');
  console.log(before ? 'client-links-expanded: BEFORE screenshots recorded; no Expanded acceptance claimed.' : `client-links-expanded: OK (${checks} assertions; Samples Review/queue/Sheet, Analytics, menus, Notes, lightbox, draft, sending, failure, loading, empty, desktop restore; ${widths.join('/')}; requested ${themes.join('/')}, effective client light).`);
})().catch(error => { console.error(error); process.exitCode = 1; });

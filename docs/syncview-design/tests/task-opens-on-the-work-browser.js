'use strict';
/* task-opens-on-the-work-browser.js -- a task in SyncLinear opens on the work (Sidney, 23 Dec 2026; src 246). Fully
 * mocked: nothing reaches a live backend.
 *
 *   A changes asked: the cut plays on the page, what to change is next to it, then the description, then the files;
 *     a time moves the video, a redraw never stops it, and leaving the task does
 *   B "Send the new cut": Escape and Cancel close only the box, a bad link is said, the same link sends only the status,
 *     a new one goes first, and nothing moves away after sending
 *   C new work: the description first, whole and editable; no button to send
 *   D a thumbnail: its picture, the words asked for in SyncView, its own button
 *   E the client's rules: a few lines in the side column, under the files where there is none, nothing without a brief
 *   F Files: the finished file first, a word next to a link only when something is wrong
 *   G approved work, a batch and people who may not change the status see no box
 *
 * SHOTS=<folder> saves pictures.
 */
const fs = require('fs');
const path = require('path');
const { createEnv, sleep, REPO, iso } = require('./lost-work-lib');

const CORS = { 'access-control-allow-origin': '*' };
const SHOTS = process.env.SHOTS || '';
const CLIP = fs.readFileSync(process.env.CLIP || path.join(REPO, 'test/fixtures/frameio-viewer-clip-vertical.webm'));
const PIC = fs.readFileSync(process.env.PIC || path.join(REPO, 'test/fixtures/frameio-viewer-poster-vertical.png'));
let failures = 0;
const ok = (c, m) => { if (c) console.log('  ok  ' + m); else { failures++; console.error('FAIL  ' + m); } };
const until = async (fn, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(40); } return false; };
const C = (id, text, s) => ({ id, author: 'Kasper', text, time_seconds: s, created_at: '2026-12-20T10:00:00.000Z', done: false });
const NOTES = [C('n1', 'Cut the pause after the hook, it starts too slowly.', 2), C('n2', 'Make the subtitles bigger here.', 5), C('n3', 'Use warmer music for the whole video.', null)];
const BRIEF = [
  { heading: 'Look', bullets: [{ text: '**Thumbnail title:** white serif font, two lines at most', facts: [] }, { text: 'Natural light, never a studio wall', facts: [] }, { text: 'Cover photos: looking at the camera, warm colors', facts: [] }] },
  { heading: 'Music', bullets: [{ text: 'Soft piano, never drums', facts: [] }, { text: 'Second music line', facts: [] }] },
  { heading: 'Avoid', bullets: [{ text: 'Zooms on every word', facts: [] }, { text: 'Emojis in the subtitles', facts: [] }, { text: 'Third thing to avoid', facts: [] }] },
  { heading: 'What they usually ask to change', bullets: [{ text: 'What comes back most: pace', facts: [] }, { text: 'Remove breaths and long pauses', facts: [] }, { text: 'Subtitles higher, clear of the chin', facts: [] }, { text: 'Check the spelling of names', facts: [] }, { text: 'A fourth thing', facts: [] }] },
];
const LONG = '## The idea\nA short video on why rest is not laziness.\n\n- Keep the hook as filmed\n- Show the book when it is named';

async function world(opt = {}) {
  const S = await createEnv({ context: Object.assign(SHOTS ? { deviceScaleFactor: 2 } : {}, opt.context) });
  const net = { writes: [], video: 0 };
  const vid = S.deliv.find(d => d.id === 'del_vid_1'), gra = S.deliv.find(d => d.id === 'del_gra_1');
  vid.status = opt.status || 'tweak'; gra.status = 'tweak';
  vid.brief = opt.brief === undefined ? LONG : opt.brief;
  S.comments.push({ id: 'c900', deliverable_id: 'del_gra_1', round: null, body: 'The title is hard to read on the sky.', audience: 'internal', author_name: 'Kasper', is_tweak: true, created_at: iso(Date.now() - 36e5), updated_at: iso(Date.now() - 36e5) });
  if (opt.asked) S.comments.push({ id: 'c901', deliverable_id: 'del_vid_1', round: null, body: opt.asked, audience: 'internal', author_name: 'Kasper', is_tweak: true, created_at: iso(Date.now() - 36e5), updated_at: iso(Date.now() - 36e5) });
  const file = { del_vid_1: opt.noFile ? null : 'https://f.io/FixtureTask', del_gra_1: 'https://media.fixture.test/thumb.png' };
  await S.ctx.route('**/functions/v1/production-write', r => {
    const b = JSON.parse(r.request().postData() || '{}');
    if (b.action === 'asset_access_read') {
      const slot = (slot, url, state) => ({ slot, state: state || (url ? 'available' : 'missing'), url: url || null, http_status: state === 'permission_denied' ? 403 : null });
      return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ ok: true, complete: true, id: b.id, client_slug: b.client_slug, team: /gra/.test(b.id) ? 'graphics' : 'video',
        assets: [slot('filming_plan', 'https://docs.google.com/document/d/fixtureplan/edit'), slot('raw_footage', 'https://www.dropbox.com/fixture', 'permission_denied'), slot('delivery_folder'), slot('deliverable_file', file[b.id])] }) });
    }
    if (b.operation) net.writes.push(b);
    if (b.operation === 'attachment') {
      const url = String(b.file_url || b.url || (b.attachment || {}).url || ''); file[b.id] = url;
      const d = S.deliv.find(x => x.id === b.id); d.file_url = url; d.updated_at = iso(Date.now());
      return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ ok: true, native_committed: true, mirror_pending: false, row: d }) });
    }
    return r.fallback();
  });
  await S.ctx.route('**/functions/v1/frame-notes', r => r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status: 200, headers: CORS, contentType: 'application/json',
    body: JSON.stringify(JSON.parse(r.request().postData() || '{}').action === 'asked' ? { ok: true, can_tick: true, versions: 1, ticks: {}, current: { version: 1, file_id: 'f1', comments: opt.quiet ? [] : NOTES }, previous: null } : { ok: true }) }).catch(() => {}));
  await S.ctx.route('**/functions/v1/frameio-view', r => { if (r.request().method() === 'OPTIONS') return r.fallback(); net.video++; const b = JSON.parse(r.request().postData() || '{}');
    const video = { url: 'https://media.fixture.test/clip.webm', renditions: { efficient: 'https://media.fixture.test/clip.webm', high_quality: 'https://media.fixture.test/clip.webm' }, expires_at: new Date(Date.now() + 72e6).toISOString(), name: 'Fixture clip.mp4', file_id: 'f1', duration_seconds: 12, fps: 24 };
    return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(b.part === 'comments' ? { ok: true, comments: [], comments_error: '' } : { ok: true, video, open_url: 'https://next.frame.io/fixture', comments: [], comments_error: '' }) }); });
  await S.ctx.route('https://media.fixture.test/**', r => {
    if (/png/.test(r.request().url())) return r.fulfill({ status: 200, headers: CORS, contentType: 'image/png', body: PIC });
    const m = /bytes=(\d+)-(\d*)/.exec(r.request().headers().range || ''), from = m ? Number(m[1]) : 0, to = m && m[2] ? Number(m[2]) : CLIP.length - 1;
    return r.fulfill({ status: m ? 206 : 200, headers: Object.assign({ 'accept-ranges': 'bytes', 'content-range': 'bytes ' + from + '-' + to + '/' + CLIP.length }, CORS), contentType: 'video/webm', body: CLIP.subarray(from, to + 1) });
  });
  await S.ctx.route('**/functions/v1/brain', r => { if (r.request().method() === 'OPTIONS') return r.fallback(); const b = JSON.parse(r.request().postData() || '{}');
    return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(b.action === 'read' ? { ok: true, found: !opt.noBrief, facts: [], brief: opt.noBrief ? [] : BRIEF, audience: [] } : { ok: true, frame: [], raw: [] }) }); });
  const page = await S.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await S.openProduction(page);
  const task = async id => { await page.evaluate(id => _prodOpenDeliverable(id), id); await page.waitForSelector('.prod-activity', { timeout: 8000 }); };
  const order = () => page.evaluate(() => { const at = s => { const e = document.querySelector('.prod-detail-main ' + s); return e && e.offsetParent ? e.getBoundingClientRect().top : 0; }; return { title: at('.prod-detail-title'), work: at('.prod-work'), desc: at('[data-prod-description]'), files: at('.prod-assets'), talk: at('.prod-activity') }; });
  const shot = async (name, el) => { if (!SHOTS) return; await sleep(500); await (el ? page.locator(el) : page).screenshot({ path: path.join(SHOTS, name + '.png') }); };
  return { S, net, page, errors, task, order, shot };
}
const T = (w, s) => w.page.locator(s).first().innerText().catch(() => '');
const upward = (...a) => a.every((x, i) => x > 0 && (!i || a[i - 1] < x));

const PARTS = {
  async main() {
    const w = await world({ context: { viewport: { width: 1360, height: 900 } } }), p = w.page;
    await w.task('del_vid_1');
    ok(await until(() => p.locator('.prod-cut .fv-player[data-state="ready"]').count()), 'A: the cut is on the page, ready to play');
    ok(await until(async () => /What to change in the video/.test(await T(w, '.prod-asked'))) && await p.locator('.prod-asked .fv-ask-r').count() === 3, 'A: what to change is next to it');
    const o = await w.order();
    ok(upward(o.title, o.work, o.desc, o.files, o.talk), 'A: title, the work, the description, the files, the talk ' + JSON.stringify(o));
    ok(/why rest is not laziness/.test(await T(w, '[data-prod-description]')) && /Show the book when it is named/.test(await T(w, '[data-prod-description]')), 'A: the description is whole');
    const box = await p.evaluate(() => { const a = document.querySelector('.prod-cut').getBoundingClientRect(), b = document.querySelector('.prod-asked').getBoundingClientRect(); return { side: b.left >= a.right, top: Math.abs(a.top - b.top), h: a.height }; });
    ok(box.side && box.top < 8 && box.h > 300, 'A: side by side ' + JSON.stringify(box));
    ok(await p.locator('.prod-cut .fv-markers > *').count() >= 2, 'A: the notes with a second are marked on the video');
    await w.shot('1-video-task');
    await p.locator('[data-fn-note="n2"] button.fv-ask-t').click();
    ok(await until(() => p.evaluate(() => Math.abs(document.querySelector('.prod-cut video').currentTime - 5) < 0.3)), 'A: a time moves the video');
    await p.locator('.prod-cut video').evaluate(v => { v.__same = true; v.muted = true; return v.play(); });
    await p.evaluate(() => { for (let i = 0; i < 4; i++) _prodRender(); });
    await sleep(300);
    ok(await p.locator('.prod-cut video').evaluate(v => v.__same && !v.paused && v.currentTime > 5) && w.net.video <= 2, 'A: a redraw leaves the playing video alone');

    await p.getByRole('button', { name: 'Send the new cut' }).click();
    ok(await p.locator('#prodSendLink').inputValue() === 'https://f.io/FixtureTask' && await p.locator('#prodSendLink').evaluate(e => e === document.activeElement), 'B: the box opens on the link it has');
    await w.shot('2-send-the-new-cut');
    await p.keyboard.press('Escape');
    ok(!await p.locator('.prod-send').count() && await p.locator('.prod-activity').count() && await p.locator('.prod-send-open').evaluate(e => e === document.activeElement), 'B: Escape closes the box and only the box');
    await p.locator('.prod-send-open').click();
    await p.locator('#prodSendLink').fill('not a link');
    await p.evaluate(() => _prodRender());
    ok(await p.locator('#prodSendLink').inputValue() === 'not a link', 'B: a redraw keeps what is typed');
    await p.locator('.prod-send').evaluate(f => { f.noValidate = true; });
    await p.getByRole('button', { name: 'Send for review' }).click();
    ok(await p.locator('.prod-send .prod-assets-error').count() === 1 && !w.net.writes.length, 'B: a link that is none is said, nothing is saved: ' + await T(w, '.prod-send .prod-assets-error'));
    await p.locator('#prodSendLink').fill('https://f.io/NewCut');
    await p.getByRole('button', { name: 'Send for review' }).click();
    ok(await until(() => w.net.writes.length >= 2) && w.net.writes[0].operation === 'attachment' && /NewCut/.test(JSON.stringify(w.net.writes[0])) && w.net.writes[1].operation === 'status' && w.net.writes[1].status === 'smm_approval', 'B: the new link first, then For SMM Approval ' + w.net.writes.map(x => x.operation + ':' + (x.status || '')).join(' '));
    const after = await w.order();
    ok(!await p.locator('.prod-send, .prod-send-open').count() && upward(after.title, after.work, after.desc, after.files), 'B: sent: the button goes, nothing moves');
    ok(await until(() => p.locator('.prod-cut .fv-player[data-state="ready"]').count()) && /NewCut/.test(await p.locator('.prod-cut').getAttribute('data-prod-cut')), 'B: the new cut plays');
    await p.locator('.prod-cut video').evaluate(v => { window.__v = v; v.muted = true; return v.play(); });
    await p.evaluate(() => _prodSetView('board'));
    ok(await until(() => p.evaluate(() => window.__v.paused)), 'A: leaving the task stops the video');
    ok(!w.errors.length, 'no page errors ' + w.errors.join(' | '));
    await w.S.close();
  },
  async same() {
    const w = await world(), p = w.page;
    await w.task('del_vid_1');
    await p.getByRole('button', { name: 'Send the new cut' }).click();
    await p.getByRole('button', { name: 'Send for review' }).click();
    ok(await until(() => w.net.writes.length) && (await sleep(700), w.net.writes.length === 1) && w.net.writes[0].operation === 'status', 'B: the same link sends only the status');
    await w.S.close();
  },
  async fresh() {
    const w = await world({ status: 'in_progress', quiet: true, context: { viewport: { width: 1360, height: 900 } } }), p = w.page;
    await w.task('del_vid_1');
    ok(await until(() => p.locator('.prod-cut .fv-player[data-state="ready"]').count()), 'C: the cut is there');
    const o = await w.order();
    ok(upward(o.title, o.desc, o.work, o.files) && !await p.locator('.prod-send-open').count(), 'C: new work opens on the description ' + JSON.stringify(o));
    await w.shot('3-new-work');
    await p.locator('[data-prod-description] .prod-desc').first().click();
    ok(await until(() => p.locator('[data-prod-description-control]').count()), 'C: and it is edited where it stands');
    await w.S.close();
    const e = await world({ status: 'in_progress', noFile: true, brief: '', quiet: true });
    await e.task('del_vid_1'); await sleep(700);
    ok(!await e.page.locator('.prod-work').count(), 'C: with no cut yet there is no empty box');
    await e.shot('3b-nothing-yet');
    await e.S.close();
  },
  async thumb() {
    const w = await world({ context: { viewport: { width: 1360, height: 900 } } }), p = w.page;
    await w.task('del_gra_1');
    ok(await until(() => p.evaluate(() => { const i = document.querySelector('.prod-pic img'); return i && i.naturalWidth > 0; })), 'D: the thumbnail is on the page');
    ok(await until(async () => /What to change[\s\S]*Kasper[\s\S]*The title is hard to read on the sky\./.test(await T(w, '.prod-asked'))), 'D: with the words asked for in SyncView');
    ok(await p.getByRole('button', { name: 'Send the new thumbnail' }).count() === 1 && await p.getByRole('button', { name: 'Open its video' }).count() === 1, 'D: its own button, and the way to its video');
    ok(await until(async () => /Look[\s\S]*white serif/.test(await T(w, '.prod-right .prod-rules'))) && !/Music|studio wall|Zooms/.test(await T(w, '.prod-right .prod-rules')), 'E: a designer sees the lines about pictures');
    await w.shot('4-thumbnail-task');
    await p.getByRole('button', { name: 'Open its video' }).click();
    ok(await until(() => p.locator('[data-prod-detail="del_vid_1"] .prod-cut').count()), 'D: which opens');
    await w.S.close();
  },
  async rules() {
    const w = await world({ asked: '0:02 Cut the pause after the hook, it starts too slowly.\n0:05 Make the subtitles bigger here.\nWhole video: Use warmer music for the whole video.' }), p = w.page;
    await w.task('del_vid_1');
    ok(await until(async () => /They often ask/.test(await T(w, '.prod-right .prod-rules'))), 'E: the client\'s rules are in the side column');
    const t = (await T(w, '.prod-right .prod-rules')).replace(/\s+/g, ' ');
    ok(/Remove breaths.*Subtitles higher.*Check the spelling.*Avoid Zooms.*Emojis.*Music Soft piano.*All rules/.test(t) && !/comes back most|fourth|Third|Second music/.test(t), 'E: only a few lines: ' + t);
    ok(await until(() => p.locator('.prod-asked .fv-ask-r').count().then(n => n === 3)) && !/Also asked/.test(await T(w, '.prod-asked')), 'A: a round saved in both places is shown once');
    ok(await p.locator('.prod-assets-title').first().innerText() === 'Files' && await p.locator('.prod-asset-row').first().getAttribute('data-prod-asset-slot') === 'deliverable_file', 'F: Files, the finished one first');
    ok(await p.locator('.prod-asset-state:visible').evaluateAll(l => l.map(x => x.dataset.state).join()) === 'permission_denied', 'F: a word only next to the link that does not open');
    await p.setViewportSize({ width: 820, height: 1000 });
    ok(await p.locator('.prod-rules-in').isVisible() && !await p.locator('.prod-right').isVisible(), 'E: under the files where there is no side column');
    await p.setViewportSize({ width: 390, height: 844 });
    await sleep(300);
    ok(await p.evaluate(() => document.querySelector('.prod-detail-main').scrollWidth <= document.querySelector('.prod-detail-main').clientWidth + 1), 'E: nothing sticks out on a phone');
    await w.shot('5-phone');
    await w.S.close();
    const n = await world({ noBrief: true, asked: 'Also change the ending.' });
    await n.task('del_vid_1');
    ok(await until(async () => /Also asked[\s\S]*Also change the ending\./.test(await n.page.locator('.prod-asked').innerText())), 'A: a request only SyncView has stands under the notes');
    ok(await until(async () => !await n.page.locator('.prod-rules').count()), 'E: a client without a brief has no card');
    await n.S.close();
  },
  async over() {
    const w = await world({ status: 'approved' });
    await w.task('del_vid_1'); await sleep(900);
    ok(!await w.page.locator('.prod-work, .prod-rules').count() && /why rest is not laziness/.test(await T(w, '[data-prod-description]')), 'G: approved work shows no box, and its description');
    await w.page.evaluate(() => { const b = _prodIssues().find(i => i.isHierarchyParent || i.syntheticBatchParent); if (b) _prodOpenDeliverable(b.id); });
    ok(!await w.page.locator('.prod-work').count(), 'G: nor does a batch');
    ok(!w.errors.length, 'no page errors ' + w.errors.join(' | '));
    await w.S.close();
  },
};

(async () => {
  const names = process.argv[2] ? process.argv[2].split(',') : Object.keys(PARTS);
  await Promise.all(names.map(n => PARTS[n]().catch(e => { failures++; console.error('FAIL  ' + n + ' stopped: ' + (e && e.stack || e)); })));
  console.log(failures ? failures + ' failed' : 'task-opens-on-the-work: all passed');
  process.exit(failures ? 1 : 0);
})();

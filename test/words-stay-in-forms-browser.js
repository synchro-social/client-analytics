'use strict';
/* words-stay-in-forms-browser.js -- what the big check of 22 Dec 2026 found, outside the cards: words and links that
 * went missing from a form, in a real browser, fully offline (OPEN_REPAIRS 900, 902, 906, 907, 909, 910).
 *
 *   L  Opened on Samples, or on SyncLinear: the client picker knows every client, and Templates opens.
 *   T  Templates, Quick look: a save that fails keeps what was typed in the boxes, and Save sends exactly that again.
 *   E  Templates, Edit links: a link pasted right before a refresh is saved, also when the connection was gone. Somebody
 *      else's change to the same links is asked about, never written over.
 *   F  Filming plans: the form keeps its words when a box is missing, while searching, while saving and when it fails.
 *   P  Post: a caption for Instagram, YouTube or LinkedIn is there again after a refresh, for its own client only; one
 *      that was posted is not.
 *   S  Submit: Shift pastes the last link into an empty box only, and only when it was pressed on its own.
 *   W  Weekly report (switched off since 23 Dec 2026, switched on here) and Time off request: what was filled in is there after a refresh, and gone once it is sent.
 *
 * One page for each letter, a few at a time (ONLY=T,F picks). Every backend answer is local; fixture names only.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffGate } = require('../qa/staff-gate-seed.js');

const A = { name: 'Fixture Alpha', slug: 'fixturealpha' }, B = { name: 'Fixture Beta', slug: 'fixturebeta' };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' };
const failures = [];
function expect(value, message) { if (!value) { failures.push(message); console.error('FAIL  ' + message); } else console.log('  ok  ' + message); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, ms = 8000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await check()) return true; return false; }

async function open(browser, origin, address) {
  const templates = { [A.slug]: { client_name: A.name, reels_editor_folder_link: '' }, [B.slug]: { client_name: B.name } };
  const plans = [{ client_slug: A.slug, client_name: A.name, doc_url: 'https://docs.google.com/document/d/one/edit', notes: '' }, { client_slug: B.slug, client_name: B.name, doc_url: 'https://docs.google.com/document/d/two/edit', notes: '' }];
  const behave = {}, specs = [], created = [], pageErrors = [];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', e => pageErrors.push(String(e.message || e).slice(0, 200)));
  await seedStaffGate(page);
  await page.route('**/*', async route => {
    const r = route.request(), u = new URL(r.url()), p = u.pathname, post = r.method() === 'POST';
    if (r.url().startsWith(origin)) return route.continue();
    const json = (body, status) => route.fulfill({ status: status || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const sent = () => JSON.parse(r.postData() || '{}');
    if (p === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: { id: 'm1', name: 'Browser Staff', role: 'admin', team: null } });
    if (p === '/functions/v1/templates-save') {
      if (behave.offline) return route.abort('internetdisconnected');
      const { clientSlug, patch } = sent();
      Object.assign(templates[clientSlug], patch);
      return json({ ok: true, template: patch });
    }
    if (p === '/functions/v1/brain') {
      if (sent().action !== 'change') return json({ ok: true, found: true, folder: 'fixture', facts: [], brief: [], audience: [], folders: [] });
      if (behave.offline) return route.abort('internetdisconnected');
      specs.push(sent().text);
      return json({ ok: true });
    }
    if (p === '/functions/v1/filming-plans') {
      if (!post) return json({ ok: true, plans });
      if (behave.hold) await behave.hold;
      if (behave.offline) return route.abort('internetdisconnected');
      const b = sent(), row = { client_slug: b.clientSlug, client_name: b.clientName, doc_url: b.docUrl, notes: b.notes || '' };
      plans.splice(plans.findIndex(x => x.client_slug === b.clientSlug), 1, row);
      return json({ ok: true, plan: row });
    }
    if (p === '/functions/v1/instagram-upload') {
      const b = sent();
      if (b.action === 'mint') return json({ ok: true, upload_url: 'https://storage.postforme.test/put', media_url: 'https://data.postforme.dev/up' });
      if (b.action !== 'create') return json({ ok: true, rows: [] });
      created.push(b);
      return behave.silent ? route.abort('connectionreset') : json({ ok: true, row: { id: 'row1', status: 'scheduled', client: b.clientName, title: b.title, kind: 'reel', network: 'instagram', created_at: new Date().toISOString() } });
    }
    if (p === '/rest/v1/clients') return json([A, B].map(c => ({ slug: c.slug, display_name: c.name, active: true, kind: 'video' })));
    if (p === '/rest/v1/team_members') return json([{ id: 'm1', name: 'Browser Staff', role: 'admin', team: null, active: true }]);
    if (p === '/rest/v1/templates') return json(Object.keys(templates).map(slug => ({ client_slug: slug, data: templates[slug], updated_at: '2026-12-01T00:00:00Z' })));
    if (p === '/rest/v1/syncview_runtime_flags') {
      const raw = u.searchParams.get('key') || '';
      const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
      return json(keys.map(k => k.replace(/"/g, '')).filter(k => /_clients$|post_networks_v1|pto_v1|prod_authority/.test(k)).map(key => ({ key, value: key === 'pto_v1' ? { mode: 'on' } : key === 'prod_authority' ? { video: 'syncview', graphics: 'syncview' } : key === 'post_networks_v1' ? { all: true } : { clients: [A.slug, B.slug] } })));
    }
    if (/\/rest\/v1\//.test(p)) return json([]);
    if (/\/gviz\/tq/.test(p)) {
      const ids = 'postforme_account_id,postforme_instagram_account_id,postforme_facebook_account_id,postforme_youtube_account_id,postforme_linkedin_account_id';
      return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: `client_name,date,${ids}\n` + [A, B].map(c => `${c.name},2026-12-01,` + ['tt', 'ig', 'fb', 'yt', 'li'].map(n => 'spc_' + n + c.slug).join(',')).join('\n') + '\n' });
    }
    if (r.method() === 'PUT') return route.fulfill({ status: 200, headers: CORS, body: '' });
    if (p === '/functions/v1/smm-weekly-reports') return json(post ? { ok: true, report: sent().report } : { ok: true, managers: [{ slug: 'fixture-manager', name: 'Fixture Manager' }], current_week_start: '2026-12-21' });
    if (p === '/functions/v1/pto') return json(post ? { ok: true } : { ok: true, as_of_date: '2026-12-22', member: { id: 'm1' }, balance: { pto_enabled: true }, members: [], my_requests: [], absences: [], holidays: [] });
    if (/\/functions\/v1\/|\/webhook\//.test(p)) return json({});
    return route.abort();
  });
  const ready = () => page.waitForFunction(() => typeof navTo === 'function' && typeof currentNav === 'string', null, { timeout: 30000 });
  await page.goto(origin + address, { waitUntil: 'domcontentloaded' });
  await ready();
  return {
    page, templates, plans, behave, specs, created,
    go: async (nav, sel) => { await page.waitForFunction(() => typeof _syncviewStaffCan === 'function' && _syncviewStaffCan('onboarding')); await page.evaluate(n => navTo(n), nav); await page.waitForSelector(sel, { timeout: 20000 }); },
    refresh: async () => { await page.reload({ waitUntil: 'domcontentloaded' }); await ready(); },
    question: () => page.evaluate(() => document.querySelector('#confirmOverlay.active') ? document.getElementById('confirmMsg').textContent : ''),
    async done(name) { expect(!pageErrors.length, name + ': no page errors (' + pageErrors.join(' | ') + ')'); await ctx.close(); },
  };
}

const RUNS = {
  async L(start) {
    for (const [name, address] of [['Samples', '/index.html?v=sample-reviews&sxr=1'], ['SyncLinear', '/index.html#production']]) {
      const t = await start(address);
      expect(await until(() => t.page.evaluate(n => getClientRoster().includes(n), B.name)), `L: opened on ${name}, the client picker knows every client`);
      await t.page.evaluate(() => navTo('templates'));
      await t.page.waitForSelector('#content .tpl-view', { timeout: 20000 }).catch(() => {});
      await t.page.evaluate(n => openClientTemplate(n), A.name).catch(() => {});
      expect(await until(() => t.page.evaluate(() => !!document.querySelector('.tpl-edit-btn'))), `L: opened on ${name}, a client's Templates page opens`);
      await t.done('L ' + name);
    }
  },
  async T(start) {
    const t = await start('/index.html');
    const card = '.tpl-spec-card:first-child ', box = f => card + `[data-f=${f}]`;
    await t.go('templates', '#content [class^=tpl-]');
    await t.page.waitForFunction(() => typeof openClientTemplate === 'function');
    await t.page.evaluate(n => openClientTemplate(n), A.name);
    await t.page.click(card + '.tpl-spec-btn');
    await t.page.fill(box('font'), 'Montserrat Bold');
    await t.page.fill(box('colour'), '#112233');
    await t.page.check(box('nohl'));
    t.behave.offline = true;
    await t.page.click(card + '.tpl-brain-send');
    await t.page.waitForSelector(card + '.tpl-brain-err');
    const now = () => t.page.evaluate(sel => [...document.querySelectorAll(sel)].map(el => el.type === 'checkbox' ? el.checked : el.value).join('|'), card + '[data-f]:not([data-f=from])');
    expect(await now() === 'Montserrat Bold|#112233||true', 'T: a save that fails keeps every box as typed (' + await now() + ')');
    t.behave.offline = false;
    await t.page.click(card + '.tpl-brain-send');
    expect(await until(() => t.specs.length === 1) && /font=Montserrat Bold; main=#112233; highlight=none$/.test(t.specs[0]), 'T: Save again sends what was typed (' + t.specs[0] + ')');
    expect(await until(async () => !await t.page.locator(card + '.tpl-spec-form').count()), 'T: and the form closes once it is saved');
    await t.page.click(card + '.tpl-spec-btn');
    expect(await now() === '|||false', 'T: opened again, it shows what is on file, not the old typing (' + await now() + ')');
    await t.done('T');
  },
  async E(start) {
    const t = await start('/index.html');
    const field = 'thumbnails_photos_link', box = `[data-tpl-link-field="${field}"] input`;
    const edit = async () => { await t.go('templates', '#content [class^=tpl-]'); await t.page.waitForFunction(() => typeof openClientTemplate === 'function'); await t.page.evaluate(n => { openClientTemplate(n); setTemplatesEditMode(true); }, A.name); await t.page.waitForSelector(box); };
    const row = t.templates[A.slug], list = () => String(row[field + '_list'] || '');
    await edit();
    await t.page.fill(box, 'https://drive.example/first');
    await t.refresh();
    expect(await until(() => list().includes('/first') && row[field] === 'https://drive.example/first'), 'E: a link pasted right before a refresh is saved (' + list() + ')');
    await edit();
    // Closed with no connection, then opened again with one.
    const closeWith = async link => {
      t.behave.offline = true;
      await t.page.fill(box, link);
      const at = t.page.url();
      await t.page.goto('about:blank');
      t.behave.offline = false;
      return at;
    };
    await t.page.goto(await closeWith('https://drive.example/second'), { waitUntil: 'domcontentloaded' });
    expect(await until(() => list().includes('/second') && row[field] === 'https://drive.example/second'), 'E: with no connection it is kept, and saved at the next opening (' + list() + ')');
    await edit();
    const at = await closeWith('https://drive.example/third');
    row[field] = 'https://drive.example/theirs'; row[field + '_list'] = '["https://drive.example/theirs"]';
    await t.page.goto(at, { waitUntil: 'domcontentloaded' });
    expect(await until(async () => /client photos links.*Yours: “https:\/\/drive\.example\/third”.*There now: “https:\/\/drive\.example\/theirs”/.test(await t.question())), 'E: changed by somebody else meanwhile, the page asks (' + await t.question() + ')');
    expect(list().includes('/theirs'), 'E: and theirs stays until the answer');
    await t.page.click('#confirmOverlay.active button:has-text("Use mine")');
    expect(await until(() => list().includes('/third') && row[field] === 'https://drive.example/third'), 'E: "Use mine" saves mine');
    await t.done('E');
  },
  async F(start) {
    const t = await start('/index.html'), { page } = t;
    const value = sel => page.inputValue(sel).catch(() => null);
    await t.go('filming-plans', '.fp-row');
    await page.click('.fp-actions .primary');
    const link = 'https://docs.google.com/document/d/new/edit';
    await page.fill('#fpAddDoc', link);
    await page.click('.fp-add-card .primary');
    expect(await value('#fpAddDoc') === link, 'F: Save without a client keeps the pasted link');
    expect(/client/i.test(await page.locator('.fp-add-card').innerText()) && await page.locator('.fp-add-card [role=alert]').count() === 1, 'F: and says so in the form');
    await page.locator('#fpSearchInput').pressSequentially('be');
    expect(await value('#fpAddDoc') === link, 'F: searching keeps the pasted link');
    expect(await value('#fpSearchInput') === 'be', 'F: and the search box its letters');
    await page.fill('#fpAddClient', B.name);
    await page.click('.fp-add-card .primary');
    expect(await until(() => t.plans.some(x => x.client_slug === B.slug && x.doc_url === link)), 'F: with a client it saves');
    await page.waitForFunction(() => !document.querySelector('.fp-add-card'));
    await page.click('.fp-actions .primary');
    expect(await value('#fpAddDoc') === '' && await value('#fpAddClient') === '', 'F: the next one starts empty');
    await page.click('.fp-add-card .fp-btn:has-text("Cancel")');
    await page.fill('#fpSearchInput', '');
    // Edit a plan. The save hangs, then fails.
    const notes = '#fpNotes_' + await page.evaluate(s => _fpDomId(s), A.slug);
    await page.click('.fp-row:first-child .fp-btn:has-text("Edit")');
    await page.fill(notes, 'Filming on Tuesday');
    let release; t.behave.hold = new Promise(r => { release = r; }); t.behave.offline = true;
    await page.click('.fp-edit .primary');
    await sleep(300);
    expect(await value(notes) === 'Filming on Tuesday', 'F: the notes stay in their box while it saves');
    release();
    await page.waitForFunction(() => !document.querySelector('.fp-edit .primary')?.disabled);
    expect(await value(notes) === 'Filming on Tuesday', 'F: and when it fails');
    const said = await page.locator('.fp-edit').innerText();
    expect(/Could not save\. Check your connection, your words are still here\./.test(said) && !/Failed to fetch/.test(await page.locator('.fp-view').innerText()), 'F: in plain words (' + said.replace(/\s+/g, ' ') + ')');
    t.behave.offline = false; t.behave.hold = null;
    await page.click('.fp-edit .primary');
    expect(await until(() => t.plans.find(x => x.client_slug === A.slug).notes === 'Filming on Tuesday'), 'F: Save again saves them');
    await page.waitForFunction(() => !document.querySelector('.fp-edit'));
    await page.click('.fp-row:first-child .fp-btn:has-text("Edit")');
    await page.fill(notes, 'Changed my mind');
    await page.click('.fp-edit .fp-btn:has-text("Cancel")');
    await page.click('.fp-row:first-child .fp-btn:has-text("Edit")');
    expect(await value(notes) === 'Filming on Tuesday', 'F: Cancel lets the typed words go');
    await t.done('F');
  },
  async P(start) {
    const t = await start('/index.html'), { page } = t;
    const side = async (net, client) => {
      await page.evaluate(() => navTo('tiktok-upload'));
      const btn = '#tkPlat' + net;
      await page.waitForSelector(btn + ':not([hidden])', { timeout: 20000 });
      await page.click(btn);
      await page.waitForSelector('#igFormCol:not([hidden]) #igTitle');
      if (client) { await page.click('#igClientBtn'); await page.click(`#igClientMenu [data-sv-select-option][data-value="${client}"]`); }
    };
    const title = () => page.inputValue('#igTitle'), client = () => page.evaluate(() => document.getElementById('igClient').value);
    for (const net of ['Instagram', 'Youtube', 'Linkedin']) {
      await side(net, A.name);
      await page.fill('#igTitle', 'Words for ' + net);
      await t.refresh();
      await side(net);
      expect(await title() === 'Words for ' + net && await client() === A.name, `P: a caption for ${net} is there again after a refresh, for its client (${await title()} / ${await client()})`);
    }
    await page.click('#igClientBtn'); await page.click(`#igClientMenu [data-sv-select-option][data-value="${B.name}"]`);
    expect(await title() === 'Words for Linkedin', 'P: a typed caption moves along to another client, as before');
    await page.fill('#igTitle', '');
    await t.refresh();
    await side('Instagram', A.name);
    expect(await title() === '', 'P: a caption that was moved and emptied does not come back');
    // The answer to the create is lost, the page is refreshed, and the same post is pressed again: the same key.
    // A real file: its date is part of what makes it the same post.
    const clip = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sv-post-')), 'clip.mp4');
    fs.writeFileSync(clip, 'not really a video');
    const press = async () => {
      await page.setInputFiles('#igFile', clip);
      await page.waitForFunction(() => !document.getElementById('igSubmit').disabled);
      await page.click('#igSubmit');
    };
    await page.fill('#igTitle', 'To post');
    t.behave.silent = true;
    await press();
    expect(await until(() => t.created.length === 1), 'P: the post is sent');
    await page.waitForSelector('#igFormCol .tk-error');
    await t.refresh();
    t.behave.silent = false;
    await side('Instagram');
    expect(await title() === 'To post', 'P: with no answer, the caption is kept over a refresh');
    await press();
    expect(await until(() => t.created.length === 2) && t.created[0].idempotencyKey === t.created[1].idempotencyKey, 'P: and pressed again it is the same post, not a second one (' + JSON.stringify(t.created.map(c => c.idempotencyKey)) + ')');
    await page.waitForFunction(() => /Sent to|Scheduled/.test(document.querySelector('#igFormCol .tk-submit-bar').textContent));
    await t.refresh();
    await side('Instagram', A.name);
    expect(await title() === '', 'P: a caption that was posted does not come back');
    fs.rmSync(path.dirname(clip), { recursive: true, force: true });
    await t.done('P');
  },
  async S(start) {
    const t = await start('/index.html'), { page } = t;
    await t.go('linear', '#vid_main_1');
    const value = n => page.inputValue('#vid_' + n + '_1');
    await page.fill('#vid_main_1', 'https://drive.example/one');
    await page.fill('#vid_side_1', 'https://drive.example/two');
    await page.focus('#vid_main_1');
    await page.keyboard.press('Shift');
    expect(await value('main') === 'https://drive.example/one', 'S: Shift in a box that holds a link leaves it alone (' + await value('main') + ')');
    await page.focus('#vid_audio_1');
    await page.keyboard.press('Shift+Tab');
    expect(await value('audio') === '' && await value('side') === 'https://drive.example/two', 'S: Shift+Tab goes back a box and pastes nothing');
    await page.focus('#vid_audio_1');
    await page.keyboard.press('Shift+Home');
    expect(await value('audio') === '', 'S: nor does Shift with another key');
    const last = await page.evaluate(() => getLastLink());
    await page.keyboard.press('Shift');
    expect(last && await value('audio') === last, 'S: Shift on its own in an empty box pastes the last link (' + await value('audio') + ')');
    await t.done('S');
  },
  async W(start) {
    const t = await start('/index.html'), { page } = t, value = sel => page.inputValue(sel);
    const formOn = () => page.evaluate(() => { _srpState.formOff = false; });
    await t.go('smm-weekly-report', '#smmWeeklyReportMount');
    expect(/switched off/i.test(await page.innerText('#smmWeeklyReportMount')) && !(await page.locator('#srpForm').count()), 'W: the weekly report form is switched off, and its address says so');
    await formOn();
    await t.go('smm-weekly-report', '#srpWhatDone');
    await page.click('#srpSmmBtn'); await page.click('#srpSmmMenu [data-srp-select-option]');
    await page.fill('#srpClientSearch', 'beta'); await page.click('#srpClientResults [data-client-name]');
    await page.fill('#srpWhatDone', 'Filmed three reels'); await page.click('[data-srp-count-step="1"]');
    await page.check('input[name="client_mood"][value="Great"]', { force: true });
    await t.refresh(); await formOn();
    await t.go('smm-weekly-report', '#srpWhatDone');
    const now = () => page.evaluate(() => Object.fromEntries(new FormData(document.getElementById('srpForm'))));
    const back = await now();
    expect(back.what_done === 'Filmed three reels' && back.content_count === '1' && back.client_mood === 'Great' && back.overall_status === 'On track', 'W: the weekly report has its answers after a refresh (' + JSON.stringify(back) + ')');
    expect(back.smm_slug === 'fixture-manager' && back.client_slug === B.slug && await value('#srpClientSearch') === B.name && await page.innerText('#srpSmmLabel') === 'Fixture Manager', 'W: and still says who and which client');
    for (const id of ['BiggestWin', 'BiggestObstacle', 'ClientRequests', 'AnythingElse']) await page.fill('#srp' + id, 'None');
    await page.click('#srpForm button[type="submit"]');
    await page.waitForSelector('#srpAnother');
    await t.refresh(); await formOn();
    await t.go('smm-weekly-report', '#srpWhatDone');
    expect(!(await now()).what_done, 'W: once submitted, the next one opens empty');
    await page.waitForFunction(() => _ptoEnabled());
    await t.go('time-off', '#ptoNote');
    await page.fill('#ptoNote', 'Back on Monday, <reachable> by phone');
    await t.refresh();
    await page.waitForFunction(() => _ptoEnabled());
    await t.go('time-off', '#ptoNote');
    expect(await value('#ptoNote') === 'Back on Monday, <reachable> by phone', 'W: the time off note is there after a refresh (' + await value('#ptoNote') + ')');
    await t.done('W');
  },
};

(async () => {
  const server = await serveStatic(), origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const wanted = process.env.ONLY ? process.env.ONLY.split(',') : Object.keys(RUNS);
  const queue = wanted.slice();
  const worker = async () => { for (let k; (k = queue.shift());) await RUNS[k](address => open(browser, origin, address)).catch(e => expect(false, k + ': stopped: ' + String(e.message || e).replace(/\s+/g, ' ').slice(0, 400))); };
  try { await Promise.all([worker(), worker(), worker()]); }
  finally { await browser.close(); server.close(); }
  if (failures.length) { console.error('\n' + failures.length + ' failed'); process.exit(1); }
  console.log('\nall good');
})().catch(e => { console.error(e); process.exit(1); });

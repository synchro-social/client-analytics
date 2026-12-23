'use strict';
/*
 * FOUR LISTS AND FORMS THAT SAY IT PLAINLY (the big check, Sidney's picks of 22 Dec 2026; OPEN_REPAIRS 925), in a real
 * browser, offline, fictional data:
 *   - Leads, Today: every call still to mark says its day and hour, the newest first, under "Did they show up?";
 *   - Templates: the Subtitles form has the whole width of Quick look, no box in a box, and never asks a signed-in person
 *     for their name; the Thumbnails card stays whole beside or under it;
 *   - Post: a post that failed says why in one plain sentence, with a way to reconnect, inside its card;
 *   - Hiring: the email is plain text and a row is two lines.
 * SHOTS=<folder> writes a picture of each.
 */
const { chromium } = require('playwright');
const path = require('path');
const { serveStatic } = require('../docs/syncview-design/tests/prod-test-utils.js');
const { seedStaffGate } = require('../qa/staff-gate-seed.js');

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const C = { slug: 'fixtureone', name: 'Fixture One' };
const failures = [];
const expect = (v, m) => { console.log((v ? '  ok  ' : 'FAIL  ') + m); if (!v) failures.push(m); };
const now = Date.now(), at = days => new Date(now + days * 86400000).toISOString();
const person = (n, name, call_at) => ({ id: '00000000-0000-4000-8000-00000000000' + n, display_name: name, instagram_handle: '', lead_type: 'ad_lead', niche: '', stage: 'call1_booked', owner: 'Made Up',
  next_step: '', next_step_due: '', source_id: 's1', tags: [], state_version: 1, updated_at: at(-30), call_at });
const CALLS = [person(1, 'Oldest Call', at(-40)), person(2, 'Newest Call', at(-2)), person(3, 'Middle Call', at(-20))];
const EXPIRED = 'Account needs to be reconnected: Error validating access token: Session has expired on Tuesday, 15-Dec-26 06:47:24 PST. The current time is Monday, 21-Dec-26 06:04:16 PST.: {"error":{"code":190,"type":"OAuthException","message":"Error validating access token: Session has expired"}}';
const up = (id, title, error, more) => Object.assign({ id, client: C.name, title, status: 'failed', timezone: 'UTC', created_at: at(-1), placement: 'reels', error, instagram_url: '' }, more);
const UPLOADS = [
  up('a', 'Signed out', EXPIRED, { facebook: { status: 'posted', url: 'https://www.facebook.com/x', error: '' } }),
  up('b', 'Password', 'Account needs to be reconnected: Error validating access token: The session has been invalidated because the user changed their password or Facebook has changed the session for security reasons.: {"error":{"code":190}}'),
  up('c', 'Bad file', 'Media failed to process, please check media URLs'),
  up('d', 'Unknown', 'The caption is not allowed here.: {"code":"x"}'),
];
const TIKTOKS = [up('e', 'Spam', 'Failed to post to TikTok: Upload failed with status: FAILED. Fail reason: spam_risk', { tiktok_url: '' })];
const applicant = (n, name, video) => ({ id: n + '1111111-1111-4111-8111-111111111111', name, email: 'fixture.applicant.' + n + '@example.invalid', location: 'Remote', status: 'new', role_slug: 'client-success-content-manager',
  state_version: 1, submitted_at: at(-n), updated_at: at(-n), video_present: video, invite_state: null, practical_test_state: null });

(async () => {
  const server = await serveStatic(), origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const errors = [], specs = [];
  const open = async (address, width, theme) => {
    const ctx = await browser.newContext({ viewport: { width: width || 1440, height: 900 }, serviceWorkers: 'block', deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(String(e.message || e).slice(0, 200)));
    await seedStaffGate(page);
    if (theme) await page.addInitScript(() => { try { localStorage.setItem('syncview_theme', 'dark'); } catch (e) {} });
    await page.route('**/*', async route => {
      const r = route.request(), u = new URL(r.url()), p = u.pathname;
      if (r.url().startsWith(origin)) return route.continue();
      const json = (b, s) => route.fulfill({ status: s || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(b) }).catch(() => {});
      if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
      let b = {}; try { b = JSON.parse(r.postData() || '{}'); } catch (e) {}
      if (p === '/functions/v1/key-verify') return json({ ok: true, role: 'admin', member: { id: 'm1', name: 'Browser Staff', role: 'admin', team: null } });
      if (p === '/functions/v1/crm-leads') return json(b.action === 'today' ? { ok: true, due_people: [], calls_passed: CALLS, sends_today: [] } : { ok: true, people: CALLS, sources: [], rows: [], groups: [], sequences: [], n8n: [], truncated: false });
      if (p === '/functions/v1/brain') { if (b.action === 'change') specs.push(b); return json({ ok: true, found: true, folder: 'fixture', facts: [], brief: [], audience: [], frame: [], raw: [] }); }
      if (p === '/functions/v1/instagram-upload') return json({ ok: true, rows: UPLOADS, uploads: UPLOADS });
      if (p === '/functions/v1/tiktok-upload') return json({ ok: true, rows: TIKTOKS, uploads: TIKTOKS });
      if (p === '/rest/v1/tiktok_uploads') return json(TIKTOKS);
      if (p === '/functions/v1/hiring-applications') return json({ ok: true, applications: [applicant(1, 'Fixture With Video', true), applicant(2, 'Fixture Without Video', false)] });
      if (p === '/rest/v1/clients') return json([{ slug: C.slug, display_name: C.name, active: true, kind: 'video' }]);
      if (p === '/rest/v1/team_members') return json([{ id: 'm1', name: 'Browser Staff', role: 'admin', team: null, active: true }]);
      if (p === '/rest/v1/templates') return json([{ client_slug: C.slug, data: { client_name: C.name }, updated_at: '2026-12-01T00:00:00Z' }]);
      if (/\/rest\/v1\//.test(p)) return json([]);
      if (/\/gviz\/tq/.test(p)) return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: 'client_name,date\n' + C.name + ',2026-12-01\n' });
      if (/\/functions\/v1\/|\/webhook\//.test(p)) return json({});
      return route.abort();
    });
    await page.goto(origin + address, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof navTo === 'function', null, { timeout: 30000 });
    if (theme) await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    return page;
  };
  const shot = async (page, name) => { if (process.env.SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') }); } };
  const sizes = [[1440, ''], [390, ''], [1440, 'dark']];
  try {
    for (const [w, theme] of sizes) {
      const tag = w + (theme ? '-' + theme : '');
      let page = await open('/?sv_path=%2Fleads', w, theme);
      await page.waitForSelector('#crmHome [data-crm-nav="today"]', { timeout: 30000 });
      await page.click('#crmHome [data-crm-nav="today"]');
      await page.waitForSelector('#crmToday [data-crm-call]', { timeout: 30000 });
      const calls = await page.$$eval('#crmToday [data-crm-call]', els => els.map(el => el.innerText.replace(/\s+/g, ' ').trim()));
      const title = await page.innerText('#crmTodayCalls');
      expect(/^Did they show up\?/.test(title), tag + ' Leads: the group asks the question (' + title + ')');
      expect(calls.map(t => t.split(' ')[0]).join() === 'Newest,Middle,Oldest', tag + ' Leads: the newest call comes first (' + calls.map(t => t.split(' ')[0]).join() + ')');
      expect(calls.every(t => /\w{3},? \w+ \d+.*\d{1,2}:\d\d/.test(t)), tag + ' Leads: every call says its day and hour (' + calls[0] + ')');
      await shot(page, 'leads-' + tag); await page.context().close();

      page = await open('/index.html', w, theme);
      await page.waitForFunction(() => typeof _syncviewStaffCan === 'function' && _syncviewStaffCan('onboarding'));
      await page.evaluate(() => navTo('templates'));
      await page.waitForFunction(() => typeof openClientTemplate === 'function');
      await page.evaluate(n => openClientTemplate(n), C.name);
      await page.click('.tpl-spec-card:first-child .tpl-spec-btn');
      const form = await page.evaluate(() => {
        const f = document.querySelector('.tpl-spec-form').getBoundingClientRect(), g = document.querySelector('.tpl-spec-cards').getBoundingClientRect();
        const cut = [...document.querySelectorAll('.tpl-brain-strip *')].filter(el => el.getBoundingClientRect().right > document.querySelector('.tpl-brain-strip').getBoundingClientRect().right + 1).length;
        return { wide: f.width >= g.width - 2, bg: getComputedStyle(document.querySelector('.tpl-spec-form')).backgroundColor, border: getComputedStyle(document.querySelector('.tpl-spec-form')).borderTopWidth, cut,
          name: document.querySelector('.tpl-spec-form [data-f=from]').type, focus: document.activeElement.dataset.f };
      });
      expect(form.wide && !form.cut, tag + ' Subtitles: the form has the whole width and nothing is cut off (' + JSON.stringify(form) + ')');
      expect(form.border === '0px' && /rgba\(0, 0, 0, 0\)|transparent/.test(form.bg), tag + ' Subtitles: no box in the box');
      expect(form.name === 'hidden' && form.focus === 'font', tag + ' Subtitles: it does not ask for a name, and starts in Font');
      await page.fill('.tpl-spec-form [data-f=font]', 'Montserrat Bold');
      await page.fill('.tpl-spec-form [data-f=hl]', '#ffd84d');
      await shot(page, 'subtitles-' + tag);
      await page.click('.tpl-spec-form .tpl-brain-send');
      await page.waitForFunction(() => !document.querySelector('.tpl-spec-form'), null, { timeout: 8000 }).catch(() => {});
      const spec = specs.pop() || {};
      expect(/font=Montserrat Bold; highlight=#ffd84d/.test(spec.text) && !!spec.from, tag + ' Subtitles: it saves, with the name of who is signed in');
      await page.context().close();

      page = await open('/#tiktok-upload', w, theme);
      await page.waitForSelector('#tkPlatInstagram', { timeout: 20000 });
      await page.click('#tkPlatInstagram');
      await page.waitForSelector('[data-ig-tab="failed"]', { timeout: 10000 });
      await page.click('[data-ig-tab="failed"]');
      const why = await page.$$eval('#igQueueCol .tk-queue-item', els => Object.fromEntries(els.map(el => [el.querySelector('.tk-queue-title').textContent, {
        text: (el.querySelector('.tk-q-why') || {}).textContent, link: (el.querySelector('.tk-q-why a') || {}).href, inside: [...el.querySelectorAll('*')].every(x => x.getBoundingClientRect().right <= el.closest('.tk-card').getBoundingClientRect().right) }])));
      expect(why['Signed out'].text === 'Signed out of Instagram on Dec 15. Reconnect Instagram, then post again.' && /postforme/.test(why['Signed out'].link), tag + ' Post: an ended sign-in is said in one sentence with a link (' + why['Signed out'].text + ')');
      expect(/^Signed out of Instagram after a password change/.test(why.Password.text), tag + ' Post: so is a changed password');
      expect(why['Bad file'].text === 'Instagram could not read the file. Upload it again.' && !why['Bad file'].link, tag + ' Post: a file that did not work');
      expect(why.Unknown.text === 'The caption is not allowed here.', tag + ' Post: a reason we do not know keeps its words, without the code (' + why.Unknown.text + ')');
      expect(Object.values(why).every(x => x.inside), tag + ' Post: nothing sticks out of the card');
      await page.evaluate(() => document.querySelector('#igQueueCol').scrollIntoView()); await shot(page, 'post-' + tag); await page.context().close();

      page = await open('/?Kasper=1#kasper/hiring-process', w, theme);
      await page.waitForSelector('.hp-row', { timeout: 20000 });
      const rows = await page.$$eval('.hp-list .hp-row', els => els.map(el => ({ h: el.getBoundingClientRect().height, text: el.innerText.replace(/\s+/g, ' '), email: getComputedStyle(el.querySelector('.hp-email')), }))
        .map(x => ({ h: x.h, text: x.text, border: x.email.borderTopWidth, bg: x.email.backgroundColor })));
      expect(rows.every(r => r.h < (w < 600 ? 84 : 72) && r.border === '0px'), tag + ' Hiring: a row is two lines and the email is plain text (' + rows.map(r => Math.round(r.h)).join() + ')');
      expect(/New/.test(rows[0].text) && /No video/.test(rows[1].text), tag + ' Hiring: the state and "No video" are still said');
      await shot(page, 'hiring-' + tag); await page.context().close();
    }
    expect(!errors.length, 'no page errors (' + errors.join(' | ') + ')');
  } finally { await browser.close(); server.close(); }
  if (failures.length) { console.error('\n' + failures.length + ' failed'); process.exit(1); }
  console.log('\nThe four lists say it plainly');
})().catch(e => { console.error(e); process.exit(1); });

'use strict';
/* google-sign-in-browser.js -- signing in with Google or an emergency code (owner, 24 Dec 2026). Fully mocked: Google's
 * script, the switch, the sign-in function and key-verify are all answered here.
 *
 *   A Switch off or not answered: the card is the one with the role key, nothing of Google is asked for
 *   B Switch on: Google's button first; signing in opens the app with the personal pass, which a reload keeps
 *   C A Google account that is not on the list is told so, and can try again
 *   D An emergency code opens the app without a name and without Google
 *   E Google's script blocked: the card says so and shows the role key and code
 *   F Preview: a listed person moves over from their staff menu; anybody else sees nothing of it
 *   G Emergency codes: made, shown once, cancelled; only for an admin with a pass
 *   J A long team list: nothing cut off, no blank space under it
 *   I With the switch off a code still opens the app
 *   H Signing out cancels the pass
 *   K The phone's three dots menu has the same two lines (owner, 25 Dec 2026)
 *   L A window resized while the page is still opening throws nothing
 *
 * SHOTS=<folder> saves a picture of each step.
 */
const path = require('path');
const { chromium } = require('playwright');
const { serveStatic } = require('./prod-test-utils.js');

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const SHOTS = process.env.SHOTS || '';
const BOSS = { id: '00000000-0000-4000-8000-000000000001', name: 'Fixture Boss', role: 'admin', team: null, active: true };
const EDITOR = { id: '00000000-0000-4000-8000-000000000002', name: 'Fixture Editor', role: 'editor', team: 'video', active: true };
const ROBOT = { ...BOSS, id: '00000000-0000-4000-8000-000000000003', name: 'Fixture Check Robot' };   // on the team list, in no list of people
const PASS = 'svp_' + 'P'.repeat(43), CODE = 'svp_' + 'C'.repeat(43);
const KEY = 'fixture-admin-key';
/* What Google's script does for the page: one button that answers with a token. */
const GSI = `window.google={accounts:{id:{initialize:o=>{window.__gsi=o},renderButton:(el,o)=>{window.__gsiButton=o;
  const b=document.createElement('button');b.type='button';b.id='fakeGoogle';b.textContent='Sign in with Google';
  b.style.cssText='width:'+o.width+'px;height:40px;border:1px solid #dadce0;border-radius:4px;background:'+(o.theme==='outline'?'#fff;color:#3c4043':'#202124;color:#e8eaed')+';font:500 14px Roboto,Arial';
  b.onclick=()=>window.__gsi.callback({credential:window.__token||'good'});el.appendChild(b)}}}};`;
let failures = 0;
const ok = (c, m) => { if (c) console.log('  ok  ' + m); else { failures++; console.error('FAIL  ' + m); } };

(async () => {
  const server = await serveStatic(), base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  async function world({ flag, gsi = 'ok', identity, phone, dark, team = 2, init } = {}) {
    const w = { signIn: [], gsi: 0, codes: [], flag };
    const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 860 }, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: dark ? 'dark' : 'light' });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    await ctx.addInitScript(([id, dk]) => {
      if (!sessionStorage.getItem('seeded')) {
        sessionStorage.setItem('seeded', '1');
        if (id) localStorage.setItem('syncview_staff_identity_v1', JSON.stringify(id));
        if (dk) localStorage.setItem('syncview_theme', 'dark');
      }
    }, [identity || null, !!dark]);
    if (init) await ctx.addInitScript(init);
    const person = key => key === PASS || key === KEY ? BOSS : key === 'fixture-editor-key' ? EDITOR : null;
    await ctx.route(u => !u.href.startsWith(base), async r => {
      const q = r.request(), url = q.url();
      const send = (body, status = 200) => r.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
      if (url.startsWith('https://accounts.google.com/gsi/client')) { w.gsi++; return gsi === 'ok' ? r.fulfill({ contentType: 'text/javascript', body: GSI }) : r.abort(); }
      if (url.includes('key=eq.staff_google_sign_in')) return w.flag === 'down' ? r.abort() : send(w.flag ? [{ value: w.flag }] : []);
      if (url.includes('/rest/v1/team_members')) return send([BOSS, EDITOR, ROBOT].concat(Array.from({ length: team - 2 }, (_, i) => ({ ...EDITOR, id: 'fixture-' + i, name: 'Fixture Person ' + i }))));
      if (url.includes('/functions/v1/key-verify')) {
        const b = JSON.parse(q.postData() || '{}'), who = person(q.headers()['x-syncview-key'] || b.key);
        return who ? send({ ok: true, role: who.role === 'admin' ? 'admin' : 'creative', member: who }) : send({ ok: false }, 401);
      }
      if (url.includes('/functions/v1/staff-sign-in')) {
        const b = JSON.parse(q.postData() || '{}'), key = q.headers()['x-syncview-key'] || '';
        w.signIn.push({ ...b, key });
        const inn = { ok: true, pass: PASS, role: 'admin', member: BOSS };
        if (b.action === 'google') return b.credential === 'good' ? send(inn) : send({ ok: false, error: 'not_on_team_list' }, 403);
        if (b.action === 'code') return b.code === CODE ? send(inn) : send({ ok: false, error: 'code_not_valid' }, 401);
        if (key !== PASS) return send({ ok: false, error: 'sign_in_needed' }, 401);
        if (b.action === 'codes') return send({ ok: true, codes: w.codes });
        if (b.action === 'code_add') { w.codes.unshift({ id: 'c1', member_id: b.member_id, member: EDITOR.name, created_at: '2026-12-24T12:00:00Z', last_used_at: null }); return send({ ok: true, code: CODE, id: 'c1' }); }
        if (b.action === 'code_cancel') w.codes = w.codes.filter(c => c.id !== b.id);
        return send({ ok: true });
      }
      if (/\.js(\?|$)/.test(url)) return r.fulfill({ contentType: 'text/javascript', body: '' });
      return send([]);
    });
    w.page = await ctx.newPage();
    w.errors = [];
    w.page.on('pageerror', e => w.errors.push(e.message));
    await w.page.goto(base + '/#calendar');
    w.close = () => ctx.close();
    w.id = () => w.page.evaluate(() => JSON.parse(localStorage.getItem('syncview_staff_identity_v1') || 'null'));
    w.shot = async (name, sel) => { if (SHOTS) { await w.page.waitForTimeout(350); await (sel ? w.page.locator(sel) : w.page).screenshot({ path: path.join(SHOTS, name + '.png') }); } };
    w.menu = async () => { await w.page.waitForFunction(() => !document.documentElement.classList.contains('boot-gate') && document.querySelector('#headerMenuButton.is-valid')); await w.page.click('#headerMenuButton'); await w.page.waitForTimeout(250); };
    return w;
  }
  const seen = (w, sel) => w.page.locator(sel).isVisible();
  const signedIn = w => w.page.waitForFunction(() => !document.getElementById('staffIdentityOverlay') && !document.documentElement.classList.contains('boot-gate'), null, { timeout: 8000 }).then(() => true, () => false);
  const ON = { mode: 'on', client_id: 'fixture.apps.googleusercontent.com' };
  const PREVIEW = { ...ON, mode: 'preview', member_ids: [BOSS.id] };
  const boss = key => ({ key, role: 'admin', member: { id: BOSS.id, name: BOSS.name, role: 'admin', team: null }, verified_at: new Date().toISOString() });
  const editor = { key: 'fixture-editor-key', role: 'creative', member: { id: EDITOR.id, name: EDITOR.name, role: 'editor', team: 'video' }, verified_at: new Date().toISOString() };

  const parts = {
    async A() {
      for (const flag of [null, { ...ON, mode: 'off' }, 'down', PREVIEW]) {
        const w = await world({ flag });
        await w.page.waitForSelector('#staffIdentityKey');
        const names = await w.page.locator('#staffIdentityOverlay .cc-select-option').allTextContents();
        ok(names.some(n => n.includes(EDITOR.name)) && !names.some(n => n.includes(ROBOT.name)), 'A the list of names has the people and no robot');
        ok(await seen(w, '#staffIdentityKey') && await seen(w, '#staffIdentityMemberBtn') && !(await seen(w, '.staff-auth-google')) && w.gsi === 0, 'A the card has the role key and nothing of Google: ' + JSON.stringify(flag && flag.mode || flag));
        await w.close();
      }
    },
    async B() {
      const w = await world({ flag: ON });
      await w.page.waitForSelector('#fakeGoogle');
      ok(!(await seen(w, '#staffIdentityKey')) && !(await seen(w, '#staffIdentitySubmit')) && await seen(w, '#staffGoogleOther'), 'B Google first, the other ways one press away');
      await w.shot('1-sign-in');
      ok(await w.page.evaluate(() => window.__gsi.client_id === 'fixture.apps.googleusercontent.com' && window.__gsi.ux_mode === 'popup'), 'B with our own client id, in a small window');
      const referrer = () => w.page.evaluate(() => document.querySelector('meta[name="referrer"]').content);
      ok(await referrer() === 'strict-origin', 'B Google is told the site’s address (without it Google does not draw the button)');
      await w.page.click('#staffGoogleOther');
      ok(await seen(w, '#staffIdentityKey') && await seen(w, '#staffIdentitySubmit') && await seen(w, '#fakeGoogle'), 'B the other ways open under it');
      await w.shot('2-other-ways');
      await w.page.click('#fakeGoogle');
      ok(await signedIn(w), 'B the app opens');
      const id = await w.id();
      ok(id.key === PASS && id.member.id === BOSS.id && id.role === 'admin', 'B with the personal pass where the role key was');
      ok(await referrer() === 'no-referrer', 'B and nobody is told anything once the card is closed');
      await w.page.reload();
      ok(await signedIn(w) && (await w.id()).key === PASS, 'B a reload keeps it');
      ok(!w.errors.length, 'B no errors ' + w.errors.join(' | '));
      await w.close();
    },
    async C() {
      const w = await world({ flag: ON, phone: true });
      await w.page.waitForSelector('#fakeGoogle');
      await w.page.evaluate(() => { window.__token = 'stranger'; });
      await w.page.click('#fakeGoogle');
      await w.page.waitForSelector('#staffIdentityError:not(:empty)');
      ok(/not on the team list/.test(await w.page.textContent('#staffIdentityError')) && !(await w.id()), 'C an account that is not on the list is told so');
      await w.shot('3-not-on-the-list-phone');
      await w.page.evaluate(() => { window.__token = 'good'; });
      await w.page.click('#fakeGoogle');
      ok(await signedIn(w), 'C and the right account still works');
      await w.close();
    },
    async D() {
      const w = await world({ flag: ON });
      await w.page.click('#staffGoogleOther');
      await w.page.fill('#staffIdentityKey', 'svp_wrong');
      await w.page.click('#staffIdentitySubmit');
      await w.page.waitForSelector('#staffIdentityError:not(:empty)');
      ok(/code does not work/.test(await w.page.textContent('#staffIdentityError')), 'D a wrong code says so');
      await w.page.fill('#staffIdentityKey', CODE);
      await w.page.click('#staffIdentitySubmit');
      ok(await signedIn(w) && (await w.id()).key === PASS, 'D a good code opens the app without a name, and is not what is kept');
      await w.close();
    },
    async I() {
      const w = await world({});
      await w.page.fill('#staffIdentityKey', CODE);
      await w.page.click('#staffIdentitySubmit');
      ok(await signedIn(w) && (await w.id()).key === PASS, 'I with the Google switch off a code still opens the app');
      await w.menu();
      ok(await seen(w, '#staffCodesMenuItem'), 'I and an admin can still see and cancel codes');
      await w.close();
    },
    async E() {
      const w = await world({ flag: ON, gsi: 'blocked' });
      await w.page.waitForSelector('#staffIdentityError:not(:empty)');
      ok(/Google did not open/.test(await w.page.textContent('#staffIdentityError')) && await seen(w, '#staffIdentityKey'), 'E Google blocked: says so and shows the other ways');
      await w.shot('4-google-blocked');
      await w.page.click('#staffIdentityMemberBtn');
      await w.page.click('[data-cc-select-option][data-value="' + BOSS.id + '"]');
      await w.page.fill('#staffIdentityKey', KEY);
      await w.page.click('#staffIdentitySubmit');
      ok(await signedIn(w) && (await w.id()).key === KEY, 'E the role key still works');
      await w.close();
    },
    async F() {
      let w = await world({ flag: PREVIEW, identity: editor });
      await w.menu();
      ok(!(await seen(w, '#staffGoogleMenuItem')) && !(await seen(w, '#staffCodesMenuItem')), 'F preview: somebody else sees nothing of it');
      await w.close();
      w = await world({ flag: PREVIEW, identity: boss(KEY) });
      await w.menu();
      ok(await seen(w, '#staffGoogleMenuItem') && !(await seen(w, '#staffCodesMenuItem')), 'F preview: a listed person is offered Google in the menu');
      await w.shot('5-menu');
      await w.page.click('#staffGoogleMenuItem');
      await w.page.waitForSelector('#fakeGoogle');
      ok(!(await seen(w, '#staffGoogleOther')) && await seen(w, '#staffIdentityCancel'), 'F only Google and Not now');
      await w.shot('6-move-over');
      await w.page.click('#staffIdentityCancel');
      ok((await w.id()).key === KEY, 'F Not now changes nothing');
      await w.menu(); await w.page.click('#staffGoogleMenuItem'); await w.page.click('#fakeGoogle');
      ok(await signedIn(w) && (await w.id()).key === PASS, 'F then Google gives the personal pass');
      await w.menu(); await w.page.click('#staffIdentitySignOut');
      await w.page.waitForSelector('#fakeGoogle');
      ok(true, 'F from then on this browser’s card has the button');
      await w.close();
    },
    async G() {
      const w = await world({ flag: PREVIEW, identity: boss(PASS) });
      await w.menu();
      ok(!(await seen(w, '#staffGoogleMenuItem')), 'G already on Google: not offered again');
      await w.page.click('#staffCodesMenuItem');
      await w.page.waitForSelector('.staff-code-person b');
      ok((await w.page.locator('.staff-code-person b').allTextContents()).join() === [BOSS.name, EDITOR.name].join(), 'G everybody on the team list is there, and no robot');
      await w.page.focus('#staffCodesClose'); await w.page.keyboard.press('Tab');
      ok(await w.page.evaluate(() => document.querySelector('#staffCodesOverlay').contains(document.activeElement)), 'G Tab stays in the window');
      await w.page.click('[aria-label="Make a code for ' + EDITOR.name + '"]');
      await w.page.waitForSelector('#staffCodeFresh');
      ok(await w.page.textContent('.staff-code-person b') === EDITOR.name && await w.page.locator('.staff-code-person').first().locator('.is-code').count() === 1, 'G who has a code comes first');
      ok(await w.page.evaluate(() => document.activeElement.id === 'staffCodeCopy'), 'G Copy is next');
      ok(await w.page.textContent('#staffCodeFresh') === CODE && w.signIn.find(x => x.action === 'code_add').member_id === EDITOR.id, 'G the code is shown, for the person chosen');
      await w.page.click('#staffCodeCopy');
      ok(await w.page.evaluate(() => navigator.clipboard.readText()) === CODE, 'G Copy copies it');
      await w.shot('7-codes');
      await w.page.click('.staff-code-cancel');
      await w.page.waitForSelector('.is-code', { state: 'detached' });
      ok(!(await seen(w, '#staffCodeFresh')), 'G a code cancelled at once is not left to copy');
      await w.page.click('[aria-label="Make a code for ' + EDITOR.name + '"]');
      await w.page.waitForSelector('#staffCodeFresh');
      await w.page.click('#staffCodesClose');
      await w.menu(); await w.page.click('#staffCodesMenuItem');
      await w.page.waitForSelector('.is-code');
      ok(!(await w.page.content()).includes(CODE), 'G opened again, the code is not shown any more');
      await w.page.click('.staff-code-cancel');
      await w.page.waitForSelector('.is-code', { state: 'detached' });
      ok(w.codes.length === 0, 'G Cancel cancels it');
      await w.page.keyboard.press('Escape');
      ok(!(await seen(w, '#staffCodesOverlay')), 'G Escape closes');
      ok(!w.errors.length, 'G no errors ' + w.errors.join(' | '));
      await w.close();
    },
    /* A long team list (owner, 25 Dec 2026: the list of people was cut off and the window scrolled down to nothing). */
    async J() {
      for (const phone of [false, true]) {
        const w = await world({ flag: PREVIEW, identity: boss(PASS), phone, team: 14 });
        await w.page.waitForFunction(() => !document.documentElement.classList.contains('boot-gate') && document.querySelector('#headerMenuButton.is-valid'));
        await w.page.evaluate(() => svCodesOpen());
        await w.page.waitForSelector('.staff-code-person b');
        const at = await w.page.evaluate(() => {
          const card = document.querySelector('.staff-codes-card'), list = document.querySelector('.staff-code-list'), box = e => e.getBoundingClientRect();
          list.scrollTop = 1e6;
          const last = box(list.lastElementChild), l = box(list), c = box(card), close = box(document.querySelector('#staffCodesClose'));
          return { still: card.scrollHeight <= card.clientHeight, gap: Math.round(l.bottom - last.bottom), fits: c.top >= 0 && c.bottom <= innerHeight && close.bottom < c.bottom, wide: list.scrollWidth <= list.clientWidth };
        });
        ok(at.still && at.fits && at.wide && Math.abs(at.gap) <= 2, 'J ' + (phone ? 'phone' : 'desktop') + ': only the list scrolls, to its last person and no further ' + JSON.stringify(at));
        await w.close();
      }
    },
    async H() {
      const w = await world({ flag: ON, identity: boss(PASS), dark: true });
      await w.menu(); await w.page.click('#staffIdentitySignOut');
      await w.page.waitForSelector('#fakeGoogle');
      ok(w.signIn.some(x => x.action === 'sign_out' && x.key === PASS) && !(await w.id()), 'H signing out cancels the pass and forgets it here');
      await w.shot('8-dark');
      await w.close();
    },
    async K() {
      const account = async w => {
        await w.page.click('.pocket-staff-more-btn, .fph-more-btn, [aria-label="More options"]');
        await w.page.waitForSelector('dialog[open] [data-proxy="staffIdentitySignOut"]');
        await w.page.waitForTimeout(300);
        return w.page.locator('dialog[open] :is([data-proxy=staffGoogleMenuItem], [data-proxy=staffCodesMenuItem], [data-proxy=staffIdentitySignOut])').allInnerTexts();
      };
      for (const [flag, who, want] of [[ON, editor, 'Sign in with Google,Sign out'], [ON, boss(PASS), 'Emergency codes,Sign out'], [{ ...ON, mode: 'off' }, editor, 'Sign out'], [PREVIEW, editor, 'Sign out']]) {
        const w = await world({ flag, identity: who, phone: true });
        await w.page.waitForFunction(() => !document.documentElement.classList.contains('boot-gate') && document.querySelector('#headerMenuButton.is-valid'));
        const lines = (await account(w)).map(t => t.trim()).join();
        ok(lines === want, 'K phone menu, switch ' + flag.mode + ', ' + who.role + ': ' + lines);
        if (want.includes(',')) {
          await w.shot('9-phone-menu-' + who.role);
          await w.page.keyboard.press('Escape');
          ok((await account(w)).join() === lines, 'K opened again, each line is there once');
          await w.page.click('dialog[open] [data-proxy="' + (who === editor ? 'staffGoogleMenuItem' : 'staffCodesMenuItem') + '"]');
          await w.page.waitForSelector(who === editor ? '#fakeGoogle' : '.staff-code-person b');
          ok(true, 'K and it opens');
          if (who === editor) { await w.page.click('#fakeGoogle'); ok(await signedIn(w) && (await w.id()).key === PASS, 'K and signing in works from there'); }
        }
        ok(!w.errors.length, 'K no errors ' + w.errors.join(' | '));
        await w.close();
      }
    },
    async L() {
      // Every resize listener is called the moment it is set, on both sides of the phone width: the earliest a resize can reach it.
      const w = await world({ flag: ON, identity: editor, init: () => {
        const add = window.addEventListener, media = window.matchMedia;
        window.__early = [];
        window.addEventListener = function (type, fn, how) {
          add.call(window, type, fn, how);
          if (type !== 'resize' || typeof fn !== 'function') return;
          for (const flip of [true, false]) {
            if (flip) window.matchMedia = q => { const m = media.call(window, q); return { matches: !m.matches, media: q, addEventListener() {}, removeEventListener() {} }; };
            try { fn(new Event('resize')); window.__early.push(''); } catch (e) { window.__early.push(e.message + ' in ' + String(fn).replace(/\s+/g, ' ').slice(0, 90)); }
            window.matchMedia = media;
          }
        };
      } });
      await w.page.waitForFunction(() => document.querySelector('#headerMenuButton.is-valid'));
      const early = await w.page.evaluate(() => window.__early), bad = early.filter(Boolean);
      ok(early.length >= 10 && !bad.length, 'L ' + early.length + ' early resizes, no error ' + [...new Set(bad)].join(' | '));
      await w.close();
    },
  };
  const only = (process.env.ONLY || Object.keys(parts).join('')).split('');
  await Promise.all([0, 1, 2].map(async lane => {
    for (const k of only.filter((_, i) => i % 3 === lane)) await parts[k]().catch(e => { failures++; console.error('FAIL  ' + k + ' ' + e.message.split('\n').slice(0, 3).join(' ')); });
  }));
  await browser.close();
  server.close();
  if (failures) { console.error('google-sign-in-browser: ' + failures + ' failed'); process.exit(1); }
  console.log('google-sign-in-browser: all passed');
})();

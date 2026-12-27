'use strict';
require('./helpers/closed-browser');
/*
 * A renamed client keeps their address, IN A REAL BROWSER, fully offline, with made-up clients (OPEN_REPAIRS 850).
 * One client was created as "Ada Stone" and is called "Stone Studio" now: everything of theirs is saved under adastone,
 * while the name on screen spells stonestudio. "Bea Field" was never renamed. Every card, sample, template and work item
 * here sits under the id, as the live database has it, and nothing at all sits under the new spelling. Proved:
 *   staff  the calendar and Samples show the client's cards: on the first visit after the rename (the page switches
 *          itself once the client list is in), then straight from the first read on every later visit; at the plain
 *          address, at the id, at the new spelling, and on card links written either way; one tab per client, under
 *          today's name; Templates, Workload and Kasper's tab show the client under today's name;
 *          what the page sends for them (a new post, a changed card, the client link, Notify client, templates, filming
 *          plan, brain) carries the id;
 *   client a link with today's name and one made before the rename both open, and open again after a refresh;
 *   a stopped client, archived and so off the client list: their address and their card links still open their calendar,
 *          and they do not count as a current client;
 *   nobody ever sees another client's cards, and once the id is known nothing is read at the new spelling.
 */
const { chromium } = require('playwright');
const { markProductionWriteMocked, seedStaffIdentity } = require('../qa/staff-gate-seed.js');
const site = require('../scripts/pages-site.js');

const ADA = { id: 'adastone', was: 'Ada Stone', name: 'Stone Studio', spells: 'stonestudio', token: 'fixture-token-ada' };
// Stopped and archived: off the client list, cards kept.
const CAL = { id: 'calgone', name: 'Cal Gone' };
const BEA = { id: 'beafield', name: 'Bea Field', token: 'fixture-token-bea' };
const ADMIN = { id: 'qa_admin', name: 'QA Admin', role: 'admin', team: null };
const EDITOR = { id: 'ed-1', native_id: 'nat-ed-1', name: 'editor-1', team: 'video' };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS' };
const FAKE_SUPABASE = 'window.supabase={createClient:function(){return{channel:function(){var ch={on:function(){return ch;},subscribe:function(){return ch;}};return ch;},removeChannel:function(){}};}};';

let passed = 0; const failures = [];
const ok = (c, m) => { if (c) { passed++; console.log('  ok  ' + m); } else { failures.push(m); console.error('FAIL  ' + m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Date().toISOString().slice(0, 10);

const card = (id, client, name, status) => ({ id, client, name, status, video_status: status, graphic_status: status, caption_status: status, order_index: 1,
  updated_at: '2026-12-01T12:00:00.000Z', scheduled_date: today, asset_url: '', thumbnail_url: '', caption: 'A caption.', video_tweaks: '[]', graphic_tweaks: '[]', caption_tweaks: '[]' });
const TABLES = {
  team_members: [Object.assign({ active: true }, ADMIN)],
  calendar_posts: [card('p_ada_1', ADA.id, 'Ada one', 'Kasper Approval'), card('p_ada_2', ADA.id, 'Ada two', 'Client Approval'), card('p_bea_1', BEA.id, 'Bea one', 'Client Approval'), card('p_cal_1', CAL.id, 'Cal one', 'Posted')],
  // A sample says its status only once a work item is behind it.
  sample_reviews: [card('s_ada_1', ADA.id, 'Ada sample one', 'Client Approval'), { ...card('s_ada_2', ADA.id, 'Ada sample two', 'Client Approval'), video_deliverable_id: 'del_s_ada_2' }, { ...card('s_bea_1', BEA.id, 'Bea sample', 'Client Approval'), video_deliverable_id: 'del_s_bea_1' }],
  // Saved before the rename, so the row still carries the name of that day.
  templates: [{ client_slug: ADA.id, updated_at: '2026-12-01T12:00:00.000Z', data: { client_name: ADA.was, thumbnails_canva_link: 'https://example.invalid/ada', thumbnails_canva_link_list: '["https://example.invalid/ada"]' } }],
};
const ONLY = { calendar: ['p_ada_1', 'p_ada_2'], 'sample-reviews': ['s_ada_1', 's_ada_2'] };

async function visitor(browser, base, opt = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  const world = { listDelay: 0, listDown: false, listPlain: false, listServed: 0, reads: [], sent: {}, errors: [] };
  await context.route(url => !url.toString().startsWith(base), async route => {
    const r = route.request(); const u = new URL(r.url()); const p = u.pathname;
    const json = (body, status) => route.fulfill({ status: status || 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    if (/supabase-js/.test(r.url())) return route.fulfill({ status: 200, headers: CORS, contentType: 'application/javascript', body: FAKE_SUPABASE });
    if (u.host === 'docs.google.com') return route.fulfill({ status: 200, headers: CORS, contentType: 'text/csv', body: '' });
    let body = {}; try { body = JSON.parse(r.postData() || '{}'); } catch (e) {}
    const fn = p.startsWith('/functions/v1/') ? p.slice('/functions/v1/'.length) : '';
    if (fn && r.method() === 'POST') (world.sent[fn] || (world.sent[fn] = [])).push(body);
    if (fn === 'key-verify') return json({ ok: true, role: ADMIN.role, member: ADMIN });
    if (fn === 'client-token-verify') {
      // As the live function answers: the token's own client, asked for by id or by today's name.
      const who = [ADA, BEA].find(c => c.token === body.token);
      const asked = String(body.slug || body.client || '');
      if (!who || (asked !== who.id && asked !== who.name.toLowerCase().replace(/[^a-z0-9]/g, ''))) return json({ ok: false, valid: false, allowed: false, strict: true, protocol: 'syncview-client-entry-v1', error: 'fresh_link_required' }, 410);
      return json({ ok: true, valid: true, allowed: true, slug: who.id, view: body.view, strict: true, active: true, display_name: who.name, protocol: 'syncview-client-entry-v1' });
    }
    if (fn === 'analytics-read') {
      if (body.scope !== 'overview') return json({ ok: false }, 503);
      if (world.listDelay) await sleep(world.listDelay);
      if (world.listDown) return json({ ok: false }, 503);
      world.listServed++;
      const at = new Date().toISOString();
      // listPlain: names only, and no word on how old the numbers are, so the page does not keep the answer.
      return json({ ok: true, scope: 'overview', latest_metrics_date: today, receipts: world.listPlain ? {} : { metrics: { created_at: at }, client_profiles: { created_at: at } },
        data: { metrics: { columns: ['client_name', 'date', 'ig_followers'], rows: [[ADA.name, today, '100'], [BEA.name, today, '200']] },
          client_profiles: [ADA, BEA].map(c => ({ slug: world.listPlain ? undefined : c.id, display_name: c.name, social_media_manager: '' })) } });
    }
    if (fn === 'production-write') return json({ ok: false, error: 'fixture_stop' }, 500);   // what was asked is all that counts here
    if (fn === 'client-review-link') return json({ ok: true, token: [ADA, BEA].find(c => c.id === body.client)?.token || '' });
    if (fn === 'templates-save') return json({ ok: true, template: Object.assign({ client_name: body.clientName }, body.patch, { updated_at: new Date().toISOString() }) });
    if (fn === 'filming-plans') return json(r.method() === 'GET' ? { ok: true, plans: [] } : { ok: true, plan: { client_slug: body.clientSlug, client_name: body.clientName, doc_url: body.docUrl, updated_at: new Date().toISOString() } });
    if (fn === 'workload-plan') {
      if (body.action !== 'native_snapshot') return json({ ok: false, error: 'snapshot_cache_unavailable' }, 501);
      const work = { id: 'del_ada_1', linear_id: 'del_ada_1', identifier: 'VID-1', title: 'Ada work', url: 'https://example.invalid/1', source: 'native', active: true, is_sub_issue: true, parent_id: 'del_parent', parent_identifier: 'VID-0',
        due_date: today, status: 'To Do', status_type: 'unstarted', team_key: 'VID', team_name: 'Video', assignee_id: EDITOR.id, assignee_name: EDITOR.name, client_name: ADA.name, sort_order: 1, synced_at: new Date().toISOString(),
        native_client_active: true, native_assignee_eligible: true, native_metadata: { id: 'del_ada_1', client_slug: ADA.id, team: 'video', due_date: today, updated_at: '2026-12-01T12:00:00.000Z', workload_labels_complete: true, workload_labels: [] } };
      const parent = Object.assign({}, work, { id: 'del_parent', linear_id: 'del_parent', identifier: 'VID-0', title: 'Ada batch', is_sub_issue: false, parent_id: null, assignee_id: null, assignee_name: null, native_metadata: undefined });
      return json({ ok: true, contract: 'workload-native-snapshot-v1', complete: true, count: 2, authority: { video: 'syncview', graphics: 'syncview' }, legacy_teams: [], rows: [parent, work], roster: [EDITOR], plans: [{ issue_id: 'del_ada_1', storage_issue_id: 'del_ada_1', client: ADA.id, plan_date: today }] });
    }
    if (p === '/rest/v1/syncview_runtime_flags') {
      const raw = u.searchParams.get('key') || '';
      const everyone = { clients: [ADA.id, BEA.id] };
      const values = { analytics_mirror_read_enabled: { roster: 'database', enabled: true }, prod_authority: { video: 'syncview', graphics: 'syncview' }, client_comment_gateway_enabled: { enabled: true },
        calendar_upsert_ef_clients: everyone, write_ui_reroute_clients: everyone, sample_review_ef_clients: everyone,
        native_intake_epochs: { video: { enabled: true, epoch: 'e1' }, graphics: { enabled: true, epoch: 'e1' } } };
      const keys = raw.startsWith('in.(') ? raw.slice(4, -1).split(',') : [raw.replace(/^eq\./, '')];
      return json(keys.filter(k => Object.hasOwn(values, k)).map(k => ({ key: k, value: values[k] })));
    }
    if (p === '/rest/v1/clients' && u.searchParams.get('active') === 'eq.false') return json(u.searchParams.get('slug') === 'eq.' + CAL.id ? [{ slug: CAL.id, display_name: CAL.name }] : []);
    if (p === '/rest/v1/clients') return json(u.searchParams.get('kind') === 'eq.test' ? [] : [ADA, BEA].map(c => ({ slug: c.id, display_name: c.name, active: true, kind: 'client' })));
    const table = p.startsWith('/rest/v1/') ? p.slice('/rest/v1/'.length) : '';
    if (TABLES[table]) {
      const client = String(u.searchParams.get('client') || '').replace(/^eq\./, '');
      if (client) world.reads.push(table + ' ' + client + (world.listServed ? '' : ' before the list'));
      return json(TABLES[table].filter(row => !client || row.client === client));
    }
    if (table) return json([]);
    if (fn || p.startsWith('/webhook/')) return json({ ok: true });
    return route.abort();
  });
  markProductionWriteMocked(context);   // answered above, never sent
  if (opt.staff !== false) await seedStaffIdentity(context, ADMIN);
  // What this browser remembers from before the rename, put there once (a refresh keeps what the page wrote since).
  await context.addInitScript(memory => { try { if (!localStorage.getItem('fixture_seeded')) { localStorage.setItem('fixture_seeded', '1'); Object.entries(memory).forEach(([k, v]) => localStorage.setItem(k, v)); } } catch (e) {} }, opt.memory || {});
  const page = await context.newPage();
  page.on('pageerror', e => world.errors.push(String(e.message || e).slice(0, 200)));
  const go = async address => { world.reads.length = 0; world.listServed = 0; await page.goto(base + address, { waitUntil: 'domcontentloaded' }); };
  // Whole cards on the Sheet and in Samples, small cards in Month (a card link opens over it).
  const cards = () => page.evaluate(() => [...document.querySelectorAll('#calBody .cal-card[data-pid], #calBody .cal-tile[data-preview-post], #sxrBody .cal-card[data-pid]')].filter(e => !e.classList.contains('is-blank')).map(e => e.dataset.pid || e.dataset.previewPost).sort());
  // The cards on screen, once they are the wanted ones (or whatever is there after a wait).
  const shows = async want => { await page.waitForFunction(w => [...document.querySelectorAll('#calBody .cal-card[data-pid], #calBody .cal-tile[data-preview-post], #sxrBody .cal-card[data-pid]')].filter(e => !e.classList.contains('is-blank')).map(e => e.dataset.pid || e.dataset.previewPost).sort().join() === w, want.join(), { timeout: 15000 }).catch(() => {}); return cards(); };
  const at = () => page.evaluate(() => location.pathname + location.search);
  return { context, page, world, go, cards, shows, at };
}

(async () => {
  const server = await site.pagesServer(site.ROOT);
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const strays = world => world.reads.filter(r => r.includes(ADA.spells));
  const memory = { syncview_shared_client: ADA.name, syncview_calendar_pins: JSON.stringify([ADA.was, ADA.name, BEA.name]) };
  const SCREENS = [['calendar', 'calendar_posts', 'p_ada_2', ['p_bea_1']], ['sample-reviews', 'sample_reviews', 's_ada_2', ['s_bea_1']]];
  try {
    for (const [screen, table, linked, beas] of SCREENS) {
      console.log('--- staff, ' + screen + ' ---');
      const v = await visitor(browser, base, { memory });
      v.world.listDelay = 1500;
      await v.go('/' + screen);
      let got = await v.shows(ONLY[screen]);
      ok(same(got, ONLY[screen]), 'first visit after the rename: the client\'s cards show once the client list is in (' + got + ')');
      const tabs = () => v.page.evaluate(() => [...document.querySelectorAll('.cal-tabs .cal-tab')].map(e => e.querySelector('.cal-tab-name').textContent + (e.classList.contains('active') ? '*' : '')).join(', '));
      ok(/^Stone Studio\*(, Bea Field)?$/.test(await tabs()), 'one tab for the client, under today\'s name (' + await tabs() + ')');
      // The small labels cut a name to its first word, but never a brand's: the picker in the top bar and the status bar.
      const labels = pid => v.page.evaluate(pid => document.getElementById('svClientBadgeLabel').textContent + ' | ' + [...new Set([...document.querySelectorAll('.cal-card[data-pid="' + pid + '"] .cal-fld-substatus-label')].map(e => e.textContent.trim()).filter(t => /Approval/.test(t)))].join(', '), pid);
      ok(await labels(linked) === 'Stone Studio | Stone Studio Approval', 'the small labels say the whole brand name (' + await labels(linked) + ')');

      v.world.listDelay = 6000;
      await v.go('/' + screen);
      got = await v.shows(ONLY[screen]);
      ok(same(got, ONLY[screen]) && !v.world.listServed, 'every later visit: the cards are there before the client list answers (' + got + ')');
      ok(v.world.reads[0] === table + ' ' + ADA.id + ' before the list' && !strays(v.world).length, 'and the first read already asks for the right client (' + v.world.reads.join(' | ') + ')');

      v.world.listDelay = 0;
      await v.page.evaluate(name => svSharedClientPick(name), BEA.name);
      ok(same(await v.shows(beas), beas), 'the other client shows only their own cards (' + await v.cards() + ')');
      ok(await labels(beas[0]) === 'Bea | Bea Approval', 'and their first name on the small labels (' + await labels(beas[0]) + ')');
      await v.page.evaluate(name => svSharedClientPick(name), ADA.name);
      ok(same(await v.shows(ONLY[screen]), ONLY[screen]), 'and back');
      ok(await v.at() === '/' + screen + '/' + ADA.id, 'the address carries the id (' + await v.at() + ')');
      ok(!strays(v.world).length && !v.world.errors.length, 'nothing is read at the new spelling, no page errors ' + strays(v.world).concat(v.world.errors).join(' | '));

      // Every address the client can be asked for at, in this browser and in one that has never seen the list.
      const focused = page => page.evaluate(() => calState.markPid || sxrState.markPid || '');
      for (const [who, w] of [['this browser', v], ['a new browser', null]]) for (const address of [ADA.spells, ADA.id + '/' + linked, ADA.spells + '/' + linked]) {
        const n = w || await visitor(browser, base);
        await n.go('/' + screen + '/' + address);
        got = await n.shows(ONLY[screen]);
        const link = address.includes('/');
        if (link) await n.page.waitForFunction(() => calState.markPid || sxrState.markPid, null, { timeout: 15000 }).catch(() => {});
        ok(same(got, ONLY[screen]) && (!link || await focused(n.page) === linked), who + ', /' + address + ': the client\'s cards' + (link ? ', on the linked one' : '') + ' (' + got + (link ? '; ' + await focused(n.page) : '') + ')');
        ok(!n.world.errors.length, '  no page errors ' + n.world.errors.join(' | '));
        if (!w) await n.context.close();
      }
      await v.context.close();
    }

    console.log('--- staff, a new post and a changed card, on the first visit after the rename ---');
    {
      const v = await visitor(browser, base, { memory });
      const page = v.page;
      const sent = async (fns, wanted) => { for (let i = 0; i < 120; i++) { const hit = fns.flatMap(fn => v.world.sent[fn] || []).find(wanted); if (hit) return hit; await sleep(50); } return {}; };
      await v.go('/calendar');
      await v.shows(ONLY.calendar);
      const caption = page.locator('.cal-card[data-pid="p_ada_2"] textarea.cal-fld-cap');
      await caption.fill('A better caption.');
      await caption.blur();
      const changed = await sent(['calendar-card-write', 'calendar-upsert'], b => b.post && b.post.id === 'p_ada_2');
      ok(changed.client === ADA.id && changed.post.caption === 'A better caption.', 'a changed caption is saved under the id (' + changed.client + ')');
      await page.locator('.cal-card-add').first().click();
      await page.locator('input[name="calNativeBatchChoice"][value="new"]').click({ timeout: 15000 });
      await page.locator('#calNativeBatchName').fill('Ada batch');
      await page.locator('#calNativePostCreate').click();
      const made = await sent(['production-write'], b => b.operation === 'intake_create');
      ok(made.client_slug === ADA.id && made.surface === 'calendar' && (made.items || []).length > 0, 'Create Post makes the post under the id (' + made.client_slug + ', ' + (made.items || []).length + ' work items)');
      const late = strays(v.world).filter(r => !r.endsWith('before the list'));
      ok(!late.length && !v.world.errors.length, 'nothing is read at the new spelling once the list is in, no page errors ' + late.concat(v.world.errors).join(' | '));
      await v.context.close();
    }

    console.log('--- staff, the other screens ---');
    {
      const v = await visitor(browser, base, { memory });
      const page = v.page;
      const lastSent = async (fn, count = 1) => { for (let i = 0; i < 100 && (v.world.sent[fn] || []).length < count; i++) await sleep(50); return (v.world.sent[fn] || []).slice(-1)[0] || {}; };
      await v.go('/calendar');
      await v.shows(ONLY.calendar);
      await page.evaluate(() => calCopyShareLink());
      const link = new URL(await page.evaluate(() => navigator.clipboard.readText()));
      ok((await lastSent('client-review-link')).client === ADA.id && link.searchParams.get('c') === ADA.name && link.searchParams.get('t') === ADA.token, 'the client link: asked for by id, carries today\'s name and this client\'s own key (' + link.search + ')');
      await page.evaluate(() => { notifyClientOpen('calendar'); });
      ok((await lastSent('client-review-alert')).client === ADA.id, 'Notify client asks about this client, by id');
      await page.evaluate(() => { const d = document.getElementById('notifyClientDialog'); if (d && d.open) d.close(); });

      await v.go('/templates/' + encodeURIComponent(ADA.name));
      await page.waitForFunction(() => /example\.invalid\/ada/.test((document.getElementById('content') || {}).innerHTML || ''), null, { timeout: 15000 }).catch(() => {});
      const templates = await page.evaluate(() => ({ chosen: _templatesSelected, link: !!document.querySelector('#content a[href="https://example.invalid/ada"]') }));
      ok(templates.chosen === ADA.name && templates.link, 'Templates: what was saved before the rename shows under today\'s name (' + JSON.stringify(templates) + ')');
      ok((await lastSent('brain')).clientName === ADA.id, 'the brain is asked by id');
      await page.evaluate(() => setTemplatesEditMode(true));
      await page.locator('[data-tpl-link-field="thumbnails_canva_link"] input[data-tpl-link-set="0"]').fill('https://example.invalid/ada-2');
      await page.mouse.click(5, 5);
      const saved = await lastSent('templates-save');
      ok(saved.clientSlug === ADA.id && saved.clientName === ADA.name, 'a template is saved under the id, with today\'s name (' + saved.clientSlug + ', ' + saved.clientName + ')');

      await v.go('/filming-plans');
      await page.waitForFunction(() => typeof currentNav === 'string' && currentNav === 'filming-plans' && !!document.querySelector('.fp-view'), null, { timeout: 15000 });
      await page.waitForFunction(() => wlClientIdsKnown(), null, { timeout: 15000 });
      await page.evaluate(() => _fpToggleAdd());
      await page.locator('#fpAddClient').fill(ADA.name);
      await page.locator('#fpAddDoc').fill('https://example.invalid/plan');
      await page.evaluate(() => _fpSaveNew());
      const plan = await lastSent('filming-plans');
      ok(plan.clientSlug === ADA.id && plan.clientName === ADA.name, 'a filming plan is saved under the id, with today\'s name (' + plan.clientSlug + ', ' + plan.clientName + ')');

      await v.go('/workload');
      const onBoard = () => (wlState.allActiveSubs || []).find(i => i.id === 'del_ada_1');
      await page.waitForFunction(onBoard, null, { timeout: 20000 }).catch(() => {});
      const work = await page.evaluate(() => { const i = (wlState.allActiveSubs || []).find(x => x.id === 'del_ada_1'); return i ? { client: i.clientName, day: wlState.planByIssueId.get(i.id), due: (wlDueWriteRoute(i) || {}).nativeClientSlug } : null; });
      ok(same(work, { client: ADA.name, day: today, due: ADA.id }), 'Workload shows the client\'s work under today\'s name, on its saved day, and lets its due date be changed (' + JSON.stringify(work) + ')');

      await v.go('/kasper');
      await page.waitForFunction(() => { const h = document.getElementById('svReviewStage'); return !!(h && h.shadowRoot && h.shadowRoot.querySelector('.chipp[data-id]')); }, null, { timeout: 20000 }).catch(() => {});
      const kasper = await page.evaluate(() => { const r = (document.getElementById('svReviewStage') || {}).shadowRoot; return { cards: r ? [...r.querySelectorAll('.chipp[data-id]')].map(e => e.dataset.id) : [], text: r ? r.textContent : '', unlisted: !!document.querySelector('[data-kasper-unlisted]') }; });
      ok(kasper.cards.join().includes('p_ada_1') && kasper.text.includes(ADA.name) && !kasper.text.includes(ADA.was) && !kasper.unlisted, 'Kasper\'s tab shows the client\'s card under today\'s name (' + kasper.cards + ')');
      ok(!v.world.errors.length, 'no page errors ' + v.world.errors.join(' | '));
      await v.context.close();
    }

    console.log('--- a browser that knows the client, while the client list cannot be read ---');
    {
      const v = await visitor(browser, base, { memory });
      await v.go('/calendar');
      await v.shows(ONLY.calendar);
      v.world.listDown = true;
      await v.go('/calendar');
      ok(same(await v.shows(ONLY.calendar), ONLY.calendar) && !strays(v.world).length, 'the client\'s cards still show');
      await v.context.close();
    }

    console.log('--- a client list that carries no ids ---');
    {
      const v = await visitor(browser, base, { memory });
      v.world.listPlain = true;
      await v.go('/sample-reviews');
      for (const tab of ['calendar', 'sample-reviews', 'calendar', 'sample-reviews']) {
        await sleep(700);
        await v.page.evaluate(to => navTo(to), tab);
      }
      await sleep(700);
      ok(v.world.listServed === 1 && !v.world.errors.length, 'Samples asks for it once, not at every visit (' + v.world.listServed + ') ' + v.world.errors.join(' | '));
      await v.context.close();
    }

    console.log('--- a stopped client, archived ---');
    for (const [what, address] of [['their address', '/calendar/' + CAL.id], ['a link to one of their cards', '/calendar/' + CAL.id + '/p_cal_1']]) {
      const v = await visitor(browser, base, {});
      await v.go(address);
      for (const visit of ['opens', 'opens again after a refresh']) {
        await v.page.waitForFunction(() => calState.posts.length, null, { timeout: 15000 }).catch(() => {});
        await v.page.waitForFunction(() => Object.keys(clientMap).length, null, { timeout: 15000 }).catch(() => {});
        const got = await v.page.evaluate(() => ({ client: calState.client, posts: calState.posts.map(p => p.id), current: Object.keys(clientMap), told: /Calendar link not opened/.test(document.body.innerText) }));
        ok(got.client === CAL.name && same(got.posts, ['p_cal_1']) && !got.told, what + ' ' + visit + ' (' + JSON.stringify(got) + ')');
        ok(got.current.length === 2 && !got.current.includes(CAL.name), '  and they are not a current client');
        await v.page.reload({ waitUntil: 'domcontentloaded' });
      }
      ok(!v.world.errors.length, '  no page errors ' + v.world.errors.join(' | '));
      await v.context.close();
    }

    console.log('--- the client\'s own link ---');
    const asks = { calendar: ['Ada two'], 'sample-reviews': ['Ada sample one', 'Ada sample two'] };   // what waits for the client's OK
    for (const [view, extra] of [['calendar', {}], ['sample-reviews', { sxr: '1' }]]) {
      const address = (name, token) => '/?' + new URLSearchParams(Object.assign({}, extra, { c: name, v: view, t: token }));
      for (const name of [ADA.name, ADA.was]) {
        const v = await visitor(browser, base, { staff: false });
        await v.go(address(name, ADA.token));
        for (const visit of ['opens', 'opens again after a refresh']) {
          await v.page.waitForFunction(want => want.every(t => document.body.innerText.includes(t)), asks[view], { timeout: 15000 }).catch(() => {});
          const got = await v.page.evaluate(() => ({ client: calState.client || sxrState.client, posts: [...calState.posts, ...sxrState.posts].map(p => p.id).sort(), text: document.body.innerText }));
          ok(got.client === ADA.name && same(got.posts, ONLY[view]) && asks[view].every(t => got.text.includes(t)) && !/Bea/.test(got.text), view + ', "' + name + '": ' + visit + ' on this client\'s cards, under today\'s name (' + got.client + ': ' + got.posts + ')');
          ok(!strays(v.world).length && !v.world.errors.length, '  read under the id only, no page errors ' + v.world.reads.concat(v.world.errors).join(' | '));
          await v.page.reload({ waitUntil: 'domcontentloaded' });
        }
        ok(await v.page.evaluate(() => localStorage.getItem('syncview_client_ids_v1')) === null, '  and leaves nothing about clients in their browser');
        await v.context.close();
      }
      for (const [what, name, token] of [['another client\'s name with this client\'s key', BEA.name, ADA.token], ['this client\'s name with another client\'s key', ADA.name, BEA.token]]) {
        const v = await visitor(browser, base, { staff: false });
        await v.go(address(name, token));
        await sleep(1500);
        const got = await v.page.evaluate(() => ({ posts: calState.posts.length + sxrState.posts.length, text: document.body.innerText }));
        ok(!got.posts && !v.world.reads.length && !/Ada|Bea/.test(got.text), view + ': ' + what + ' opens nothing (' + got.text.replace(/\s+/g, ' ').slice(0, 80) + ')');
        await v.context.close();
      }
    }
  } finally { await browser.close(); server.close(); }
  console.log(failures.length ? `renamed-client-browser: ${failures.length} failed, ${passed} passed` : `renamed-client-browser: ${passed} checks passed`);
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });

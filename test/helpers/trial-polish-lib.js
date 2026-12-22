'use strict';
/*
 * Shared harness for the trial card polish suites (17 Nov feedback: "it's just like four cards inside of one"). Fully
 * offline on docs/syncview-design/tests/lost-work-lib.js, fictional data only. It answers trial-reels from an in-memory
 * card run through the function's own rules (logic.mjs, v2.mjs), so a page action changes what the next read says, and
 * it answers Production's attach so the card's one link moves as it does live.
 *
 * T (the mock's state): enabled, versions (rows as stored), scheduled_at, startOn, calls (every write the page sent).
 * Helpers: T.row(letter, link, extra) builds a stored row; open(w, h) opens the Calendar's list view on card p_t1.
 */
const path = require('path');
const { createEnv, sleep } = require('../../docs/syncview-design/tests/lost-work-lib');

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const LINK = (l) => 'https://f.io/fixture-polish-' + String(l).toLowerCase();
const T0 = '2026-11-10T10:00:00.000Z';

async function createTrialEnv(opts = {}) {
  const L = await import(path.join(__dirname, '..', '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'));
  const V = await import(path.join(__dirname, '..', '..', 'supabase', 'functions', 'trial-reels', 'v2.mjs'));
  const S = await createEnv(opts.engine && opts.engine !== 'chromium' ? { engine: opts.engine } : {});
  const card = S.card('p_t1');
  const vid = S.deliv.find((d) => d.id === 'del_vid_1');
  let n = 0;
  const T = {
    enabled: false, versions: [], scheduled_at: null, startOn: true, calls: [], flags: {},
    // Who sees the Trial reels switch (item 7, trial_reels_switch_staff): undefined is { all: true }, a list is
    // { staff: [...] }, null leaves the flag row missing.
    switchStaff: opts.switchStaff,
    refuse: null,
    row(letter, link, extra) {
      return Object.assign({ id: 'v' + letter + (++n), letter, status: 'waiting', frame_url: link === undefined ? LINK(letter) : link, revision: 0, updated_at: T0,
        post_id: 'p_t1', caption: null, cta: null, thumbnail_url: null, client_pass_at: null, smm_ok_at: null, kasper_ok_at: null, client_ok_at: null, parts: null }, extra || {});
    },
  };
  const mainLink = () => String(vid.file_url || card.asset_url || '');
  // Where a new version's parts start, as the function decides it (v2.mjs startParts; null before item 2 existed).
  const startParts = (first, link) => (typeof V.startParts === 'function'
    ? V.startParts({ first, card, current: { video: link, thumbnail: card.thumbnail_url || '', caption: (card.caption || '') + '|' + (card.cta || '') } }) : null);
  const cardF = () => ({ thumbnail_url: card.thumbnail_url || null, caption: card.caption || null, cta: null });
  const shape = () => {
    const vs = T.versions.map((v) => Object.assign({}, v));
    const base = L.readShape(vs, { client: false, mainLink: mainLink(), cardStatus: null, card: cardF() });
    const sh = Object.assign({ enabled: true, winner_letter: null }, V.readShapeV2(base, vs, { client: false, cardLetter: 'A', card: cardF(), mainLink: mainLink() }));
    sh.scheduled = !!T.scheduled_at; sh.scheduled_at = T.scheduled_at; sh.start_on = T.startOn; sh.swap = null; sh.trial_closed = false;
    sh.gate = V.gate(vs, { cardLetter: 'A', current: Object.fromEntries(vs.map((v) => [v.letter, V.currentValues(v, vs, { card: cardF(), cardLetter: 'A', mainLink: mainLink() })])) });
    return sh;
  };
  const refusal = (route, status, code) => route.fulfill({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: false, error: code }) });
  await S.ctx.route('**/functions/v1/trial-reels', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const b = JSON.parse(r.postData() || '{}');
    const actor = r.headers()['x-syncview-actor'] || '';
    if (!['list', 'list_many', 'read'].includes(b.action)) T.calls.push(Object.assign({ _actor: actor }, b));
    if (T.refuse && T.refuse(b, actor)) return refusal(route, 403, T.refuse(b, actor));
    if (b.action === 'switch_set') {
      T.enabled = b.enabled === true;
      if (T.enabled && !T.versions.length && mainLink()) T.versions.push(T.row('A', mainLink(), { parts: startParts(true, mainLink()) }));
      return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true, enabled: T.enabled }) });
    }
    if (b.action === 'version_add') {
      const a = L.addVersion(T.versions, b.link, mainLink());
      if (a.error) return refusal(route, a.error === 'attach_first' ? 409 : 400, a.error);
      T.versions.push(T.row(a.letter, a.link, { parts: startParts(!T.versions.some((x) => x.status !== 'dropped'), a.link) }));
    } else if (b.action === 'version_link_set') {
      const v = T.versions.find((x) => x.letter === b.letter);
      if (v) v.frame_url = b.link;
    } else if (b.action === 'version_status_set') {
      const r2 = V.statusPatchV2(T.versions, { letter: b.letter, status: b.status, part: b.part, card: cardF(), cardLetter: 'A', mainLink: mainLink() }, new Date().toISOString());
      if (r2 && r2.error) return refusal(route, 409, r2.error);
      const v = T.versions.find((x) => x.letter === b.letter);
      if (v && r2.patch) Object.assign(v, r2.patch);
    } else if (b.action === 'version_fields_set') {
      const v = T.versions.find((x) => x.letter === b.letter);
      if (v) for (const k of ['caption', 'thumbnail_url', 'cta']) if (k in b) v[k] = b[k] || null;
    } else if (b.action === 'versions_import') {
      for (const it of b.items || []) {
        const v = T.versions.find((x) => x.letter === it.letter);
        if (v) v.frame_url = it.link; else T.versions.push(T.row(it.letter, it.link, { parts: startParts(false, it.link) }));
      }
    } else if (b.action === 'version_drop' || b.action === 'version_restore') {
      const v = T.versions.find((x) => x.letter === b.letter);
      if (v) v.status = b.action === 'version_drop' ? 'dropped' : 'waiting';
    }
    const asked = b.clients === 'all' ? ['fixtureclient'] : b.clients || [];   // Kasper's queue asks for every client at once
    if (!T.enabled) {
      const off = b.action === 'list' ? { ok: true, cards: {} } : b.action === 'list_many' ? { ok: true, clients: Object.fromEntries(asked.map((c) => [c, { cards: {} }])) } : { ok: true, enabled: false };
      return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(off) });
    }
    const sh = shape();
    const body = b.action === 'list' ? { ok: true, cards: { p_t1: sh } }
      : b.action === 'list_many' ? { ok: true, clients: Object.fromEntries(asked.map((c) => [c, { cards: c === 'fixtureclient' ? { p_t1: sh } : {} }])) }
        : Object.assign({ ok: true }, sh);
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
  });
  // Production's attach moves the card's one link (the database projects file_url onto the card's asset_url).
  await S.ctx.route('**/functions/v1/production-write', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const b = JSON.parse(r.postData() || '{}');
    if (b.operation !== 'attachment') return route.fallback();
    T.calls.push({ action: 'attach', link: b.file_url });
    vid.file_url = b.file_url; card.asset_url = b.file_url; vid.updated_at = new Date().toISOString();
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true, native_committed: true, row: { id: vid.id, updated_at: vid.updated_at } }) });
  });
  await S.ctx.route('**/rest/v1/syncview_runtime_flags*', (route) => {
    const u = new URL(route.request().url());
    const raw = u.searchParams.get('key') || '';
    const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
    const rows = keys.filter((k) => k !== 'client_comment_gateway_enabled' && k !== 'calendar_card_write_clients')
      .filter((k) => k !== 'trial_reels_switch_staff' || T.switchStaff !== null)
      .map((k) => ({ key: k, value: k in T.flags ? T.flags[k]
        : k === 'trial_reels_switch_staff' ? (T.switchStaff === undefined ? { all: true } : { staff: T.switchStaff })
          : ['trial_reels_pages', 'trial_versions_v2'].includes(k) ? { clients: ['fixtureclient'] }
            : k === 'prod_authority' ? { ...S.authority } : /_clients$/.test(k) ? { clients: ['fixtureclient'] } : { enabled: false } }));
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(rows) });
  });
  const iso = (days) => { const d = new Date(Date.now() + days * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  card.scheduled_date = iso(3);
  vid.file_url = LINK('A'); card.asset_url = LINK('A');

  const open = async (w, h, view) => {
    const page = await S.newPage();
    await page.setViewportSize({ width: w, height: h });
    await S.openCalendar(page);
    await page.evaluate((v) => { if (calState.view !== v) onCalViewChange(v); }, view || 'organizer');
    await sleep(1500);
    if (!view || view === 'organizer') {
      const listBtn = await page.$('[data-thumb-display="list"]');
      if (listBtn) { await listBtn.click(); await sleep(800); }
    }
    await page.waitForFunction(() => !!document.querySelector('.cal-card[data-pid="p_t1"] .cal-link-field'), null, { timeout: 15000 }).catch(() => {});
    await sleep(600);
    return page;
  };
  // Every element inside the card that is cut off: text wider than its box with hidden overflow, or poking out of the card.
  const cropped = (page) => page.evaluate(() => {
    const c = document.querySelector('.cal-card[data-pid="p_t1"]');
    if (!c) return ['no card'];
    const cr = c.getBoundingClientRect(), out = [];
    c.querySelectorAll('.trl-v2 *, .trl-main *, .trl-tabs *, .cal-card-substatus-row *').forEach((el) => {
      if (!el.getClientRects().length) return;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || el.closest('[hidden]')) return;
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      const txt = (el.textContent || '').trim().slice(0, 40);
      if (el.scrollWidth > el.clientWidth + 1 && /hidden|clip/.test(cs.overflow + cs.overflowX) && txt && !el.matches('input,textarea')) out.push('cut: ' + txt);
      if (r.right > cr.right + 1 || r.left < cr.left - 1) out.push('outside: ' + txt);
    });
    return [...new Set(out)];
  });
  return { S, T, V, L, card, vid, LINK, open, sleep, cropped, mainLink };
}

module.exports = { createTrialEnv, LINK, sleep };

'use strict';
/*
 * Shared harness for the Trialcheck suites (audit of 19 Nov 2026, OPEN_REPAIRS entry of the same name). Fully offline,
 * fictional data only: the built index.html is served locally (docs/syncview-design/tests/lost-work-lib.js) and the
 * trial-reels function is answered by its own rule modules (logic.mjs, v2.mjs), joined into one model so a v2 trial
 * card can be taken from switch on to its winner: switch_set, version_add, versions_import, the field, link and status
 * writes, schedule, trial_start, the swap (swap_begin, swap_step, winner_set, winner_undo, swap_putback), trial_end.
 * staffEnv(opts) opens the staff Calendar on card p_t1; M is the model (versions, sw, calls, refuse).
 */
const path = require('path');
const fs = require('fs');
const REPO = path.join(__dirname, '..', '..');
const { createEnv, sleep } = require(path.join(REPO, 'docs/syncview-design/tests/lost-work-lib'));
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const PNG1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const POSTER = fs.readFileSync(path.join(REPO, 'test/fixtures/frameio-viewer-poster-vertical.png'));
const LINK = (l) => 'https://f.io/fixture-walk-' + String(l).toLowerCase();

async function rules() {
  const L = await import(path.join(REPO, 'supabase/functions/trial-reels/logic.mjs'));
  const V = await import(path.join(REPO, 'supabase/functions/trial-reels/v2.mjs'));
  return { L, V };
}

/* The trial model and its request handler. card() and mainLink() read the fixture card; setMain(link) moves its link. */
function trialModel({ L, V }, io) {
  let n = 0;
  const M = {
    enabled: false, versions: [], calls: [], refuse: null, delay: 0, startOn: true,
    sw: { rules: 'v2', card_letter: 'A', scheduled_at: null, trial_closed_at: null, winner_letter: null, swap_record: null, swap_count: 0 },
    row(letter, link, extra) {
      return Object.assign({ id: 'v' + letter + (++n), letter, status: 'waiting', frame_url: link === undefined ? LINK(letter) : link, revision: 0, updated_at: new Date().toISOString(),
        post_id: io.postId, caption: null, cta: null, thumbnail_url: null, client_pass_at: null, smm_ok_at: null, kasper_ok_at: null, client_ok_at: null,
        change_by: null, change_note: null, change_at: null, change_part: null, trial_ends_at: null, parts: null }, extra || {});
    },
  };
  const cardF = () => { const c = io.card(); return { thumbnail_url: c.thumbnail_url || null, caption: c.caption || null, cta: c.cta || null }; };
  const CL = () => M.sw.card_letter || 'A';
  const current = () => Object.fromEntries(M.versions.map((v) => [v.letter, V.currentValues(v, M.versions, { card: cardF(), cardLetter: CL(), mainLink: io.mainLink() })]));
  const startParts = (first, link) => { const c = io.card(); return V.startParts({ first, card: c, current: { video: link, thumbnail: c.thumbnail_url || '', caption: (c.caption || '') + '|' + (c.cta || '') } }); };
  M.shape = (client) => {
    const vs = M.versions.map((v) => Object.assign({}, v));
    const base = L.readShape(vs, { client: !!client, mainLink: io.mainLink(), cardStatus: null, card: cardF() });
    const out = Object.assign({ enabled: true }, V.readShapeV2(base, vs, { client: !!client, cardLetter: CL(), card: cardF(), mainLink: io.mainLink() }));
    out.winner_letter = M.sw.winner_letter || null;
    out.scheduled = V.isScheduled(M.sw, io.card());
    out.rules = 'v2'; out.card_letter = CL();
    if (!client) {
      out.gate = V.gate(vs, { cardLetter: CL(), current: current() });
      out.scheduled_at = M.sw.scheduled_at || null; out.trial_closed = !!M.sw.trial_closed_at; out.start_on = M.startOn;
      const rec = M.sw.swap_record;
      out.swap = rec ? Object.assign({}, rec, { stalled: V.swapStalled(rec, Date.now()) }) : null;
      out.swap_count = M.sw.swap_count || 0;
      out.settle_due = V.settleDue(vs, M.sw);
      // The urgent ping to Kasper (OPEN_REPAIRS 738), as the function's shapeFor answers it. M.noPing: a function from before it.
      if (!M.sw.winner_letter && !M.noPing) out.kasper_ping = V.kasperPingRead(M.sw.kasper_ping, vs, { cardLetter: CL(), current: current() });
    }
    return out;
  };
  /* The placement push (the function's reconcile): the card's video and thumbnail columns follow the versions. */
  M.reconcile = () => {
    const c = io.card();
    for (const [comp, col] of [['video', 'video_status'], ['graphic', 'graphic_status']]) {
      const w = V.routeStatusFor(M.versions, { component: comp, winner_letter: M.sw.winner_letter, scheduled_at: M.sw.scheduled_at, card_letter: CL(), current: current() });
      if (w && c[col] !== w) { c[col] = w; c[col + '_at'] = new Date().toISOString(); c.updated_at = new Date().toISOString(); }
    }
  };
  const apply = (changes) => { for (const ch of changes || []) { const v = M.versions.find((x) => x.id === ch.id || x.letter === ch.letter); if (v && ch.patch) { Object.assign(v, ch.patch); v.updated_at = new Date().toISOString(); } } };
  M.handle = async (route, mode) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const b = JSON.parse(r.postData() || '{}');
    const client = mode === 'client';
    const reply = (obj, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(obj) });
    const refuse = (status, error, extra) => reply(Object.assign({ ok: false, error }, extra || {}), status);
    const READS = ['list', 'list_many', 'read'];
    if (!READS.includes(b.action)) M.calls.push(Object.assign({ _mode: mode || 'staff' }, b));
    if (M.delay && !READS.includes(b.action)) await sleep(M.delay);
    if (M.refuse) { const x = M.refuse(b, mode); if (x) return refuse(x.status || 409, x.error || x, x.extra); }
    const now = new Date().toISOString();
    const vs = M.versions, sw = M.sw;
    const letter = String(b.letter || '').toUpperCase().slice(0, 1);
    const listBody = () => (M.enabled ? { [io.postId]: M.shape(client) } : {});
    if (b.action === 'list') return reply({ ok: true, cards: listBody() });
    // Kasper's queue asks for every client at once ('all'); other pages name theirs.
    if (b.action === 'list_many') return reply({ ok: true, clients: Object.fromEntries((b.clients === 'all' ? [io.slug] : b.clients || []).map((c) => [c, { cards: c === io.slug ? listBody() : {} }])) });
    if (V.swapPending(sw) && !['read', 'swap_step', 'swap_putback', 'swap_finish', 'winner_set', 'winner_undo'].includes(b.action)
      && !(b.action === 'switch_set' && b.attempt_id === sw.swap_record.attempt_id)) return refuse(409, 'swap_in_progress');
    if (b.action === 'switch_set') {
      const enabled = b.enabled === true;
      if (enabled && !M.enabled && (io.card().video_status === 'Posted' || sw.winner_letter)) return refuse(409, sw.winner_letter ? 'winner_picked' : 'card_posted');
      if (!enabled && b.attempt_id && sw.swap_record) { sw.card_letter = sw.swap_record.target; sw.swap_record = Object.assign({}, sw.swap_record, { state: 'done' }); }
      M.enabled = enabled;
      if (enabled && !vs.length && io.mainLink()) vs.push(M.row('A', io.mainLink(), { parts: startParts(true, io.mainLink()) }));
      return reply({ ok: true, enabled });
    }
    if (b.action === 'read' && !M.enabled) return reply({ ok: true, enabled: false });
    if (!M.enabled) return refuse(409, 'trial_reels_off');
    const done = (changed, extra) => { M.reconcile(); return reply(Object.assign({ ok: true, changed: changed || [], winner_letter: sw.winner_letter || null }, extra || {}, M.shape(client))); };
    if (b.action === 'read') {
      const out = Object.assign({ ok: true, enabled: true }, M.shape(client));
      if (!client) { out.video_deliverable_id = io.card().video_deliverable_id || null; out.graphic_deliverable_id = io.card().graphic_deliverable_id || null;
        if (b.probe === true) out.link_states = Object.fromEntries(vs.map((v) => [v.letter, { state: v.frame_url ? 'available' : 'missing', http_status: 200 }])); }
      return reply(out);
    }
    if (b.action === 'kasper_ping') {
      if (M.noPing) return refuse(400, 'unknown_action');
      if (sw.winner_letter) return refuse(409, 'winner_picked');
      const res = V.kasperPingMark(vs, { by: b.by, now, cardLetter: CL(), current: current() });
      if (res.error) return refuse(409, res.error);
      sw.kasper_ping = res.mark;
      return done([]);
    }
    if (b.action === 'schedule' || b.action === 'unschedule') {
      const res = V.scheduleCheckV2(vs, { schedule: b.action === 'schedule', sw, card: io.card(), cardLetter: CL(), current: current(), now });
      if (res.error) return refuse(409, res.error, res.gate ? { gate: res.gate } : null);
      Object.assign(sw, res.patch || {});
      return done([]);
    }
    if (b.action === 'trial_start') {
      if (!M.startOn) return refuse(409, 'start_off');
      if (io.card().video_status === 'Posted') return refuse(409, 'card_posted');
      const res = V.trialStartPatchesV2(vs, { now, cardLetter: CL(), current: current(), closed: !!sw.trial_closed_at });
      if (res.error) return refuse(409, res.error, res.gate ? { gate: res.gate } : null);
      apply(res.patches); if (!sw.scheduled_at) sw.scheduled_at = now;
      return done(res.patches.map((c) => c.letter));
    }
    if (b.action === 'swap_begin') {
      const res = V.swapBeginCheck(vs, sw, { direction: String(b.direction || '').toLowerCase(), letter, attemptId: b.attempt_id, by: 'walk', now, cardLetter: CL(), current: current() });
      if (res.error) return refuse(409, res.error, res.part || res.letter ? { part: res.part || null, letter: res.letter || null } : null);
      sw.swap_record = res.record;
      if (b.direction !== 'clear') { const to = b.direction === 'settle' ? 'A' : CL(); const f = V.fileCardFieldsPatch(vs, to, cardF()); const v = vs.find((x) => x.letter === to); if (f && v) Object.assign(v, f); sw.swap_record = Object.assign({}, res.record, { steps_done: ['fields_filed'] }); }
      return reply(Object.assign({ ok: true, changed: [], winner_letter: sw.winner_letter || null }, M.shape(false)));
    }
    const rec = sw.swap_record;
    const sameAttempt = () => rec && rec.state === 'pending' && rec.attempt_id === b.attempt_id;
    if (b.action === 'swap_step') {
      if (!sameAttempt()) return refuse(409, 'attempt_not_current');
      sw.swap_record = Object.assign({}, rec, { steps_done: [...new Set([...(rec.steps_done || []), b.step])], progress_at: now });
      return reply(Object.assign({ ok: true, changed: [] }, M.shape(false)));
    }
    if (b.action === 'swap_finish') {
      if (!sameAttempt() || !['drop', 'settle'].includes(rec.direction)) return refuse(409, 'attempt_not_current');
      if (rec.direction === 'drop') { const old = vs.find((x) => x.letter === rec.dropping); if (old) old.status = 'dropped'; sw.card_letter = rec.target; }
      sw.swap_record = Object.assign({}, rec, { state: 'done', done_at: now });
      return done([]);
    }
    if (b.action === 'swap_putback') {
      if (!sameAttempt()) return refuse(409, 'attempt_not_current');
      sw.swap_record = Object.assign({}, rec, { state: 'done', direction: rec.direction === 'pick' ? 'put_back' : rec.direction, done_at: now });
      return reply(Object.assign({ ok: true, changed: [] }, M.shape(false)));
    }
    if (b.action === 'trial_end') {
      const res = V.endTrialPatchesV2(vs);
      if (res.error) return refuse(409, res.error);
      apply(res.patches); sw.trial_closed_at = now;
      return done([]);
    }
    if (b.action === 'winner_set' || b.action === 'winner_undo') {
      const want = b.action === 'winner_set' ? 'pick' : 'clear';
      if (!sameAttempt() || rec.direction !== want) return refuse(409, 'attempt_not_current');
      const ch = b.action === 'winner_set' ? V.winnerPatchesV2(vs, rec.target) : V.clearPatchesV2(vs);
      apply(ch);
      if (b.action === 'winner_set') Object.assign(sw, { winner_letter: rec.target, card_letter: rec.target });
      else Object.assign(sw, { winner_letter: null, card_letter: (rec.before || {}).card_letter || 'A', scheduled_at: null, trial_closed_at: null });
      sw.swap_count = (sw.swap_count || 0) + 1;
      sw.swap_record = Object.assign({}, rec, { state: 'done', done_at: now });
      const c = io.card();
      // The pick's and the Clear's own reconcile: Posted after a pick, the column from before Schedule after Clear.
      if (b.action === 'winner_set') Object.assign(c, { video_status: 'Posted', graphic_status: 'Posted', caption_status: 'Posted', status: 'Posted', updated_at: now });
      else { Object.assign(c, { caption_status: 'For SMM Approval', status: 'For SMM Approval', updated_at: now }); M.reconcile(); }
      return reply(Object.assign({ ok: true, changed: ch.map((x) => x.letter), winner_letter: sw.winner_letter || null }, M.shape(false)));
    }
    if (b.action === 'version_add') {
      const a = L.addVersion(vs, b.link, io.mainLink());
      if (a.error || !a.letter) return refuse(a.error === 'attach_first' ? 409 : 400, a.error || 'version_has_no_link');
      if (!V.V2_LETTERS.includes(a.letter)) return refuse(400, 'no_letter_left_v2');
      vs.push(M.row(a.letter, a.link, { parts: startParts(!vs.some((x) => x.status !== 'dropped'), a.link) }));
      return done([a.letter]);
    }
    if (b.action === 'versions_import') {
      if ((b.items || []).some((it) => !V.V2_LETTERS.includes(String(it && it.letter)))) return refuse(400, 'letter_invalid');
      const plan = L.importPlan(vs, b.items, io.mainLink());
      if (plan.error) return refuse(['attach_first', 'version_is_card'].includes(plan.error) ? 409 : 400, plan.error);
      let updates = plan.updates || [];
      const u2 = V.linkUpdatesV2(vs, updates, CL());
      if (u2.error) return refuse(400, u2.error);
      apply(u2.updates || []);
      const noneLive = !vs.some((x) => x.status !== 'dropped');
      (plan.inserts || []).forEach((x, i) => vs.push(M.row(x.letter, x.link, { parts: startParts(noneLive && i === 0, x.link) })));
      return done([...(u2.updates || []), ...(plan.inserts || [])].map((c) => c.letter), { restarted: plan.replacesAnswered || [] });
    }
    const v = vs.find((x) => x.letter === letter);
    if (b.expected_revision !== undefined && v) { const bad = V.revisionCheck(v, b.expected_revision, { v2: true }); if (bad) return refuse(bad === 'conflict' ? 409 : 400, bad === 'conflict' && client ? 'version_moved' : bad); }
    const scheduledNow = !!sw.scheduled_at || ['Scheduled', 'Posted'].includes(io.card().video_status);
    const part = L.changePart(b.part).part || null;
    let res = null, changes = [], extra = {};
    if (b.action === 'answer') {
      const stage = client ? 'client' : String(b.stage || '').toLowerCase();
      const kind = String(b.kind || '').toLowerCase();
      if (client && scheduledNow) { const no = V.scheduledClientRefusal(vs, { kind, letter, part, cardLetter: CL() }); if (no) return refuse(409, no); }
      // The client's own words in the caption, approved with the edit that made them.
      res = client && b.edited_from !== undefined ? V.editedApprovePatchV2(vs, { letter, from: b.edited_from, to: b.edited_to, expected: b.expected, card: cardF(), cardLetter: CL() }, now)
        : V.answerPatchesV2(vs, { stage, kind, letter, note: b.note, part, toClient: b.to_client === true, needsClient: scheduledNow ? b.needs_client === true : true, card: cardF(), cardLetter: CL(), mainLink: io.mainLink() }, now);
      if (res.error) return refuse(['value_changed', 'change_open'].includes(res.error) && b.edited_from !== undefined ? 409 : 400, res.error);
      changes = res.patches;
    } else if (b.action === 'change_withdraw') {
      res = V.withdrawPatchV2(vs, { letter, part: part || 'video', note: b.note == null ? null : String(b.note), by: client ? 'client' : 'staff', cardLetter: CL() });
      if (res.error) return refuse(res.error === 'not_yours' ? 403 : 409, res.error);
      changes = [{ id: v.id, letter, patch: res.patch }];
    } else if (b.action === 'version_status_set') {
      res = V.statusPatchV2(vs, { letter, status: b.status, part, card: cardF(), cardLetter: CL(), mainLink: io.mainLink(), needsClient: scheduledNow ? b.needs_client === true : true }, now);
      if (res.error) return refuse(400, res.error);
      changes = [{ id: v.id, letter, patch: res.patch }];
    } else if (b.action === 'version_fields_set') {
      res = V.fieldsPatchV2(vs, { letter, thumbnail_url: b.thumbnail_url, caption: b.caption, cta: b.cta, cardLetter: CL() });
      if (res.error) return refuse(res.error === 'version_is_card' ? 409 : 400, res.error);
      if (res.patch) changes = [{ id: v.id, letter, patch: res.patch }];
      extra = { restarted: !!res.restarted };
    } else if (b.action === 'version_link_set') {
      let r1 = L.linkPatch(vs, letter, b.link, io.mainLink());
      if (!r1.error || (r1.error === 'version_on_trial' && v && v.status === 'on trial')) {
        const c = L.cleanLink(b.link);
        if (c.error) return refuse(400, c.error);
        r1 = V.linkPatchV2(vs, letter, c.link || '', { cardLetter: CL() });
      }
      if (r1.error) return refuse(r1.error === 'attach_first' ? 409 : 400, r1.error);
      if (r1.patch) changes = [{ id: v.id, letter, patch: r1.patch }];
      extra = { restarted: !!r1.restarted };
    } else if (b.action === 'version_drop' || b.action === 'version_restore') {
      if (!v) return refuse(400, 'version_not_found');
      if (b.action === 'version_restore') res = V.restorePatchV2(vs, letter, { cardLetter: CL() });
      else if (['winner', 'lost'].includes(v.status)) res = { error: 'version_on_trial' };
      else if (v.status === 'dropped') res = { patch: null };
      else if (letter === CL()) res = { error: 'version_is_card' };
      else if (!vs.some((x) => x.letter !== letter && x.status !== 'dropped')) res = { error: 'last_live_version' };
      else res = { patch: { status: 'dropped' } };
      if (res.error) return refuse(['attach_first', 'version_is_card'].includes(res.error) ? 409 : 400, res.error);
      if (res.patch) changes = [{ id: v.id, letter, patch: res.patch }];
    } else if (b.action === 'version_new_cut') {
      res = V.newCutPatchV2(vs, letter, String(b.part || 'video').toLowerCase(), { cardLetter: CL() });
      if (res.error || !res.patch) return refuse(400, res.error || 'version_not_change_asked');
      changes = [{ id: v.id, letter, patch: res.patch }];
    } else return refuse(400, 'unknown_action');
    apply(changes);
    return done(changes.map((c) => c.letter), extra);
  };
  return M;
}

/* The staff walk environment: the Calendar, Production and review boards of one fixture client, one card (p_t1). */
async function staffEnv(opts = {}) {
  const R = await rules();
  const S = await createEnv(Object.assign({ cardWrite: false }, opts.engine && opts.engine !== 'chromium' ? { engine: opts.engine } : {}));
  const card = S.card('p_t1');
  const vid = S.deliv.find((d) => d.id === 'del_vid_1');
  const iso = (days) => { const d = new Date(Date.now() + days * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  card.scheduled_date = iso(3); card.thumbnail_url = 'https://e.example/fixture-card-thumb.jpg'; card.cta = '';
  vid.file_url = opts.noLink ? '' : LINK('A'); card.asset_url = opts.noLink ? '' : LINK('A');
  const io = { postId: 'p_t1', slug: 'fixtureclient', card: () => card, mainLink: () => String(vid.file_url || card.asset_url || '') };
  const M = trialModel(R, io);
  const flags = Object.assign({ trial_reels_switch_staff: { all: true } }, opts.flags || {});
  await S.ctx.route('**/functions/v1/trial-reels', (route) => M.handle(route, 'staff'));
  M.attach = [];
  await S.ctx.route('**/functions/v1/production-write{,?*}', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    let b = {}; try { b = JSON.parse(r.postData() || '{}'); } catch (e) {}
    if (b.action === 'asset_access_read') {
      const file = b.id === 'del_vid_1' ? io.mainLink() : null;
      return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true, complete: true, id: b.id, client_slug: b.client_slug, team: 'video', assets: [
        { slot: 'filming_plan', state: 'missing', url: null }, { slot: 'raw_footage', state: 'missing', url: null }, { slot: 'delivery_folder', state: 'missing', url: null },
        { slot: 'deliverable_file', state: file ? 'available' : 'missing', url: file, http_status: file ? 200 : undefined }] }) });
    }
    if (b.operation !== 'attachment') return route.fallback();
    M.attach.push(b.file_url);
    vid.file_url = b.file_url; card.asset_url = b.file_url; vid.updated_at = new Date().toISOString();
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ ok: true, native_committed: true, row: { id: vid.id, updated_at: vid.updated_at } }) });
  });
  await S.ctx.route('**/rest/v1/syncview_runtime_flags*', (route) => {
    const u = new URL(route.request().url());
    const raw = u.searchParams.get('key') || '';
    const keys = /^in\.\(/.test(raw) ? raw.replace(/^in\.\(/, '').replace(/\)$/, '').split(',') : [raw.replace(/^eq\./, '')];
    const rows = keys.filter((k) => k !== 'client_comment_gateway_enabled' && k !== 'calendar_card_write_clients' && flags[k] !== null)
      .map((k) => ({ key: k, value: k in flags ? flags[k]
        : ['trial_reels_pages', 'trial_versions_v2', 'trial_versions_v2_start'].includes(k) ? { clients: ['fixtureclient'] }
          : k === 'prod_authority' ? { ...S.authority } : /_clients$/.test(k) ? { clients: ['fixtureclient'] } : { enabled: false } }));
    return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(rows) });
  });
  await S.ctx.route('https://e.example/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', headers: CORS, body: POSTER }));
  // Caption generation and the Frame folder list, as the repo's suites answer them.
  const G = { posts: [], jobs: [], caption: 'A generated caption for this version, fixture.' };
  const send = (route, body, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
  await S.ctx.route('**/functions/v1/caption-generate*', (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    if (r.method() === 'GET') return send(route, { ok: true, client: 'fixtureclient', options: [] });
    const b = JSON.parse(r.postData() || '{}');
    G.posts.push(b);
    G.jobs.push({ jobId: b.jobId, status: 'done', stage: 'done', caption: G.caption, error: '', updated_at: new Date().toISOString() });
    return send(route, { ok: true, accepted: true, jobId: b.jobId, version: b.version });
  });
  await S.ctx.route('**/functions/v1/caption-jobs*', (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    if (r.method() === 'POST') return send(route, { ok: true });
    return send(route, { ok: true, jobs: G.jobs });
  });
  await S.ctx.route('**/rest/v1/caption_prompts*', (route) => send(route, [{ client_slug: 'fixtureclient', prompt: 'A fictional prompt.' }]));
  const F = { lists: [], fail: null, videos: ['Hook A.mp4', 'Hook B.mp4', 'Hook C.mp4', 'Hook D final v2.mp4'].map((name, i) => ({ file_id: 'fx' + i, name, duration_seconds: 21 + i, link: 'https://f.io/fixture-folder-' + i, thumbnail_url: 'https://e.example/fx' + i + '.jpg', processing: false })) };
  await S.ctx.route('**/functions/v1/frameio-view', (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS, body: '' });
    const b = JSON.parse(r.postData() || '{}');
    F.lists.push(b);
    if (b.part !== 'list') return send(route, { ok: false, error: 'not_available' }, 404);
    if (F.fail) return send(route, { ok: false, error: F.fail, message: 'This share is switched off in Frame. Fixture message.' }, 404);
    return send(route, { ok: true, name: 'Fixture folder', videos: F.videos, truncated: false, open_url: 'https://f.io/fixture-share', fetched_at: new Date().toISOString() });
  });
  const errors = [];
  const open = async (w, h, view) => {
    const page = await S.newPage();
    page.on('pageerror', (e) => errors.push(String(e && e.message || e).slice(0, 300)));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|^Failed to preconnect to /.test(m.text())) errors.push('console: ' + m.text().slice(0, 300)); });
    await page.setViewportSize({ width: w, height: h });
    await S.openCalendar(page);
    if (view && view !== 'organizer') { await page.evaluate((v) => { if (calState.view !== v) onCalViewChange(v); }, view); await sleep(1500); }
    else if (w >= 600) { const listBtn = await page.$('[data-thumb-display="list"]'); if (listBtn) { await listBtn.click(); await sleep(800); } }
    await sleep(900);
    return page;
  };
  return { S, M, G, F, R, card, vid, io, open, errors, LINK, iso, flags };
}

/* The visible copy of the card, as words. */
const cardText = (page, pid) => page.evaluate((id) => { const cs = [...document.querySelectorAll('.cal-card[data-pid="' + id + '"]')].filter((c) => c.offsetParent); const c = cs[cs.length - 1]; return c ? c.innerText.replace(/\s+/g, ' ').trim() : '(no card)'; }, pid || 'p_t1');
const seen = (page) => page.evaluate(() => {
  const vis = (el) => !!(el && el.getClientRects().length);
  const ov = document.getElementById('confirmOverlay');
  return { modal: ov && ov.classList.contains('active') ? { title: (document.getElementById('confirmTitle') || {}).textContent, text: (document.getElementById('confirmMsg') || {}).textContent, yes: (document.getElementById('confirmYes') || {}).textContent, no: (document.getElementById('confirmNo') || {}).textContent } : null,
    menu: [...document.querySelectorAll('.cal-fld-status-menu, .trl-strip-pop, .trl-pop')].filter(vis).map((m) => m.innerText.replace(/\s+/g, ' ').trim().slice(0, 400)),
    seen: (window.__seen || []).slice(-6), wide: document.documentElement.scrollWidth > window.innerWidth + 1 };
});
/* Seed versions straight into the model (as if added earlier); approved: every part approved by all three. */
function seed(E, letters, o) {
  o = o || {};
  E.M.enabled = true;
  const now = new Date().toISOString();
  const okP = () => Object.assign(E.R.V.emptyPart(), { smm_ok_at: now, kasper_ok_at: now, client_ok_at: now });
  E.M.versions = letters.map((l, i) => E.M.row(l, LINK(l), { parts: o.approved ? { video: okP(), thumbnail: okP(), caption: okP() }
    : E.R.V.startParts({ first: i === 0, card: E.card, current: { video: LINK(l), thumbnail: E.card.thumbnail_url, caption: (E.card.caption || '') + '|' } }) }));
}
module.exports = { rules, trialModel, staffEnv, seed, cardText, seen, sleep, LINK, CORS, REPO, POSTER, PNG1 };

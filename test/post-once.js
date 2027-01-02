'use strict';
// One press, one post (repairs/2026-12-24-approved-to-published.md). Each case below was first made to happen on a private
// copy with a stand-in for Post For Me: an answer that got lost made a second post, a cancelled post ended as Posted, and
// "Facebook didn't go out, Try again" sent the Instagram again. The real function code against fakes; no network.
const path = require('path');
const { fakePostForMe, fakeQueueTable } = require('./helpers/tiktok-upload-fakes.js');
const at = (p) => path.join(__dirname, '..', 'supabase', 'functions', p);
let failed = 0, passed = 0;
const same = (a, b, name) => { const good = JSON.stringify(a) === JSON.stringify(b); if (good) passed++; else failed++; console.log((good ? 'ok   ' : 'FAIL ') + name + (good ? '' : '\n       got  ' + JSON.stringify(a) + '\n       want ' + JSON.stringify(b))); };
const ACCOUNT = 'spc_fixtureTiktok01', H = 3600000;

(async () => {
  const O = await import(at('_shared/pfm-once.mjs')), U = await import(at('_shared/card-upload.mjs'));
  const T = await import(at('_shared/tiktok-settle.mjs')), I = await import(at('_shared/instagram-settle.mjs'));
  const C = await import(at('tiktok-upload-cancel/logic.mjs'));
  const { handleTiktokUpload } = await import(at('tiktok-upload/handler.mjs'));
  const now = Date.now(), ago = (h) => new Date(now - h * H).toISOString(), NOW = ago(0);

  // --- 1. The TikTok function, from the press to the queue's Retry.
  const setup = () => {
    const pfm = fakePostForMe({ accounts: { [ACCOUNT]: 'tiktok' } });
    const store = fakeQueueTable({ profiles: [{ slug: 'fixturea', display_name: 'Fixture A', postforme_account_id: ACCOUNT }] });
    const waits = [], clock = { at: now };
    const call = (body) => handleTiktokUpload({ body, role: 'smm', actor: 'QA', pfm, store, readSheet: async () => null, now: () => clock.at, sleep: async (ms) => { waits.push(ms); } });
    const create = (over) => call({ action: 'create', clientName: 'Fixture A', socialAccountId: ACCOUNT, title: 'Hi', mediaUrl: 'https://data.postforme.dev/v/1', timezone: 'UTC', idempotencyKey: 'k1', options: { privacy_level: 'PUBLIC_TO_EVERYONE', post_mode: 'DIRECT_POST' }, ...over });
    const tries = () => pfm.calls.filter((c) => c.method === 'POST' && c.path === '/social-posts').length;
    return { pfm, store, call, create, tries, waits, clock, made: () => Object.keys(pfm.posts).length };
  };
  {
    const w = setup(); w.pfm.mode = 'answer_lost';
    const r = await w.create();
    same([r.body.ok, r.body.row.status, w.store.table.get('k1').upload_post_id, w.made()], [true, 'processing', 'sp_fixture_1', 1], 'taken, but the answer got lost: the post is found, and the row is not "failed"');
    same(w.waits, [800], 'asked after a moment');
  }
  {
    const w = setup(); w.pfm.mode = 'answer_lost'; w.pfm.lookup = 'down';
    const r = await w.create();
    same([r.body.ok, w.store.table.get('k1').status, /could not be confirmed/.test(w.store.table.get('k1').error), w.waits], [false, 'failed', true, [800, 2500]], 'nobody answers at all: the row says it could not be confirmed');
    w.pfm.mode = '';
    const no = await w.call({ action: 'retry', id: 'k1' });
    same([no.status, no.body.code, w.made()], [502, 'not_checked', 1], 'Retry while it still cannot be asked sends nothing');
    w.pfm.lookup = '';
    const yes = await w.call({ action: 'retry', id: 'k1' });
    same([yes.body.ok, w.store.table.get('k1').upload_post_id, w.made(), w.tries()], [true, 'sp_fixture_1', 1, 1], 'Retry finds the post that was made: never a second one');
  }
  {
    const w = setup(); w.pfm.mode = 'answer_lost'; w.pfm.lookup = 'down'; await w.create(); w.pfm.mode = w.pfm.lookup = '';
    const list = await w.call({ action: 'list' });
    same([list.body.rows[0].status, w.made()], ['processing', 1], 'the queue heals such a row by itself when it is read');
  }
  {
    const w = setup(); w.pfm.mode = 'never_came'; await w.create(); w.pfm.mode = '';
    w.clock.at += 6 * 60000;   // an unconfirmed send is left alone for five minutes: it may still be on its way
    const again = await w.call({ action: 'retry', id: 'k1' });
    same([again.body.ok, w.made(), w.tries()], [true, 1, 2], 'one that never reached Post For Me is sent by Retry');
    w.store.table.set('k1', { ...w.store.table.get('k1'), status: 'failed', error: 'spam' });   // TikTok turned it down
    const third = await w.call({ action: 'retry', id: 'k1' });
    same([third.body.ok, w.store.table.get('k1').upload_post_id, w.store.table.get('k1').options_json.tried_post_ids], [true, 'sp_fixture_2', ['sp_fixture_1']], 'a post TikTok turned down is not mistaken for the new try');
    const row = { ...w.store.table.get('k1') };
    same(C.findByExternalId({ data: Object.values(w.pfm.posts) }, 'k1', row.options_json.tried_post_ids), 'sp_fixture_2', 'and Cancel looks past it too');
    w.store.table.set('k1', { ...row, status: 'failed', updated_at: 'T1' });
    const real = w.store.get; w.store.get = async (id) => { const r = await real(id); w.store.table.set(id, { ...r, status: 'uploading', updated_at: 'T2' }); return r; };
    const race = await w.call({ action: 'retry', id: 'k1' }); w.store.get = real;
    same([race.status, w.made()], [409, 2], 'two people pressing Retry together: one post');
  }

  // A slow Post For Me: the page gave up (or Cancel was pressed) and the button is pressed again while the first press is still being sent.
  {
    const w = setup(); let open; const gate = new Promise((r) => { open = r; });
    const slow = async (m, p, b) => { if (m === 'POST' && p === '/social-posts') await gate; return w.pfm(m, p, b); };
    let clock = now;
    const press = () => handleTiktokUpload({ body: { action: 'create', clientName: 'Fixture A', socialAccountId: ACCOUNT, title: 'Hi', mediaUrl: 'https://data.postforme.dev/v/1', timezone: 'UTC', idempotencyKey: 'k1', options: {} }, role: 'smm', actor: 'QA', pfm: slow, store: w.store, readSheet: async () => null, now: () => clock, sleep: async () => {} });
    const first = press(); await new Promise((r) => setTimeout(r, 20));
    clock += 30000;
    const second = press(); await new Promise((r) => setTimeout(r, 20)); open();
    const [a1, a2] = await Promise.all([first, second]);
    same([a1.body.ok, a2.status, a2.body.code, w.made()], [true, 503, 'still_sending', 1], 'pressed again while the first press is still being sent: one post');
    same((await press()).body.ok, true, 'and once it is through, the same press answers with that post');
  }
  {
    const w = setup(); w.pfm.mode = 'never_came';
    await w.create();
    w.store.table.set('k1', { ...w.store.table.get('k1'), status: 'uploading', error: '', updated_at: ago(0.1) }); w.pfm.mode = '';   // the function stopped half way, minutes ago
    const [x, y] = await Promise.all([w.create(), w.create()]);
    same([[x.status, y.status].sort(), w.made()], [[200, 503], 1], 'two presses at once on a press that stopped half way: one post');
  }

  // Retry on an old row, and the queue is read by somebody else while it is still being sent.
  {
    const w = setup(); w.pfm.createError = 'refused'; await w.create(); w.pfm.createError = '';
    w.store.table.set('k1', { ...w.store.table.get('k1'), created_at: ago(2), updated_at: ago(2) });   // it failed two hours ago
    let open; const gate = new Promise((r) => { open = r; });
    const slow = async (m, p, b) => { if (m === 'POST' && p === '/social-posts') await gate; return w.pfm(m, p, b); };
    const run = (body) => handleTiktokUpload({ body, role: 'smm', actor: 'QA', pfm: slow, store: w.store, readSheet: async () => null, now: () => now, sleep: async () => {} });
    const first = run({ action: 'retry', id: 'k1' }); await new Promise((r) => setTimeout(r, 20));
    const seen = await run({ action: 'list' });
    const second = run({ action: 'retry', id: 'k1' }); await new Promise((r) => setTimeout(r, 20)); open();
    const [, b] = await Promise.all([first, second]);
    same([seen.body.rows[0].status, b.status, w.made()], ['uploading', 409, 1], 'a retry still on its way is not called lost by the queue, and cannot be pressed again');
  }

  // Two people pressing Post on one card at the same instant: both read "nothing posted yet" before either has written.
  {
    const w = setup(); const real = w.store.cardTries.bind(w.store);
    let reads = 0, open; const gate = new Promise((r) => { open = r; });
    w.store.cardTries = async (ref) => { const n = ++reads; const out = await real(ref); if (n <= 2) { if (n === 2) open(); await gate; } return out; };
    const card = { options: { privacy_level: 'PUBLIC_TO_EVERYONE', post_mode: 'DIRECT_POST', card_id: 'c1', card_client: 'fixturea' } };
    const both = await Promise.all([w.create({ ...card, idempotencyKey: 'k1' }), w.create({ ...card, idempotencyKey: 'k2' })]);
    same([w.made() <= 1, both.some((r) => r.body.code === 'still_sending')], [true, true], 'two people posting one card in the same instant: never two posts');
    const sent = w.made();
    if (!sent) await w.create({ ...card, idempotencyKey: 'k1' });   // both were told nothing was sent: the next press sends
    same(w.made(), 1, 'and it is still one press away from going out');
  }
  // One presses a moment after the other has written: exactly one post, and the first is the one that goes.
  {
    const w = setup(); const card = { options: { card_id: 'c1', card_client: 'fixturea' } };
    let open; const gate = new Promise((r) => { open = r; });
    const realTries = w.store.cardTries.bind(w.store); let reads = 0;
    w.store.cardTries = async (ref) => { const n = ++reads; const out = await realTries(ref); if (n === 2) await gate; return out; };
    const a = w.create({ ...card, idempotencyKey: 'k1' }); await new Promise((r) => setTimeout(r, 10));
    const b = w.create({ ...card, idempotencyKey: 'k2' }); await new Promise((r) => setTimeout(r, 10)); open();
    await Promise.all([a, b]);
    same(w.made(), 1, 'two presses a moment apart on one card: one post');
  }
  // A failed press is pressed again after somebody else has posted the card: it asks first.
  {
    const w = setup(); const card = { options: { card_id: 'c1', card_client: 'fixturea' } };
    w.pfm.createError = 'refused'; await w.create({ ...card, idempotencyKey: 'k1' }); w.pfm.createError = '';
    await w.create({ ...card, idempotencyKey: 'k2' });
    const old = await w.create({ ...card, idempotencyKey: 'k1' });
    same([old.status, old.body.code, w.made()], [409, 'card_already_out', 1], 'an old failed press, card out since: it asks, as a first press does');
    const yes = await w.create({ ...card, idempotencyKey: 'k1', again: true });
    const twice = await w.create({ ...card, idempotencyKey: 'k1', again: true });
    same([yes.body.ok, twice.body.ok, w.made()], [true, true, 2], 'and "post it again" sends it, once');
  }
  // "Could not be confirmed", and Retry right away while Post For Me is still working on the first send.
  {
    const w = setup(); let clock = now; const late = [];
    const slow = async (m, p, b) => { if (m === 'POST' && p === '/social-posts' && !late.length) { late.push(b); return { ok: false, status: 0, data: {} }; } return w.pfm(m, p, b); };
    const run = (body) => handleTiktokUpload({ body, role: 'smm', actor: 'QA', pfm: slow, store: w.store, readSheet: async () => null, now: () => clock, sleep: async () => {} });
    const press = { action: 'create', clientName: 'Fixture A', socialAccountId: ACCOUNT, title: 'Hi', mediaUrl: 'https://data.postforme.dev/v/1', timezone: 'UTC', idempotencyKey: 'k1', options: {} };
    await run(press); clock += 20000;
    const retry = await run({ action: 'retry', id: 'k1' }), again = await run(press);
    await w.pfm('POST', '/social-posts', late[0]);   // the first send arrives at last
    same([retry.body.ok, retry.status, again.status, w.made()], [false, 503, 503, 1], 'Retry or Post again seconds after "could not be confirmed": nothing is sent');
    clock += 6 * 60000;
    same([(await run({ action: 'retry', id: 'k1' })).body.ok, w.made()], [true, 1], 'later, Retry finds the post that arrived');
  }

  // --- 2. The same card pressed again.
  {
    const w = setup(), card = { options: { privacy_level: 'PUBLIC_TO_EVERYONE', post_mode: 'DIRECT_POST', card_id: 'c1', card_client: 'fixturea' } };
    await w.create(card);
    const twice = await w.create({ ...card, idempotencyKey: 'k2' });
    same([twice.status, twice.body.code, twice.body.nets.map((n) => n.name + ':' + n.status), w.made(), w.store.table.has('k2')], [409, 'card_already_out', ['tiktok:processing'], 1, false], 'a card already on TikTok is not sent again without asking');
    same([(await w.create({ ...card, idempotencyKey: 'k2', again: true })).body.ok, w.made()], [true, 2], 'the person said post it again: it is');
    same((await w.create({ ...card, idempotencyKey: 'k1' })).body.ok, true, 'the same press sent twice is still the same post, with no question');
  }
  {
    const w = setup(), card = { options: { privacy_level: 'PUBLIC_TO_EVERYONE', post_mode: 'DIRECT_POST', card_id: 'c1', card_client: 'fixturea' } };
    w.pfm.createError = 'refused'; await w.create(card); w.pfm.createError = '';
    await w.create({ ...card, idempotencyKey: 'k2' });
    const old = await w.call({ action: 'retry', id: 'k1' });
    same([old.status, old.body.code, w.made()], [409, 'card_already_out', 1], 'Retry on an old failed row, when the card went out by a newer one, sends nothing');
  }
  const ig = (over) => ({ id: 'ig_1', client: 'Fixture', status: 'posted', created_at: ago(1), scheduled_for: null, post_id: 'sp_1', error: '', options: { card_id: 'c1', card_client: 'fixturea', facebook: { status: 'failed' } }, ...over });
  const lost = 'Post For Me did not answer (502), so this post could not be confirmed.';
  const outOf = (rows, names) => U.alreadyOut(rows, [], names).map((n) => n.name + ':' + n.status);
  same(outOf([ig()], ['instagram', 'facebook']), ['instagram:posted'], 'Facebook did not go out, Instagram did: only Instagram is in the way');
  same(outOf([ig({ id: 'n', status: 'failed', options: { card_id: 'c1' } }), ig()], ['instagram']), ['instagram:posted'], 'one that went out counts, whatever failed after it');
  same(outOf([ig({ status: 'cancelled' }), ig({ status: 'failed', error: 'spam' })], ['instagram']), [], 'cancelled and turned down posts are in nobody\'s way');
  same(outOf([ig({ status: 'failed', post_id: '', error: lost, options: { card_id: 'c1' } })], ['instagram']), ['instagram:unconfirmed'], 'one nobody could confirm may be out');
  same(outOf([ig()], ['youtube']), [], 'another network is free');

  // --- 3. A row nobody knew the end of.
  const tk = (over) => ({ id: 'k1', status: 'scheduled', source: 'syncview', upload_post_id: 'sp_1', created_at: ago(30), scheduled_for: ago(20), error: '', options_json: {}, ...over });
  const net = (posts, results) => async (m, p) => ({ ok: true, status: 200, data: { data: /results/.test(p) ? results : posts } });
  let got = await T.settleTiktokRow(tk(), net([], [{ post_id: 'sp_1', success: true, platform_data: { url: 'https://e.test/1' } }]), NOW);
  same([got.row.status, got.asked], ['posted', true], 'a TikTok whose webhook never came is asked about');
  got = await T.settleTiktokRow(tk({ upload_post_id: '', created_at: ago(1), status: 'failed', error: lost }), net([], []), NOW);
  same([got.row.status, got.row.error], ['failed', O.NEVER_CAME_MSG], 'not there an hour later: it says so, and Retry is safe');
  got = await T.settleTiktokRow(tk({ upload_post_id: '', source: 'sheet' }), net([], []), NOW);
  same(got.row.status, 'scheduled', 'a row from the old Sheet carried no id of ours, so "not there" says nothing');
  got = await T.settleTiktokRow(tk(), async () => ({ ok: false, status: 0, data: {} }), NOW);
  same([got.row.status, got.asked], ['scheduled', false], 'no answer changes nothing');
  const saves = [], settle = (row, pfm) => I.settleInstagramRow(row, { pfm, save: async (id, p) => { saves.push(p.status); return {}; } }, NOW);
  got = await settle(ig({ status: 'failed', post_id: '', error: lost, options: { card_id: 'c1' } }), net([{ id: 'sp_9', external_id: 'ig_1', status: 'processed' }, { id: 'sp_x', external_id: '' }], [{ post_id: 'sp_9', success: true, platform_data: { url: 'u' } }]));
  same([got.row.status, got.row.post_id, saves], ['posted', 'sp_9', ['processing', 'posted']], 'an Instagram that could not be confirmed is found, then read');
  saves.length = 0;
  got = await settle(ig({ status: 'failed', post_id: '', error: lost, options: { card_id: 'c1' } }), net([{ id: 'sp_x', external_id: '' }], []));
  same([got.row.status, got.row.post_id, got.row.error], ['failed', '', O.NEVER_CAME_MSG], 'a post with no id of ours is never taken for it');

  // --- 4. The post is cancelled: the card goes back, but only what the post had moved.
  const world = (over, tries) => {
    const w = { saves: 0, notes: [], items: { v1: { status: 'scheduled', updated_at: 'T' } }, card: { id: 'c1', status: 'Scheduled', updated_at: 'C', scheduled_date: '2027-01-05', video_status: 'Scheduled', graphic_status: 'Scheduled', caption_status: 'Scheduled', video_deliverable_id: 'v1', ...over } };
    w.deps = { card: async () => ({ ...w.card }), items: async () => w.items, held: async () => false, push: async (x) => { w.pushed = x; w.card.video_status = 'Approved'; return { ok: true }; },
      save: async (c, id, patch) => { w.saves++; Object.assign(w.card, patch); return { ok: true }; }, note: async (r, lanes) => { w.notes.push(r.id + ':' + lanes); }, tries: async () => tries };
    return w;
  };
  const words = (w) => [w.card.video_status, w.card.graphic_status, w.card.caption_status, w.card.status].join();
  const gone = ig({ status: 'cancelled', options: { card_id: 'c1', card_client: 'fixturea', card_moved: ['video', 'graphic', 'caption'] } });
  let w = world({}, { instagram: [gone], tiktok: [] }), out = await U.moveBack(w.deps, gone);
  same([out.moved, words(w), w.pushed.deliverable_id, w.pushed.expected_status, w.card.scheduled_date, w.notes], [true, 'Approved,Approved,Approved,Approved', 'v1', 'scheduled', '2027-01-05', ['ig_1:']], 'card and work item back to Approved, the day stays');
  const some = { ...gone, options: { ...gone.options, card_moved: ['caption'] } };
  w = world({}, { instagram: [some], tiktok: [] }); await U.moveBack(w.deps, some);
  same(words(w), 'Scheduled,Scheduled,Approved,Approved', 'a part a person had set to Scheduled stays');
  for (const [name, row, tries, why] of [
    ['a TikTok from the same card still goes out', gone, { instagram: [gone], tiktok: [tk({ scheduled_for: ago(-9) })] }, 'another_post'],
    ['the card was scheduled by hand', { ...gone, options: { card_id: 'c1', card_client: 'fixturea' } }, null, 'set_by_hand'],
    ['the post is not cancelled', ig(), null, 'not_cancelled'], ['no card', { ...gone, options: {} }, null, 'no_card']]) {
    w = world({}, tries || { instagram: [row], tiktok: [] }); out = await U.moveBack(w.deps, row);
    same([out.why, words(w), w.saves], [why, 'Scheduled,Scheduled,Scheduled,Scheduled', 0], name + ': nothing moves');
  }
  // Changes were asked on the only part it had moved: nothing to put back, and nothing left to hold the card for.
  w = world({ caption_status: 'Tweaks Needed', status: 'Tweaks Needed' }, { instagram: [some], tiktok: [] }); out = await U.moveBack(w.deps, some);
  same([out.why, w.notes, w.saves], ['nothing_scheduled', ['ig_1:'], 0], 'a part sent back for changes is no longer the post\'s: a later Scheduled is somebody\'s own');
  w = world({}, { instagram: [gone], tiktok: [] }); w.items.v1.status = 'tweak'; await U.moveBack(w.deps, gone);
  same([words(w), w.notes], ['Scheduled,Approved,Approved,Approved', ['ig_1:video']], 'a card that says Scheduled while its work item differs stays noted, for that part alone');
  w = world({}, { instagram: [some], tiktok: [] }); w.deps.save = async () => ({ ok: false }); await U.moveBack(w.deps, some);
  same(w.notes, [], 'the card could not be saved: the note stays as it was');
  const due = { ...gone, scheduled_for: '2026-12-24T10:00:00Z', created_at: '2026-12-20T10:00:00Z' }, late = (days) => Date.parse(due.scheduled_for) + days * 86400000;
  same([U.cardHold([due], [], late(13)), U.cardHold([due], [], late(15))], ['cancelled', ''], 'a cancelled post holds its card two weeks at most, like the others');
  // The note is written on what the row says now.
  {
    const stored = { card_id: 'c1', facebook: { status: 'posted' } }, wrote = [];
    const db = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { options: stored }, error: null }) }) }), update: (x) => ({ eq: async () => { wrote.push(x.options); return { error: null }; } }) }) };
    await U.noteMoved(db, ig({ options: { card_id: 'c1', facebook: { status: 'processing' } } }), ['video']);
    same(wrote, [{ card_id: 'c1', facebook: { status: 'posted' }, card_moved: ['video'] }], 'a result saved meanwhile is not put back');
  }
  same([U.cardHold([gone], [], now), U.cardHold([{ ...gone, options: { ...gone.options, card_moved: [] } }], [], now), U.cardHold([gone, ig({ options: { card_id: 'c1' } })], [], now)], ['cancelled', '', ''], 'if the card could not be put back, its day ending never makes it Posted');

  console.log(failed ? '\n' + failed + ' check(s) failed' : '\npost-once: ' + passed + ' checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

'use strict';
/*
 * A client takes back their own approval, for ten minutes (docs/ops/repairs/2026-12-27-client-takes-back-an-approval.md).
 * The rule itself, then calendar-card-write as written with a fake database (caption and title), then production-write's own
 * reading of the ledger and the card (video and thumbnail) and the places in its handler that the rule stands on.
 * Everything here is made up; nothing leaves this file.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');
const { stripTypeScriptTypes } = require('module');

const FUNCTIONS = path.resolve(__dirname, '../supabase/functions');
const read = (file) => fs.readFileSync(path.join(FUNCTIONS, file), 'utf8');
const load = (file) => import(pathToFileURL(path.join(FUNCTIONS, file)).href);
let passed = 0;
const eq = (got, want, message) => { assert.deepStrictEqual(JSON.parse(JSON.stringify(got === undefined ? null : got)), want, message); passed++; console.log('  ok  ' + message); };
const ok = (cond, message) => eq(!!cond, true, message);

const NOW = Date.now(), ago = (min) => new Date(NOW - min * 60000).toISOString();
const cardOf = (over) => ({ id: 'p1', client: 'fixture', status: 'Approved', posted_at: '', video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved', title_status: 'N/A',
  video_deliverable_id: 'v1', graphic_deliverable_id: 'g1', caption: 'words', client_caption_approved_at: ago(2), caption_status_at: ago(2), title_status_at: ago(2), client_title_approved_at: '', ...over });
const rowOf = (over) => ({ id: 'v1', client_slug: 'fixture', team: 'video', origin: 'calendar', card_id: 'p1', status: 'approved', updated_at: ago(2), ...over });
const theirs = (min) => ({ action: 'status_change', role: 'client', from_status: 'client_approval', to_status: 'approved', ts: ago(min) });
// A line of the card's own history (caption, title), newest first where several are given.
const cardEvent = (min, over) => ({ action: 'status_change', role: 'client', from_status: 'Client Approval', to_status: 'Approved', ts: ago(min), ...over });
const team = (from, to, min) => ({ action: 'status_change', role: 'admin', from_status: from, to_status: to, ts: ago(min) });

function rules(rule) {
  const video = (events, row, card) => rule.deliverableTakeBackRefusal(rowOf(row), events, cardOf(card), NOW);
  eq(video([theirs(2)]), '', 'a client may take back a video approved two minutes ago');
  eq(rule.deliverableTakeBackRefusal(rowOf({ id: 'g1', team: 'graphics' }), [theirs(2)], cardOf(), NOW), '', 'and a thumbnail');
  eq([video([theirs(9.9)]), video([theirs(10.1)])], ['', 'too_late'], 'for ten minutes, and not after');
  eq(video([{ ...theirs(2), ts: 'soon' }]), 'too_late', 'an approval without a readable time is not taken back');
  eq(video([{ action: 'comment_add', role: 'client', ts: ago(1) }, { ...theirs(1), from_status: 'approved' }, theirs(2)]), '', 'a note, or the same approval sent twice, does not count as moving on');
  eq(video([team('client_approval', 'approved', 2)]), 'not_their_approval', 'an approval the team made is not the client\'s to take back');
  eq(video([team('tweak', 'approved', 1), theirs(3)]), 'not_their_approval', 'nor one the team made after the client\'s own');
  eq(video([{ action: 'due_change', role: 'admin', from_status: 'approved', to_status: 'approved', ts: ago(1) }, theirs(3)]), 'not_their_approval', 'any other change by the team after the approval closes it');
  eq(video([{ ...theirs(2), from_status: 'tweak' }]), 'not_their_approval', 'an approval from "changes asked" does not go back to waiting for them');
  eq(video([]), 'not_their_approval', 'nothing in the ledger, nothing to take back');
  eq(['scheduled', 'posted', 'client_approval', 'tweak', 'canceled'].map((status) => video([theirs(2)], { status })), Array(5).fill('moved_on'), 'a video that is in any other place now stays there');
  eq([{ status: 'Scheduled' }, { status: 'Posted' }, { status: 'Archived' }, { posted_at: ago(1) }, { caption_status: 'Posted' }, { video_status: 'Tweaks Needed' }].map((card) => video([theirs(2)], {}, card)),
    Array(6).fill('moved_on'), 'and nothing is taken back once the post is planned, out or put away');
  eq([video([theirs(2)], { origin: 'samples' }), video([theirs(2)], { card_id: '' }), video([theirs(2)], {}, { video_deliverable_id: 'other' }), rule.deliverableTakeBackRefusal(rowOf(), [theirs(2)], null, NOW)],
    Array(4).fill('not_on_calendar'), 'only for a part that is on the calendar card it says it is on');
}

async function cardWriter(rule) {
  const logic = await load('calendar-card-write/logic.mjs');
  let handler = null, state = null;
  const createClient = () => ({
    async rpc(name, args) {
      if (state.meanwhile) { Object.assign(state.card, state.meanwhile); state.meanwhile = null; }
      if (JSON.stringify(args.p_seen) !== JSON.stringify(state.card)) return { data: { moved: true }, error: null };
      state.saved.push({ name, fields: args.p_fields, events: args.p_events });
      Object.assign(state.card, args.p_fields);
      return { data: { saved: true, history: true }, error: null };
    },
    from(table) {
      const answer = () => table === 'syncview_runtime_flags' ? { data: { value: { all: true } }, error: null }
        : state.readFails ? { data: null, error: new Error('fixture') } : { data: JSON.parse(JSON.stringify(state.card)), error: null };
      const q = { select: () => q, eq: (k, v) => { if (table === 'calendar_post_events') state.asked.push(k + '=' + v); return q; }, order: () => q, limit: async () => ({ data: state.events, error: state.historyFails ? new Error('fixture') : null }), maybeSingle: async () => answer(), then: (a, b) => Promise.resolve({ data: [], error: null }).then(a, b) };
      return q;
    },
  });
  vm.runInNewContext(stripTypeScriptTypes(read('calendar-card-write/index.ts').replace(/^import [\s\S]*?;$/gm, ''), { mode: 'transform' }), {
    Deno: { env: { get: () => 'fixture' }, serve: (fn) => { handler = fn; } }, console: { log() {}, warn() {}, error() {} },
    Date, Promise, Request, Response, createClient, ...rule, ...logic,
    authorizeBrowserWrite: async () => ({ kind: state.who }), browserWriteAuthResponse: () => null, normalizeBrowserWriteClient: (v) => String(v || '').trim(),
    captureGraphicTweakBaseline: async () => null, scanGraphicTweakResolution: async () => null, shouldScanGraphicTweakResolution: () => false,
    thumbnailRevisionV2AllowsClient: () => false, thumbnailRevisionV2Config: async () => ({}), withStaffPass: (fn) => fn,
  });
  return async (post, opts = {}) => {
    state = { card: cardOf(opts.card), events: opts.events || [cardEvent(2)], saved: [], meanwhile: opts.meanwhile, readFails: opts.readFails, historyFails: opts.historyFails, asked: [], who: opts.who || 'client' };
    const body = { client: 'fixture', post: { id: 'p1', ...post }, ...(opts.takeBack === null ? {} : { take_back: opts.takeBack || 'caption' }) };
    const res = await handler(new Request('https://fixture.invalid/calendar-card-write', { method: 'POST', body: JSON.stringify(body), headers: { 'x-syncview-role': 'admin' } }));
    const json = await res.json();
    return { status: res.status, why: json.reason || json.error || '', saved: state.saved.length, card: state.card, post: json.post, asked: state.asked.join(' '), events: state.saved[0] ? state.saved[0].events : [] };
  };
}

(async () => {
  const rule = await load('_shared/client-take-back.mjs');
  rules(rule);

  const save = await cardWriter(rule);
  const undo = { caption_status: 'Client Approval', client_caption_approved_at: '' };
  const short = ({ status, why, saved }) => [status, why, saved];
  let r = await save(undo);
  eq([...short(r), r.card.caption_status, r.card.client_caption_approved_at, r.card.caption], [200, '', 1, 'Client Approval', '', 'words'], 'a caption approved two minutes ago is waiting for the client again, its words untouched');
  eq([r.card.status, r.post.status], ['Client Approval', 'Client Approval'], 'the card as a whole waits with it, and the page is told');
  eq(r.asked, 'client=fixture post_id=p1 component=caption', 'who approved, and when, is read from the history of that part of that card');
  r = await save(undo, { card: { status: 'Kasper Approval', video_status: 'Kasper Approval' } });
  eq([...short(r), r.card.status], [200, '', 1, 'Kasper Approval'], 'a card that is less far for another part stays where it is');
  r = await save({ title_status: 'Client Approval', client_title_approved_at: '' }, { takeBack: 'title', card: { title_status: 'Approved', client_title_approved_at: ago(1) } });
  eq([...short(r), r.card.title_status, r.card.status], [200, '', 1, 'Client Approval', 'Approved'], 'a title too, which never moves the card as a whole');
  r = await save(undo, { card: { sample: '1' } });
  eq(short(r), [200, '', 1], 'a sample that lives in the calendar is a card like any other');
  eq(short(await save(undo, { events: [cardEvent(1, { action: 'comment_add' }), cardEvent(2, { action: 'approve_caption', from_status: null, to_status: null }), cardEvent(2)] })), [200, '', 1], 'a note, or the line that says who approved, does not count as moving on');
  eq(short(await save(undo, { events: [cardEvent(11)] })), [409, 'too_late', 0], 'not after ten minutes, by the history\'s clock');
  eq(short(await save(undo, { events: [cardEvent(1, { role: 'smm' }), cardEvent(4, { role: 'smm', from_status: 'Approved', to_status: 'Client Approval' }), cardEvent(9)] })), [409, 'not_their_approval', 0], 'not an approval the team made, also when an older mark of the client still stands on the card');
  eq(short(await save(undo, { events: [cardEvent(1, { action: 'trial_caption_follows', role: 'system' })] })), [409, 'not_their_approval', 0], 'nor one the system made');
  eq(short(await save(undo, { events: [] })), [409, 'not_their_approval', 0], 'nothing in the history, nothing to take back');
  eq(short(await save(undo, { historyFails: true })), [503, 'card_unreadable', 0], 'and an unreadable history never means yes');
  eq(short(await save(undo, { card: { status: 'Scheduled' } })), [409, 'moved_on', 0], 'not once the post is planned');
  eq(short(await save(undo, { card: { caption_status: 'Tweaks Needed' } })), [409, 'moved_on', 0], 'not once the caption moved on');
  const done = { caption_status: 'Client Approval', client_caption_approved_at: '', status: 'Client Approval', updated_at: 'then' };
  r = await save(undo, { card: done });
  eq([...short(r), r.post], [200, '', 0, { id: 'p1', caption_status: 'Client Approval', client_caption_approved_at: '', status: 'Client Approval', updated_at: 'then' }], 'sent again after a lost answer it says yes, saves nothing, and tells what the card holds, with the card\'s own time');
  eq(short(await save({ ...undo, caption: 'other words' }, { card: done })), [409, 'invalid_take_back', 0], 'also then nothing else can ride along with it');
  eq([await save({ ...undo, caption: 'other words' }), await save({ ...undo, status: 'Kasper Approval' }), await save({ ...undo, status: 'Client Approval' }), await save({ caption_status: 'Client Approval' }), await save({ ...undo, caption_status: 'Approved' })].map(short), Array(5).fill([409, 'invalid_take_back', 0]), 'no other words and no status for the card: the request is the undo and nothing more');
  eq(short(await save(undo, { takeBack: 'video' })), [409, 'invalid_take_back', 0], 'a video is not taken back here: its work item decides');
  r = await save(undo, { meanwhile: { caption_status: 'Tweaks Needed' } });
  eq([...short(r), r.card.caption_status], [409, 'moved_on', 0, 'Tweaks Needed'], 'a change that lands in the same moment wins');
  eq(short(await save(undo, { readFails: true })), [503, 'card_unreadable', 0], 'and if the card cannot be read, nothing is saved');
  eq(short(await save(undo, { takeBack: null })), [403, 'client_path_not_enabled', 0], 'a client\'s link opens nothing else on this function');
  eq(short(await save({ caption: 'other words' }, { who: 'staff', takeBack: null })), [200, '', 1], 'the team\'s own saves go exactly as before');
  r = await save(undo);
  eq(r.events.filter((e) => e.action === 'status_change').map((e) => [e.component, e.from_status, e.to_status, e.role]), [[null, 'Approved', 'Client Approval', 'client'], ['caption', 'Approved', 'Client Approval', 'client']], 'the card\'s history says the client did it, whatever the request claims');

  // production-write: what it reads, and where in its handler the rule stands.
  const edge = read('production-write/index.ts');
  const from = edge.indexOf('async function assertClientTakeBack('), to = edge.indexOf('\nasync function handleEntityOperation(', from);
  ok(from > 0 && to > from, 'production-write reads the ledger and the card itself');
  class GatewayError extends Error { constructor(status, code, detail) { super(code); Object.assign(this, { status, code, detail }); } }
  const assertTakeBack = vm.runInNewContext(stripTypeScriptTypes(edge.slice(from, to), { mode: 'transform' }) + ';assertClientTakeBack',
    { Promise, Date, GatewayError, clean: (v) => String(v == null ? '' : v).trim(), ...rule });
  const ask = async (events, card, broken) => {
    const asked = [];
    const db = { from: (table) => { const q = { select: () => q, order: (k, o) => { asked.push(k + (o.ascending ? '' : ' newest first')); return q; }, eq: (k, v) => { asked.push(k + '=' + v); return q; },
      limit: async () => ({ data: events, error: broken ? new Error('fixture') : null }), maybeSingle: async () => ({ data: card, error: null }) }; asked.push(table); return q; } };
    try { await assertTakeBack(db, rowOf()); return ['yes', asked.join(' ')]; } catch (e) { return [e.status, e.code, e.detail ? e.detail.reason : '']; }
  };
  eq(await ask([theirs(2)], cardOf()), ['yes', 'deliverable_events deliverable_id=v1 ts newest first id newest first calendar_posts client=fixture id=p1'], 'for this work item and its own client\'s card, newest first');
  eq(await ask([team('approved', 'client_approval', 1), theirs(2)], cardOf()), [409, 'take_back_refused', 'not_their_approval'], 'a refusal says why');
  eq(await ask([theirs(2)], cardOf(), true), [503, 'entity_lookup_unavailable', ''], 'an unreadable ledger never means yes');

  const handler = edge.slice(to, edge.indexOf('\nasync function ensureBatch(', to));
  ok(/const clientTakesBack = operation === "status" && principal\.kind === "client" && entity === "deliverable"\s*&& surface === "calendar" && body\.reconcile_only !== true && nextStatus === "client_approval"\s*&& \["approved", "client_approval"\]\.includes\(lower\(existing\.status\)\);/.test(handler),
    'only a client, on the calendar, from approved back to client approval');
  ok(/if \(!replay && clientTakesBack\) \{\s*await assertClientTakeBack\(supabase, existing\);[\s\S]{0,140}event\.expected_status = clean\(existing\.status\);\s*event\.expected_updated_at = clean\(existing\.updated_at\);\s*\}\s*if \(!replay\) \{/.test(handler),
    'it is judged at the write, on the row that was read, and the database refuses if the row changed since');
  ok(/if \(bumpedDueDate && !clientTakesBack && await/.test(handler), 'taking back never moves a due date');
  const policy = await load('production-write/policy.mjs');
  ok(!policy.clientOperationAllowed('status', 'approved', 'client_approval') && !policy.clientOperationAllowed('status', 'approved', 'tweak'), 'every other door stays closed: the client\'s own two answers are what they were');

  console.log('\n' + passed + ' client take back checks passed');
})().catch((e) => { console.error(e); process.exit(1); });

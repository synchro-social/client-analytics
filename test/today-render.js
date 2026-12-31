'use strict';
/* Today paints every view without throwing (src/index/097-today.js.part).
 * A stray variable in one branch once left an editor's List view stuck on
 * the loading skeleton (Codex on #1794). Fixture data only; this repo is
 * public. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { splitModuleFragment } = require('../scripts/index-modules');
// 097 is an ES module source; strip its import header and export footer the way the build does.
const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'index', '097-today.js.part'), 'utf8');
const body = splitModuleFragment(Buffer.from(src, 'utf8')).body.toString('utf8');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const store = {};
const fetched = [];
const retried = [], stillAsked = [], shown = [], seen = [];
let identity = null;
const sandbox = {
  window: {}, document: { addEventListener() {} }, localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  fetch: url => { fetched.push(String(url)); return Promise.resolve({ ok: true, json: async () => [] }); },
  CAL_SUPABASE_URL: 'https://fixture.example', CAL_SUPABASE_ANON_KEY: 'fixture-key', SMM_WEEKLY_REPORTS_URL: 'https://fixture.example/functions/v1/smm-weekly-reports',
  _syncviewStaffIdentityForHeaders: () => identity, svCurrentClients: () => new Map(), svClientKey: x => x, svScopeMode: () => 'all', svSmmCurrentClients: () => [], svRosterEntryFor: () => null,
  _calEsc: esc, _calEscAttr: esc, _calSmmMediaGap: p => (p.asset_url ? null : { video: true }), _svSkel: c => `<div class="sv-skeleton ${c || ''}"></div>`,
  svCardsNotOut: async () => null, svCardPostRetry: (...a) => { retried.push(a); }, svNotOutWords: nets => ({ nets: nets.map(n => ({ tiktok: 'TikTok', instagram: 'Instagram' })[n.name]).join(' and '), when: 'today 9:00 AM', why: nets.map(n => n.error).filter(Boolean).join(' ') }),
  svPostStillGoes: (...a) => { stillAsked.push(a); }, svPostShowFailed: (...a) => { shown.push(a); }, svPostSeen: async (...a) => { seen.push(a); return false; },
  _srpState: {}, console, _syncviewStaffCan: () => true,
};
vm.createContext(sandbox);
vm.runInContext(body + '\nthis.api = { _tdyClientsHtml, _tdyJobs, _tdyEditorHtml, _tdySmmHtml, _tdySkeletonHtml, _tdyCacheRead, _tdyCacheWrite, _tdyLoad, _tdyIso, _tdyDays, _tdyGoList, _tdyGoState, tdyState, _tdyDropOldDay, _tdyTakeEarly, _tdyGoAct };', sandbox);
const api = sandbox.api;

let failed = 0;
function ok(cond, msg) { console.log((cond ? '  ok  ' : '  FAIL ') + msg); if (!cond) failed++; }
function paints(fn, msg) { let html = ''; try { html = fn(); } catch (e) { html = ''; msg += ' (threw ' + e.message + ')'; } ok(html.length > 0, msg); return html; }

const now = new Date().toISOString();
const soon = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
const me = { first: 'Casey', editor: true };
const row = (id, status) => ({ id, client_slug: 'fixture', title: 'Fixture ' + id, status, status_at: now, due_date: soon });
const ed = { names: { fixture: 'Fixture Client' }, open: [row('a', 'todo'), row('b', 'tweak')], done: [row('c', 'smm_approval')], urgent: ['a'] };
paints(() => api._tdyEditorHtml(me, ed, 'List'), 'editor List view paints with work queued');
paints(() => api._tdyEditorHtml(me, ed, 'Deck'), 'editor Deck view paints with work queued');
paints(() => api._tdyEditorHtml(me, { ...ed, open: [] }, 'List'), 'editor empty state paints');

const post = { id: 'p1', client: 'fixture', name: 'Post', scheduled_date: soon, status: 'Draft', caption: '' };
const smm = { names: { fixture: 'Fixture Client' }, notListed: false, open: [row('d', 'smm_approval')], done: [], posts: [post] };
paints(() => api._tdySmmHtml(me, smm, 'Rings'), 'SMM Rings view paints');
paints(() => api._tdySmmHtml(me, smm, 'Going out'), 'SMM Going out view paints');
ok(!/Walk-through/.test(src), 'the walk-through is gone (owner, 2026-12-23)');
const note = paints(() => api._tdySmmHtml(me, { ...smm, notListed: true, open: [], posts: [] }, 'Rings'), 'SMM with no listed clients paints');
ok(note.indexOf('tdy-note') >= 0 && note.indexOf('tdy-note') < note.indexOf('tdy-big'), 'the "no clients listed" note sits above the count');
ok(/role="status"/.test(api._tdySkeletonHtml()), 'the skeleton announces itself as loading');
ok(!/Loading your day/.test(src), 'the old text loader is gone');
ok(!/syncview_today_scope|_tdySetScope/.test(src), 'the My / All switch and its saved setting are gone');

// A caption marked N/A is done: no "Captions to write" row, and Going out never asks for it (Juan, 2026-11-27).
const capPost = (id, cs) => ({ id, client: 'fixture', name: 'Cap ' + id, scheduled_date: soon, status: 'Draft', caption: '', caption_status: cs, asset_url: 'x' });
const capJobs = api._tdyJobs({ open: [], posts: [capPost('c1', 'N/A'), capPost('c2', 'n/a'), capPost('c3', 'In Progress'), capPost('c4', '')], capTweaks: [] });
const capIds = capJobs.find(j => j.key === 'captions').rows.map(x => x.p.id).sort();
ok(capIds.join(',') === 'c3,c4', 'Captions to write skips cards whose caption is N/A (got ' + capIds.join(',') + ')');

// DIDN'T GO OUT (Sidney, 24 Dec 2026): a ring only while something did not, and Try again right there.
{
  const bad = { client: 'fixture', id: 'n1', name: 'Fixture <b>', date: soon, nets: [{ name: 'tiktok', side: 'tiktok', status: 'failed', error: 'Too <i>long', due: now, made: now }] };
  const going = { id: 'n1', client: 'fixture', name: 'Fixture <b>', scheduled_date: soon, status: 'Approved', caption: 'x', asset_url: 'x', video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved' };
  const day = { ...smm, open: [], posts: [going], scope: ['fixture'], notOut: [bad] }, keys = d => api._tdyJobs(d).map(j => j.key).join();
  ok(!/failed/.test(keys({ ...day, notOut: [] })) && !/failed/.test(keys(smm)), 'nothing failed: no such ring');
  ok(/^failed,/.test(keys(day)) && api._tdyJobs(day).find(j => j.key === 'schedule').rows.length === 0, 'a post that did not go out comes first, and is not also under To schedule');
  ok(!/failed/.test(keys({ ...day, scope: ['other'] })), "another account manager's client is not on this list");
  api.tdyState.job = '';
  const html = paints(() => api._tdySmmHtml(me, day, 'Rings'), 'the ring and its row paint');
  ok(/Didn't go out|Didn&#39;t go out/.test(html) && /TikTok, today 9:00 AM/.test(html) && /Too &#60;i&#62;long/.test(html) && !/<i>long/.test(html), 'the row says which network, when and why, as text');
  ok(/'again'/.test(html) && />Try again</.test(html) && />Open card</.test(html), 'with Try again and Open card');
  const s = api._tdyGoState(going, {}, bad);
  ok(s.head === "Didn't go out" && s.sub === 'TikTok' && s.tone === 'r' && s.act === 'again', 'Going out says it too');
  api.tdyState.data = day; api.tdyState.who = 'x';
  api._tdyGoAct({ stopPropagation() {}, preventDefault() {}, currentTarget: {} }, 'again', 'fixture', 'n1');
  ok(retried.length === 1 && retried[0][0] === 'Fixture Client' && retried[0][1] === 'n1' && retried[0][2].side === 'tiktok', 'Try again opens the Post page on that card, on the side that failed');
  api.tdyState.data = null; api.tdyState.who = '';
}

// A POST MADE FROM A FILE (26 Dec 2026): it has no card, so its row opens the Post page's failed ones, or is done with.
{
  const f = { loose: true, client: 'fixture', id: 'u1', side: 'instagram', name: 'From <b> a file', nets: [{ name: 'instagram', side: 'instagram', status: 'failed', error: 'No answer', due: now, made: now }] };
  const day = { ...smm, open: [], posts: [], scope: ['fixture'], notOut: [f] };
  api.tdyState.job = '';
  const html = paints(() => api._tdySmmHtml(me, day, 'Rings'), 'a post without a card paints');
  ok(/>See it</.test(html) && />Done</.test(html) && !/>Try again</.test(html) && !/>Open card</.test(html), 'with See it and Done, and nothing that needs a card');
  api.tdyState.data = day; api.tdyState.who = 'x';
  const ev = { stopPropagation() {}, preventDefault() {}, currentTarget: {} };
  api._tdyGoAct(ev, 'show', 'fixture', 'u1'); api._tdyGoAct(ev, 'seen', 'fixture', 'u1');
  ok(shown.length === 1 && shown[0][0] === 'Fixture Client' && shown[0][1].name === 'instagram' && seen.length === 1 && seen[0].join() === 'instagram,u1', 'both go to the right post');
  api.tdyState.data = null; api.tdyState.who = '';
}

// STILL GOING OUT (Sidney, 25 Dec 2026): a change was asked after the post was made, and the old version still goes out.
{
  const due = new Date(Date.now() + 5 * 3600e3).toISOString();
  const f = { still: true, client: 'fixture', id: 's1', name: 'Fixture <b>', date: soon, by: 'client', text: 'Please <i>change', nets: [{ name: 'instagram', side: 'instagram', status: 'scheduled', due }] };
  const p = { id: 's1', client: 'fixture', name: 'Fixture <b>', scheduled_date: soon, status: 'Tweaks Needed', caption: 'x', asset_url: 'x', video_status: 'Tweaks Needed', graphic_status: 'Approved', caption_status: 'Approved' };
  const day = { ...smm, open: [], posts: [p], scope: ['fixture'], notOut: [f] }, keys = d => api._tdyJobs(d).map(j => j.key).join();
  ok(/^still,approve/.test(keys(day)) && !/failed/.test(keys(day)), 'it is the first ring, and not under "Didn\'t go out"');
  ok(!/still/.test(keys({ ...day, scope: ['other'] })) && !/still/.test(keys({ ...day, notOut: [{ ...f, nets: [{ ...f.nets[0], due: now }] }] })), "not another account manager's, and not once its hour has passed");
  api.tdyState.job = '';
  const html = paints(() => api._tdySmmHtml(me, day, 'Rings'), 'the ring and its row paint');
  ok(/>Still going out</.test(html) && /Client: Please &#60;i&#62;change/.test(html) && !/<i>change/.test(html) && />Let it go out</.test(html) && />Cancel post</.test(html), "the row has the client's words, as text, and both answers");
  const s = api._tdyGoState(p, {}, null, f);
  ok(s.head === 'Changes asked' && /^Still goes out/.test(s.sub) && s.tone === 'r' && s.act === 'stop', 'Going out says it too');
  api.tdyState.data = day; api.tdyState.who = 'x';
  const ev = { stopPropagation() {}, preventDefault() {}, currentTarget: {} };
  api._tdyGoAct(ev, 'stop', 'fixture', 's1'); api._tdyGoAct(ev, 'letgo', 'fixture', 's1');
  ok(stillAsked.length === 2 && stillAsked[0][0].id === 's1' && stillAsked[0][1] === false && stillAsked[1][1] === true, 'Cancel post asks first; Let it go out is the answer itself');
  api.tdyState.data = null; api.tdyState.who = '';
}

// GOING OUT: the next three days, and who has each post now.
{
  const day = n => api._tdyIso(api._tdyDays(n)), ago = h => new Date(Date.now() - h * 3600e3 - 60e3).toISOString();
  const go = (id, n, v, g, c, over) => ({ id, client: 'fixture', name: 'Post ' + id, scheduled_date: day(n), status: v, video_status: v, graphic_status: g, caption_status: c, caption: 'words', asset_url: 'x', video_deliverable_id: 'v' + id, graphic_deliverable_id: 'g' + id, ...over });
  const A = 'Approved', T = 'Tweaks Needed', C = 'Client Approval', K = 'Kasper Approval';
  const said = (p, w) => { const s = api._tdyGoState(p, w); return [s.head, s.sub, s.tone, s.act].join('|'); };
  const is = (p, w, want, msg) => { const got = said(p, w); ok(got === want, msg + ' (got ' + got + ')'); };
  is(go('a', 0, C, A, A), { video: ago(75) }, 'With the client|Video · 3 days|r|remind', 'today, with the client for three days: red, and the button reminds them');
  is(go('b', 1, C, T, A), { graphic: ago(30), designer: 'Robin' }, 'With Robin, designer|Thumbnail changes since 1 day ago|a|open', 'the part furthest from done speaks: a thumbnail in changes beats a video with the client');
  is(go('c', 1, T, A, A), { video: ago(3), editor: 'Leo' }, 'With Leo, editor|Changes since 3 hours ago|a|ping', 'a video in changes can be pinged');
  is(go('c', 1, T, A, A), { video: ago(3), editor: 'Leo', pinged: true }, 'With Leo, editor|Changes since 3 hours ago|a|open', 'but not a second time for the same round');
  is(go('d', 2, K, A, A), { video: ago(2) }, 'With Kasper|Video · 2 hours||open', 'with Kasper');
  is(go('e', 2, 'For SMM Approval', A, A), {}, 'Waiting on you|Video · To approve|a|open', 'at SMM approval it is their own; an unknown time is never made up');
  is(go('f', 1, A, A, 'In Progress', { caption: '' }), {}, 'No caption|Rest is approved|a|caption', 'only the caption is left');
  is(go('g', 0, A, A, 'N/A', { caption: '' }), {}, 'Not scheduled yet|Approved|a|schedule', 'a caption marked N/A is not asked for');
  is(go('h', 0, 'Scheduled', 'Scheduled', 'Scheduled'), {}, 'Scheduled||g|open', 'scheduled is ready');
  is(go('i', 0, A, A, A, { asset_url: '' }), {}, 'Video link missing|Marked approved|r|open', 'approved with no video link is said');
  const posts = [go('late', 3, C, A, A), go('h', 0, 'Scheduled', 'Scheduled', 'Scheduled'), go('a', 0, C, A, A), go('cut', 0, 'N/A', 'N/A', 'N/A'), go('f', 1, A, A, A)];
  ok(api._tdyGoList({ names: {}, posts }).map(x => x.p.id).join() === 'a,h,f', 'three days, day by day, what is not ready first; a scrapped card is left out');
  const html = api._tdySmmHtml(me, { ...smm, posts }, 'Going out');
  ok(/3 posts in 3 days, 2 not ready\./.test(html) && /Today<span>1 of 2 ready/.test(html) && /Tomorrow<span>0 of 1 ready/.test(html), 'the head line and each day count what is ready');
  ok(/Nothing goes out in the next 3 days/.test(api._tdySmmHtml(me, { ...smm, posts: [] }, 'Going out')), 'an empty stretch says so');
}

// Dates to move counts only To Do work with a past due date.
const past = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10);
const late = (id, status) => ({ ...row(id, status), due_date: past });
const jobs = api._tdyJobs({ open: [late('t1', 'todo'), late('t2', 'in_progress'), late('t3', 'tweak'), late('t4', 'smm_approval'), row('t5', 'todo')], posts: [] });
const dates = jobs.find(j => j.key === 'dates').rows.map(x => x.r.id);
ok(dates.length === 1 && dates[0] === 't1', 'Dates to move lists only To Do items whose due date has passed (got ' + dates.join(',') + ')');

// A saved copy is only good on the day it was written.
const dayKey = d => api._tdyIso(d);
const yesterday = new Date(); yesterday.setHours(0, 0, 0, 0); yesterday.setTime(yesterday.getTime() - 3600e3);   // 23:00 yesterday, inside the 24 h limit
store.syncview_today_cache_v1 = JSON.stringify({ who: 'u|smm', at: yesterday.getTime(), day: dayKey(yesterday), data: { open: [], done: [], posts: [], names: {} } });
ok(api._tdyCacheRead('u|smm') === null, 'a saved copy from yesterday is not painted, even inside 24 hours');
store.syncview_today_cache_v1 = JSON.stringify({ who: 'u|smm', at: Date.now(), data: { open: [] } });
ok(api._tdyCacheRead('u|smm') === null, 'a saved copy with no day stamp (written by the old code) is not painted');
api._tdyCacheWrite('u|smm', { open: [], done: [], posts: [], names: {} });
ok(api._tdyCacheRead('u|smm') !== null, "today's saved copy is painted");
store.syncview_today_cache_v1 = JSON.stringify({ who: 'u|smm', at: Date.now(), day: dayKey(new Date()), data: { open: [], done: [], posts: [], names: {} } });
ok(api._tdyCacheRead('u|smm') === null, 'a saved copy in the shape before the client chips is not painted (it would be reshaped by the fresh read)');

// My clients under the greeting: own clients, then the ones only also seen, apart.
const fx = (slug, name) => ({ slug, name });
const chips = api._tdyClientsHtml({ notListed: false, mine: { mode: 'mine', own: [fx('fixture-a', 'Alpha Fixture'), fx('fixture-b', 'Beta Fixture')], also: [fx('fixture-c', 'Gamma Fixture')] } });
ok(/Your clients/.test(chips) && (chips.match(/class="tdy-cl"/g) || []).length === 2, 'own clients show as two solid chips under "Your clients"');
ok(/Also seeing/.test(chips) && (chips.match(/class="tdy-cl also"/g) || []).length === 1 && chips.indexOf('Also seeing') > chips.indexOf('Your clients'), 'also-seen clients follow in their own quieter group');
ok(/_tdyOpenClient\(/.test(chips) && /Open Alpha Fixture in Calendar/.test(chips), 'a chip opens that client in Calendar and says so');
const alsoOnly = api._tdyClientsHtml({ notListed: false, mine: { mode: 'mine', own: [], also: [fx('fixture-c', 'Gamma Fixture')] } });
ok(!/Your clients/.test(alsoOnly) && /Also seeing/.test(alsoOnly), 'someone with no roster clients sees only the "Also seeing" group');
ok(/Every current client/.test(api._tdyClientsHtml({ notListed: false, mine: { mode: 'all', own: [], also: [] } })), 'an admin who sees everyone gets one quiet line, not every client');
ok(api._tdyClientsHtml({ notListed: true, mine: { mode: 'mine', own: [], also: [] } }) === '' && api._tdyClientsHtml({}) === '', 'no chips when nothing is listed (the note shows instead) or for an older saved day');
api.tdyState.data = { open: [] }; api.tdyState.who = 'u|smm'; api.tdyState.day = dayKey(yesterday);
api._tdyDropOldDay();
ok(api.tdyState.data === null, 'an answer held in memory past midnight is dropped, not shown as today');

// The <head> script's early reads must be the exact URLs the tab asks for,
// or the tab just misses them and reads for itself (correct, but not faster).
const headSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'index', '005-head-boot.html.part'), 'utf8');
const at = headSrc.indexOf("if (target === 'today' && window.fetch) {");
let depth = 0, end = at;
for (let i = headSrc.indexOf('{', at); i < headSrc.length; i++) { if (headSrc[i] === '{') depth++; else if (headSrc[i] === '}' && --depth === 0) { end = i + 1; break; } }
ok(at > 0 && end > at, 'the head script has its Today early-read block');
function earlyUrls(role, team, phone) {
  const id = { key: 'k', role, member: { id: 'm1', name: 'Casey', team } };
  const win = { svPhoneNew: () => !!phone, fetch: url => { return Promise.resolve({ ok: true, json: async () => [] }); } };
  const st = { getItem: () => JSON.stringify(id) };
  vm.runInNewContext("var target='today'; " + headSrc.slice(at, end), { window: win, fetch: win.fetch, localStorage: st, JSON, Date, String, encodeURIComponent, Error });
  return Object.keys(win.__svEarlyToday.reads).map(u => u.replace('https://uzltbbrjidmjwwfakwve.supabase.co', 'https://fixture.example'));
}
async function moduleUrls(role, team, phone) {
  fetched.length = 0; sandbox.svPhoneNew = () => !!phone;
  identity = { key: 'k', role, member: { id: 'm1', name: 'Casey', team } };
  api.tdyState.who = '';
  try { await api._tdyLoad({ id: 'm1', name: 'Casey', role, team, editor: role !== 'admin' && role !== 'smm' && (team === 'video' || team === 'graphics') }); } catch (e) {}
  return fetched.slice();
}
(async () => {
  for (const [label, role, team, phone] of [['SMM and admin', 'smm', null], ['editor', 'editor', 'video'], ['SMM on the new phone interface', 'smm', null, true]]) {
    const early = earlyUrls(role, team, phone), asked = await moduleUrls(role, team, phone);
    const missing = early.filter(u => !asked.includes(u));
    ok(early.length >= 3 && missing.length === 0, label + ': every early read is the exact URL the tab asks for (' + early.length + ' early, ' + missing.length + ' unmatched)');
    if (phone) ok(early.length === earlyUrls(role, team).length + 5, 'the new phone interface asks for the whole list early, today\'s page asks for what it did');
  }
  // EDITOR AND ADMIN AT ONCE (owner, 30 Dec 2026): two rows on the team list with one Slack account.
  {
    const team = [{ id: 'adm', role: 'admin', team: null, slack_user_id: 'S1' }, { id: 'edi', role: 'editor', team: 'video', slack_user_id: 'S1' },
      { id: 'boss', role: 'admin', team: null, slack_user_id: 'S2' }, { id: 'boss2', role: 'smm', team: null, slack_user_id: 'S2' }, { id: 'plain', role: 'admin', team: null, slack_user_id: '' }, { id: 'other', role: 'editor', team: 'video', slack_user_id: '' }];
    const work = { id: 'w1', client_slug: 'fixture', team: 'video', kind: 'video', title: 'Own edit', status: 'tweak', status_at: now, assignee_id: 'edi', due_date: soon, origin: 'manual' };
    let down = false;
    Object.assign(sandbox, { setTimeout, svRsFlagsReady: async () => {}, svTrialReelsOn: () => false, svTrialVersionsV2On: () => false });
    const keep = sandbox.fetch, current = sandbox.svCurrentClients;
    sandbox.svCurrentClients = () => new Map([['fixture', 'Fixture Client']]);
    sandbox.fetch = url => {
      url = decodeURIComponent(String(url)); fetched.push(url);
      if (down && /team_members\?select=id,role/.test(url)) return Promise.resolve({ ok: false, status: 500 });
      const rows = /team_members\?select=id,role/.test(url) ? team : /\/clients\?/.test(url) ? [{ slug: 'fixture', display_name: 'Fixture Client', active: true, kind: 'client' }]
        : /production_deliverables_browser_v1/.test(url) && /assignee_id=eq\.edi&status=in\.\(todo/.test(url) ? [work] : [];
      return Promise.resolve({ ok: true, json: async () => rows });
    };
    const load = async (id, role, t) => {
      fetched.length = 0; identity = { key: 'k', role, member: { id, name: 'Casey', team: t || null } };
      api.tdyState.who = ''; api.tdyState.data = null;
      return api._tdyLoad({ id, name: 'Casey', role, team: t || '', editor: !!t });
    };
    const both = await load('adm', 'admin');
    ok(both.edits && both.edits.open.map(r => r.id).join() === 'w1', 'an admin who still edits gets their own edits');
    const jobs = api._tdyJobs(both);
    ok(jobs[0].key === 'edits' && jobs[0].rows.length === 1 && /Own edit/.test(api._tdySmmHtml(me, both, 'Rings')), 'they are the first job on Today, and the row is drawn');
    for (const id of ['boss', 'plain']) {
      const d = await load(id, 'admin');
      ok(!('edits' in d) && !api._tdyJobs(d).some(j => j.key === 'edits') && !fetched.some(u => /assignee_id=eq/.test(u)), 'an admin with one row, or whose other row is not an editor, sees the page as it was (' + id + ')');
    }
    await load('sm', 'smm').catch(() => {});
    ok(!fetched.some(u => /slack_user_id/.test(u)), 'nobody but an admin asks who else they are');
    await load('edi', 'creative', 'video');
    ok(!fetched.some(u => /slack_user_id/.test(u)), 'an editor signed in as an editor is not asked either');
    // As after a reload: only what this browser kept is known, and the read fails.
    await load('plain', 'admin');
    store.syncview_editing_row = JSON.stringify({ me: 'adm', id: 'edi' });
    down = true;
    ok((await load('adm', 'admin')).edits, 'a failed read of the team list keeps the edits that were known');
    sandbox.fetch = keep; sandbox.svCurrentClients = current;
  }
  if (failed) { console.log(`today-render: ${failed} failed`); process.exit(1); }
  console.log('today-render: all checks passed');
})();

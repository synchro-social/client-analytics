'use strict';
/*
 * A renamed client on the server (OPEN_REPAIRS 850), with made-up clients and a fake database. The three functions that
 * are told a client by name run as written:
 *   client-token-verify  a link carrying today's name opens the client their token belongs to, by id; any other pair of
 *                        name and token stays refused, and nobody else's link costs a second read;
 *   templates-save       templates are saved under the id the page sends, with today's name inside; a client's own link
 *                        cannot save them under another client's name;
 *   workload-plan        a day is accepted for the card's own client by id or by today's name, and stored under the id;
 *                        another client's name is refused; the board shows a day stored under the id.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');
const { stripTypeScriptTypes } = require('module');

const FUNCTIONS = path.resolve(__dirname, '../supabase/functions');
const load = file => import(pathToFileURL(path.join(FUNCTIONS, file)).href);
let passed = 0;
const eq = (got, want, message) => { assert.strictEqual(JSON.stringify(got), JSON.stringify(want), message); passed++; console.log('  ok  ' + message); };

// Run one function's index.ts with `globals` standing in for what it imports; returns a caller.
function serve(name, globals) {
  const source = fs.readFileSync(path.join(FUNCTIONS, name, 'index.ts'), 'utf8').replace(/^import [\s\S]*?;$/gm, '');
  let handler = null;
  vm.runInNewContext(stripTypeScriptTypes(source, { mode: 'transform' }), Object.assign({
    Deno: { env: { get: () => 'fixture' }, serve: fn => { handler = fn; } },
    console: { warn() {}, error() {}, log() {} },
    AbortController, Date, Promise, Request, Response, TextEncoder, clearTimeout, setTimeout,
    withStaffPass: fn => fn,   // no personal pass is sent here (test/staff-pass.js runs the real one)
  }, globals));
  return async (body, headers = {}) => {
    const res = await handler(new Request('https://fixture.invalid/functions/v1/' + name, { method: 'POST', headers, body: JSON.stringify(body) }));
    return { status: res.status, json: await res.json() };
  };
}

// The sign-in check the saving functions share, as written; only the staff key is made up.
function signIn(policy) {
  const source = fs.readFileSync(path.join(FUNCTIONS, '_shared/browser-write-auth.ts'), 'utf8').replace(/^import [\s\S]*?;$/gm, '').replace(/^export /gm, '');
  return vm.runInNewContext(stripTypeScriptTypes(source, { mode: 'transform' }) + '\n;({ authorizeBrowserWrite, BrowserWriteAuthError, browserWriteAuthResponse, normalizeBrowserWriteClient })', Object.assign({
    Deno: { env: { get: () => '' } }, matchingRoleForKey: key => key === 'fixture-staff-key' ? 'smm' : '', timingSafeEqual: (a, b) => a === b,
  }, policy));
}

function verifier(clients, opts = {}) {
  const rows = clients.map(({ id, name, token, active }) => ({ slug: id, review_token: token, client: { slug: id, display_name: name, active: active !== false } }));
  const log = { reads: [], audit: [] };
  const from = table => {
    let slug = null;
    const answer = async single => {
      if (table === 'syncview_runtime_flags') return { data: { value: { mode: 'enforced' } }, error: null };
      log.reads.push(slug || 'everyone');
      if (!slug && opts.listFails) return { data: null, error: new Error('fixture') };
      const found = rows.filter(row => !slug || row.slug === slug);
      return { data: single ? found[0] || null : found, error: null };
    };
    const query = {
      select: () => query, abortSignal: () => query, eq: (column, value) => { if (column === 'slug') slug = value; return query; },
      maybeSingle: () => answer(true), then: (done, failed) => answer(false).then(done, failed),
      insert: row => ({ abortSignal: async () => { log.audit.push([row.slug, row.ok, row.reason]); return { error: null }; } }),
    };
    return query;
  };
  const call = serve('client-token-verify', { createClient: () => ({ from }) });
  return async (client, token) => {
    log.reads.length = log.audit.length = 0;
    const { status, json } = await call({ client, token, view: 'calendar', strict: true });
    return { opens: json.valid ? [json.slug, json.display_name] : null, status, reads: [...log.reads], audit: [...log.audit] };
  };
}

(async () => {
  const policy = await load('_shared/browser-write-auth-policy.mjs'), { normalizeWriteClient } = policy;
  const { projectNativeSnapshot } = await load('workload-plan/native-snapshot.mjs');

  console.log('client-token-verify');
  const RENAMED = { id: 'adastone', name: 'Stone Studio', token: 'token-ada' }, OTHER = { id: 'beafield', name: 'Bea Field', token: 'token-bea' };
  let open = verifier([RENAMED, OTHER]);
  eq(await open('Stone Studio', 'token-ada'), { opens: ['adastone', 'Stone Studio'], status: 200, reads: ['stonestudio', 'everyone'], audit: [['adastone', true, 'valid']] }, 'a link with today\'s name opens the client, by id, and is logged under the id');
  eq(await open('Ada Stone', 'token-ada'), { opens: ['adastone', 'Stone Studio'], status: 200, reads: ['adastone'], audit: [['adastone', true, 'valid']] }, 'a link made before the rename opens the same client');
  eq(await open('Bea Field', 'token-bea'), { opens: ['beafield', 'Bea Field'], status: 200, reads: ['beafield'], audit: [['beafield', true, 'valid']] }, 'everybody else is answered with the one read, as before');
  eq((await open('Stone Studio', 'token-bea')).opens, null, 'today\'s name with another client\'s token is refused');
  eq((await open('Bea Field', 'token-ada')).opens, null, 'another client\'s name with the renamed client\'s token is refused');
  eq((await open('Somebody Else', 'token-ada')).opens, null, 'so is a name that is nobody\'s');
  eq(await open('Stone Studio', 'wrong'), { opens: null, status: 410, reads: ['stonestudio', 'everyone'], audit: [['stonestudio', false, 'unknown_or_inactive_client']] }, 'a wrong token is refused, as before');
  eq((await open('Stone Studio', '')).reads, ['stonestudio'], 'without a token nobody\'s row is looked through');
  open = verifier([{ ...RENAMED, active: false }, OTHER]);
  eq((await open('Stone Studio', 'token-ada')).opens, null, 'a client who left is refused');
  open = verifier([RENAMED, { id: 'stonestudio', name: 'Stone-Studio', token: 'token-own' }]);
  eq([(await open('Stone Studio', 'token-ada')).opens[0], (await open('Stone-Studio', 'token-own')).opens[0]], ['adastone', 'stonestudio'], 'when the new name spells another client\'s id, each token opens its own client');
  open = verifier([RENAMED, { id: 'beafield', name: 'Stone Studio', token: 'token-ada' }]);
  eq((await open('Stone Studio', 'token-ada')).opens, null, 'a token two clients share opens neither');
  open = verifier([RENAMED, OTHER], { listFails: true });
  eq((await open('Stone Studio', 'token-ada')).status, 500, 'a failed look at the list asks the client to try again, it does not call the link bad');

  console.log('templates-save');
  const PEOPLE = [RENAMED, OTHER].map(c => ({ slug: c.id, display_name: c.name, active: true, review_token: c.token }));
  const saves = { rows: [], log: [], namesRead: 0, down: false };
  const save = serve('templates-save', Object.assign(signIn(policy), {
    createClient: () => ({ from: table => {
      let columns = '', slug = '';
      const query = {
        select: text => { columns = text; return query; }, eq: (_column, value) => { slug = value; return query; },
        maybeSingle: async () => {
          if (table === 'templates') return { data: null, error: null };
          if (columns === 'display_name') { saves.namesRead++; if (saves.down) return { data: null, error: new Error('fixture') }; }
          return { data: PEOPLE.find(row => row.slug === slug) || null, error: null };
        },
        upsert: row => { saves.rows.push([row.client_slug, row.data]); return { select: () => ({ single: async () => ({ data: row, error: null }) }) }; },
        insert: async row => { saves.log.push([row.client_slug, row.actor]); return { error: null }; },
        then: (done, failed) => Promise.resolve({ data: PEOPLE, error: null }).then(done, failed),
      };
      return query;
    } }),
  }));
  const STAFF = { 'x-syncview-key': 'fixture-staff-key' }, link = token => ({ 'x-syncview-client-token': token });
  // What came of one save: the answer, what was stored (id and name), and how often the client's name was looked up.
  const saving = async (headers, clientName, clientSlug, patch = { reels_preferences: 'x' }) => {
    Object.assign(saves, { rows: [], log: [], namesRead: 0 });
    const { status, json } = await save({ clientName, clientSlug, patch }, headers);
    return [json.error || status, saves.rows.map(([id, data]) => id + ' as ' + data.client_name), saves.namesRead];
  };
  eq(await saving(STAFF, 'Stone Studio', 'adastone', { reels_preferences: 'x', client_slug: 'beafield', client_name: 'Bea Field' }), [200, ['adastone as Stone Studio'], 0], 'staff: saved under the id, with today\'s name');
  eq([saves.rows[0][1], saves.log], [{ client_name: 'Stone Studio', reels_preferences: 'x' }, [['adastone', 'staff:smm']]], 'the fields sent cannot change whose row it is, and it is logged under the id');
  eq(await saving(STAFF, 'Bea Field'), [200, ['beafield as Bea Field'], 0], 'a page from before this change, which sends only the name, still saves');
  eq(await saving(link('token-ada'), 'Stone Studio', 'adastone'), [200, ['adastone as Stone Studio'], 1], 'the renamed client\'s own link saves under their id, with today\'s name');
  eq(await saving(link('token-ada'), 'Ada Stone', 'adastone'), [200, ['adastone as Ada Stone'], 0], 'so does one from before the rename');
  eq(await saving(link('token-bea'), 'Bea Field', 'beafield'), [200, ['beafield as Bea Field'], 0], 'nothing changes for a client who was never renamed');
  eq([await saving(link('token-bea'), 'Stone Studio', 'beafield'), await saving(link('token-ada'), 'Bea Field', 'adastone')], Array(2).fill(['invalid_client_token', [], 1]), 'a client\'s link cannot save their row under another client\'s name: refused, nothing stored');
  eq([await saving(link('token-bea'), 'Stone Studio', 'adastone'), await saving(link('token-bea'), 'Stone Studio')], Array(2).fill(['invalid_client_token', [], 0]), 'nor another client\'s row');
  saves.down = true;
  eq(await saving(link('token-ada'), 'Stone Studio', 'adastone'), ['authorization_unavailable', [], 1], 'when the name cannot be looked up nothing is stored, and the page is told to try again');

  console.log('workload-plan');
  let target = null; const writes = [];
  const plan = serve('workload-plan', {
    createClient: () => ({
      rpc: async (name, args) => {
        if (name === 'workload_native_plan_target_v1') return { data: target, error: null };
        writes.push([args.p_client_slug, args.p_client, args.p_plan_date]);
        return { data: { ok: true, updated: 1, plan: { issue_id: target.id, client: args.p_client, plan_date: args.p_plan_date, updated_at: '2026-12-22T00:00:00Z' } }, error: null };
      },
    }),
    normalizeBrowserWriteClient: normalizeWriteClient, browserWriteAuthResponse: () => null,
    authorizeBrowserWrite: async () => ({ kind: 'staff', actor: 'Fixture', role: 'smm', source: 'fixture' }),
    authorizeStaffKey: () => ({ ok: true, role: 'smm' }), staffAuthFailureStatus: () => 401, projectNativeSnapshot, legacyPlanAliases: () => [], boardSnapshot: x => x,
  });
  const setDay = async (client, over) => {
    writes.length = 0;
    target = Object.assign({ id: 'del_fixture', client_slug: 'adastone', client_name: 'Stone Studio', active: true, is_sub_issue: true, authority: 'syncview', provider_client_name: null }, over);
    const { status, json } = await plan({ action: 'set', client, issue_id: 'del_fixture', plan_date: '2026-12-23' });
    return [status, json.error || json.plan.client, writes.map(row => row.join(' '))];
  };
  const DAY = [200, 'adastone', ['adastone adastone 2026-12-23']];
  eq([await setDay('Stone Studio'), await setDay('adastone')], [DAY, DAY], 'by today\'s name or by id, the day is stored under the id');
  eq(await setDay('Bea Field'), [409, 'issue_not_writable', []], 'another client\'s name is refused and nothing is written');
  eq(await setDay('Bea Field', { client_slug: 'beafield', client_name: 'Bea Field' }), [200, 'beafield', ['beafield beafield 2026-12-23']], 'nothing changes for a client who was never renamed');
  eq([await setDay('Stone Studio', { authority: 'linear', provider_client_name: 'Ada Stone' }), await setDay('Stone Studio', { authority: 'linear', provider_client_name: 'Bea Field' })],
    [DAY, [409, 'issue_not_writable', []]], 'a card still named the old way in Linear is accepted; one that is another client\'s there is not');

  const day = client => ({ issue_id: 'del_fixture', client, plan_date: '2026-12-23' });
  const shown = client => projectNativeSnapshot({
    ok: true, complete: true, contract: 'workload-native-snapshot-v1', count: 1, legacy_teams: [], roster: [], authority: { video: 'syncview', graphics: 'syncview' }, plans: [day(client)],
    rows: [{ id: 'del_fixture', source: 'native', is_sub_issue: true, team_key: 'VID', client_slug: 'adastone', client_name: 'Stone Studio', native_client_active: true, native_assignee_eligible: false }],
  }, normalizeWriteClient);
  eq([shown('adastone').plans.length, shown('adastone').plans_dropped], [1, 0], 'the board shows a day stored under the id');
  eq([shown('beafield').plans.length, shown('beafield').plans_dropped], [0, 1], 'and still leaves out a day stored for another client');

  console.log('\nrenamed-client-functions: ' + passed + ' checks passed');
})().catch(error => { console.error(error); process.exit(1); });

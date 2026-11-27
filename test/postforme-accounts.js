'use strict';
// L1 of docs/plans/2026-11-trial-and-posting/combined.md (Sidney's D4, as relayed on 2 Nov: automatic link with a
// human backstop; OPEN_REPAIRS 666). Checks the pure planner in supabase/functions/_shared/postforme-accounts.mjs:
// which Post for Me accounts link to which client, which need a person, and that no token ever leaves.
// Invented handles and ids only (the repository is public).
const path = require('path');
const { pathToFileURL } = require('url');
const ROOT = path.resolve(__dirname, '..');
let passed = 0;
function ok(cond, msg) { if (!cond) { console.error('FAIL ' + msg); process.exit(1); } passed++; console.log('  ok  ' + msg); }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  const m = await import(pathToFileURL(path.join(ROOT, 'supabase/functions/_shared/postforme-accounts.mjs')).href);

  // A raw Post for Me account, as GET /v1/social-accounts returns it, with the secrets it carries.
  const raw = (id, platform, username, extra) => Object.assign({
    id, platform, username, user_id: 'net_' + id, status: 'connected', external_id: null,
    profile_photo_url: 'https://example.invalid/p.png', metadata: { display_name: 'Name ' + id, access_token: 'nested-secret' },
    access_token: 'tok-' + id, refresh_token: 'ref-' + id, access_token_expires_at: '2026-12-01T00:00:00Z',
  }, extra || {});
  const prof = (slug, f) => Object.assign({ slug, instagram_handle: null, tiktok_handle: null, youtube_channel_id: null,
    postforme_account_id: null, extra: {}, archived_at: null, updated_at: '2026-11-01T00:00:00Z' }, f || {});

  // --- safe fields: a whitelist, never a blacklist ---
  const s = m.safeAccount(raw('spc_FixtureIg0001', 'instagram', '@Fixture.One'));
  ok(same(Object.keys(s).sort(), ['display_name', 'external_id', 'id', 'platform', 'status', 'user_id', 'username']), 'only the whitelisted fields are kept');
  const walk = (v, out = []) => { if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push(k); walk(x, out); } return out; };
  const tokenish = k => /token|secret|refresh|password|expires/i.test(k);
  ok(!walk(s).some(tokenish) && !JSON.stringify(s).includes('tok-') && !JSON.stringify(s).includes('nested-secret'), 'no token field or value at any depth');
  ok(m.safeAccount(raw('spc_FixtureTt0001', 'TikTok_Business', 'x')).platform === 'tiktok_business', 'the platform is lower case');
  ok(m.safeAccount(null) === null && m.safeAccount({ platform: 'instagram' }) === null && m.safeAccount({ id: 'not-spc', platform: 'instagram' }) === null, 'an account without a spc_ id is dropped');
  ok(m.normalizeHandle(' @Fixture.One ') === 'fixture.one' && m.normalizeHandle('') === '' && m.normalizeHandle(null) === '', 'handles: trimmed, no @, lower case');
  ok(m.normalizeHandle('https://www.instagram.com/fixture.one/') === 'https://www.instagram.com/fixture.one/', 'a saved link is not guessed into a handle (no fuzzy match)');

  // --- the plan ---
  const accounts = [
    raw('spc_FixtureIg0001', 'instagram', 'fixture.one'),        // exact, unique, slot empty -> link
    raw('spc_FixtureTt0001', 'tiktok_business', 'FixtureOneTT'),  // TikTok Business, case differs -> link to the column
    raw('spc_FixtureYt0001', 'youtube', 'Fixture One Channel', { user_id: 'UCfixtureOne000000000001' }), // channel id -> link
    raw('spc_FixtureIg0002', 'instagram', 'shared.handle'),       // two clients have this handle -> person
    raw('spc_FixtureIg0003', 'instagram', 'fixture.three'),       // slot already holds another id -> person
    raw('spc_FixtureIg0004', 'instagram', 'nobody.has.this'),     // no match -> person
    raw('spc_FixtureFb0001', 'facebook', 'Fixture Page'),         // no saved handle for Facebook -> person
    raw('spc_FixtureLi0001', 'linkedin', 'fixture-co'),           // no saved handle for LinkedIn -> person
    raw('spc_FixtureIg0005', 'instagram', 'fixture.five', { status: 'disconnected' }), // disconnected -> person
    raw('spc_FixtureIg0006', 'instagram', 'fixture.old'),         // matches only an archived client -> person
    raw('spc_FixtureIg0007', 'instagram', 'fixture.seven'),       // two accounts want the same slot -> both person
    raw('spc_FixtureIg0008', 'instagram', 'Fixture.Seven'),
    raw('spc_FixtureIg0009', 'instagram', 'fixture.nine'),        // already on a client -> already linked
    raw('spc_FixtureTt0009', 'tiktok', 'fixturenine'),            // already on a client (column) -> already linked
    raw('spc_FixtureSn0001', 'snapchat', 'fixture.one'),          // a network SyncView has no slot for -> person
    { id: 'spc_FixtureBad001', platform: 'instagram' },           // no username -> person (no match possible)
  ];
  const profiles = [
    prof('fixtureone', { instagram_handle: '@Fixture.One', tiktok_handle: 'fixtureonett', youtube_channel_id: 'UCfixtureOne000000000001' }),
    prof('fixturetwo', { instagram_handle: 'shared.handle' }),
    prof('fixturetwob', { instagram_handle: '@SHARED.handle' }),
    prof('fixturethree', { instagram_handle: 'fixture.three', extra: { postforme_instagram_account_id: 'spc_FixtureOther01' } }),
    prof('fixtureold', { instagram_handle: 'fixture.old', archived_at: '2026-10-01T00:00:00Z' }),
    prof('fixtureseven', { instagram_handle: 'fixture.seven' }),
    prof('fixturenine', { instagram_handle: 'fixture.nine', postforme_account_id: 'spc_FixtureTt0009', extra: { postforme_instagram_account_id: 'spc_FixtureIg0009' } }),
    prof('fixturefb', { instagram_handle: 'fixture page' }),
  ];
  const plan = m.planLinks(accounts.map(m.safeAccount).filter(Boolean), profiles);
  const links = plan.links.map(l => `${l.slug}:${l.field}=${l.account_id}`).sort();
  ok(same(links, [
    'fixtureone:postforme_account_id=spc_FixtureTt0001',
    'fixtureone:postforme_instagram_account_id=spc_FixtureIg0001',
    'fixtureone:postforme_youtube_account_id=spc_FixtureYt0001',
  ]), 'exact unique matches link: Instagram handle, TikTok Business handle to the column, YouTube channel id');
  const why = Object.fromEntries(plan.needs_person.map(n => [n.account_id, n.reason]));
  ok(why.spc_FixtureIg0002 === 'several_clients_match', 'a handle two clients share does not link');
  ok(why.spc_FixtureIg0003 === 'slot_holds_another_account', 'a filled slot is never overwritten');
  ok(why.spc_FixtureIg0004 === 'no_client_matches', 'no match does not link');
  ok(why.spc_FixtureFb0001 === 'no_saved_handle_for_network' && why.spc_FixtureLi0001 === 'no_saved_handle_for_network', 'Facebook and LinkedIn need a person (no saved handle to match)');
  {
    const nm = [prof('namedone', { slug: 'namedone', display_name: 'Named One' }), prof('namedtwo', { display_name: 'Shared Name' }), prof('namedthree', { display_name: 'shared name' }),
      prof('namedfull', { display_name: 'Named Full', extra: { postforme_facebook_account_id: 'spc_FixtureNmFull1' } })];
    const ac = [raw('spc_FixtureNmFb001', 'facebook', 'Some Page', { external_id: 'Named One' }), raw('spc_FixtureNmLi001', 'linkedin', 'Some Co', { external_id: 'named one' }),
      raw('spc_FixtureNmIg001', 'instagram', 'someone', { external_id: 'Named One' }), raw('spc_FixtureNmTt001', 'tiktok', 'someone', { external_id: 'Named One' }),
      raw('spc_FixtureNmFb002', 'facebook', 'Dup Page', { external_id: 'Shared Name' }), raw('spc_FixtureNmFb003', 'facebook', 'Other Page', { external_id: 'Named Full' }),
      raw('spc_FixtureNmFb004', 'facebook', 'Gone Page', { external_id: 'Named One', status: 'disconnected' })];
    const np = m.planLinks(ac.map(m.safeAccount), nm);
    ok(same(np.links.map(l => l.account_id + '>' + l.field).sort(), ['spc_FixtureNmFb001>postforme_facebook_account_id', 'spc_FixtureNmLi001>postforme_linkedin_account_id']),
      'Facebook and LinkedIn link when the external_id equals the client name; Instagram and TikTok never link by name');
    const nw = Object.fromEntries(np.needs_person.map(n => [n.account_id, n.reason]));
    ok(nw.spc_FixtureNmFb002 === 'no_saved_handle_for_network' || nw.spc_FixtureNmFb002 === 'several_clients_match', 'a name two clients share does not link');
    ok(nw.spc_FixtureNmFb003 === 'slot_holds_another_account' && nw.spc_FixtureNmFb004 === 'not_connected', 'a filled slot is never overwritten and a disconnected page does not link');
  }
  ok(why.spc_FixtureIg0005 === 'not_connected', 'a disconnected account does not link');
  ok(why.spc_FixtureIg0006 === 'only_an_archived_client_matches', 'a match with an archived client only does not link');
  ok(why.spc_FixtureIg0007 === 'several_accounts_match' && why.spc_FixtureIg0008 === 'several_accounts_match', 'two accounts for one slot: neither links');
  ok(why.spc_FixtureSn0001 === 'network_not_supported' && why.spc_FixtureBad001 === 'not_connected', 'an unknown network, or an account with no status, does not link');
  ok(!('spc_FixtureIg0009' in why) && !('spc_FixtureTt0009' in why) && plan.already_linked === 2, 'accounts already on a client are counted, not touched');
  ok(plan.needs_person.every(n => n.network && 'username' in n) && plan.needs_person.find(n => n.account_id === 'spc_FixtureIg0002').candidates.join() === 'fixturetwo,fixturetwob',
    'each "needs a person" names the network, the username and the clients it could be');
  ok(plan.links.every(l => l.network && l.match), 'each link says why it matched');
  ok(plan.accounts === accounts.length, 'the count covers every account Post for Me returned with a valid id');

  // A YouTube handle saved as @name also matches the username (exact, no @, case).
  const yt = m.planLinks([m.safeAccount(raw('spc_FixtureYt0002', 'youtube', 'FixtureTube'))], [prof('fixturetube', { youtube_channel_id: '@fixturetube' })]);
  ok(yt.links.length === 1 && yt.links[0].field === 'postforme_youtube_account_id', 'YouTube: a saved @handle equal to the username links');
  // A channel id is compared exactly (UC ids are case-sensitive).
  const ytCase = m.planLinks([m.safeAccount(raw('spc_FixtureYt0003', 'youtube', 'Other', { user_id: 'UCabc000000000000000000X' }))], [prof('fixturecase', { youtube_channel_id: 'ucabc000000000000000000x' })]);
  ok(ytCase.links.length === 0, 'a channel id that differs only in case does not link');

  // --- idempotent: after the links are saved, the same plan changes nothing ---
  const after = profiles.map(p => {
    const mine = plan.links.filter(l => l.slug === p.slug);
    const q = JSON.parse(JSON.stringify(p));
    for (const l of mine) { if (l.field === 'postforme_account_id') q.postforme_account_id = l.account_id; else q.extra[l.field] = l.account_id; }
    return q;
  });
  const again = m.planLinks(accounts.map(m.safeAccount).filter(Boolean), after);
  ok(again.links.length === 0 && again.already_linked === 5, 'a second run is a no-op (the three links read as already linked)');
  ok(same(again.needs_person.map(n => n.account_id + n.reason).sort(), plan.needs_person.map(n => n.account_id + n.reason).sort()), 'and lists the same "needs a person" rows');

  // The plan's answer carries no token, whatever the input carried.
  ok(!walk(plan).some(tokenish) && !/tok-|ref-|nested-secret/.test(JSON.stringify(plan)), 'the plan carries no token at any depth');
  // Changes for one client are grouped into one save.
  const changes = m.changesByClient(plan.links);
  ok(same(Object.keys(changes), ['fixtureone']) && same(changes.fixtureone, {
    postforme_instagram_account_id: 'spc_FixtureIg0001', postforme_account_id: 'spc_FixtureTt0001', postforme_youtube_account_id: 'spc_FixtureYt0001' }), 'links are grouped into one save per client');

  // --- the run: fetch (paged), plan, save once per client, one Sheet copy; dry_run writes nothing ---
  const page = (all, size) => async (offset, limit) => all.slice(offset, offset + Math.min(limit, size));
  const fake = (profilesIn, opts = {}) => {
    const state = { profiles: JSON.parse(JSON.stringify(profilesIn)), saves: [], copies: 0, fetched: [] };
    state.deps = {
      fetchPage: async (offset, limit) => { state.fetched.push(offset); return opts.fetchFail ? null : page(accounts, 50)(offset, limit); },
      readProfiles: async () => JSON.parse(JSON.stringify(state.profiles)),
      saveClient: async (row, changes) => {
        state.saves.push({ slug: row.slug, changes, at: row.updated_at });
        if (opts.refuse && opts.refuse[row.slug]) return { ok: false, error: opts.refuse[row.slug] };
        const p = state.profiles.find(x => x.slug === row.slug);
        for (const [f, v] of Object.entries(changes)) { if (f === 'postforme_account_id') p.postforme_account_id = v; else p.extra[f] = v; }
        p.updated_at = '2026-11-02T12:00:00Z';
        return { ok: true };
      },
      copySheet: async () => { state.copies++; return { ok: true }; },
    };
    return state;
  };
  const st = fake(profiles);
  const r1 = await m.runAccountSync(st.deps, { dryRun: false });
  ok(r1.ok && r1.linked.length === 3 && st.saves.length === 1 && st.saves[0].slug === 'fixtureone' && st.saves[0].at === '2026-11-01T00:00:00Z',
    'a run saves each client once, with the version it read');
  ok(st.copies === 1, 'one Sheet copy after the saves (a direct save only queues it)');
  ok(r1.needs_person.length === plan.needs_person.length && r1.already_linked === 2, 'the answer lists what needs a person');
  const r2 = await m.runAccountSync(st.deps, { dryRun: false });
  ok(r2.ok && r2.linked.length === 0 && st.saves.length === 1 && st.copies === 1 && r2.already_linked === 5, 'a second run changes nothing and copies nothing');
  ok(!walk(r1).some(tokenish) && !/tok-|ref-|nested-secret/.test(JSON.stringify(r1)), 'the run\'s answer carries no token at any depth');

  const dry = fake(profiles);
  const rd = await m.runAccountSync(dry.deps, { dryRun: true });
  ok(rd.ok && rd.dry_run === true && rd.linked.length === 3 && dry.saves.length === 0 && dry.copies === 0, 'dry_run plans the links and writes nothing');

  // A save the database refuses (someone edited the client, or the slot was taken meanwhile) is never retried
  // with an overwrite: it becomes "needs a person".
  const ref = fake(profiles, { refuse: { fixtureone: 'client_profile_version_conflict' } });
  const rr = await m.runAccountSync(ref.deps, { dryRun: false });
  ok(rr.ok && rr.linked.length === 0 && ref.saves.length === 1 && ref.copies === 0, 'a refused save links nothing and is not retried');
  ok(rr.needs_person.filter(n => n.reason === 'save_refused:client_profile_version_conflict').length === 3, 'each of its accounts needs a person, with the refusal');

  // Paging: every page is read until a short one; a failed read stops with no write.
  const many = Array.from({ length: 120 }, (_, i) => raw('spc_FixturePage' + String(i).padStart(3, '0'), 'instagram', 'page.' + i));
  const pg = fake([prof('pageclient', { instagram_handle: 'page.117' })]);
  pg.deps.fetchPage = async (offset, limit) => { pg.fetched.push(offset); return many.slice(offset, offset + limit); };
  const rp = await m.runAccountSync(pg.deps, { dryRun: true });
  ok(rp.accounts === 120 && same(pg.fetched, [0, 50, 100]) && rp.linked.length === 1 && rp.linked[0].account_id === 'spc_FixturePage117', 'every page of 50 is read (an account on page 3 links)');
  // Codex P2 on #2538: a list that never ends (the page cap reached with every page full) is incomplete, so a match
  // that looks unique may not be: refuse before planning or saving.
  const endless = fake([prof('pageclient', { instagram_handle: 'page.0' })]);
  let n = 0;
  endless.deps.fetchPage = async (offset, limit) => Array.from({ length: limit }, () => raw('spc_FixtureLoop' + String(n++).padStart(5, '0'), 'instagram', 'loop.' + n));
  const re = await m.runAccountSync(endless.deps, { dryRun: false });
  ok(!re.ok && re.error === 'postforme_list_incomplete' && endless.saves.length === 0 && n === m.PAGE_SIZE * m.MAX_PAGES, 'an account list past the page cap is refused as incomplete, with no save');
  const bad = fake(profiles, { fetchFail: true });
  const rb = await m.runAccountSync(bad.deps, { dryRun: false });
  ok(!rb.ok && rb.error === 'postforme_unreachable' && bad.saves.length === 0, 'a failed list read writes nothing');

  // --- wiring in client-profile-write (source checks; the function itself runs under Deno) ---
  const fn = require('fs').readFileSync(path.join(ROOT, 'supabase/functions/client-profile-write/index.ts'), 'utf8');
  const serve = fn.slice(fn.indexOf('Deno.serve('));
  const timerBranch = serve.slice(serve.indexOf('if (!admin) {'), serve.indexOf('const sa = serviceAccount();'));
  ok(timerBranch.indexOf('scheduledCaller(supabase, linkKey)') >= 0 && timerBranch.indexOf('scheduledCaller(supabase, linkKey)') < timerBranch.indexOf('pfmAccountsSync('),
    'without the admin key, the Vault check runs before anything else');
  ok(/action !== "pfm_accounts_sync"\) return json\(\{ ok: false, error: "unauthorized" \}, 403\)/.test(timerBranch) && /pfmAccountsSync\(supabase, body, null\)/.test(timerBranch),
    'the timer key reaches pfm_accounts_sync and nothing else');
  ok(/rpc\("pfm_account_link_key_ok", \{ p_key: given \}\)/.test(fn) && /data === true/.test(fn.slice(fn.indexOf('async function scheduledCaller'), fn.indexOf('async function fetchAccountPage')))
    && !/PFM_ACCOUNT_LINK_KEY/.test(fn), 'the timer key is checked by the database against Vault (the only copy); the function reads no secret of its own');
  ok(serve.indexOf('adminMember(') < serve.indexOf('action === "pfm_accounts_sync") return await pfmAccountsSync(supabase, body, member)'), 'from the page, the action needs an active admin member');
  const smmBranch = serve.slice(serve.indexOf('if (!admin && smmRead) {'), serve.indexOf('if (!admin) {'));
  ok(/authorizeStaffKey\(staffKey, \["admin", "smm"\]\)/.test(serve) && /action !== "pfm_account_choices"\) return json\(\{ ok: false, error: "unauthorized" \}, 403\)/.test(smmBranch) && /action === "pfm_account_pick"/.test(smmBranch) && /activeMember\(/.test(smmBranch) && !/adminMember|assignManager/.test(smmBranch),
    'an SMM key can read the account list (pfm_account_choices) and save the account pick, and nothing else');
  const fetcher = fn.slice(fn.indexOf('async function fetchAccountPage'), fn.indexOf('async function pfmAccountsSync'));
  ok(!/console\./.test(fetcher) && !/JSON\.stringify/.test(fetcher), 'the raw account list is never logged or re-serialised');
  const sync = fn.slice(fn.indexOf('async function pfmAccountsSync'), fn.indexOf('const MANAGER_SLUG'));
  ok(sync.indexOf('checkAccounts(changes)') < sync.indexOf('rpc("client_profile_admin_edit"') && /p_actor: AUTO_LINK_ACTOR/.test(sync) && /p_expected_updated_at: clean\(row\.updated_at\)/.test(sync),
    'each link: the network check, then the same save with the version read and the automatic link as the actor');
  ok(/runAccountSync\(/.test(sync) && /copyToSheet\(/.test(sync) && /authority_not_syncview/.test(sync), 'only while SyncView is the main copy; the Sheet copy is sent');
  ok(/AUTO_LINK_ACTOR = "Post for Me auto-link"/.test(fn), 'the history names the automatic link');
  ok(/rpc\("pfm_account_link_run_record"/.test(sync) && /trigger: member \? "admin" : "timer"/.test(sync) && !/console\.error\([^)]*logErr\.message/.test(sync),
    'every run is recorded for the watcher (best effort; a failure logs only its code)');

  // --- the account pick for every network (OPEN_REPAIRS 712): which accounts may be OFFERED; nothing links itself ---
  {
    const acct = (id, platform, name, extra) => m.safeAccount(raw(id, platform, 'u_' + id.slice(-4), Object.assign({ metadata: { display_name: name } }, extra || {})));
    const fbA = acct('spc_FixtureFbA001', 'facebook', 'Ana Lima Studio');
    const fbB = acct('spc_FixtureFbB001', 'facebook', 'ANA LIMA - Coaching');
    const fbC = acct('spc_FixtureFbC001', 'facebook', 'Someone Else');
    const fbD = acct('spc_FixtureFbD001', 'facebook', 'Ana Lima Fan Page');
    const fbOff = acct('spc_FixtureFbE001', 'facebook', 'Ana Lima Old', { status: 'disconnected' });
    const ig = acct('spc_FixtureIg0009', 'instagram', 'Ana Lima');
    const liOrg = acct('spc_FixtureLiOrg01', 'linkedin', 'Lima Holdings Ltd', { external_id: 'ANA lima' });
    const liSlug = acct('spc_FixtureLiPers1', 'linkedin', 'A. L.', { external_id: 'mine' });
    const liOther = acct('spc_FixtureLiOther', 'linkedin', 'Another Co', { external_id: 'Somebody Else' });
    const yt1 = acct('spc_FixtureYt0001', 'youtube', 'Ana Lima Channel');
    const yt2 = acct('spc_FixtureYt0002', 'youtube', 'Ana Lima Español');
    const tt = acct('spc_FixtureTt0009', 'tiktok_business', 'Aña Lima');
    const mine = prof('mine', { display_name: 'Ana Lima', extra: { postforme_instagram_account_id: ig.id, postforme_facebook_account_id: fbA.id } });
    const other = prof('other', { display_name: 'Other Client', extra: { postforme_facebook_account_id: fbD.id } });
    const all = [fbA, fbB, fbC, fbD, fbOff, ig, yt1, yt2, tt, liOrg, liSlug, liOther];
    const ids = r => r.accounts.map(x => x.id);
    let r = m.accountChoices(all, [mine, other], 'mine', 'facebook');
    ok(r.saved_id === fbA.id && r.accounts[0].id === fbA.id && r.accounts[0].saved === true && r.accounts[0].name === 'Ana Lima Studio', 'the saved account is listed first, by name');
    ok(same(ids(r), [fbA.id, fbB.id]), 'offered: connected, on no client, name contains the client\'s name (case and punctuation ignored); not C (other name), D (another client has it), E (disconnected)');
    r = m.accountChoices(all, [prof('mine', { display_name: 'Ana Lima', extra: { postforme_instagram_account_id: ig.id } }), other], 'mine', 'facebook');
    ok(r.saved_id === '' && same(ids(r), [fbA.id, fbB.id]), 'none saved: the matching accounts are offered, none is chosen');
    r = m.accountChoices(all, [mine, other], 'mine', 'youtube');
    ok(same(ids(r), [yt1.id, yt2.id]), 'youtube: two channels whose names contain the client name are both offered, by channel name');
    r = m.accountChoices(all, [mine, other], 'mine', 'tiktok');
    ok(same(ids(r), [tt.id]), 'tiktok: accents are ignored, and tiktok_business counts as TikTok');
    r = m.accountChoices(all, [mine, other], 'mine', 'instagram');
    ok(same(ids(r), [ig.id]), 'instagram: only the saved account (nothing else matches)');
    r = m.accountChoices(all, [mine, other], 'mine', 'linkedin');
    ok(same(ids(r), [liOrg.id, liSlug.id]) && r.saved_id === '', 'linkedin: a company page is offered by external_id (client name or slug) though its own name differs; another client\'s external_id is not');
    r = m.accountChoices([fbB], [prof('mine', { display_name: 'Ana Lima', extra: { postforme_facebook_account_id: fbA.id } })], 'mine', 'facebook');
    ok(r.accounts[0].id === fbA.id && r.accounts[0].connected === false && r.accounts[0].name === '', 'a saved account missing from Post for Me is still listed, as not connected');
    r = m.accountChoices(all, [prof('mine', { display_name: 'Li', extra: {} })], 'mine', 'facebook');
    ok(r.accounts.length === 0, 'a very short client name matches nothing');
    r = m.accountChoices(all, [prof('mine', { display_name: 'Ana Lima', archived_at: '2026-01-01T00:00:00Z', extra: {} })], 'mine', 'facebook');
    ok(r.accounts.length === 0, 'an archived client is offered nothing');
    ok(m.accountChoices(all, [mine], 'mine', 'twitter').accounts.length === 0, 'an unknown network offers nothing');
    ok(m.externalIdIsClient('Ana-Lima', { slug: 'mine', display_name: 'Ana Lima' }) === true && m.externalIdIsClient('Ana', { slug: 'x', display_name: 'Ana Lima' }) === false && m.externalIdIsClient('', { slug: '', display_name: '' }) === false, 'external_id: equals the slug or full name, folded; a part of the name or an empty value does not');
    ok(m.nameContainsClient('Ana-Lima | Coaching', 'ana  lima') === true && m.nameContainsClient('Ana', 'Ana Lima') === false, 'the name rule: whole name inside, punctuation and case ignored');
  }
  {
    const fnSrc = require('fs').readFileSync(path.join(ROOT, 'supabase/functions/client-profile-write/index.ts'), 'utf8');
    const pick = fnSrc.slice(fnSrc.indexOf('async function pfmAccountPick'), fnSrc.indexOf('Deno.serve('));
    ok(/account_not_offered/.test(pick) && pick.indexOf('account_not_offered') < pick.indexOf('rpc("client_profile_admin_edit"') && /p\.connected === true/.test(pick), 'the pick refuses an account the list did not offer, before any save');
    ok(/checkAccounts\(\{ \[field\]: accountId \}\)/.test(pick) && /p_changes: \{ \[field\]: accountId \}/.test(pick), 'the pick saves only that network\'s slot, after the network check');
    ok(/"pfm_account_choices", "pfm_account_pick"\]/.test(fnSrc) && fnSrc.indexOf('return await pfmAccountPick(') > 0, 'from the page, both actions need an active member (admins always; an SMM key may read and pick, checked by the staff key branch)');
    ok(!/console\./.test(fnSrc.slice(fnSrc.indexOf('async function accountChoicesFor'), fnSrc.indexOf('async function pfmAccountPick'))), 'the account list is never logged');
  }

  // --- one page read survives a refusal that passes (9 Nov: four Post for Me reads at once, one refused, "Could not read") ---
  {
    const seq = answers => { let i = 0; const waits = []; return { calls: () => i, waits, fetchOnce: async () => { const a = answers[Math.min(i, answers.length - 1)]; i++; if (a instanceof Error) throw a; return a; }, sleep: async ms => { waits.push(ms); } }; };
    const page = [raw('spc_FixtureIg0100', 'instagram', 'a')];
    let q = seq([{ status: 429, retryAfter: null, list: null }, { status: 200, list: page }]);
    ok(same(await m.readAccountPage(q.fetchOnce, q.sleep), page) && q.calls() === 2 && q.waits.length === 1 && q.waits[0] >= 400 && q.waits[0] < 700, 'a 429 is read again after a short pause, and the list comes back');
    q = seq([{ status: 429, retryAfter: '1', list: null }, { status: 503, list: null }, { status: 200, list: page }]);
    ok(same(await m.readAccountPage(q.fetchOnce, q.sleep), page) && q.calls() === 3 && q.waits[0] === 1000, 'Retry-After is honoured, and a 5xx is read again too');
    q = seq([{ status: 429, retryAfter: '600', list: null }, { status: 200, list: page }]);
    ok(same(await m.readAccountPage(q.fetchOnce, q.sleep), page) && q.waits[0] === 2500, 'a long Retry-After is capped (the page is waiting)');
    q = seq([new Error('network'), { status: 200, list: page }]);
    ok(same(await m.readAccountPage(q.fetchOnce, q.sleep), page) && q.calls() === 2, 'no answer is read again');
    q = seq([{ status: 429, list: null }]);
    ok(await m.readAccountPage(q.fetchOnce, q.sleep) === null && q.calls() === m.READ_TRIES && m.READ_TRIES === 3, 'refused every time: null after three reads, never an endless loop');
    for (const st of [401, 403, 404, 400]) {
      q = seq([{ status: st, list: null }, { status: 200, list: page }]);
      ok(await m.readAccountPage(q.fetchOnce, q.sleep) === null && q.calls() === 1, 'a ' + st + ' is final: not read again');
    }
    q = seq([{ status: 200, list: null }]);
    ok(await m.readAccountPage(q.fetchOnce, q.sleep) === null && q.calls() === 1, 'a 200 that is not a list is final (null)');
    const fnSrc = require('fs').readFileSync(path.join(ROOT, 'supabase/functions/client-profile-write/index.ts'), 'utf8');
    const fetcher2 = fnSrc.slice(fnSrc.indexOf('async function fetchAccountPage'), fnSrc.indexOf('async function pfmAccountsSync'));
    ok(/return await readAccountPage\(/.test(fetcher2) && /retry-after/.test(fetcher2), 'the function reads each page through readAccountPage, passing Retry-After on');
  }

  console.log(`postforme-accounts: ${passed} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });

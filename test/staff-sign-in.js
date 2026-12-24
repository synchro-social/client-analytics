'use strict';
/*
 * Signing in with Google or an emergency code (supabase/functions/staff-sign-in). Executed with a made-up Google: its
 * keys are generated here, so a token is really signed and really checked. Nothing reaches a network.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { stripTypeScriptTypes } = require('module');
const FN = path.resolve(__dirname, '..', 'supabase', 'functions');
let passed = 0;
const ok = (c, m) => { assert.ok(c, m); passed++; console.log('  ok  ' + m); };
const same = (a, b, m) => { assert.deepStrictEqual(a, b, m); passed++; console.log('  ok  ' + m); };

const NOW = Date.parse('2026-12-28T12:00:00Z'), S = NOW / 1000;
const CLIENT = 'fixture.apps.googleusercontent.com';
const b64 = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const RSA = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'staff-sign-in-'));
  for (const f of ['_shared/staff-pass.ts', 'staff-sign-in/google.ts', 'staff-sign-in/sign-in.ts']) {
    const to = path.join(dir, f.replace(/\.ts$/, '.mjs'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, stripTypeScriptTypes(fs.readFileSync(path.join(FN, f), 'utf8')).replace(/\.ts"/g, '.mjs"'));
  }
  const load = f => import(pathToFileURL(path.join(dir, f)).href);
  const G = await load('staff-sign-in/google.mjs'), I = await load('staff-sign-in/sign-in.mjs'), P = await load('_shared/staff-pass.mjs');

  // ---- Google's token ----
  const pair = await crypto.subtle.generateKey(RSA, true, ['sign', 'verify']), stranger = await crypto.subtle.generateKey(RSA, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' };
  const token = async (claims, { head, by = pair } = {}) => {
    const body = b64({ alg: 'RS256', kid: 'k1', ...head }) + '.' + b64({ iss: 'https://accounts.google.com', aud: CLIENT, sub: 'g-1', email: 'Person@Company.example', email_verified: true, hd: 'company.example', iat: S - 5, exp: S + 3600, ...claims });
    return body + '.' + Buffer.from(await crypto.subtle.sign(RSA.name, by.privateKey, Buffer.from(body))).toString('base64url');
  };
  let asked = 0, certs = () => new Response(JSON.stringify({ keys: [jwk] }));
  let clock = NOW;
  const verify = G.googleVerifier(async () => { asked++; return certs(); }, () => clock);
  same(await verify(await token(), CLIENT), { ok: true, identity: { sub: 'g-1', email: 'person@company.example' } }, 'a good token gives the account and its address');
  ok((await verify(await token({ email: 'someone@gmail.com', hd: undefined }), CLIENT)).ok, 'a Gmail address is good without a company');
  ok(asked === 1, 'Google’s keys are read once and kept');
  const bad = async (t, m, code = 'google_not_valid') => same(await verify(await t, CLIENT), { ok: false, status: 401, code }, m);
  await bad(token({}, { by: stranger }), 'signed by somebody else: refused');
  await bad(token({ aud: 'other.apps.googleusercontent.com' }), 'made for another site: refused');
  await bad(token({ iss: 'https://evil.example' }), 'from another issuer: refused');
  await bad(token({ exp: S - 120 }), 'too old: refused');
  await bad(token({ iat: S + 600 }), 'from the future: refused');
  await bad(token({}, { head: { alg: 'none' } }), 'no signature asked: refused');
  await bad(token({}, { head: { alg: 'HS256' } }), 'another kind of signature: refused');
  await bad(token({ sub: '' }), 'no account: refused');
  await bad(token({ email_verified: false }), 'an address Google did not check: refused', 'google_email_not_verified');
  await bad(token({ hd: undefined }), 'a company address on a private Google account: refused', 'google_email_not_verified');
  await bad(token({ email: 'a@other.example' }), 'an address of another company: refused', 'google_email_not_verified');
  const [h, , s] = (await token()).split('.');
  await bad(h + '.' + b64({ iss: 'https://accounts.google.com', aud: CLIENT, sub: 'g-2', email: 'x@gmail.com', email_verified: true, iat: S, exp: S + 60 }) + '.' + s, 'changed after signing: refused');
  for (const junk of ['', 'a.b', 'a.b.c', null, {}]) ok(!(await verify(junk, CLIENT)).ok, 'junk is refused: ' + JSON.stringify(junk));
  ok(!(await verify(await token({ aud: '' }), '')).ok, 'no client id set: nobody gets in');
  clock = NOW + 30 * 1000;
  asked = 0; await verify(await token({}, { head: { kid: 'new' } }), CLIENT);
  ok(asked === 0, 'made-up key names do not make us ask Google each time');
  clock = NOW + 2 * 60 * 1000; certs = () => new Response(JSON.stringify({ keys: [jwk, { ...jwk, kid: 'new' }] }));
  ok((await verify(await token({}, { head: { kid: 'new' } }), CLIENT)).ok, 'a new Google key is read when it appears');
  const down = G.googleVerifier(async () => { throw new Error('down'); }, () => NOW), quiet = console.error; console.error = () => {};
  same(await down(await token(), CLIENT), { ok: false, status: 503, code: 'google_unavailable' }, 'Google out of reach says so, it does not refuse the person');
  console.error = quiet;

  // ---- signing in ----
  const people = { boss: { id: 'boss', name: 'Fixture Boss', email: null, role: 'admin', team: null, active: true }, ed: { id: 'ed', name: 'Fixture Editor', email: null, role: 'editor', team: 'video', active: true }, left: { id: 'left', name: 'Fixture Left', email: null, role: 'smm', team: null, active: false } };
  const world = (flag = { mode: 'on', client_id: CLIENT }) => {
    const w = { flag, logins: [{ member_id: 'boss', email: 'boss@company.example', google_sub: null }, { member_id: 'ed', email: 'ed@gmail.com', google_sub: 'g-ed' }, { member_id: 'left', email: 'left@company.example', google_sub: null }], passes: [], log: [] };
    const login = f => { const l = w.logins.find(f); return l ? { member_id: l.member_id, google_sub: l.google_sub, member: people[l.member_id] } : null; };
    const store = {
      settings: async () => w.flag, loginBySub: async x => login(l => l.google_sub === x), loginByEmail: async x => login(l => l.email === x),
      bind: async (id, sub) => { const l = w.logins.find(r => r.member_id === id && !r.google_sub); if (l) l.google_sub = sub; return !!l; },
      member: async id => people[id] || null,
      addPass: async r => { w.passes.push({ id: 'p' + (w.passes.length + 1), ...r }); if (w.onAdd) w.onAdd(); return 'p' + w.passes.length; },
      cancel: async id => { for (const p of w.passes) if (p.id === id || p.parent_id === id) p.revoked_at = 'now'; }, used: async id => { w.passes.find(p => p.id === id).last_used_at = 'now'; },
      codes: async () => w.passes.filter(p => p.kind === 'code' && !p.revoked_at).map(p => ({ id: p.id, member_id: p.member_id, member: people[p.member_id].name, created_at: '', last_used_at: p.last_used_at || null })),
      log: async e => { w.log.push(e); },
    };
    const resolve = async (given, kinds) => {
      if (w.down) return { ok: false, status: 503, code: 'authorization_unavailable' };
      const hash = await P.staffPassHash(String(given)), p = w.passes.find(r => r.token_hash === hash && !r.revoked_at && kinds.includes(r.kind)), m = p && people[p.member_id];
      const by = p && people[p.issued_by];
      if (p && (p.kind === 'code' || p.parent_id) && !(by && by.active && by.role === 'admin')) return { ok: false, status: 401, code: 'staff_pass_not_valid' };
      return m && m.active ? { ok: true, id: p.id, kind: p.kind, role: P.roleForStaffMember(m.role), member: m, issued_by: p.issued_by || null } : { ok: false, status: 401, code: 'staff_pass_not_valid' };
    };
    const google = async (cred, client) => cred && client === CLIENT ? { ok: true, identity: cred } : { ok: false, status: 401, code: 'google_not_valid' };
    w.ask = (body, key = '') => I.signIn(body, key, { store, google, resolve, now: () => NOW });
    w.google = (sub, email) => w.ask({ action: 'google', credential: { sub, email } });
    return w;
  };
  const err = (a, status, error, m) => same([a.status, a.body], [status, { ok: false, error }], m);

  let w = world(), a = await w.google('g-boss', 'boss@company.example');
  ok(a.status === 200 && /^svp_/.test(a.body.pass) && a.body.role === 'admin' && a.body.member.name === 'Fixture Boss', 'a person on the list gets their own pass, name and role');
  ok(w.passes[0].token_hash === await P.staffPassHash(a.body.pass) && !JSON.stringify([w.passes, w.log]).includes(a.body.pass), 'only the hash is kept, and the pass is not in the log');
  ok(w.passes[0].kind === 'session' && Date.parse(w.passes[0].expires_at) - NOW === 90 * 864e5 && w.logins[0].google_sub === 'g-boss', 'the sign-in ends after 90 days, and the Google account is tied to the person');
  err(await w.google('g-other', 'boss@company.example'), 403, 'not_on_team_list', 'the same address on another Google account does not get in');
  ok((await w.google('g-boss', 'renamed@company.example')).status === 200, 'a changed address on the same Google account does');
  ok((await w.google('g-ed', 'ed@gmail.com')).body.role === 'creative', 'an editor gets the creative role');
  err(await w.google('g-x', 'nobody@gmail.com'), 403, 'not_on_team_list', 'an address that is not on the list does not get in');
  err(await w.google('g-left', 'left@company.example'), 403, 'not_on_team_list', 'a person switched off on the team list does not get in');
  ok(w.logins[2].google_sub === null, 'and no account is tied to them');
  err(await w.ask({ action: 'google', credential: null }), 401, 'google_not_valid', 'a refused Google token opens nothing');
  for (const flag of [undefined, null, { mode: 'off', client_id: CLIENT }, { mode: 'yes', client_id: CLIENT }]) err(await world(flag === undefined ? {} : flag).google('g-boss', 'boss@company.example'), 403, 'google_not_open', 'switch off or missing: closed ' + JSON.stringify(flag));
  w = world({ mode: 'preview', client_id: CLIENT, member_ids: ['boss'] });
  ok((await w.google('g-boss', 'boss@company.example')).status === 200, 'preview: a listed person gets in');
  err(await w.google('g-ed', 'ed@gmail.com'), 403, 'google_not_open', 'preview: anybody else is told it is not open yet');

  // ---- emergency codes ----
  w = world(); const boss = (await w.google('g-boss', 'boss@company.example')).body.pass, ed = (await w.google('g-ed', 'ed@gmail.com')).body.pass;
  err(await w.ask({ action: 'code_add', member_id: 'ed' }, 'shared-admin-key'), 401, 'sign_in_needed', 'a shared role key cannot make codes');
  for (const action of ['codes', 'code_add', 'code_cancel']) err(await w.ask({ action, member_id: 'boss' }, ed), 403, 'admin_only', 'only an admin: ' + action);
  err(await w.ask({ action: 'code_add', member_id: 'left' }, boss), 400, 'not_on_team_list', 'no code for a person who is switched off');
  a = await w.ask({ action: 'code_add', member_id: 'ed' }, boss);
  const code = a.body.code;
  ok(a.status === 200 && w.passes.at(-1).kind === 'code' && w.passes.at(-1).issued_by === 'boss' && !JSON.stringify([w.passes, w.log]).includes(code), 'an admin makes a code; only its hash is kept, with who made it');
  same((await w.ask({ action: 'codes' }, boss)).body.codes.map(c => [c.member, c.last_used_at]), [['Fixture Editor', null]], 'the list shows whose it is, never the code');
  w.flag = { mode: 'off' };
  a = await w.ask({ action: 'code', code });
  ok(a.status === 200 && a.body.member.id === 'ed' && a.body.pass !== code, 'the code signs its person in without Google, with a pass of its own');
  const byCode = a.body.pass;
  err(await w.ask({ action: 'codes' }, code), 401, 'sign_in_needed', 'a code by itself is not a sign-in');
  err(await w.ask({ action: 'code', code: byCode }), 401, 'code_not_valid', 'a sign-in is not a code');
  ok((await w.ask({ action: 'code_cancel', id: a.body.pass }, boss)).status === 404, 'only codes can be cancelled there');
  ok((await w.ask({ action: 'code_cancel', id: w.passes.find(p => p.kind === 'code').id }, boss)).status === 200, 'an admin cancels it');
  err(await w.ask({ action: 'code', code }), 401, 'code_not_valid', 'then it does not work any more');
  err(await w.ask({ action: 'sign_out' }, byCode), 401, 'sign_in_needed', 'and the sign-in made with it has ended too');
  const second = (await w.ask({ action: 'code_add', member_id: 'ed' }, boss)).body, viaSecond = (await w.ask({ action: 'code', code: second.code })).body.pass;
  ok(w.passes.at(-1).parent_id === second.id && w.passes.at(-1).issued_by === 'boss', 'a sign-in made with a code remembers the code and the admin who made it');
  people.boss.active = false;
  err(await w.ask({ action: 'code', code: second.code }), 401, 'code_not_valid', 'the admin who made it is switched off: they cannot come back in with it');
  err(await w.ask({ action: 'sign_out' }, viaSecond), 401, 'sign_in_needed', 'nor stay in with it');
  people.boss.active = true;
  // An admin signs in with another admin's code and makes a second code there: it still ends with the first admin.
  people.boss2 = { ...people.boss, id: 'boss2', name: 'Fixture Boss Two' };
  const asTwo = (await w.ask({ action: 'code', code: (await w.ask({ action: 'code_add', member_id: 'boss2' }, boss)).body.code })).body.pass;
  const chained = (await w.ask({ action: 'code_add', member_id: 'boss2' }, asTwo)).body.code;
  ok((await w.ask({ action: 'code', code: chained })).status === 200, 'a code made while signed in with a code works');
  people.boss.active = false;
  err(await w.ask({ action: 'code', code: chained }), 401, 'code_not_valid', 'and ends with the admin the first code came from');
  people.boss.active = true;
  w.onAdd = () => { w.passes.find(p => p.id === second.id).revoked_at = 'now'; };
  err(await w.ask({ action: 'code', code: second.code }), 401, 'code_not_valid', 'cancelled while it is being used: refused');
  ok(w.passes.at(-1).revoked_at === 'now', 'and no sign-in is left behind');
  w.onAdd = null;
  for (let i = 0; i < 5; i++) await w.ask({ action: 'code_add', member_id: 'ed' }, boss);
  err(await w.ask({ action: 'code_add', member_id: 'ed' }, boss), 409, 'too_many_codes', 'five codes for a person at most');
  ok((await w.ask({ action: 'sign_out' }, ed)).status === 200 && (await w.ask({ action: 'sign_out' }, ed)).status === 401, 'signing out ends the pass');
  err(await w.ask({ action: 'nothing' }, boss), 400, 'bad_request', 'an unknown ask is refused');
  w.down = true;
  err(await w.ask({ action: 'code', code }), 503, 'unavailable', 'no database: try again, not "wrong code"');
  err(await w.ask({ action: 'codes' }, boss), 503, 'unavailable', 'and the same for an admin');

  const verifySrc = fs.readFileSync(path.join(FN, 'key-verify/index.ts'), 'utf8');
  ok(/const SESSION_MS = 90 \* 24 \* 60 \* 60 \* 1000;/.test(verifySrc) && I.SESSION_MS === 90 * 864e5, 'key-verify moves the end on by the same 90 days');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`staff-sign-in: ${passed} checks passed`);
})().catch(e => { console.error('FAIL staff-sign-in:', e.message); process.exit(1); });

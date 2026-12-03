'use strict';
/*
 * cloud-edit-links sign-in: every action needs a personal SyncMate pass that
 * belongs to an active row of hf_team_members, the same check the Synchro
 * connector makes. The logic lives in signin.mjs (run here for real, with a
 * mocked database); index.ts is checked for the wiring.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'functions', 'cloud-edit-links');

const GOOD = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const INACTIVE = '0f1e2d3c4b5a69788796a5b4c3d2e1f0';
const rows = { [GOOD]: { name: 'Fixture Member', active: true }, [INACTIVE]: { name: 'Gone Member', active: false } };

// A stand-in for the service role client: records every lookup it is asked for.
function mockDb() {
  const lookups = [];
  return {
    lookups,
    from(table) {
      assert.strictEqual(table, 'hf_team_members');
      return {
        select(cols) {
          assert.strictEqual(cols, 'name,active');
          return { eq(col, val) { assert.strictEqual(col, 'token'); lookups.push(val); return { maybeSingle: async () => ({ data: rows[val] || null, error: null }) }; } };
        },
      };
    },
  };
}
const headers = (h) => new Headers(h || {});

(async () => {
  const s = await import(path.join(dir, 'signin.mjs'));

  // Where the pass comes from: header first, then body.key.
  assert.strictEqual(s.PASS_HEADER, 'x-syncmate-key');
  assert.strictEqual(s.passFrom(headers({ 'x-syncmate-key': ` ${GOOD} ` }), { key: 'other' }), GOOD, 'the header wins and is trimmed');
  assert.strictEqual(s.passFrom(headers(), { key: ` ${GOOD} ` }), GOOD, 'the body field key is accepted');
  assert.strictEqual(s.passFrom(headers(), { key: 42 }), '', 'a non-text key counts as none');
  assert.strictEqual(s.passFrom(headers(), null), '');

  // No key: refused without touching the database.
  let db = mockDb();
  assert.strictEqual(await s.memberForPass(db, s.passFrom(headers(), { action: 'usage' })), null, 'no key');
  assert.strictEqual(db.lookups.length, 0, 'no key never reaches the database');

  // Malformed key: refused without touching the database.
  assert.strictEqual(await s.memberForPass(db, "x' or '1'='1"), null);
  assert.strictEqual(db.lookups.length, 0, 'a malformed key never reaches the database');

  // Bad (unknown) key.
  assert.strictEqual(await s.memberForPass(db, 'ffffffffffffffffffffffffffffffff'), null, 'unknown key');

  // Inactive key.
  assert.strictEqual(await s.memberForPass(db, INACTIVE), null, 'inactive key');

  // Good key, from either place.
  assert.strictEqual(await s.memberForPass(db, s.passFrom(headers({ 'x-syncmate-key': GOOD }), {})), 'Fixture Member', 'good key in the header');
  assert.strictEqual(await s.memberForPass(db, s.passFrom(headers(), { key: GOOD })), 'Fixture Member', 'good key in the body');

  // The refusal is one fixed answer that carries nothing else.
  assert.deepStrictEqual(s.SIGN_IN_NEEDED, { error: 'sign in needed' });

  // Wiring in index.ts: the check sits before any action, answers 401, the new
  // header is allowed for CORS, OPTIONS stays open, and the pass is never logged or echoed.
  const idx = fs.readFileSync(path.join(dir, 'index.ts'), 'utf8');
  assert.ok(/from "\.\/signin\.mjs"/.test(idx), 'index.ts imports the sign-in logic');
  const optionsAt = idx.indexOf('req.method === "OPTIONS"');
  const authAt = idx.indexOf('memberForPass(sb,');
  const firstActionAt = idx.indexOf('b.action === "new_job"');
  assert.ok(optionsAt > -1 && optionsAt < authAt, 'OPTIONS is answered before the sign-in check');
  assert.ok(authAt > -1 && authAt < firstActionAt, 'the sign-in check runs before every action');
  assert.ok(/SIGN_IN_NEEDED, 401/.test(idx), 'a refusal is a 401');
  assert.ok(/access-control-allow-headers[^\n]*PASS_HEADER/.test(idx), 'CORS allows the pass header');
  assert.ok(!/console\.(log|error|warn|info|debug)/.test(idx + fs.readFileSync(path.join(dir, 'signin.mjs'), 'utf8')), 'nothing is logged');
  assert.ok(/MAX_BUCKET_BYTES = 20 \* 1024 \* 1024 \* 1024/.test(idx), 'the 20 GB cap is unchanged');
  assert.ok(idx.includes('const JOB_RE = /^[a-z0-9-]{3,40}$/;') && idx.includes('const FILE_RE = /^[A-Za-z0-9._-]{1,120}$/;'), 'job and file patterns are unchanged');

  console.log('cloud-edit-links sign-in checks passed');
})().catch((e) => { console.error(e); process.exit(1); });

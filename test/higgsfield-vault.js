#!/usr/bin/env node
// Client Vault actions in studio_action (vault.mjs): each forwards to the client-vault edge function with the
// caller's own pass, never a service key. Offline: fetch is mocked; every name is made up.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

(async () => {
  const sa = await import(path.join(dir, 'studioaction.mjs'));
  const calls = [];
  const mk = (answer, opts = {}) => ({
    vault: () => ({
      pass: async () => ('pass' in opts ? opts.pass : 'personal-pass-1'),
      who: opts.who === undefined ? null : opts.who,
      url: 'https://example.test/functions/v1/client-vault',
      fetch: async (url, init) => { calls.push({ url, init }); if (opts.throws) throw new Error('boom'); return answer; },
      timeout: () => undefined,
    }),
  });
  const ok = (obj) => ({ ok: true, status: 200, text: async () => JSON.stringify(obj) });

  for (const n of ['vault_everything', 'vault_list', 'vault_save', 'vault_read', 'vault_upload_link', 'vault_download_link', 'vault_link_videos', 'vault_delete', 'vault_usage']) {
    assert.ok(sa.ACTION_NAMES.includes(n), n + ' is a studio action');
  }
  assert.ok(!/name: "vault_/.test(fs.readFileSync(path.join(dir, 'index.ts'), 'utf8')), 'no new top-level tool');

  // Maps the name, sends the caller's pass in the header, never overrides the action, drops unknown fields.
  let out = await sa.studioAction(mk(ok({ files: [] })), 'vault_list', { client: 'testclient', area: 'context', action: 'delete', service_key: 'x', path: undefined });
  assert.ok(/files/.test(out), 'the answer is passed on');
  let c = calls.pop();
  assert.strictEqual(c.url, 'https://example.test/functions/v1/client-vault');
  assert.strictEqual(c.init.headers['x-syncmate-key'], 'personal-pass-1', "the caller's own pass goes on");
  const body = JSON.parse(c.init.body);
  assert.deepStrictEqual(body, { action: 'list', client: 'testclient', area: 'context' }, 'mapped action, only allowed fields');

  // The shared team pass sends who.
  await sa.studioAction(mk(ok({}), { who: 'Sam' }), 'vault_usage', {});
  assert.deepStrictEqual(JSON.parse(calls.pop().init.body), { action: 'usage', who: 'Sam' }, 'who is sent');

  // Every mapped name.
  const want = { vault_everything: 'everything', vault_save: 'save_text', vault_read: 'read_text', vault_upload_link: 'upload_link', vault_download_link: 'download_link', vault_link_videos: 'link_videos', vault_delete: 'delete' };
  for (const [name, action] of Object.entries(want)) {
    await sa.studioAction(mk(ok({})), name, { client: 'testclient', path: 'p', videos: ['13'] });
    assert.strictEqual(JSON.parse(calls.pop().init.body).action, action, name + ' forwards as ' + action);
  }

  // Refusals are said plainly; no pass, network failure, vault says no.
  out = await sa.studioAction(mk(ok({}), { pass: null }), 'vault_usage', {});
  assert.ok(/personal pass was not found/.test(out) && calls.length === 0, 'no pass: nothing is sent');
  out = await sa.studioAction(mk(null, { throws: true }), 'vault_usage', {});
  assert.ok(/Could not reach the Client Vault/.test(out), 'network failure said plainly');
  out = await sa.studioAction(mk({ ok: false, status: 403, text: async () => JSON.stringify({ error: 'brain is read only' }) }), 'vault_delete', { path: 'clients/x/brain/a.md' });
  assert.ok(/said no \(403\): brain is read only/.test(out), 'the vault refusal is passed on');

  // Long answers are cut.
  out = await sa.studioAction(mk({ ok: true, status: 200, text: async () => 'x'.repeat(40000) }), 'vault_read', { path: 'p' });
  assert.ok(out.length < 31000 && /cut/.test(out), 'long answer cut');

  // No service key anywhere in the forwarding.
  const src = fs.readFileSync(path.join(dir, 'vault.mjs'), 'utf8');
  assert.ok(!/SERVICE_ROLE|service_role/.test(src), 'vault.mjs never uses a service key');
  const idx = fs.readFileSync(path.join(dir, 'index.ts'), 'utf8');
  assert.ok(/vault: \(\) => vaultDeps\(passOf, args\.who\)/.test(idx), 'index.ts hands the caller pass on');
  assert.ok(/passFor\(req\)\)/.test(idx), 'callTool gets the pass of this request');
  // passOf must be in scope where studio_action is built (runTool), not only in callTool: a missed hop made every
  // vault call fail with "passOf is not defined" while the string checks above still passed.
  const runToolSrc = idx.slice(idx.indexOf('async function runTool('), idx.indexOf('function reply('));
  assert.ok(/async function runTool\([^\n]*passOf: \(\) => Promise<string \| null>/.test(runToolSrc), 'runTool takes passOf');
  assert.ok(/runTool\(name, rawArgs, member, advisorOk, passOf\)/.test(idx), 'callTool hands passOf to runTool');
  assert.ok(/vaultDeps\(passOf, args\.who\)/.test(runToolSrc), 'the vault deps are built inside runTool');
  console.log('higgsfield-vault: ok');
})().catch((e) => { console.error(e); process.exit(1); });

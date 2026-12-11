#!/usr/bin/env node
// Automatic Client Vault activity line (vaultlog.mjs): one fixed-words line per client call, appended through the
// vault code with the caller's pass, quiet on every failure, no arguments or contents in the line. Offline.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

(async () => {
  const vl = await import(path.join(dir, 'vaultlog.mjs'));
  const vt = await import(path.join(dir, 'vault.mjs'));
  const T0 = Date.UTC(2026, 11, 10, 0, 5, 30);

  // Which calls are logged.
  assert.deepStrictEqual(vl.activityTarget('client_brain', { client: ' Some Client ', topic: 'secret topic' }), { client: 'Some Client', tool: 'client_brain', action: '', slug: false });
  assert.strictEqual(vl.activityTarget('clients', {}), null, 'the client list names no client');
  assert.strictEqual(vl.activityTarget('client_brain', { handbook: 'start' }), null, 'no client, no line');
  assert.strictEqual(vl.activityTarget('create', { prompt: 'x' }), null);
  assert.strictEqual(vl.activityTarget('studio_action', { action: 'vault_save', args: { client: 'c' } }), null, 'vault calls are never logged (no loop)');
  assert.strictEqual(vl.activityTarget('studio_action', { action: 'checkin_done', args: { client: 'c' } }), null);
  assert.strictEqual(vl.activityTarget('studio_action', { action: 'calendar_summary', args: {} }), null);
  assert.deepStrictEqual(vl.activityTarget('studio_action', { action: 'review_notes', args: { client: 'Some Client' } }), { client: 'Some Client', tool: 'studio_action', action: 'review_notes', slug: false });
  assert.deepStrictEqual(vl.activityTarget('studio_action', { action: 'graphic_kit', args: { client_slug: 'some-slug' } }), { client: 'some-slug', tool: 'studio_action', action: 'graphic_kit', slug: true });

  // The line: fixed words only.
  const line = vl.activityLine(T0, 'Pat', vl.activityTarget('client_brain', { client: 'Some Client', topic: 'https://x.test/secret?k=1' }));
  assert.strictEqual(line, '- 2026-12-10 00:05 UTC | Pat | client_brain | read the brain');
  assert.ok(!/x\.test|secret|Some Client/.test(line), 'no arguments, links or client names in the line');
  assert.strictEqual(vl.activityLine(T0, '', { tool: 'studio_action', action: 'review_notes' }), '- 2026-12-10 00:05 UTC | someone | studio_action review_notes | ran review_notes');
  assert.strictEqual(vl.activityLine(T0, 'Pat | x\nInjected', { tool: 'brain_change', action: '' }).split('\n').length, 1, 'one line only');

  // One file per month, named by the UTC month; the name starts with "activity-log" so the vault does not version every line.
  assert.strictEqual(vl.activityFileName(T0), 'activity/activity-log-2026-12.md');
  assert.strictEqual(vl.activityFileName(Date.UTC(2027, 0, 1, 0, 0, 0)), 'activity/activity-log-2027-01.md');
  assert.strictEqual(vl.activityFileName(Date.UTC(2026, 11, 31, 23, 59, 59)), 'activity/activity-log-2026-12.md');
  assert.ok(/^activity\/activity-log/.test(vl.activityFileName(T0)));

  // Appending never trims: every earlier line stays, however many there are.
  let text = '';
  for (let i = 0; i < 400; i++) text = vl.appendLine(text, `- line ${i}`, T0);
  const kept = text.split('\n').filter((l) => l.startsWith('- '));
  assert.strictEqual(kept.length, 400, 'nothing is trimmed');
  assert.strictEqual(kept[0], '- line 0');
  assert.strictEqual(kept[kept.length - 1], '- line 399');
  assert.ok(text.startsWith('# Activity log 2026-12\n') && /Nothing is ever trimmed/.test(text) && !/last \d+ lines/.test(text));

  // End to end through vault.mjs with a fake client-vault: first call creates the file, second appends.
  const store = new Map();
  const calls = [];
  const fakeFetch = async (url, init) => {
    const b = JSON.parse(init.body);
    calls.push({ b, key: init.headers['x-syncmate-key'] });
    const res = (status, obj) => ({ ok: status < 400, status, text: async () => JSON.stringify(obj) });
    if (b.action === 'read_text') return store.has(b.path) ? res(200, { path: b.path, text: store.get(b.path) }) : res(404, { error: 'not found' });
    if (b.action === 'save_text') { const p = `clients/${b.client}/${b.area}/${b.name}`; store.set(p, b.text); return res(200, { saved: p, bytes: b.text.length }); }
    return res(400, { error: 'unexpected' });
  };
  const mk = (over = {}) => {
    const deps = { pass: async () => 'personal-pass-1', who: 'Pat', url: 'https://example.test/functions/v1/client-vault', fetch: fakeFetch, timeout: () => undefined };
    return {
      enabled: true, who: 'Pat', now: () => T0,
      vault: (a, args) => vt.vault(deps, a, args),
      resolve: async (t) => (t.client === 'Some Client' ? 'some-slug' : null),
      ...over,
    };
  };
  assert.strictEqual(await vl.logActivity(mk(), 'client_brain', { client: 'Some Client' }), 'logged');
  assert.strictEqual(await vl.logActivity(mk(), 'studio_action', { action: 'review_notes', args: { client: 'Some Client' } }), 'logged');
  const file = store.get('clients/some-slug/context/activity/activity-log-2026-12.md');
  assert.ok(file && file.startsWith('# Activity log 2026-12'));
  assert.deepStrictEqual(file.split('\n').filter((l) => l.startsWith('- ')), [
    '- 2026-12-10 00:05 UTC | Pat | client_brain | read the brain',
    '- 2026-12-10 00:05 UTC | Pat | studio_action review_notes | ran review_notes',
  ]);
  assert.ok(calls.every((c) => c.key === 'personal-pass-1'), "only the caller's own pass is used");
  assert.ok(!/secret|key/i.test(file.replace(/Activity log|keep/gi, '')), 'nothing secret in the file');

  // A client slug given directly skips the lookup.
  assert.strictEqual(await vl.logActivity(mk({ resolve: async () => { throw new Error('should not look up'); } }), 'studio_action', { action: 'graphic_kit', args: { client_slug: 'other-slug' } }), 'logged');
  assert.ok(store.has('clients/other-slug/context/activity/activity-log-2026-12.md'));

  // Quiet failures: never throws, never overwrites a file it could not read.
  assert.strictEqual(await vl.logActivity(mk({ enabled: false }), 'client_brain', { client: 'Some Client' }), 'off');
  assert.strictEqual(await vl.logActivity(mk(), 'client_brain', { client: 'Unknown' }), 'no client');
  assert.strictEqual(await vl.logActivity(mk({ resolve: async () => { throw new Error('db down'); } }), 'client_brain', { client: 'x' }), 'failed');
  const before = store.get('clients/some-slug/context/activity/activity-log-2026-12.md');
  const broken = { pass: async () => 'p', who: 'Pat', url: 'u', fetch: async () => { throw new Error('network'); }, timeout: () => undefined };
  assert.strictEqual(await vl.logActivity(mk({ vault: (a, x) => vt.vault(broken, a, x) }), 'client_brain', { client: 'Some Client' }), 'unreadable');
  const odd = { ok: true, status: 200, text: async () => 'not json at all' };
  const oddDeps = { ...broken, fetch: async () => odd };
  assert.strictEqual(await vl.logActivity(mk({ vault: (a, x) => vt.vault(oddDeps, a, x) }), 'client_brain', { client: 'Some Client' }), 'unreadable');
  const noPass = { ...broken, pass: async () => null };
  assert.strictEqual(await vl.logActivity(mk({ vault: (a, x) => vt.vault(noPass, a, x) }), 'client_brain', { client: 'Some Client' }), 'unreadable');
  assert.strictEqual(store.get('clients/some-slug/context/activity/activity-log-2026-12.md'), before, 'an unreadable file is never overwritten');
  const refuse = { ...broken, fetch: async (u, init) => (JSON.parse(init.body).action === 'read_text' ? { ok: true, status: 200, text: async () => JSON.stringify({ path: 'p', text: '' }) } : { ok: false, status: 500, text: async () => 'boom' }) };
  assert.strictEqual(await vl.logActivity(mk({ vault: (a, x) => vt.vault(refuse, a, x) }), 'client_brain', { client: 'Some Client' }), 'not saved');

  // The old single file is left exactly as it was; a new month starts a new file and the old month is not touched.
  store.set('clients/some-slug/context/activity-log.md', '# Activity log\n- old line\n');
  assert.strictEqual(await vl.logActivity(mk(), 'client_brain', { client: 'Some Client' }), 'logged');
  assert.strictEqual(store.get('clients/some-slug/context/activity-log.md'), '# Activity log\n- old line\n', 'the old file is never written again');
  const dec = store.get('clients/some-slug/context/activity/activity-log-2026-12.md');
  const jan = Date.UTC(2027, 0, 2, 9, 0, 0);
  assert.strictEqual(await vl.logActivity(mk({ now: () => jan }), 'client_brain', { client: 'Some Client' }), 'logged');
  assert.strictEqual(store.get('clients/some-slug/context/activity/activity-log-2026-12.md'), dec, 'last month is left alone');
  const janText = store.get('clients/some-slug/context/activity/activity-log-2027-01.md');
  assert.ok(janText.startsWith('# Activity log 2027-01') && janText.split('\n').filter((l) => l.startsWith('- ')).length === 1);
  assert.ok(calls.every((c) => !c.b.name || /^activity\/activity-log-\d{4}-\d{2}\.md$/.test(c.b.name)), 'only month files are saved');

  // Wired into the connector: in the background after the answer, never a new tool, a switch to turn it off.
  const src = fs.readFileSync(path.join(dir, 'index.ts'), 'utf8');
  assert.ok(/background\(logClientActivity\(name, rawArgs, member, passOf\)\)/.test(src), 'logged in the background');
  assert.ok(/HF_VAULT_ACTIVITY/.test(src), 'has an off switch');
  assert.ok(!/name: "vault_/.test(src), 'no new top-level tool');
  assert.ok(!/service[_-]?role/i.test(fs.readFileSync(path.join(dir, 'vaultlog.mjs'), 'utf8')), 'no service key in the logger');

  // 10 Dec 2026: the connector would not start (BOOT_ERROR, every call 503) because index.ts imported the name logActivity twice. No unit test imports index.ts, so check the imports here: every imported name is declared once.
  const seen = new Map();
  for (const m of src.matchAll(/^import\s+(?:type\s+)?\{([^}]*)\}\s+from/gm)) {
    for (const part of m[1].split(',')) {
      const n = part.trim().split(/\s+as\s+/).pop().trim();
      if (n) seen.set(n, (seen.get(n) || 0) + 1);
    }
  }
  for (const m of src.matchAll(/^import\s+(?:type\s+)?(\w+)\s+from/gm)) seen.set(m[1], (seen.get(m[1]) || 0) + 1);
  assert.deepStrictEqual([...seen].filter(([, c]) => c > 1).map(([n]) => n), [], 'index.ts imports a name twice (the connector would not boot)');

  console.log('higgsfield-vault-activity: ok');
})().catch((e) => { console.error(e); process.exit(1); });

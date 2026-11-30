#!/usr/bin/env node
// studio_action "frame_upload_test" (frameuploadtest.mjs): Frame.io write test, test client only. Offline: Frame.io is faked.
'use strict';
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

// A fake Frame.io: folders keyed by id, each with children. Ids are made up here.
function fake(over = {}) {
  const tree = {
    root: [{ type: 'folder', id: 'y', name: '2025' }, { type: 'folder', id: 'y26', name: '2026' }],
    y26: [{ type: 'folder', id: 'm10', name: '10. October 2026' }, { type: 'folder', id: 'm11', name: '11. NOVEMBER 2026' }, { type: 'folder', id: 'x', name: 'Misc' }],
    m10: [{ type: 'folder', id: 'c10', name: 'Other Person' }],
    m11: [{ type: 'folder', id: 'c11', name: 'CLIENT A' }],
    c11: [],
    ...(over.tree || {}),
  };
  const log = [], puts = [];
  const f = {
    log, puts, tree,
    allowed: async () => true,
    isTestClient: (c) => /^client a$/i.test(c),
    call: async (method, p, body) => {
      log.push(method + ' ' + p);
      if (over.call) { const r = await over.call(method, p, body); if (r) return r; }
      let m;
      if (method === 'GET' && p.startsWith('/accounts?')) return { status: 200, json: { data: [{ id: 'acct' }] } };
      if (method === 'GET' && p.startsWith('/accounts/acct/workspaces?')) return { status: 200, json: { data: [{ id: 'ws' }] } };
      if (method === 'GET' && p.startsWith('/accounts/acct/workspaces/ws/projects')) return { status: 200, json: { data: [{ name: 'Other', root_folder_id: 'no' }, { name: 'Clients', root_folder_id: 'root' }] } };
      if (method === 'GET' && (m = /^\/accounts\/acct\/folders\/([^/?]+)\/children/.exec(p))) return { status: 200, json: { data: tree[m[1]] || [] } };
      if (method === 'POST' && (m = /^\/accounts\/acct\/folders\/([^/?]+)\/folders$/.exec(p))) {
        const nf = { type: 'folder', id: 'new-' + body.data.name.replace(/\s/g, '_'), name: body.data.name, view_url: 'https://next.example/folder/new' };
        tree[m[1]].push(nf); tree[nf.id] = []; return { status: 201, json: { data: nf } };
      }
      if (method === 'POST' && (m = /^\/accounts\/acct\/folders\/([^/?]+)\/files\/local_upload$/.exec(p))) {
        tree[m[1]].push({ type: 'file', id: 'f1', name: body.data.name });
        return { status: 201, json: { data: { id: 'f1', media_type: 'text/plain', upload_urls: [{ size: body.data.file_size, url: 'https://s3.example/signed?X-Amz-Signature=abc' }] } } };
      }
      return { status: 404, json: { errors: [{ title: 'Not Found', detail: 'nope' }] } };
    },
    put: over.put || (async (url, bytes, headers) => { puts.push({ url, bytes, headers }); return { status: 200, text: '' }; }),
  };
  return f;
}

(async () => {
  const mod = await import(pathToFileURL(path.join(dir, 'frameuploadtest.mjs')).href);
  const { frameUploadTest } = mod;

  // happy path: finds the folder in the newest month holding it, case-insensitively, creates the subfolder, uploads once
  let d = fake();
  let t = await frameUploadTest(d, { client: 'client a' });
  assert(/^Frame\.io write test passed/.test(t), t);
  assert(/FOUND the client folder in "11\. NOVEMBER 2026" \(not created\)/.test(t) && /created the "Connector test" folder/.test(t) && /uploaded connector-test\.txt \(\d+ bytes\)/.test(t), t);
  assert(/Client folder: found, not created, in "11\. NOVEMBER 2026"/.test(t), t);
  assert(/Connector test folder: https:\/\/next\.example\/folder\/new/.test(t), t);
  assert.strictEqual(d.puts.length, 1);
  assert.strictEqual(d.puts[0].headers['x-amz-acl'], 'private');
  assert.strictEqual(new TextDecoder().decode(d.puts[0].bytes), mod.FILE_TEXT);
  const posted = d.log.filter((l) => l.startsWith('POST'));
  assert.strictEqual(posted.length, 2);
  assert(!d.log.some((l) => /^(DELETE|PATCH)/.test(l)));

  // idempotent: a second run on the same tree creates and uploads nothing
  const before = d.log.filter((l) => l.startsWith('POST')).length;
  d.tree.c11[0].view_url = 'https://next.example/folder/new';
  t = await frameUploadTest(d, { client: 'Client A' });
  assert(/reused the existing "Connector test" folder/.test(t) && /left the existing connector-test\.txt alone/.test(t), t);
  assert.strictEqual(d.log.filter((l) => l.startsWith('POST')).length, before);
  assert.strictEqual(d.puts.length, 1);

  // refusals change nothing
  d = fake();
  assert(/^Refused/.test(await frameUploadTest(d, { client: 'Client B' })));
  // with no predicate given, the real guard decides: a generic name is refused before any call
  const real = fake(); delete real.isTestClient;
  assert(/^Refused/.test(await frameUploadTest(real, { client: 'Client A' })));
  assert.strictEqual(real.log.length, 0);
  assert(/^Give client/.test(await frameUploadTest(d, {})));
  const denied = fake(); denied.allowed = async () => false;
  assert(/^Not allowed/.test(await frameUploadTest(denied, { client: 'Client A' })));
  assert.strictEqual(d.log.length + denied.log.length, 0);

  // missing pieces are reported, never created
  d = fake({ tree: { y26: [{ type: 'folder', id: 'x', name: 'Misc' }] } });
  t = await frameUploadTest(d, { client: 'Client A' });
  assert(/no month folder/.test(t) && /Nothing was changed/.test(t), t);
  // client folder missing everywhere: created in the newest month folder (highest N), then the rest continues
  d = fake({ tree: { m11: [], m10: [] } });
  t = await frameUploadTest(d, { client: 'Client A' });
  assert(/^Frame\.io write test passed/.test(t), t);
  assert(/CREATED the client folder in "11\. NOVEMBER 2026" \(it was missing from all 2 month folders: 11\. NOVEMBER 2026, 10\. October 2026\)/.test(t), t);
  assert(/Client folder: created just now, in "11\. NOVEMBER 2026"/.test(t) && /Connector test folder: https/.test(t), t);
  assert.deepStrictEqual(d.log.filter((l) => l.startsWith('POST')), ['POST /accounts/acct/folders/m11/folders', 'POST /accounts/acct/folders/new-Client_A/folders', 'POST /accounts/acct/folders/new-Connector_test/files/local_upload']);
  assert.strictEqual(d.tree.m11[0].name, 'Client A');
  assert.strictEqual(d.tree.m10.length, 0);
  assert(!d.log.some((l) => /^(DELETE|PATCH|PUT)/.test(l)));
  // creating the client folder is refused by Frame.io: the failure names the month folders looked at, nothing else is made
  d = fake({ tree: { m11: [], m10: [] }, call: async (m, p) => (m === 'POST' && p === '/accounts/acct/folders/m11/folders' ? { status: 403, json: { errors: [{ title: 'Forbidden', detail: 'No write access' }] } } : null) });
  t = await frameUploadTest(d, { client: 'Client A' });
  assert(/Failed at creating the client folder in "11\. NOVEMBER 2026" \(looked in: 11\. NOVEMBER 2026, 10\. October 2026\): Frame\.io answered 403 \(Forbidden: No write access\)/.test(t), t);
  assert.strictEqual(d.log.filter((l) => l.startsWith('POST')).length, 1);

  // Frame's refusal is shown with status and text, with tokens and signed links cut out
  d = fake({ call: async (m, p) => (m === 'POST' && /\/folders$/.test(p) ? { status: 403, json: { errors: [{ title: 'Forbidden', detail: 'No write access, Bearer abc.def https://x.example/a?sig=1 ' + 'k'.repeat(60) }] } } : null) });
  t = await frameUploadTest(d, { client: 'Client A' });
  assert(/Failed at creating the "Connector test" folder: Frame\.io answered 403 \(Forbidden: No write access/.test(t), t);
  assert(!/abc\.def|x\.example|kkkkkkkk/.test(t), t);
  d = fake({ call: async () => { throw new Error('socket closed'); } });
  assert(/Frame\.io did not answer \(socket closed\)/.test(await frameUploadTest(d, { client: 'Client A' })));
  d = fake({ put: async () => ({ status: 403, text: '<Error><Code>AccessDenied</Code></Error>' }) });
  t = await frameUploadTest(d, { client: 'Client A' });
  assert(/Failed at sending the file: Frame\.io answered 403/.test(t) && /AccessDenied/.test(t) && /created the "Connector test" folder/.test(t), t);
  d = fake({ call: async (m, p) => (/projects/.test(p) ? { status: 200, json: { data: [{ name: 'Other', root_folder_id: 'r' }] } } : null) });
  assert(/no Frame\.io project named "CLIENTS"/.test(await frameUploadTest(d, { client: 'Client A' })));

  // wired in as an action of the one tool, using the existing frameWrite deps; the real calls are in index.ts
  const { studioAction, ACTION_NAMES } = await import(pathToFileURL(path.join(dir, 'studioaction.mjs')).href);
  assert(ACTION_NAMES.includes('frame_upload_test'));
  assert(/^Refused/.test(await studioAction({ frameWrite: () => { const x = fake(); delete x.isTestClient; return x; } }, 'Frame-Upload-Test', { client: 'Client B' })));
  const index = fs.readFileSync(path.join(dir, 'index.ts'), 'utf8');
  assert(/call: async \(method: string, path: string, body\?: unknown\)/.test(index) && /put: async \(url: string, bytes: Uint8Array/.test(index));
  assert(/import \{ TEST_CLIENT_RE \} from "\.\/trialreels\.mjs"/.test(fs.readFileSync(path.join(dir, 'frameuploadtest.mjs'), 'utf8')));
  console.log('frame upload test: ok');
})().catch((e) => { console.error(e); process.exit(1); });

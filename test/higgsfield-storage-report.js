#!/usr/bin/env node
// Storage report (storagereport.mjs): sizes, delete dates and the Monday note. Offline; every name is made up.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

(async () => {
  const s = await import(path.join(dir, 'storagereport.mjs'));
  const sa = await import(path.join(dir, 'studioaction.mjs'));
  const now = Date.parse('2030-03-10T12:00:00Z');
  const old = '2030-01-01T00:00:00Z', fresh = '2030-03-09T00:00:00Z';
  const data = {
    files: [
      ['clients/acme/footage/shoot-a/one.mp4', 30e9, fresh, 'Team:Pat'],
      ['clients/acme/footage/shoot-b/two.mov', 5e9, old, 'Sam'],
      ['clients/acme/footage/shoot-c/three.wav', 2e9, old, 'Sam'],
      ['clients/acme/brain/notes.md', 1000, old, null],
      ['smm/pat/draft.md', 500, old, 'Pat'],
    ],
    buckets: [{ bucket: 'client-vault', files: 5, bytes: 37e9, added_7d: 30e9 }, { bucket: 'other', files: 1, bytes: 1e9, added_7d: 0 }],
    due_7d: ['acme/shoot-b'],
    dated: ['acme/shoot-a', 'acme/shoot-b'],
    clients: { acme: 'Acme Co' },
    before: { project_bytes: 8e9 },
    usage: [{ who: 'Team:Pat', action: 'upload_link', n: 3 }],
    download_links: [{ who: 'Sam', n: 2 }],
  };
  const r = s.buildReport(data, now);
  assert.strictEqual(r.total, 38e9);
  assert.strictEqual(r.change, 30e9);
  assert.strictEqual(r.vaultAdded, 30e9);
  assert.deepStrictEqual(r.people.map((p) => p.name), ['Pat', 'Sam', 'automatic copies']);
  assert.strictEqual(r.types[0].name, 'video');
  assert.deepStrictEqual(r.dueSoon, [{ name: 'Acme Co, shoot-b', bytes: 5e9 }]);
  assert.deepStrictEqual(r.noDate, [{ name: 'Acme Co, shoot-c', bytes: 2e9 }]);

  const text = s.formatReport(r);
  for (const want of ['38.0 GB', 'up 30.0 GB', 'Acme Co', 'Pat: 3 file uploads started', 'Sam: 2 download links']) assert.ok(text.includes(want), want);

  // The note: sent when something grew a lot, silent otherwise.
  assert.match(s.mondayNote(r), /grew 30\.0 GB[\s\S]*Acme Co added 30\.0 GB/);
  const quiet = s.buildReport({ ...data, files: data.files.slice(1), before: { project_bytes: 38e9 } }, now);
  assert.strictEqual(s.mondayNote(quiet), null);

  // Scheduled call: a wrong key reads and sends nothing; dry sends nothing.
  const sent = [];
  let reads = 0;
  const deps = { keyOk: async (k) => k === 'good', data: async () => { reads++; return data; }, send: async (t) => { sent.push(t); return 'sent'; } };
  assert.strictEqual((await s.storageNote(deps, 'bad', {})).status, 401);
  assert.strictEqual((await s.storageNote(deps, '', {})).status, 401);
  assert.strictEqual(reads, 0);
  assert.ok((await s.storageNote(deps, 'good', { dry: true })).body.note);
  assert.strictEqual(sent.length, 0);
  assert.strictEqual((await s.storageNote(deps, 'good', {})).body.sent, true);
  assert.strictEqual(sent.length, 1);

  // Through studio_action, and before the migration is applied.
  const out = await sa.studioAction({ storage: () => ({ data: async () => data }) }, 'storage_report', {});
  assert.match(out, /Client Vault by client/);
  const missing = await sa.studioAction({ storage: () => ({ data: async () => { throw new Error('Could not find the function public.vault_storage_report'); } }) }, 'storage_report', {});
  assert.match(missing, /not set up yet/);

  // Read only, and closed to the public keys.
  const src = fs.readFileSync(path.join(dir, 'storagereport.mjs'), 'utf8');
  assert.ok(!/\.remove\(|\.delete\(|\.update\(|\.insert\(|\.upsert\(/.test(src));
  const mig = fs.readdirSync(path.join(__dirname, '..', 'supabase', 'migrations')).filter((f) => /_vault_storage_report\.sql$/.test(f));
  assert.strictEqual(mig.length, 1);
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', mig[0]), 'utf8');
  assert.match(sql, /revoke all on function public\.vault_storage_report\(\) from public, anon, authenticated, service_role;/);
  assert.ok(!/\b(delete from|update public|insert into|drop table)\b/i.test(sql));

  console.log('higgsfield-storage-report: ok');
})().catch((e) => { console.error(e); process.exit(1); });

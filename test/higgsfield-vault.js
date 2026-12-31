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
    await sa.studioAction(mk(ok({})), name, { client: 'testclient', path: 'p', name: 'n.txt', videos: ['13'] });
    assert.strictEqual(JSON.parse(calls.pop().init.body).action, action, name + ' forwards as ' + action);
  }

  // Refusals are said plainly; no pass, network failure, vault says no.
  out = await sa.studioAction(mk(ok({}), { pass: null }), 'vault_usage', {});
  assert.ok(/personal pass was not found/.test(out) && calls.length === 0, 'no pass: nothing is sent');
  out = await sa.studioAction(mk(null, { throws: true }), 'vault_usage', {});
  assert.ok(/Could not reach the Client Vault/.test(out), 'network failure said plainly');
  out = await sa.studioAction(mk({ ok: false, status: 403, text: async () => JSON.stringify({ error: 'brain is read only' }) }), 'vault_delete', { path: 'clients/x/brain/a.md' });
  assert.ok(/said no \(403\): brain is read only/.test(out), 'the vault refusal is passed on');

  // A file name sent as "filename" or "file" is used, and characters the vault refuses are cleaned up and said.
  const sent = async (args, name = 'vault_upload_link') => {
    const reply = await sa.studioAction(mk(ok({ path: 'p' })), name, { client: 'testclient', area: 'context', ...args });
    const last = calls.pop();
    return { reply, name: last && JSON.parse(last.init.body).name };
  };
  assert.strictEqual((await sent({ filename: 'Main Take 1.mp4' })).name, 'Main Take 1.mp4', 'filename is accepted');
  assert.strictEqual((await sent({ file: 'notes.md', text: 'x' }, 'vault_save')).name, 'notes.md', 'file is accepted');
  assert.ok(!/Saved under/.test((await sent({ name: 'sessions/a.md' })).reply), 'a good name is left alone');
  const fixed = await sent({ name: "_Sam's Café: take #2!.mp4" });
  assert.ok(/^Sams Cafe- take -2--[0-9a-f]{6}\.mp4$/.test(fixed.name), 'refused characters are cleaned');
  assert.ok(fixed.reply.includes(`Saved under the name "${fixed.name}"`), 'and the person is told');
  assert.notStrictEqual((await sent({ name: 'a:b.txt' })).name, (await sent({ name: 'a*b.txt' })).name, 'two names never become one');
  assert.strictEqual((await sent({ name: '/home/x/out/clip.mp4' })).name.replace(/-[0-9a-f]{6}(?=\.mp4)/, ''), 'clip.mp4', 'a computer path keeps the file name');
  assert.strictEqual((await sent({ name: 'a/b/c/d.mp4' })).name.replace(/-[0-9a-f]{6}(?=\.mp4)/, ''), 'a/b/c - d.mp4', 'too many folders are joined');
  assert.strictEqual((await sent({ name: 'x'.repeat(200) + '.mp4' })).name.length, 120, 'long names are cut, extension kept');
  for (const odd of ['\u043a\u043b\u0438\u043f1.mp4', '../x.md', '!!!']) assert.strictEqual((await sent({ name: odd })).name, odd, 'not guessed: ' + odd);
  calls.length = 0;
  const none = await sent({});
  assert.ok(/Which file name/.test(none.reply) && none.name === undefined, 'no name: asked, nothing sent');

  // Footage already there is never replaced: the link is asked for again under the next free name.
  const taken = ['clip.mp4', 'clip-2.mp4'].map((f) => ({ path: 'clients/testclient/footage/s1/' + f }));
  const asked = [];
  const footage = (files) => ({ vault: () => ({ pass: async () => 'p', url: 'u', timeout: () => undefined, fetch: async (_u, init) => {
    const b = JSON.parse(init.body); asked.push(b);
    if (b.action === 'list') return files ? ok({ files }) : { ok: false, status: 500, text: async () => '{"error":"down"}' };
    return ok({ path: `clients/testclient/footage/s1/${b.name}` });
  } }) });
  const clip = { client: 'testclient', area: 'footage', shoot: 's1', name: 'clip.mp4' };
  let said = await sa.studioAction(footage(taken), 'vault_upload_link', clip);
  assert.ok(said.includes('footage/s1/clip-3.mp4') && /would have been replaced/.test(said), 'a taken name gets the next free one');
  asked.length = 0;
  said = await sa.studioAction(footage([]), 'vault_upload_link', clip);
  assert.ok(said.includes('footage/s1/clip.mp4') && asked.length === 2, 'a free name is kept');
  said = await sa.studioAction(footage(null), 'vault_upload_link', clip);
  assert.ok(/no upload link was made/.test(said) && !said.includes('footage/s1'), 'an unreadable folder gives no link');

  const who = await import(path.join(dir, 'who.mjs'));
  const recap = await import(path.join(dir, 'recap.mjs'));
  assert.strictEqual(who.outcomeOf('studio_action', none.reply).ok, false, 'a missing name is logged as a failure');
  for (const key of ['name', 'filename', 'file']) assert.ok(recap.isRecapSave('vault_save', { area: 'context', [key]: 'sessions/r.md' }), 'recap seen under ' + key);

  // A client's normal name: the vault only knows slugs, so the name is looked up and the call sent once more.
  const named = (known) => {
    const sent = [];
    return { sent, deps: { vault: () => ({
      pass: async () => 'p', url: 'u', timeout: () => undefined,
      findClient: async (c) => (/^fix/i.test(c) ? { slug: 'fixtureclient', name: 'Fixture Client', choices: [] } : { slug: '', choices: c === 'two' ? ['Two A', 'Two B'] : [] }),
      fetch: async (_u, init) => {
        const b = JSON.parse(init.body); sent.push(b);
        const c = b.client || (b.path || '').split('/')[1];
        return c === known ? ok({ saved: 'yes' }) : { ok: false, status: 400, text: async () => JSON.stringify({ error: 'unknown client slug' }) };
      },
    }) } };
  };
  let t = named('fixtureclient');
  assert.ok(/saved/.test(await sa.studioAction(t.deps, 'vault_save', { client: 'Fixture Client', area: 'context', name: 'a.md', text: 'x' })));
  assert.deepStrictEqual(t.sent.map((b) => b.client), ['Fixture Client', 'fixtureclient']);
  // The vault has several ways of saying it does not know the client; each one is followed by the lookup.
  for (const [name, error] of [['vault_link_videos', 'need client and shoot'], ['vault_list', 'need client and area (context, footage)']]) {
    const sent = [];
    const said = await sa.studioAction({ vault: () => ({
      pass: async () => 'p', url: 'u', timeout: () => undefined,
      findClient: async () => ({ slug: 'fixtureclient', name: 'Fixture Client', choices: [] }),
      fetch: async (_u, init) => { const b = JSON.parse(init.body); sent.push(b.client); return b.client === 'fixtureclient' ? ok({ saved: 'yes' }) : { ok: false, status: 400, text: async () => JSON.stringify({ error }) }; },
    }) }, name, { client: 'Fixture Client', area: 'context', shoot: 's', videos: ['1'] });
    assert.ok(/saved/.test(said) && sent.length === 2, name + ' accepts the normal name');
  }
  t = named('fixtureclient');
  assert.ok(/saved/.test(await sa.studioAction(t.deps, 'vault_read', { path: 'clients/fixture-client/context/a.md' })));
  assert.strictEqual(t.sent[1].path, 'clients/fixtureclient/context/a.md');
  t = named('fix');
  await sa.studioAction(t.deps, 'vault_list', { client: 'fix', area: 'context' });
  assert.strictEqual(t.sent.length, 1, 'a slug the vault knows is never changed');
  t = named('fixtureclient');
  for (const [name, a] of [['vault_delete', { path: 'clients/fix/context/a.md' }], ['vault_save', { client: 'fix', area: 'context', name: 'a.md', text: 'x' }], ['vault_upload_link', { client: 'fix', area: 'context', name: 'a.pdf' }], ['vault_link_videos', { client: 'fix', shoot: 's', videos: ['1'] }]]) {
    t = named('fixtureclient');
    assert.ok(/^Which client\?.*Did you mean Fixture Client\?/.test(await sa.studioAction(t.deps, name, a)) && t.sent.length === 1, name + ' never follows a partial name');
  }
  t = named('fixtureclient');
  assert.ok(/saved/.test(await sa.studioAction(t.deps, 'vault_list', { client: 'fix', area: 'context' })), 'a read may follow a partial name');
  t = named('none');
  assert.ok(/^Which client\? Options: Two A, Two B/.test(await sa.studioAction(t.deps, 'vault_everything', { client: 'two' })));
  const { outcomeOf } = await import(path.join(dir, 'who.mjs'));
  assert.strictEqual(outcomeOf('studio_action', 'The Client Vault said no (400): unknown client slug').ok, false, 'a vault refusal is logged as a failure');

  // Long answers are cut.
  out = await sa.studioAction(mk({ ok: true, status: 200, text: async () => 'x'.repeat(40000) }), 'vault_read', { path: 'p' });
  assert.ok(out.length < 31000 && /cut/.test(out), 'long answer cut');

  // Reading by file name (no path): the one matching file in the context area, or the choices.
  const files = ['clients/testclient/context/sessions/r.md', 'clients/testclient/context/a.md', 'clients/testclient/context/old/a.md'];
  const read = [];
  const byName = mk(ok({}));
  const listing = { vault: () => ({ ...byName.vault(), fetch: async (_u, init) => { const b = JSON.parse(init.body); read.push(b); return ok(b.action === 'list' ? { files: files.map((f) => ({ path: f })) } : { text: 'hello' }); } }) };
  assert.ok(/hello/.test(await sa.studioAction(listing, 'vault_read', { client: 'testclient', name: 'r.md' })));
  assert.deepStrictEqual(read.pop(), { action: 'read_text', client: 'testclient', path: files[0] });
  assert.ok(/More than one file/.test(await sa.studioAction(listing, 'vault_download_link', { client: 'testclient', name: 'a.md' })));
  assert.ok(/No file called/.test(await sa.studioAction(listing, 'vault_read', { client: 'testclient', name: 'none.md' })));
  assert.ok(/Give "path"/.test(await sa.studioAction(listing, 'vault_read', {})), 'neither path nor name: said plainly');

  // No service key anywhere in the forwarding.
  const src = fs.readFileSync(path.join(dir, 'vault.mjs'), 'utf8');
  assert.ok(!/SERVICE_ROLE|service_role/.test(src), 'vault.mjs never uses a service key');
  const idx = fs.readFileSync(path.join(dir, 'index.ts'), 'utf8');
  assert.ok(/vault: \(\) => vaultDeps\(passOf, args\.who, member\)/.test(idx), 'index.ts hands the caller pass on');
  assert.ok(/passFor\(req\)\)/.test(idx), 'callTool gets the pass of this request');
  // passOf must be in scope where studio_action is built (runTool), not only in callTool: a missed hop made every
  // vault call fail with "passOf is not defined" while the string checks above still passed.
  const runToolSrc = idx.slice(idx.indexOf('async function runTool('), idx.indexOf('function reply('));
  assert.ok(/async function runTool\([^\n]*passOf: \(\) => Promise<string \| null>/.test(runToolSrc), 'runTool takes passOf');
  assert.ok(/runTool\(name, rawArgs, member, advisorOk, passOf\)/.test(idx), 'callTool hands passOf to runTool');
  assert.ok(/vaultDeps\(passOf, args\.who, member\)/.test(runToolSrc), 'the vault deps are built inside runTool');

  // The vault keeps files for every active client on the roster, also one without a filming plan.
  const { findVaultClient, findClient, listClients, clientNameMap, filmingPlan } = await import(path.join(dir, 'clientinfo.ts'));
  const tables = {
    clients: [{ slug: 'noplanfixture', display_name: 'No Plan Fixture', active: true, kind: 'client' }, { slug: 'fixtureclient', display_name: 'Fixture Client', active: true, kind: 'client' }, { slug: 'goneclient', display_name: 'Gone Client', active: false }, { slug: 'testone', display_name: 'Test One', active: true, kind: 'test' }],
    filming_plans: [{ client_slug: 'fixtureclient', client_name: 'Fixture Client', doc_id: 'd', plan_months: '' }],
  };
  const rosterDb = (broken) => ({ from: (t) => ({ select: () => ({
    eq: (k, v) => {
      const answer = (rows) => Object.assign(Promise.resolve(broken ? { data: null, error: { message: 'down' } } : { data: rows, error: null }), { eq: (k2, v2) => answer(rows.filter((r) => r[k2] === v2)) });
      return answer(tables[t].filter((r) => r[k] === v));
    },
    order: async () => ({ data: tables[t], error: null }),
  }) }) });
  assert.deepStrictEqual(await findVaultClient(rosterDb(), 'no plan fixture'), { slug: 'noplanfixture', name: 'No Plan Fixture', choices: [] });
  assert.strictEqual((await findVaultClient(rosterDb(), 'Fixture Cl')).slug, 'fixtureclient', 'a short name still finds a client with a plan');
  assert.strictEqual((await findVaultClient(rosterDb(), 'Gone Client')).slug, '', 'an inactive client is not matched');
  assert.strictEqual((await findVaultClient(rosterDb(true), 'Fixture Client')).slug, 'fixtureclient', 'a failed roster read falls back to the plan list');

  // And every tool knows them. A client created on 15 Dec 2026 was refused by every tool but the vault for nine days
  // ("Which client?"), because it had no filming plan linked yet.
  assert.strictEqual((await findClient(rosterDb(), 'No Plan')).plan.client_slug, 'noplanfixture', 'a client without a plan is found');
  assert.strictEqual((await findClient(rosterDb(), 'fixtureclient')).plan.doc_id, 'd', 'a client with a plan keeps its plan row');
  assert.ok(!(await findClient(rosterDb(), 'Gone Client')).plan && !(await findClient(rosterDb(), 'Test One')).plan, 'an inactive client or a test one is not added');
  assert.strictEqual(await listClients(rosterDb()), 'Clients:\n- Fixture Client\n- No Plan Fixture (no filming plan linked)');
  assert.strictEqual(await filmingPlan(rosterDb(), 'No Plan Fixture', ''), 'No Plan Fixture has no filming plan linked in SyncView.');
  assert.deepStrictEqual([...await clientNameMap(rosterDb())], [['fixtureclient', 'Fixture Client'], ['noplanfixture', 'No Plan Fixture']]);
  assert.strictEqual((await findClient(rosterDb(true), 'Fixture Client')).plan.client_slug, 'fixtureclient', 'a failed roster read leaves the plan list');
  // Footage links: a name that fits several cards links nothing; one match is sent as its card id; unlink is logged and undoable.
  {
    const cards = [{ id: 'p_a', name: 'Video 2', status: 'Scheduled' }, { id: 'p_b', name: 'Video 2 - other batch', status: 'Posted' }, { id: 'p_c', name: 'Video 3', status: 'Posted' },
      { id: 'p_d', name: 'Video 3', status: 'Archived' }, { id: 'p_e', name: 'Video 20', status: 'Posted' }];
    let linked = ['p_a', 'p_c'];
    const log = [];
    const deps = (extra = {}) => ({ vault: () => ({ ...mk(ok({ linked_cards: 1 })).vault(), cards: async () => cards, shoot: async () => ({ card_ids: linked }),
      setShoot: async (c, s, ids) => { linked = ids; }, log: { person: async () => ({ name: 'Sam' }), recent: async () => [], begin: async (row) => { log.push(row); return 'id1'; }, finish: async () => {} }, ...extra }) });
    calls.length = 0;
    out = await sa.studioAction(deps(), 'vault_link_videos', { client: 'testclient', shoot: 's-1', videos: ['Video 2', '3'] });
    assert.ok(/Nothing was linked/.test(out) && /p_a/.test(out) && /p_b/.test(out) && !/p_e/.test(out) && calls.length === 0, 'two cards called Video 2: nothing is linked');
    await sa.studioAction(deps(), 'vault_link_videos', { client: 'testclient', shoot: 's-1', videos: ['3', 'p_b', '20'] });
    assert.deepStrictEqual(JSON.parse(calls.pop().init.body).videos, ['p_c', 'p_b', 'p_e'], 'one match is sent as its id, an archived twin is ignored');
    out = await sa.studioAction(deps({ cards: async () => { throw new Error('down'); } }), 'vault_link_videos', { client: 'testclient', shoot: 's-1', videos: ['3'] });
    assert.ok(/nothing was linked/.test(out) && calls.length === 0, 'cards unreadable: nothing is linked');
    out = JSON.parse(await sa.studioAction(deps(), 'vault_unlink_videos', { client: 'testclient', shoot: 's-1', videos: ['p_c', 'p_zz'] }));
    assert.deepStrictEqual(linked, ['p_a'], 'only the linked card asked for is taken off');
    assert.deepStrictEqual(log[0].undo, { client: 'testclient', shoot: 's-1', videos: ['p_c'], restore: true });
    await sa.studioAction(deps(), 'vault_unlink_videos', out.undo.args);
    assert.deepStrictEqual(linked, ['p_a', 'p_c'], 'the undo puts it back');
    out = await sa.studioAction(deps({ setShoot: async () => false }), 'vault_unlink_videos', { client: 'testclient', shoot: 's-1', videos: ['p_a'] });
    assert.ok(/nothing was changed/.test(out), 'a folder that changed meanwhile is not overwritten');
    const before = linked;
    out = await sa.studioAction(deps({ log: { person: async () => ({ name: 'Sam' }), recent: async () => [], begin: async () => { throw new Error('no'); } } }), 'vault_unlink_videos', { client: 'testclient', shoot: 's-1', videos: ['p_a'] });
    assert.ok(/Nothing was saved/.test(out) && linked === before, 'no log row, no change');
  }
  console.log('higgsfield-vault: ok');
})().catch((e) => { console.error(e); process.exit(1); });

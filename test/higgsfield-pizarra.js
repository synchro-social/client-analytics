'use strict';
/* Pizarra board actions (supabase/functions/higgsfield-mcp/pizarra.mjs). Offline, fictional data. */
const path = require('path');
let passed = 0; const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
(async () => {
  const dir = path.join(__dirname, '..', 'supabase/functions/higgsfield-mcp/');
  const P = await import(dir + 'pizarra.mjs');
  const S = await import(dir + 'studioaction.mjs');
  const W = await import(dir + 'who.mjs');
  function world(o) {
    o = o || {};
    const vers = []; const boards = new Set(); const st = { conflicts: o.conflicts || 0, signed: [], uploads: [], files: {} };
    const deps = {
      allowed: async () => o.allowed !== false, author: o.author === undefined ? 'Pat' : o.author, id: () => 'ab12cd34',
      list: async () => [...boards].map((s) => { const v = vers.filter((x) => x.client_slug === s).sort((a, b) => b.version - a.version)[0]; return { client_slug: s, version: v.version, made_by: v.made_by, updated_at: v.created_at }; }),
      clientNames: async () => new Map([['fixtureco', 'Fixture Co']]),
      latest: async (s) => vers.filter((v) => v.client_slug === s).sort((a, b) => b.version - a.version)[0] || null,
      insertVersion: async (row) => {
        if (st.conflicts > 0) { st.conflicts--; vers.push({ client_slug: row.client_slug, version: row.version, board: { other: 1 }, created_at: 't' }); return { conflict: true }; }
        if (vers.some((v) => v.client_slug === row.client_slug && v.version === row.version)) return { conflict: true };
        vers.push({ ...row, created_at: '2026-12-09T00:00:00Z' }); return { ok: true };
      },
      registerBoard: async (s) => { boards.add(s); return { ok: true }; },
      uploadLink: async (p) => { st.uploads.push(p); return { url: 'https://example.test/up?p=' + p }; },
      put: async (p, bytes, type) => { if (st.files[p]) return { exists: true }; st.files[p] = { bytes, type }; return { ok: true }; },
      read: async (p) => (st.files[p] ? { bytes: st.files[p].bytes, contentType: st.files[p].type } : null),
      imageLink: async (p, sec) => { st.signed.push([p, sec]); return { url: 'https://example.test/get?p=' + p }; },
    };
    return { vers, boards, st, deps };
  }
  const A = { client_slug: 'fixtureco', made_by: 'Pat' };
  let w = world();
  let r = await P.pizarraGet(w.deps, { client_slug: 'fixtureco' });
  ok(r.ok && r.board === null && r.version === null, 'a client with no board answers null');
  ok((await P.pizarraGet(w.deps, {})).ok === false && (await P.pizarraGet(w.deps, { client_slug: '../x' })).ok === false, 'a missing or odd slug is refused');
  r = await P.pizarraSave(w.deps, { ...A, board: { brief: 'one' } });
  ok(r.ok && r.version === 1 && w.boards.has('fixtureco'), 'first save is version 1 and lists the client');
  r = await P.pizarraSave(w.deps, { ...A, board: { brief: 'two' } });
  ok(r.ok && r.version === 2 && w.vers.length === 2 && w.vers[0].board.brief === 'one', 'second save is version 2 and keeps version 1');
  r = await P.pizarraGet(w.deps, { client_slug: 'fixtureco' });
  ok(r.version === 2 && r.board.brief === 'two' && r.made_by === 'Pat', 'pizarra_get returns the newest version');
  r = await P.pizarraList(w.deps);
  ok(r.count === 1 && r.boards[0].name === 'Fixture Co' && r.boards[0].version === 2 && r.boards[0].client_slug === 'fixtureco', 'pizarra_list shows slug, name, version, updated');
  // save refusals
  const n = w.vers.length;
  const none = world({ author: '' });
  ok((await P.pizarraSave(none.deps, { client_slug: 'fixtureco', board: { a: 1 } })).ok === false && none.vers.length === 0, 'no name, no save (nothing written)');
  ok((await P.pizarraSave(w.deps, { client_slug: 'fixtureco', board: { a: 1 } })).ok && w.vers.length === n + 1, 'the caller name fills made_by when it is not given');
  for (const bad of [null, [], 'text', {}, '{bad']) { const m = w.vers.length; ok((await P.pizarraSave(w.deps, { ...A, board: bad })).ok === false && w.vers.length === m, 'a board that is not a non-empty object is refused: ' + JSON.stringify(bad)); }
  ok((await P.pizarraSave(w.deps, { ...A, board: '{"x":1}' })).ok, 'board sent as JSON text is accepted');
  const m2 = w.vers.length;
  ok((await P.pizarraSave(w.deps, { ...A, board: { big: 'x'.repeat(P.MAX_BOARD_CHARS) } })).ok === false && w.vers.length === m2, 'an oversize board is refused');
  ok((await P.pizarraSave(w.deps, { ...A, board: { big: 'x'.repeat(900000) } })).ok, 'a board near 1 MB is accepted');
  // concurrent saves
  w = world({ conflicts: 1 });
  r = await P.pizarraSave(w.deps, { ...A, board: { a: 1 } });
  ok(r.ok && r.version === 2 && w.vers.some((v) => v.board.other === 1), 'a clash on the version number retries and overwrites nothing');
  w = world({ conflicts: 9 });
  r = await P.pizarraSave(w.deps, { ...A, board: { a: 1 } });
  ok(r.ok === false && !w.boards.size, 'endless clashes end in a refusal, not a half save');
  // access
  w = world({ allowed: false });
  for (const [fn, a] of [['pizarraList', {}], ['pizarraGet', A], ['pizarraSave', { ...A, board: { a: 1 } }], ['pizarraUploadLink', { ...A, name: 'a.png' }], ['pizarraImage', { path: 'pizarra/fixtureco/a.png' }]]) {
    r = await P[fn](w.deps, a);
    ok(r.ok === false && /Rocio and Sidney/.test(r.error), fn + ' is refused for someone who is not allowed');
  }
  ok(w.vers.length === 0 && !w.st.uploads.length && !w.st.signed.length, 'a refused call writes and signs nothing');
  // upload link
  w = world();
  r = await P.pizarraUploadLink(w.deps, { client_slug: 'fixtureco', name: 'Look 1.PNG' });
  ok(r.ok && r.path === 'pizarra/fixtureco/ab12cd34-Look_1.PNG' && /2 hours/.test(r.expires) && r.upload_url.includes(r.path), 'upload link is under pizarra/<slug>/ with a safe name');
  r = await P.pizarraUploadLink(w.deps, { client_slug: 'fixtureco', name: '../../etc/x.png' });
  ok(r.ok && r.path === 'pizarra/fixtureco/ab12cd34-x.png', 'folders in the name are cut away');
  for (const bad of ['', 'noext', 'a.exe', 'a.html', 'a.svg', '.png', '..']) ok((await P.pizarraUploadLink(w.deps, { client_slug: 'fixtureco', name: bad })).ok === false, 'refused file name: ' + JSON.stringify(bad));
  ok((await P.pizarraUploadLink(w.deps, { client_slug: '../x', name: 'a.png' })).ok === false && (await P.pizarraUploadLink(w.deps, { name: 'a.png' })).ok === false, 'upload link needs a clean slug');
  ok(w.st.uploads.every((p) => P.pathOk(p)), 'every path handed out passes the path check');
  // image link
  r = await P.pizarraImage(w.deps, { path: 'pizarra/fixtureco/ab12cd34-a.png' });
  ok(r.ok && r.url && w.st.signed[0][1] === 3600 && /1 hour/.test(r.expires), 'image link is signed for 1 hour');
  const sc = w.st.signed.length;
  for (const bad of ['', 'x/pizarra/a/b.png', 'pizarra/a.png', 'pizarra/fixtureco/../other/a.png', 'pizarra/fixtureco/sub/a.png', 'pizarra//a.png', 'pizarra/fixtureco/..%2fa.png', '/pizarra/fixtureco/a.png', 'graphic/fixtureco/a.png', 'pizarra/Fixture Co/a.png', 'pizarra/fixtureco/a b.png', 'pizarra/fixtureco/' + 'a'.repeat(200), 'pizarra\\fixtureco\\a.png', 'pizarra/fixtureco/a..png']) {
    ok((await P.pizarraImage(w.deps, { path: bad })).ok === false, 'refused path: ' + JSON.stringify(bad).slice(0, 60));
  }
  ok(w.st.signed.length === sc, 'a refused path is never signed');
  r = await P.pizarraImage({ ...w.deps, imageLink: async () => ({ url: '' }) }, { path: 'pizarra/fixtureco/a.png' });
  ok(r.ok === false && /No file/.test(r.error), 'a path with no file answers plainly');
  // upload and as_data (pages that cannot reach links)
  w = world();
  const raw = Buffer.from([1, 2, 3, 250, 251, 252, 0, 9]);
  r = await P.pizarraUpload(w.deps, { client_slug: 'fixtureco', name: 'Look 1.jpg', data_base64: raw.toString('base64'), content_type: 'image/jpeg' });
  ok(r.ok && r.path === 'pizarra/fixtureco/ab12cd34-Look_1.jpg' && r.bytes === 8 && Buffer.from(w.st.files[r.path].bytes).equals(raw) && w.st.files[r.path].type === 'image/jpeg', 'pizarra_upload stores the bytes under pizarra/<slug>/ with the right type');
  const back = await P.pizarraImage(w.deps, { path: r.path, as_data: true });
  ok(back.ok && back.content_type === 'image/jpeg' && Buffer.from(back.data_base64, 'base64').equals(raw) && !('url' in back), 'as_data returns the same bytes as base64, no link');
  ok((await P.pizarraImage(w.deps, { path: r.path, as_data: 'true' })).data_base64 !== undefined && (await P.pizarraImage(w.deps, { path: r.path })).url, 'as_data "true" works and the link form is unchanged');
  r = await P.pizarraUpload(w.deps, { client_slug: 'fixtureco', name: 'a.png', data_base64: 'data:image/png;base64,' + raw.toString('base64') });
  ok(r.ok && r.content_type === 'image/png', 'a data: link prefix is accepted and the type comes from the name');
  const fc = Object.keys(w.st.files).length;
  const badUp = [
    { client_slug: 'fixtureco', name: 'a.exe', data_base64: 'AAAA' }, { client_slug: 'fixtureco', name: '../../a.png/..', data_base64: 'AAAA' }, { client_slug: '../x', name: 'a.png', data_base64: 'AAAA' },
    { client_slug: 'fixtureco', name: 'a.png', data_base64: '' }, { client_slug: 'fixtureco', name: 'a.png', data_base64: 'not base64!!' }, { client_slug: 'fixtureco', name: 'a.png' },
    { client_slug: 'fixtureco', name: 'a.png', data_base64: 'AAAA', content_type: 'text/html' },
    { client_slug: 'fixtureco', name: 'a.png', data_base64: Buffer.alloc(P.MAX_FILE_BYTES + 10).toString('base64') },
  ];
  for (const a of badUp) ok((await P.pizarraUpload(w.deps, a)).ok === false, 'upload refused: ' + JSON.stringify(a).slice(0, 70));
  ok(Object.keys(w.st.files).length === fc, 'a refused upload stores nothing');
  ok((await P.pizarraUpload(w.deps, { client_slug: 'fixtureco', name: 'big.png', data_base64: Buffer.alloc(P.MAX_FILE_BYTES).toString('base64') })).ok, 'a file at the 6 MB cap is accepted');
  w.st.files['pizarra/fixtureco/huge.png'] = { bytes: new Uint8Array(P.MAX_FILE_BYTES + 1), type: 'image/png' };
  ok((await P.pizarraImage(w.deps, { path: 'pizarra/fixtureco/huge.png', as_data: true })).ok === false, 'as_data refuses a file over the cap');
  ok((await P.pizarraImage(w.deps, { path: 'pizarra/fixtureco/none.png', as_data: true })).ok === false && (await P.pizarraImage(w.deps, { path: 'pizarra/../x/a.png', as_data: true })).ok === false, 'as_data needs a real file and a clean path');
  const off = world({ allowed: false });
  ok((await P.pizarraUpload(off.deps, { client_slug: 'fixtureco', name: 'a.png', data_base64: 'AAAA' })).ok === false && !Object.keys(off.st.files).length && (await P.pizarraImage(off.deps, { path: 'pizarra/fixtureco/a.png', as_data: true })).ok === false, 'upload and as_data are refused for someone who is not allowed');
  // tables not set up
  const gone = { allowed: async () => true, author: 'Pat', id: () => 'x', list: async () => ({ missing: true }), clientNames: async () => new Map(), latest: async () => ({ missing: true }), insertVersion: async () => ({ missing: true }), registerBoard: async () => ({ missing: true }) };
  r = await P.pizarraSave(gone, { ...A, board: { a: 1 } });
  ok(r.ok === false && /not switched on/.test(r.error), 'without the tables it says so and saves nothing');
  ok((await P.pizarraList(gone)).ok === false && (await P.pizarraGet(gone, A)).ok === false, 'list and get without the tables say so');
  // studio_action and the team link
  const txt = await S.studioAction({ pizarra: () => world().deps }, 'pizarra_save', { client_slug: 'fixtureco', made_by: 'Pat', board: { a: 1 } });
  ok(typeof txt === 'string' && JSON.parse(txt).version === 1, 'studio_action answers JSON text');
  const list = await S.studioAction({}, 'nope', {});
  const names = ['pizarra_list', 'pizarra_get', 'pizarra_save', 'pizarra_upload_link', 'pizarra_upload', 'pizarra_image'];
  ok(names.every((a) => list.includes('- ' + a + ':') && S.TOOL_DESCRIPTION.includes(a)), 'the six actions are in the action list and the tool description (no new tool)');
  for (const a of names) {
    ok(W.whoRefusal('Team', 'studio_action', '', { action: a }) !== '' && W.whoRefusal('Team', 'studio_action', 'Lee', { action: a }) === '' && W.whoRefusal('Pat', 'studio_action', '', { action: a }) === '', a + ': the team link needs a first name, personal links do not');
  }
  if (failures.length) { console.error(failures.length + ' failed'); process.exit(1); }
  console.log(passed + ' passed');
})();

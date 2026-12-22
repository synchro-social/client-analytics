#!/usr/bin/env node
// studio_action frame_plan / frame_upload / frame_version / frame_finish (frameupload.mjs). Offline: Frame.io is faked.
'use strict';
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');
const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');
const U1 = '11111111-1111-4111-8111-111111111111', U2 = '22222222-2222-4222-8222-222222222222', U3 = '33333333-3333-4333-8333-333333333333', FOLD = '44444444-4444-4444-8444-444444444444', STK = '55555555-5555-4555-8555-555555555555', V1 = '66666666-6666-4666-8666-666666666666', V2 = '77777777-7777-4777-8777-777777777777', SUB = '88888888-8888-4888-8888-888888888888', OUT = '99999999-9999-4999-8999-999999999999';

function fake(over = {}) {
  const tree = {
    root: [{ type: 'folder', id: 'y26', name: '2026' }],
    y26: [{ type: 'folder', id: 'm10', name: '10. October 2026' }, { type: 'folder', id: 'm11', name: '11. November 2026' }],
    m10: [], m11: [{ type: 'folder', id: FOLD, name: 'Client A' }],
    [FOLD]: [{ type: 'file', id: U1, name: 'reel-1.mp4', status: 'processed' }, { type: 'file', id: U3, name: 'other.mp4', status: 'processed' }],
    ...(over.tree || {}),
  };
  const log = [];
  const files = over.files || { [U1]: { id: U1, name: 'reel-1.mp4', parent_id: FOLD, status: 'processed', type: 'file' }, [U2]: { id: U2, name: 'reel-1.mp4', parent_id: FOLD, status: 'uploaded', type: 'file' } };
  const shares = over.shares || [];
  const stacks = over.stacks || {};
  return {
    log, tree, shares, files, stacks,
    allowed: async () => over.allowed !== false,
    today: () => new Date(over.today || '2026-11-15T12:00:00Z'),
    now: () => (over.now ? over.now() : 1000),
    call: async (method, p, body) => {
      log.push(method + ' ' + p);
      if (over.call) { const r = await over.call(method, p, body); if (r) return r; }
      let m;
      if (p.startsWith('/accounts?')) return { status: 200, json: { data: [{ id: 'acct' }] } };
      if (p.startsWith('/accounts/acct/workspaces?')) return { status: 200, json: { data: [{ id: 'ws' }] } };
      if (p.startsWith('/accounts/acct/workspaces/ws/projects')) return { status: 200, json: { data: [{ id: 'proj', name: 'Clients', root_folder_id: 'root' }] } };
      if (method === 'GET' && (m = /^\/accounts\/acct\/folders\/([^/?]+)\/children/.exec(p))) return { status: 200, json: { data: tree[m[1]] || [] } };
      if (method === 'GET' && (m = /^\/accounts\/acct\/folders\/([^/?]+)$/.exec(p))) { const par = { [FOLD]: 'm11', m11: 'y26', m10: 'y26', y26: 'root', [SUB]: FOLD, ...(over.parents || {}) }; return { status: 200, json: { data: { id: m[1], name: m[1] === FOLD ? 'Client A' : m[1] === SUB ? 'Reels' : 'Elsewhere', parent_id: par[m[1]] } } }; }
      if (method === 'GET' && (m = /^\/accounts\/acct\/files\/([^/?]+)$/.exec(p))) return files[m[1]] ? { status: 200, json: { data: files[m[1]] } } : stacks[m[1]] ? { status: 422, json: { errors: [{ title: 'Unprocessable Content', detail: 'Entity is not a file.' }] } } : { status: 404, json: { errors: [{ title: 'Not Found' }] } };
      if (method === 'POST' && (m = /^\/accounts\/acct\/folders\/([^/?]+)\/folders$/.exec(p))) { const nf = { type: 'folder', id: 'new-' + body.data.name, name: body.data.name }; tree[m[1]].push(nf); tree[nf.id] = []; return { status: 201, json: { data: nf } }; }
      if (method === 'POST' && /\/files\/local_upload$/.test(p)) return { status: 201, json: { data: { id: 'file-' + body.data.name, media_type: 'video/mp4', upload_urls: [{ size: body.data.file_size, url: 'https://s3.example/signed?sig=abc' }] } } };
      if (method === 'GET' && (m = /^\/accounts\/acct\/version_stacks\/([^/?]+)\/children/.exec(p))) return stacks[m[1]] ? { status: 200, json: { data: stacks[m[1]].kids.map((id) => ({ id, type: 'file' })) } } : { status: 404, json: {} };
      if (method === 'GET' && (m = /^\/accounts\/acct\/version_stacks\/([^/?]+)$/.exec(p))) return stacks[m[1]] ? { status: 200, json: { data: { id: m[1], type: 'version_stack', name: 'reel-1.mp4', parent_id: over.stackParent || FOLD } } } : { status: 404, json: { errors: [{ title: 'Not Found' }] } };
      if (method === 'PATCH' && (m = /^\/accounts\/acct\/files\/([^/?]+)\/move$/.exec(p))) { const st = stacks[body.data.parent_id]; if (!st) { if (tree[body.data.parent_id] && files[m[1]]) { files[m[1]].parent_id = body.data.parent_id; return { status: 200, json: { data: { id: m[1] } } }; } return { status: 404, json: {} }; } if (over.moveOnTop) st.kids.push(m[1]); else st.kids.unshift(m[1]); if (files[m[1]]) files[m[1]].parent_id = body.data.parent_id; return { status: 200, json: { data: { id: m[1] } } }; }
      if (method === 'PATCH' && (m = /^\/accounts\/acct\/version_stacks\/([^/?]+)\/versions$/.exec(p))) { const st = stacks[m[1]]; st.kids = st.kids.filter((k) => k !== body.data.target_file_id).concat(body.data.target_file_id); return { status: 200, json: { data: {} } }; }
      if (method === 'POST' && /\/version_stacks$/.test(p)) return { status: 201, json: { data: { id: 'stack1' } } };
      if (method === 'GET' && /\/projects\/proj\/shares/.test(p)) return { status: 200, json: { data: shares } };
      if (method === 'POST' && /\/projects\/proj\/shares$/.test(p)) { if (!body || !body.data || body.data.type !== 'asset') return { status: 422, json: { errors: [{ detail: 'type missing' }] } }; return { status: 201, json: { data: { id: 's9', short_url: 'https://f.io/abc123', view_url: 'https://next.example/share/x/view/f1' } } }; }
      return { status: 404, json: { errors: [{ title: 'Not Found', detail: 'nope' }] } };
    },
  };
}
const posts = (d) => d.log.filter((l) => l.startsWith('POST'));

(async () => {
  const m = await import(pathToFileURL(path.join(dir, 'frameupload.mjs')).href);
  const files = [{ name: 'reel-1.mp4', size: 5242880 }, { name: 'reel-2.mp4', size: 2048 }];

  // plan: read only, finds the folder, shows stack candidates
  let d = fake();
  let t = await m.framePlan(d, { client: 'client a', files });
  assert(/found in "11\. November 2026"/.test(t) && /stack candidates\): reel-1\.mp4/.test(t) && t.includes('folder_id: ' + FOLD), t);
  assert.strictEqual(posts(d).length, 0);
  assert(/not there yet; it would be made in "11\. November 2026"/.test(await m.framePlan(fake(), { client: 'Client Z' })));
  assert(/Failed: "someday" is not a month/.test(await m.framePlan(fake(), { client: 'Client A', month: 'someday' })));
  assert(/found in "10\. October 2026"|not there yet; it would be made in "10\. October 2026"/.test(await m.framePlan(fake(), { client: 'Client A', month: '10' })));

  // gate: team link refused, nothing called
  d = fake({ allowed: false });
  for (const [f, a] of [[m.framePlan, { client: 'Client A' }], [m.frameUpload, { client: 'Client A', files, go: true }], [m.frameVersion, { old_file_id: U1, new_file_id: U2 }], [m.frameFinish, { client: 'Client A', folder_id: FOLD }]]) assert(/^Refused/.test(await f(d, a)));
  assert.strictEqual(d.log.length, 0);

  // upload card (no go): asks the stack question, writes nothing
  d = fake();
  t = await m.frameUpload(d, { client: 'Client A', files });
  assert(/nothing is uploaded yet/.test(t) && /stack the new ones on top \(old kept underneath\), or upload as separate files\?/.test(t) && /1\. reel-1\.mp4 \(5 MB\)/.test(t) && /Say go/.test(t), t);
  assert.strictEqual(posts(d).length, 0);
  // go with the question still open: stops
  t = await m.frameUpload(d, { client: 'Client A', files, go: true });
  assert(/^Stopped/.test(t) && posts(d).length === 0, t);
  // validation
  assert(/^Give files/.test(await m.frameUpload(d, { client: 'Client A' })));
  assert(/twice/.test(await m.frameUpload(d, { client: 'Client A', files: [files[0], { name: 'REEL-1.mp4', size: 3 }] })));
  assert(/Fix the size/.test(await m.frameUpload(d, { client: 'Client A', files: [{ name: 'a.mp4', size: 0 }] })));
  assert(/Fix this file name/.test(await m.frameUpload(d, { client: 'Client A', files: [{ name: '../a.mp4', size: 4 }] })));

  // go with stack yes: makes files, returns addresses, old id for the clash only, no bytes, no delete
  t = await m.frameUpload(d, { client: 'Client A', files, stack: 'yes', go: true });
  assert(/^Frame\.io is ready for 2 file\(s\)/.test(t), t);
  const json = JSON.parse(/```json\n([\s\S]*)\n```/.exec(t)[1]);
  assert.strictEqual(json.uploads[0].old_file_id, U1);
  assert.strictEqual(json.uploads[1].old_file_id, null);
  assert.strictEqual(json.uploads[0].parts[0].url, 'https://s3.example/signed?sig=abc');
  assert.strictEqual(posts(d).length, 2);
  assert(!d.log.some((l) => /^(DELETE|PATCH|PUT)/.test(l)));
  // stack no: same-name allowed, no old ids
  d = fake();
  t = await m.frameUpload(d, { client: 'Client A', files, stack: 'no', go: true });
  assert(JSON.parse(/```json\n([\s\S]*)\n```/.exec(t)[1]).uploads.every((u) => u.old_file_id === null));
  // missing client folder is made in the newest month, then files made
  d = fake();
  t = await m.frameUpload(d, { client: 'Client Z', files: [files[1]], go: true });
  assert.deepStrictEqual(posts(d), ['POST /accounts/acct/folders/m11/folders', 'POST /accounts/acct/folders/new-Client Z/files/local_upload'], t);
  // the current month's folder is missing: it is made, the older month is never used for a new client folder
  const DEC = '2026-12-21T17:00:00Z';
  d = fake({ today: DEC });
  t = await m.frameUpload(d, { client: 'Client Z', files: [files[1]] });
  assert(/"12\. December 2026" > Client Z \(will be created/.test(t) && /month folder is missing, so it is made too/.test(t) && posts(d).length === 0, t);
  t = await m.frameUpload(d, { client: 'Client Z', files: [files[1]], go: true });
  assert.deepStrictEqual(posts(d), ['POST /accounts/acct/folders/y26/folders', 'POST /accounts/acct/folders/new-12. December 2026/folders', 'POST /accounts/acct/folders/new-Client Z/files/local_upload'], t);
  // a second client the same month uses the folder just made
  d.log.length = 0;
  await m.frameUpload(d, { client: 'Client Y', files: [files[1]], go: true });
  assert.deepStrictEqual(posts(d).slice(0, 1), ['POST /accounts/acct/folders/new-12. December 2026/folders']);
  // a client whose newest folder is an older month: still used (tweaks), but the plan says so; naming the month starts the new one
  t = await m.framePlan(fake({ today: DEC }), { client: 'Client A' });
  assert(/found in "11\. November 2026"/.test(t) && /older month's folder/.test(t) && /month "December 2026"/.test(t), t);
  assert(!/older month/.test(await m.framePlan(fake(), { client: 'Client A' })));
  assert(!/older month/.test(await m.framePlan(fake({ today: DEC }), { client: 'Client A', month: 'November' })));
  assert(/would be made in "12\. December 2026"/.test(await m.framePlan(fake({ today: DEC }), { client: 'Client A', month: 'December 2026' })));
  // a month folder written another way is still that month; a folder that is no month is named
  const y26 = [{ type: 'folder', id: 'm12', name: 'December' }, { type: 'folder', id: 'mx', name: 'Old stuff' }];
  t = await m.framePlan(fake({ today: DEC, tree: { y26, m12: [{ type: 'folder', id: SUB, name: 'Dr. Client Zed' }] } }), { client: 'Client Zed' });
  assert(/made in "December" \(looked in: December\)/.test(t) && /similar name is already there: "Dr\. Client Zed" in "December"/.test(t) && /not read as a month: Old stuff/.test(t), t);
  // January: last year's folders are still searched, a new folder goes in the new year (made when missing)
  const JAN = '2027-01-04T17:00:00Z';
  assert(/found in "11\. November 2026"/.test(await m.framePlan(fake({ today: JAN }), { client: 'Client A' })));
  assert(/made in "12\. December 2026"/.test(await m.framePlan(fake({ today: JAN }), { client: 'Client Z', month: '12' })));
  assert(/made in "1\. January 2027"/.test(await m.framePlan(fake({ today: DEC }), { client: 'Client Z', month: 'January' })));
  d = fake({ today: JAN });
  await m.frameUpload(d, { client: 'Client Z', files: [files[1]], go: true });
  assert.deepStrictEqual(posts(d).slice(0, 3), ['POST /accounts/acct/folders/root/folders', 'POST /accounts/acct/folders/new-2027/folders', 'POST /accounts/acct/folders/new-1. January 2027/folders']);
  // the month turns over on Costa Rica time
  assert(/made in "11\. November 2026"/.test(await m.framePlan(fake({ today: '2026-12-01T03:00:00Z' }), { client: 'Client Z' })));
  // two old files with the same name: stack yes is refused
  d = fake({ tree: { [FOLD]: [{ type: 'file', id: U1, name: 'reel-1.mp4' }, { type: 'file', id: U3, name: 'REEL-1.mp4' }] } });
  assert(/^Stopped: cannot stack/.test(await m.frameUpload(d, { client: 'Client A', files, stack: 'yes', go: true })));
  // Frame refuses mid-way: plain text with status, no signed link, what was done is listed
  d = fake({ call: async (me, p, b) => (/local_upload/.test(p) && b.data.name === 'reel-2.mp4' ? { status: 403, json: { errors: [{ title: 'Forbidden', detail: 'No write https://x.example/s?sig=1 Bearer tok.en' }] } } : null) });
  t = await m.frameUpload(d, { client: 'Client A', files, stack: 'no', go: true });
  assert(/did not finish/.test(t) && /answered 403 \(Forbidden: No write/.test(t) && /made reel-1\.mp4/.test(t) && !/x\.example|tok\.en/.test(t), t);

  // version: stacks [old,new], pacing, once only
  m.resetPacing();
  d = fake();
  t = await m.frameVersion(d, { old_file_id: U1, new_file_id: U2 });
  assert(/^Stacked/.test(t) && /stack_id: stack1/.test(t), t);
  const sp = posts(d).find((l) => /version_stacks/.test(l));
  assert.strictEqual(sp, `POST /accounts/acct/folders/${FOLD}/version_stacks`);
  assert(/^Stopped: that old file was already stacked/.test(await m.frameVersion(d, { old_file_id: U1, new_file_id: U2 })));
  assert(/^Give old_file_id/.test(await m.frameVersion(d, { old_file_id: 'x', new_file_id: U2 })));
  assert(/same file/.test(await m.frameVersion(d, { old_file_id: U2, new_file_id: U2 })));
  d = fake({ parents: { elsewhere: 'zzz' }, files: { [U1]: { id: U1, parent_id: 'elsewhere', status: 'processed', type: 'file' }, [U2]: { id: U2, parent_id: FOLD, status: 'uploaded' } } });
  m.resetPacing();
  // different folders: not inside CLIENTS is refused untouched; inside CLIENTS the new file is moved next to the old one, then stacked
  assert(/not inside the CLIENTS project/.test(await m.frameVersion(d, { old_file_id: U1, new_file_id: U2 })) && !d.log.some((l) => /^(PATCH|POST \/accounts\/acct\/folders)/.test(l)));
  m.resetPacing();
  d = fake({ tree: { [SUB]: [] }, files: { [U1]: { id: U1, name: 'a.mp4', parent_id: SUB, status: 'processed', type: 'file' }, [U2]: { id: U2, name: 'a.mp4', parent_id: FOLD, status: 'uploaded' } } });
  t = await m.frameVersion(d, { old_file_id: U1, new_file_id: U2 });
  assert(/^Stacked/.test(t) && /moved into the old file's folder "Reels" first/.test(t), t);
  assert.deepStrictEqual(d.log.filter((l) => /^(PATCH|POST \/accounts\/acct\/folders\/[^/]+\/version)/.test(l)), [`PATCH /accounts/acct/files/${U2}/move`, `POST /accounts/acct/folders/${SUB}/version_stacks`]);
  assert(!d.log.some((l) => /^(DELETE|PUT)/.test(l)));
  // the move is refused: nothing stacked
  m.resetPacing();
  d = fake({ tree: { [SUB]: [] }, files: { [U1]: { id: U1, parent_id: SUB, status: 'processed', type: 'file' }, [U2]: { id: U2, name: 'a.mp4', parent_id: FOLD, status: 'uploaded' } }, call: async (me, p) => (me === 'PATCH' && /\/move$/.test(p) ? { status: 403, json: { errors: [{ title: 'Forbidden', detail: 'no move' }] } } : null) });
  t = await m.frameVersion(d, { old_file_id: U1, new_file_id: U2 });
  assert(/Failed at moving the new file next to the old one: Frame\.io answered 403 \(Forbidden: no move\)/.test(t) && /Nothing was stacked/.test(t) && !d.log.some((l) => /^POST .*version_stacks/.test(l)), t);
  // old is a stack in another folder: the new file is moved to the stack's folder, then into the stack
  m.resetPacing();
  d = fake({ tree: { [SUB]: [] }, stackParent: SUB, files: { [V1]: { id: V1, parent_id: STK, status: 'processed', type: 'file' }, [U2]: { id: U2, name: 'a.mp4', parent_id: FOLD, status: 'processed' } }, stacks: { [STK]: { kids: [V1] } } });
  t = await m.frameVersion(d, { old_file_id: STK, new_file_id: U2 });
  assert(/^Stacked/.test(t) && /moved into the old file's folder "Reels" first/.test(t) && d.log.filter((l) => l === `PATCH /accounts/acct/files/${U2}/move`).length === 2, t + d.log.join('\n'));

  // folder_id: any folder in CLIENTS, subfolders included
  d = fake({ tree: { [FOLD]: [{ type: 'folder', id: SUB, name: 'Reels' }], [SUB]: [{ type: 'file', id: U1, name: 'reel-1.mp4', status: 'processed' }] } });
  t = await m.framePlan(d, { folder_id: SUB, files });
  assert(/the folder "Reels" you pointed at/.test(t) && /stack candidates\): reel-1\.mp4/.test(t) && t.includes('folder_id: ' + SUB) && posts(d).length === 0, t);
  t = await m.frameUpload(d, { folder_id: SUB, files });
  assert(/nothing is uploaded yet/.test(t) && /Folder: "Reels"/.test(t) && /Question: stack/.test(t) && posts(d).length === 0, t);
  t = await m.frameUpload(d, { folder_id: SUB, files, stack: 'yes', go: true });
  assert(/^Frame\.io is ready for 2 file\(s\)/.test(t) && /client "Reels"/.test(t), t);
  let j = JSON.parse(/```json\n([\s\S]*)\n```/.exec(t)[1]);
  assert.strictEqual(j.folder_id, SUB); assert.strictEqual(j.uploads[0].old_file_id, U1); assert.strictEqual(j.uploads[1].old_file_id, null);
  assert.deepStrictEqual(posts(d), [`POST /accounts/acct/folders/${SUB}/files/local_upload`, `POST /accounts/acct/folders/${SUB}/files/local_upload`]);
  // a folder outside CLIENTS, a bad id, the top folder, and trial_of with it: all refused, nothing written
  for (const [a, re] of [[{ folder_id: OUT, parents: { [OUT]: 'zzz' } }, /not inside the CLIENTS project/], [{ folder_id: 'nope' }, /^Fix folder_id|Failed|Fix folder_id/], [{ folder_id: SUB, trial_of: 'Video 1' }, /trial_of cannot be combined/]]) {
    d = fake({ parents: a.parents });
    t = await m.frameUpload(d, { folder_id: a.folder_id, trial_of: a.trial_of, files, stack: 'no', go: true });
    assert(re.test(t) && posts(d).length === 0, t);
  }
  d = fake();
  assert(/top of the CLIENTS project/.test(await m.frameUpload(d, { folder_id: 'root', files, stack: 'no', go: true })) || /Fix folder_id/.test(await m.frameUpload(d, { folder_id: 'root', files, stack: 'no', go: true })));
  // old_file_id: upload into that file's folder and stack on it
  d = fake({ tree: { [SUB]: [] }, files: { [U1]: { id: U1, name: 'reel-1.mp4', parent_id: SUB, status: 'processed', type: 'file' } } });
  t = await m.frameUpload(d, { old_file_id: U1, files: [files[0]], go: true });
  j = JSON.parse(/```json\n([\s\S]*)\n```/.exec(t)[1]);
  assert(j.folder_id === SUB && j.uploads[0].old_file_id === U1, t);
  assert.deepStrictEqual(posts(d), [`POST /accounts/acct/folders/${SUB}/files/local_upload`]);
  t = await m.framePlan(d, { old_file_id: U1 });
  assert(/is in the folder "Reels" \(folder_id: /.test(t) && t.includes(SUB), t);
  assert(/exactly one file/.test(await m.frameUpload(d, { old_file_id: U1, files, go: true })));
  assert(/stack "no" does not fit/.test(await m.frameUpload(d, { old_file_id: U1, files: [files[0]], stack: 'no', go: true })));
  assert(/Stopped: folder_id and the old file's own folder are different/.test(await m.frameUpload(d, { old_file_id: U1, folder_id: FOLD, files: [files[0]], go: true })));
  d = fake({ files: { [U1]: { id: U1, parent_id: FOLD, type: 'file' }, [U2]: { id: U2, name: 'n.mp4', parent_id: FOLD, status: 'created' } } });
  assert(/^Paused, call again/.test(await m.frameVersion(d, { old_file_id: U1, new_file_id: U2 })));
  assert(!d.log.some((l) => /version_stacks/.test(l)));
  // pacing: the 10th stack in a minute is paused without calling Frame.io; later it works again
  m.resetPacing();
  let clock = 5000;
  d = fake({ now: () => clock });
  for (let i = 0; i < m.STACKS_PER_MINUTE; i++) {
    const o = `aaaaaaaa-0000-4000-8000-${String(i).padStart(12, '0')}`;
    d.files[o] = { id: o, parent_id: FOLD, type: 'file', status: 'processed' };
    assert(/^Stacked/.test(await m.frameVersion(d, { old_file_id: o, new_file_id: U2 })));
  }
  const before = d.log.length;
  assert(/^Paused, call again/.test(await m.frameVersion(d, { old_file_id: U3, new_file_id: U2 })));
  assert.strictEqual(d.log.length, before);
  clock += 61000;
  d.files[U3] = { id: U3, parent_id: FOLD, type: 'file' };
  assert(/^Stacked/.test(await m.frameVersion(d, { old_file_id: U3, new_file_id: U2 })));
  // Frame 429 and failure text
  m.resetPacing();
  d = fake({ call: async (me, p) => (/version_stacks/.test(p) ? { status: 429, json: {} } : null) });
  assert(/^Paused, call again/.test(await m.frameVersion(d, { old_file_id: U1, new_file_id: U2 })));
  m.resetPacing();
  d = fake({ call: async (me, p) => (/version_stacks/.test(p) ? { status: 422, json: { errors: [{ title: 'Unprocessable', detail: 'bad ids' }] } } : null) });
  assert(/answered 422 \(Unprocessable: bad ids\)/.test(await m.frameVersion(d, { old_file_id: U1, new_file_id: U2 })));

  // version, old is already a stack (several versions): new file moved in, then to top; nothing created, deleted or renamed
  const stackFiles = () => ({ [V1]: { id: V1, parent_id: STK, status: 'processed', type: 'file' }, [V2]: { id: V2, parent_id: STK, status: 'processed', type: 'file' }, [U2]: { id: U2, name: 'reel-1.mp4', parent_id: FOLD, status: 'uploaded', type: 'file' } });
  for (const oldId of [STK, V2]) { // the stack id itself, or a file that sits inside it
    m.resetPacing();
    d = fake({ files: stackFiles(), stacks: { [STK]: { kids: [V1, V2] } } });
    t = await m.frameVersion(d, { old_file_id: oldId, new_file_id: U2 });
    assert(/^Stacked/.test(t) && t.includes('stack_id: ' + STK) && /moved to the top/.test(t), t);
    assert.deepStrictEqual(d.stacks[STK].kids, [V1, V2, U2]);
    assert(d.log.includes(`PATCH /accounts/acct/files/${U2}/move`) && d.log.includes(`PATCH /accounts/acct/version_stacks/${STK}/versions`));
    assert(!d.log.some((l) => /^(DELETE|PUT)/.test(l) || /^POST .*version_stacks/.test(l)), d.log.join('\n'));
  }
  // Frame already puts the moved file on top: no reorder call
  m.resetPacing();
  d = fake({ files: stackFiles(), moveOnTop: true, stacks: { [STK]: { kids: [V1, V2] } } });
  assert(/already on top/.test(await m.frameVersion(d, { old_file_id: STK, new_file_id: U2 })) && !d.log.some((l) => /\/versions$/.test(l)));
  // loose old file still takes the create-stack route, no move
  m.resetPacing();
  d = fake();
  assert(/^Stacked/.test(await m.frameVersion(d, { old_file_id: U1, new_file_id: U2 })) && !d.log.some((l) => /^PATCH/.test(l)));
  // move refused: Frame's status and message, plainly nothing changed, no separate stack made
  m.resetPacing();
  d = fake({ files: stackFiles(), stacks: { [STK]: { kids: [V1, V2] } }, call: async (me, p) => (me === 'PATCH' && /\/move$/.test(p) ? { status: 422, json: { errors: [{ title: 'Unprocessable', detail: 'does not reside in the specified parent folder' }] } } : null) });
  t = await m.frameVersion(d, { old_file_id: STK, new_file_id: U2 });
  assert(/answered 422 \(Unprocessable: does not reside/.test(t) && /Nothing was changed/.test(t), t);
  assert(!d.log.some((l) => /POST .*version_stacks|\/versions$/.test(l)), d.log.join('\n'));
  // reorder refused: says the file is in the stack but may not be on top
  m.resetPacing();
  d = fake({ files: stackFiles(), stacks: { [STK]: { kids: [V1, V2] } }, call: async (me, p) => (me === 'PATCH' && /\/versions$/.test(p) ? { status: 422, json: { errors: [{ title: 'Unprocessable', detail: 'cannot reorder' }] } } : null) });
  t = await m.frameVersion(d, { old_file_id: STK, new_file_id: U2 });
  assert(/answered 422 \(Unprocessable: cannot reorder\)/.test(t) && /may not be on top/.test(t), t);
  // plan lists stack id and version count; upload with stack yes passes the stack id as old_file_id
  d = fake({ tree: { [FOLD]: [{ type: 'version_stack', id: STK, name: 'reel-1.mp4' }] }, stacks: { [STK]: { kids: [V1, V2] } } });
  t = await m.framePlan(d, { client: 'Client A', files });
  assert(t.includes(`stack_id: ${STK}, 2 version(s)`) && t.includes('pass it as old_file_id'), t);
  t = await m.frameUpload(d, { client: 'Client A', files, stack: 'yes', go: true });
  assert.strictEqual(JSON.parse(/```json\n([\s\S]*)\n```/.exec(t)[1]).uploads[0].old_file_id, STK, t);

  // finish: waiting files pause, then reuse existing share, else only make one with share:true; short link only
  d = fake({ tree: { [FOLD]: [{ type: 'file', id: U1, name: 'a.mp4', status: 'processed' }, { type: 'file', id: U2, name: 'b.mp4', status: 'processing' }] } });
  t = await m.frameFinish(d, { client: 'Client A', folder_id: FOLD, share: true });
  assert(/^Paused, call again: 1 of 2/.test(t) && !d.log.some((l) => /shares/.test(l)), t);
  d = fake({ shares: [{ id: 's1', name: 'x', asset_ids: [FOLD], short_url: 'https://f.io/old111' }] });
  t = await m.frameFinish(d, { client: 'Client A', folder_id: FOLD, share: true });
  assert(/reused/.test(t) && /https:\/\/f\.io\/old111/.test(t) && posts(d).length === 0, t);
  d = fake();
  t = await m.frameFinish(d, { client: 'Client A', folder_id: FOLD });
  assert(/no share on this folder yet/.test(t) && posts(d).length === 0, t);
  t = await m.frameFinish(d, { client: 'Client A', folder_id: FOLD, share: true });
  assert(/made a new share/.test(t) && /https:\/\/f\.io\/abc123/.test(t) && !/next\.example|\/view\//.test(t), t);
  d = fake({ shares: [{ id: 's1', asset_ids: [FOLD], short_url: 'https://next.frame.io/share/x/view/f1' }] });
  t = await m.frameFinish(d, { client: 'Client A', folder_id: FOLD, share: true });
  assert(/no short link/.test(t) && !/next\.frame\.io/.test(t), t);
  // one file: a share of that file alone, asked for first, reused after, never the folder's
  d = fake({ shares: [{ id: 's1', name: 'Client A delivery', asset_ids: [FOLD], short_url: 'https://f.io/old111' }] });
  t = await m.frameFinish(d, { file_id: U1 });
  assert(/no share for this one file yet/.test(t) && posts(d).length === 0, t);
  t = await m.frameFinish(d, { file_id: U1, share: true });
  assert(/this one file only\): https:\/\/f\.io\/abc123/.test(t) && !/old111/.test(t) && posts(d).length === 1, t);
  d.shares.push({ id: 's2', name: `reel-1.mp4 (one file ${U1.toLowerCase()})`, asset_ids: [U1], short_url: 'https://f.io/one222' });
  t = await m.frameFinish(d, { file_id: U1, share: true });
  assert(/one222/.test(t) && posts(d).length === 1, t);
  delete d.shares[1].asset_ids;
  t = await m.frameFinish(d, { file_id: U1, share: true });
  assert(/abc123/.test(t) && posts(d).length === 2, 'a share whose contents are unknown is not reused: ' + t);
  d = fake({ parents: { y26: 'elsewhere' } });
  assert(/not inside the CLIENTS project/.test(await m.frameFinish(d, { file_id: U1, share: true })) && posts(d).length === 0);
  assert(/not Client B/.test(await m.frameFinish(fake(), { client: 'Client B', folder_id: FOLD })));


  // trial layout: client folder > Trials > Video N (made if missing, never deleting or renaming)
  d = fake();
  t = await m.framePlan(d, { client: 'Client A', trial_of: 'Video 1' });
  assert(/"Trials" is not there yet and would be made, with "Video 1" inside/.test(t) && posts(d).length === 0, t);
  d = fake();
  t = await m.frameUpload(d, { client: 'Client A', trial_of: '1', files: [{ name: 'v1-b.mp4', size: 1000 }] });
  assert(/> "Trials" \(will be created\) > "Video 1" \(will be created\)/.test(t) && posts(d).length === 0, t);
  d = fake();
  t = await m.frameUpload(d, { client: 'Client A', trial_of: 'Video 1', files: [{ name: 'v1-b.mp4', size: 1000 }, { name: 'v1-c.mp4', size: 1000 }], go: true });
  assert(/"Trials" > "Video 1" folder/.test(t) && /trial_of "Video 1"/.test(t), t);
  assert(d.log.includes(`POST /accounts/acct/folders/${FOLD}/folders`), 'Trials made in the client folder');
  assert(d.log.includes('POST /accounts/acct/folders/new-Trials/folders'), 'Video 1 made in Trials');
  assert(d.log.filter((l) => l === 'POST /accounts/acct/folders/new-Video 1/files/local_upload').length === 2, d.log.join('\n'));
  assert(!d.log.some((l) => /^(DELETE|PUT|PATCH)/.test(l) || new RegExp(`${FOLD}/files/local_upload`).test(l)), 'nothing touched or uploaded loose in the client folder');
  // existing Trials and Video 1 are reused, not made again; same-name files there are stack candidates
  d = fake({ tree: { [FOLD]: [{ type: 'folder', id: 'tr', name: 'trials' }, { type: 'file', id: U1, name: 'reel-1.mp4', status: 'processed' }], tr: [{ type: 'folder', id: 'tv1', name: 'Video 1' }], tv1: [{ type: 'file', id: U3, name: 'v1-b.mp4', status: 'processed' }] } });
  t = await m.frameUpload(d, { client: 'Client A', trial_of: 'Video 1', files: [{ name: 'v1-b.mp4', size: 1000 }, { name: 'v1-d.mp4', size: 1000 }] });
  assert(/already exist in the folder: v1-b\.mp4/.test(t), t);
  d = fake({ tree: { [FOLD]: [{ type: 'folder', id: 'tr', name: 'Trials' }], tr: [{ type: 'folder', id: 'tv1', name: 'Video 1' }], tv1: [] } });
  t = await m.frameUpload(d, { client: 'Client A', trial_of: 'Video 1', files: [{ name: 'v1-b.mp4', size: 1000 }], go: true });
  assert(!d.log.some((l) => /\/folders$/.test(l) && l.startsWith('POST')), 'no folder made again');
  assert(d.log.includes('POST /accounts/acct/folders/tv1/files/local_upload'), d.log.join('\n'));
  // a second video gets its own subfolder next to the first
  d = fake({ tree: { [FOLD]: [{ type: 'folder', id: 'tr', name: 'Trials' }], tr: [{ type: 'folder', id: 'tv1', name: 'Video 1' }], tv1: [] } });
  await m.frameUpload(d, { client: 'Client A', trial_of: 'Video 2', files: [{ name: 'v2-b.mp4', size: 1000 }], go: true });
  assert(d.log.includes('POST /accounts/acct/folders/tr/folders') && !d.log.includes(`POST /accounts/acct/folders/${FOLD}/folders`), d.log.join('\n'));
  // bad label, and frame_finish on a trial subfolder
  assert(/Fix trial_of/.test(await m.frameUpload(fake(), { client: 'Client A', trial_of: 'a/b', files })));
  assert(/is called "Elsewhere", not Video 1/.test(await m.frameFinish(fake(), { client: 'Client A', trial_of: 'Video 1', folder_id: U3 })));

  // wiring
  const { studioAction, ACTION_NAMES } = await import(pathToFileURL(path.join(dir, 'studioaction.mjs')).href);
  for (const n of ['frame_plan', 'frame_upload', 'frame_version', 'frame_finish']) assert(ACTION_NAMES.includes(n), n);
  assert(/^Refused/.test(await studioAction({ frameWrite: () => fake({ allowed: false }) }, 'Frame-Plan', { client: 'Client A' })));
  const who = await import(pathToFileURL(path.join(dir, 'who.mjs')).href);
  const row = who.activityRow({ member: 'm', tool: 'studio_action', args: { action: 'frame_upload', args: { client: 'Client A', files, go: true } }, ok: true });
  assert.strictEqual(row.client, 'Client A');
  assert(/^\[frame_upload\] 2 file\(s\), go/.test(row.summary), row.summary);
  console.log('frame upload actions: ok');
})().catch((e) => { console.error(e); process.exit(1); });

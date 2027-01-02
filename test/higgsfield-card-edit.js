#!/usr/bin/env node
// The Synchro connector's studio_action actions "work_items" and "card_edit" (cardedit.mjs): preview, check code,
// the writes sent to production-write, undo, refusals, and the wiring. Offline; every name below is made up.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const PLAN = { client_slug: 'testclient', client_name: 'Test Client' };

(async () => {
  const m = await import(path.join(dir, 'cardedit.mjs'));
  const policy = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'production-write', 'policy.mjs'), 'utf8');
  const listed = policy.slice(policy.indexOf('export const DELIVERABLE_STATUSES'), policy.indexOf(']);', policy.indexOf('export const DELIVERABLE_STATUSES')));
  assert.deepStrictEqual([...listed.matchAll(/"([a-z_]+)"/g)].map((x) => x[1]), m.STATUSES, 'the status list equals the writer\'s');

  const members = [
    { id: 'm1', name: 'Alex Rivera', role: 'creative', team: 'video', active: true },
    { id: 'm2', name: 'Sam Okoye', role: 'creative', team: 'video', active: true },
    { id: 'm3', name: 'Sam Lund', role: 'creative', team: 'video', active: true },
    { id: 'm4', name: 'Robin Vale', role: 'creative', team: 'graphics', active: true },
    { id: 'm5', name: 'Gone Person', role: 'creative', team: 'video', active: false },
  ];
  const rows = {
    v1: { id: 'v1', client_slug: 'testclient', team: 'video', kind: 'video', title: 'Video 3', brief: 'Old brief', status: 'in_progress', assignee_id: 'm1', due_date: '2026-12-20T00:00:00Z', file_url: '', batch_id: 'b1', card_id: 'c1', updated_at: 'u1' },
    v2: { id: 'v2', client_slug: 'testclient', team: 'video', kind: 'video', title: 'Video 4', brief: '', status: 'todo', assignee_id: 'm2', due_date: null, file_url: 'https://example.com/old', batch_id: 'b1', card_id: 'c2', updated_at: 'u1' },
    t1: { id: 't1', client_slug: 'testclient', team: 'graphics', kind: 'thumbnail', title: 'Thumb 3', brief: '', status: 'todo', assignee_id: null, due_date: null, file_url: '', batch_id: 'b1', card_id: 'c1', updated_at: 'u1' },
    x1: { id: 'x1', client_slug: 'otherclient', team: 'video', kind: 'video', title: 'Other', brief: '', status: 'todo', assignee_id: null, due_date: null, file_url: '', batch_id: 'b9', card_id: null, updated_at: 'u1' },
  };
  const batch = { id: 'b1', updated_at: 'bu1', footage_folder_url: '', delivery_folder_url: 'https://example.com/folder' };
  const catalog = [{ id: 'l1', name: 'Urgent' }, { id: 'l2', name: 'Reshoot' }];
  let allowed = true, refuse = '', clock = 1;
  const posts = [], logs = [], reads = [];
  let bump = false; // SyncView moves an overdue date when the status changes
  const deps = () => ({
    allowed: async () => allowed,
    findClient: async (q) => (/^test/i.test(q) ? { plan: PLAN } : { choices: ['Test Client'] }),
    items: async (slug, only = {}) => { reads.push([slug, only]); return Object.values(rows).filter((r) => (!slug || r.client_slug === slug) && (!only.search || r.title.toLowerCase().includes(only.search.toLowerCase())) && (!only.assignee_id || r.assignee_id === only.assignee_id)); },
    batches: async () => [{ id: 'b1', name: '19 Oct shoot', created_at: '2026-10-19' }, { id: 'b0', name: 'Old shoot', created_at: '2026-09-01' }],
    clientNames: async () => new Map([['testclient', 'Test Client'], ['otherclient', 'Other One']]),
    item: async (id) => (rows[id] ? { ...rows[id] } : null),
    batch: async () => batch,
    members: async () => members,
    labels: async () => ({ status: 200, json: { ok: true, catalog_version: 'cv1', catalog, selected_label_ids: ['l1'] } }),
    post: async (body) => {
      posts.push(body);
      if (refuse && body.operation === refuse) return { status: 403, json: { ok: false, error: 'assignee_role_incompatible' } };
      if (body.entity === 'batch') { assert.strictEqual(body.expected_updated_at, batch.updated_at); batch.updated_at = 'bu' + (++clock); batch[body.slot === 'raw_footage' ? 'footage_folder_url' : 'delivery_folder_url'] = body.url; return { status: 200, json: { ok: true, native_committed: true, batch: { id: batch.id, updated_at: batch.updated_at } } }; }
      const r = rows[body.id];
      assert.strictEqual(body.expected_updated_at, r.updated_at, 'each write carries the current version');
      assert.strictEqual(body.surface, 'production'); assert.strictEqual(body.client_slug, 'testclient');
      if (body.operation === 'assignee') r.assignee_id = body.assignee_id || null;
      if (body.operation === 'status') { assert.strictEqual(body.expected_status, r.status); r.status = body.status; if (bump && r.due_date) r.due_date = '2030-01-02'; }
      if (body.operation === 'due') r.due_date = body.due_date || null;
      if (body.operation === 'title') r.title = body.name.trim() ? 'Video 3 \u2014 ' + body.name.trim() : 'Video 3';
      if (body.operation === 'description') r.brief = body.description;
      if (body.operation === 'attachment') r.file_url = body.file_url;
      r.updated_at = 'u' + (++clock);
      return { status: 200, json: { ok: true, native_committed: true, row: { id: r.id, updated_at: r.updated_at } } };
    },
    id: () => 'abcd1234',
    log: { person: async () => ({ name: 'Pat Doe', id: 'm9' }), recent: async () => [], begin: async (row) => { logs.push({ ...row, state: 'started' }); return 'log' + logs.length; }, finish: async (id, patch) => { Object.assign(logs[Number(id.slice(3)) - 1], patch); } },
  });
  const d = deps();

  // Off: refused before anything is read.
  allowed = false;
  assert.ok(/Not allowed/.test((await m.cardEdit(d, { client: 'test', changes: [{ id: 'v1', assignee: 'unassigned' }] })).error));
  assert.ok(/Not allowed/.test(await m.workItems(d, { client: 'test' })));
  allowed = true;

  // Reading: the list, the people, and filters.
  const list = JSON.parse(await m.workItems(d, { client: 'test' }));
  assert.strictEqual(list.total, 3); assert.ok(list.items.every((i) => i.id !== 'x1'), 'another client\'s items never show');
  assert.strictEqual(list.items.find((i) => i.id === 'v1').assignee, 'Alex Rivera');
  assert.strictEqual(list.items.find((i) => i.id === 't1').assignee, 'Unassigned');
  assert.strictEqual(list.items.find((i) => i.id === 'v1').due, '2026-12-20');
  assert.ok(list.people.includes('Alex Rivera (video)') && !list.people.some((p) => /Gone Person/.test(p)), 'only active people');
  assert.deepStrictEqual(JSON.parse(await m.workItems(d, { client: 'test', assignee: 'unassigned' })).items.map((i) => i.id), ['t1']);
  assert.deepStrictEqual(JSON.parse(await m.workItems(d, { client: 'test', status: 'To do' })).items.map((i) => i.id).sort(), ['t1', 'v2']);
  assert.ok(/Unknown status/.test(await m.workItems(d, { client: 'test', status: 'zzz' })));
  assert.strictEqual(list.items[0].batch, '19 Oct shoot'); assert.ok(/&?d=v1#production$/.test(list.items.find((i) => i.id === 'v1').link));
  const ids = async (args) => { const t = await m.workItems(d, args); try { return JSON.parse(t).items.map((i) => i.id).sort(); } catch { return t; } };
  assert.deepStrictEqual(await ids({ client: 'test', videos: [4] }), ['v2']);
  assert.deepStrictEqual(await ids({ client: 'test', videos: '3, 4' }), ['v1', 'v2']);
  assert.deepStrictEqual(await ids({ client: 'test', batch: '19 oct', kind: 'thumbnail' }), ['t1']);
  assert.deepStrictEqual(await ids({ client: 'test', batch: 'nope' }), []);
  assert.deepStrictEqual(await ids({ client: 'test', search: 'thumb' }), ['t1']);
  rows.v2.batch_id = 'b0'; rows.v2.created_at = '2026-12-01'; // a late addition to an old batch does not make it the newest
  assert.deepStrictEqual(await ids({ client: 'test', batch: 'latest' }), ['t1', 'v1']);
  assert.deepStrictEqual(await ids({ client: 'test', batch: 'latest', videos: [4] }), [], 'no match in the newest batch never falls back to an older one');
  rows.v2.batch_id = 'b1';
  // Across every client: only for one person or one status, named by client, finished work left out.
  assert.ok(/Give the client/.test(await m.workItems(d, { search: 'th' })), 'a very short search is not enough alone');
  assert.deepStrictEqual(await ids({ search: 'Thumb' }), ['t1'], 'a title search looks across every client');
  assert.ok(/Give the client/.test(await m.workItems(d, {})));
  const plate = JSON.parse(await m.workItems(d, { assignee: 'alex' }));
  assert.deepStrictEqual(plate.items.map((i) => [i.id, i.client]), [['v1', 'Test Client']]);
  assert.deepStrictEqual(reads[reads.length - 1], ['', { assignee_id: 'm1' }], 'the database is asked for that person only');
  assert.deepStrictEqual(await ids({ assignee: 'unassigned' }), ['t1', 'x1']);
  assert.deepStrictEqual(reads[reads.length - 1], ['', { unassigned: true }]);
  rows.x1.status = 'posted';
  assert.deepStrictEqual(await ids({ assignee: 'unassigned' }), ['t1']);
  assert.deepStrictEqual(await ids({ assignee: 'unassigned', open: false }), ['t1', 'x1']);
  rows.x1.status = 'todo';
  assert.ok(/full name/.test(await m.workItems(d, { assignee: 'Sam' })));
  assert.ok(/Unknown person/.test(await m.workItems(d, { assignee: 'Zed' })));

  // Input checks: nothing is written.
  assert.ok(/Give the client/.test((await m.cardEdit(d, {})).error));
  assert.ok(/Give changes/.test((await m.cardEdit(d, { client: 'test' })).error));
  assert.ok(/Which client/.test((await m.cardEdit(d, { client: 'zzz', changes: [{ id: 'v1', due: 'clear' }] })).error));
  assert.ok(/At most 25/.test((await m.cardEdit(d, { client: 'test', changes: Array.from({ length: 26 }, (_, i) => ({ id: 'q' + i, due: 'clear' })) })).error));
  assert.ok(/listed twice/.test((await m.cardEdit(d, { client: 'test', changes: [{ id: 'v1', due: 'clear' }, { id: 'v1', due: 'clear' }] })).error));
  const bad = async (change) => JSON.stringify(await m.cardEdit(d, { client: 'test', changes: [change] }));
  assert.ok(/no such work item/.test(await bad({ id: 'nope', due: 'clear' })));
  assert.ok(/different client/.test(await bad({ id: 'x1', due: 'clear' })));
  assert.ok(/nothing to change/.test(await bad({ id: 'v1' })));
  assert.ok(/not a status/.test(await bad({ id: 'v1', status: 'sideways' })));
  assert.ok(/not a date/.test(await bad({ id: 'v1', due: 'next week' })));
  assert.ok(/nobody called/.test(await bad({ id: 'v1', assignee: 'Robin' })), 'a person from another team is not on this team');
  assert.ok(/nobody called/.test(await bad({ id: 'v1', assignee: 'Gone' })), 'an inactive person is not offered');
  assert.ok(/more than one person/.test(await bad({ id: 'v1', assignee: 'Sam' })));
  assert.ok(/no label called/.test(await bad({ id: 'v1', labels: { add: ['Nope'] } })));
  assert.ok(/https/.test(await bad({ id: 'v1', links: { final_file: 'ftp://x' } })));
  assert.ok(/links has no/.test(await bad({ id: 'v1', links: { filming_plan: 'https://example.com' } })));
  assert.strictEqual(posts.length, 0);

  // Preview saves nothing, says old -> new, warns on Tweaks needed.
  const changes = [
    { id: 'v1', assignee: 'unassigned', status: 'Tweaks needed', due: '2026-12-24', title: 'final', description: 'New brief', labels: { add: ['Reshoot'], remove: ['Urgent'] }, links: { final_file: 'https://example.com/new', raw_footage: 'https://example.com/raw', delivery_folder: 'https://example.com/delivered' } },
    { id: 'v2', assignee: 'Alex' },
    { id: 't1', assignee: 'Robin Vale' },
  ];
  const pv = await m.cardEdit(d, { client: 'test', changes });
  assert.strictEqual(pv.saved, false); assert.ok(pv.check && /repeat the same call/.test(pv.next));
  assert.strictEqual(posts.length, 0, 'a preview writes nothing');
  const l1 = pv.preview[0].changes.join(' | ');
  assert.ok(/Title: "Video 3" -> "Video 3 \u2014 final"/.test(l1) && /Assigned to: Alex Rivera -> Unassigned/.test(l1) && /Status: In progress -> Tweaks needed/.test(l1) && /Due: 2026-12-20 -> 2026-12-24/.test(l1) && /Labels: Urgent -> Reshoot/.test(l1) && /Raw footage folder: none/.test(l1));
  assert.ok(/Edit Bot/.test(pv.preview[0].warning));

  // Saving needs the check code, and refuses a stale one.
  assert.ok(/check code/.test((await m.cardEdit(d, { client: 'test', changes, confirm: true })).error));
  assert.ok(/check code/.test((await m.cardEdit(d, { client: 'test', changes, confirm: true, check: 'wrong' })).error));
  assert.strictEqual(posts.length, 0);
  rows.v2.due_date = '2026-12-01'; // someone else changed a card after the preview
  const stalePreview = await m.cardEdit(d, { client: 'test', changes });
  assert.notStrictEqual(stalePreview.check, pv.check, 'a changed card changes the code');
  assert.ok(/check code/.test((await m.cardEdit(d, { client: 'test', changes, confirm: true, check: pv.check })).error));
  assert.strictEqual(posts.length, 0);

  // Save: every step goes to production-write, each with the version the last one left.
  const ok = await m.cardEdit(d, { client: 'test', changes, confirm: true, check: stalePreview.check });
  assert.strictEqual(ok.saved, true, JSON.stringify(ok)); assert.strictEqual(ok.items_saved, 3);
  const ops = posts.filter((p) => p.id === 'v1' || p.entity === 'batch').map((p) => p.operation);
  assert.deepStrictEqual(ops, ['attachment', 'assignee', 'status', 'due', 'title', 'description', 'labels', 'batch_asset', 'batch_asset'], 'the finished file goes first');
  assert.ok(/cannot be undone/.test(pv.preview[0].warning) && /finished file/.test(ok.results[0].cannot_undo), 'a first finished file cannot be emptied again, and that is said');
  const unassign = posts.find((p) => p.operation === 'assignee' && p.id === 'v1');
  assert.strictEqual(unassign.assignee_id, '', 'unassign sends an empty assignee');
  const lab = posts.find((p) => p.operation === 'labels'); assert.deepStrictEqual(lab.label_ids.sort(), ['l2']); assert.strictEqual(lab.catalog_version, 'cv1');
  assert.strictEqual(rows.v1.assignee_id, null); assert.strictEqual(rows.v1.status, 'tweak'); assert.strictEqual(rows.v1.file_url, 'https://example.com/new');
  assert.strictEqual(rows.v2.assignee_id, 'm1'); assert.strictEqual(rows.t1.assignee_id, 'm4');
  assert.ok(posts.every((p) => /^mcp-edit-abcd1234-/.test(p.request_id)));
  assert.strictEqual(logs.length, 1); assert.ok(logs[0].action === 'card_edit' && logs[0].client === 'testclient' && logs[0].state === 'saved' && logs[0].person === 'Pat Doe' && logs[0].lines.length === 3);
  assert.ok(!/review bot/i.test(JSON.stringify(logs[0])));

  // Undo puts the old values back.
  assert.ok(ok.undo && ok.undo.args.changes.length === 3);
  const u1 = ok.undo.args.changes.find((c) => c.id === 'v1');
  assert.strictEqual(u1.assignee, 'Alex Rivera'); assert.strictEqual(u1.status, 'in_progress'); assert.strictEqual(u1.due, '2026-12-20'); assert.strictEqual(u1.title, ''); assert.strictEqual(u1.description, 'Old brief'); assert.deepStrictEqual(u1.labels, { set: ['Urgent'] });
  const upv = await m.cardEdit(d, { client: 'test', changes: ok.undo.args.changes });
  const undone = await m.cardEdit(d, { client: 'test', changes: ok.undo.args.changes, confirm: true, check: upv.check });
  assert.strictEqual(undone.saved, true, JSON.stringify(undone));
  assert.strictEqual(rows.v1.assignee_id, 'm1'); assert.strictEqual(rows.v1.status, 'in_progress'); assert.strictEqual(rows.v1.title, 'Video 3'); assert.strictEqual(rows.v1.brief, 'Old brief'); assert.strictEqual(rows.v2.assignee_id, 'm2'); assert.strictEqual(rows.t1.assignee_id, null);

  // Saying what is already true changes nothing.
  const same = await m.cardEdit(d, { client: 'test', changes: [{ id: 'v1', assignee: 'Alex Rivera' }] });
  assert.ok(/Nothing would change/.test(same.note));

  // A refusal from the writer is reported plainly, later steps of that item are not tried, other items go on.
  posts.length = 0; refuse = 'assignee';
  const two = [{ id: 'v1', assignee: 'Sam Okoye', due: '2026-12-30' }, { id: 'v2', due: '2026-12-31' }];
  const tp = await m.cardEdit(d, { client: 'test', changes: two });
  const bad2 = await m.cardEdit(d, { client: 'test', changes: two, confirm: true, check: tp.check });
  assert.strictEqual(bad2.saved, false); assert.strictEqual(bad2.items_saved, 1); assert.strictEqual(bad2.items_failed, 1);
  assert.ok(/role does not fit/.test(bad2.results[0].steps[0].error) && /not tried/.test(bad2.results[0].stopped));
  assert.ok(!posts.some((p) => p.operation === 'due' && p.id === 'v1'), 'the rest of a failed item is not written');
  assert.strictEqual(rows.v2.due_date, '2026-12-31');
  refuse = '';

  // An empty finished file is refused before anything is saved.
  rows.v1.file_url = 'https://example.com/new';
  assert.ok(/cannot empty/.test(await bad({ id: 'v1', links: { final_file: 'clear' } })));

  // A status change that moves an overdue date is reported, and the undo puts the old date back after the status.
  rows.v1.status = 'todo'; rows.v1.due_date = '2020-01-05'; bump = true;
  const st = [{ id: 'v1', status: 'in progress' }];
  const sp = await m.cardEdit(d, { client: 'test', changes: st });
  assert.ok(/overdue/.test(sp.preview[0].warning));
  const ss = await m.cardEdit(d, { client: 'test', changes: st, confirm: true, check: sp.check });
  assert.ok(/moved the due date from 2020-01-05 to 2030-01-02/.test(ss.results[0].also));
  assert.deepStrictEqual(ss.undo.args.changes, [{ id: 'v1', status: 'todo', due: '2020-01-05' }]);
  const su = await m.cardEdit(d, { client: 'test', changes: ss.undo.args.changes });
  await m.cardEdit(d, { client: 'test', changes: ss.undo.args.changes, confirm: true, check: su.check });
  assert.strictEqual(rows.v1.status, 'todo'); assert.strictEqual(rows.v1.due_date, '2020-01-05');
  bump = false;

  // Refusals land in the activity log as failures; previews do not. The shared link is asked for a name.
  const w = await import(path.join(dir, 'who.mjs'));
  assert.ok(!w.outcomeOf('studio_action', JSON.stringify(bad2)).ok && /role does not fit/.test(w.outcomeOf('studio_action', JSON.stringify(bad2)).error), 'an item that failed to save is a failure');
  assert.strictEqual(w.outcomeOf('studio_action', JSON.stringify({ saved: false, error: 'Nothing was saved.', problems: [{ error: 'no such work item' }] })).error, 'Nothing was saved. no such work item');
  assert.strictEqual(w.outcomeOf('studio_action', JSON.stringify(sp)).ok, true, 'a preview is not a failure');
  assert.strictEqual(w.outcomeOf('studio_action', 'Not allowed: x').ok, false);

  // What Claude is really shown: about 16,384 characters of a tool description and 4,096 of the instructions.
  const st2 = await import(path.join(dir, 'studioaction.mjs'));
  assert.ok(st2.TOOL_DESCRIPTION.length <= st2.DESCRIPTION_MAX, 'studio_action description fits: ' + st2.TOOL_DESCRIPTION.length);
  for (const n of st2.ACTION_NAMES) assert.ok(st2.TOOL_DESCRIPTION.includes(`\n- ${n}(`), n + ' is in the short list');
  const help = await st2.studioAction({}, 'help', { about: 'card_edit' });
  assert.ok(help.startsWith('card_edit: ') && help.includes(st2.STUDIO_ACTIONS.card_edit.args.changes));
  assert.ok((await st2.studioAction({}, 'help', {})).includes('- vault_usage: '));
  const src = read('index.ts');
  const block = src.slice(src.indexOf('const INSTRUCTIONS = ['), src.indexOf('  PLAN_NOTE,', src.indexOf('const INSTRUCTIONS = [')));
  for (const must of ['Start with start_here', 'call client_brain before answering', 'You CAN work on SyncView cards', 'card_edit changes', 'action \\"help\\"']) assert.ok(block.includes(must), 'before the plan note: ' + must);
  const front = [...block.matchAll(/^  ("(?:[^"\\]|\\.)*"),$/gm)].map((x) => JSON.parse(x[1])).join(' ');
  assert.ok(front.length > 2000 && front.length <= 4096, 'the must-know part fits in what Claude is shown: ' + front.length);

  // Two saves in a row where the log cannot be written: nothing reaches SyncView.
  posts.length = 0;
  for (const log of [undefined, { ...d.log, begin: async () => { throw new Error('down'); } }, { ...d.log, recent: async () => Array.from({ length: 40 }, () => ({ person: 'Pat Doe' })) }, { ...d.log, recent: async () => Array.from({ length: 150 }, () => ({ person: 'x' })) }, { ...d.log, person: async () => ({ error: 'who?' }) }]) {
    const dd = { ...d, log };
    const ch = [{ id: 'v2', due: '2027-02-02' }];
    const c0 = await m.cardEdit(d, { client: 'test', changes: ch });
    const res = await m.cardEdit(dd, { client: 'test', changes: ch, confirm: true, check: c0.check });
    assert.ok(res.saved === false && /Nothing was saved/.test(res.error), JSON.stringify(res));
  }
  assert.strictEqual(posts.length, 0, 'no log row or over the limit: no save');

  // Wiring.
  const idx = read('index.ts'), sa = read('studioaction.mjs');
  assert.ok(/cardEdit: \(\) => cardEditDeps\(member, args\.who, \(\) => frameAccessFor\(member, args\.who, passOf\)\)/.test(idx), 'open to the team by the same rule as Frame');
  assert.ok(/card_edit_enabled/.test(idx) && /production-write/.test(idx.slice(idx.indexOf('function cardEditDeps'))), 'a switch, and the writer');
  assert.ok(/work_items: \{/.test(sa) && /card_edit: \{/.test(sa) && /deps\.cardEdit\(\)/.test(sa));
  assert.ok(!/comment/i.test(m.STATUSES.join()) && !/operation: "comment"/.test(read('cardedit.mjs')), 'no comments from here');

  { const long = 'Brief start ' + 'word '.repeat(60) + 'THE END', ch = [{ id: 'v1', description: long }];
    const p1 = await m.cardEdit(d, { client: 'test', changes: ch });
    assert.ok(p1.check && !JSON.stringify(p1).includes('THE END'), 'the preview stays short');
    await m.cardEdit(d, { client: 'test', changes: ch, confirm: true, check: p1.check });
    assert.ok(logs[logs.length - 1].lines[0].includes(long), 'the log keeps the whole new brief'); }
  console.log('higgsfield-card-edit: preview, check code, writes in order, undo, refusals, wiring ✅');
})().catch((e) => { console.error(e); process.exit(1); });

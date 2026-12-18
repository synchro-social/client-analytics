'use strict';
// Frame.io studio actions for named editors: who may use them (a flagged personal link, or the Team link with a
// flagged first name; never the Team row, never the Team link without a name), the plain refusal, the wiring in
// index.ts and the migration. Fictional names only; no network.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const dir = path.join(ROOT, 'supabase/functions/higgsfield-mcp');

(async () => {
  const f = await import(path.join(dir, 'frameaccess.mjs'));
  const KEY = 'a'.repeat(32);

  // What is looked up.
  assert.deepStrictEqual(f.frameAccessLookup('Alex', 'ignored', KEY), { column: 'token', value: KEY }, 'a personal link is found by its own key and ignores who');
  assert.strictEqual(f.frameAccessLookup('Alex', '', 'not hex!'), null, 'a malformed key finds nothing');
  assert.strictEqual(f.frameAccessLookup('Alex', '', null), null);
  assert.deepStrictEqual(f.frameAccessLookup('Team', 'Robin', KEY), { column: 'name', value: 'Robin' }, 'the Team link is found by the given first name');
  assert.deepStrictEqual(f.frameAccessLookup('Team', ' Robin% ', KEY), { column: 'name', value: 'Robin' }, 'wildcards are dropped');
  for (const none of ['', '  ', '-', '.', '%_', undefined, null, 42]) assert.strictEqual(f.frameAccessLookup('Team', none, KEY), null, `the Team link without a real name: ${JSON.stringify(none)}`);

  // Who passes: everyone active; the flag no longer matters.
  const personal = f.frameAccessLookup('Alex', '', KEY);
  const byName = f.frameAccessLookup('Team', 'robin', KEY);
  const row = (o) => ({ name: 'Alex', active: true, ...o });
  assert.strictEqual(f.frameAccessAllowed(row(), personal), true, 'an active personal link is allowed');
  assert.strictEqual(f.frameAccessAllowed(row({ frame_access: false }), personal), true, 'unflagged but active is allowed');
  assert.strictEqual(f.frameAccessAllowed(row({ frame_access: undefined }), personal), true, 'the old column is not needed');
  assert.strictEqual(f.frameAccessAllowed(null, byName), true, 'the Team link with a real first name needs no row');
  assert.strictEqual(f.frameAccessAllowed(row({ active: false }), personal), false, 'an inactive row never passes');
  assert.strictEqual(f.frameAccessAllowed(row({ active: 'true' }), personal), false, 'only a real boolean true counts');
  assert.strictEqual(f.frameAccessAllowed(row({ name: 'Team' }), personal), false, 'the Team row never qualifies');
  assert.strictEqual(f.frameAccessAllowed(null, f.frameAccessLookup('Team', 'Team', KEY)), false, 'saying "Team" as the name never qualifies');
  assert.strictEqual(f.frameAccessAllowed(null, f.frameAccessLookup('Team', '', KEY)), false, 'the Team link without a name is refused');
  assert.strictEqual(f.frameAccessAllowed(null, personal), false, 'a personal link with no row found is refused');
  assert.strictEqual(f.frameAccessAllowed(row(), null), false);

  // The actions answer with plain text that names nobody.
  const { frameComment } = await import(path.join(dir, 'framecomment.mjs'));
  const { framePlan, frameUpload, frameVersion, frameFinish } = await import(path.join(dir, 'frameupload.mjs'));
  const no = { allowed: async () => false };
  const replies = [await frameComment(no, { video: 'x', text: 'y' }), await framePlan(no, { client: 'Client A' }), await frameUpload(no, { client: 'Client A', files: [{ name: 'a.mp4', size: 1 }] }),
    await frameVersion(no, {}), await frameFinish(no, {})];
  for (const r of replies) assert.ok(/not switched on for this link or this name/.test(r) && /Nothing was/.test(r) && !/Sidney|Kasper/.test(r), `plain refusal: ${r}`);

  // Wiring.
  const idx = read('supabase/functions/higgsfield-mcp/index.ts');
  assert.ok(/import \{ frameAccessAllowed, frameAccessLookup \} from "\.\/frameaccess\.mjs"/.test(idx));
  const wr = idx.slice(idx.indexOf('function frameWriteDeps'), idx.indexOf('function frameWriteDeps') + 1500);
  assert.ok(/pipelineGate\(fpSetting, \{ member, teamLink \}\)\) === null \|\| \(await frameOk\(\)\)/.test(wr), 'the list still passes; team access only adds');
  assert.ok(/frameOk: \(\) => Promise<boolean> = async \(\) => false/.test(wr), 'no check given means no access');
  assert.ok(/frameWrite: \(\) => frameWriteDeps\(member, isTeamLink\(member\), \(\) => frameAccessFor\(member, args\.who, passOf\)\)/.test(idx), 'the studio_action call passes the caller, the name and the key');
  const fn = idx.slice(idx.indexOf('async function frameAccessFor'), idx.indexOf('Deno.serve('));
  assert.ok(!/frame_access/.test(fn) && /frameAccessAllowed\(/.test(fn) && /catch/.test(fn) && /return false/.test(fn) && /data\.length !== 1/.test(fn), 'the check reads the row, needs exactly one, and fails closed');
  assert.ok(!/select\("name,active,frame_access"\)/.test(idx), 'the old flag column is no longer read');

  // Team link without a name is refused before anything runs, by the existing name rule.
  const who = await import(path.join(dir, 'who.mjs'));
  for (const a of ['frame_upload', 'frame_version', 'frame_finish', 'frame_comment']) assert.ok(who.whoRefusal('Team', 'studio_action', '', { action: a }), `${a} needs a name on the Team link`);
  assert.strictEqual(who.authorFor('Team', 'Robin'), 'Robin (team)', 'the activity log names the person');
  assert.strictEqual(who.activityRow({ member: 'Team', tool: 'studio_action', args: { action: 'frame_upload', who: 'Robin', args: { client: 'Client A' } }, ok: true }).who, 'Robin', 'the log row carries the named person');

  // Descriptions say who may.
  const sa = read('supabase/functions/higgsfield-mcp/studioaction.mjs');
  assert.ok(!/frame_\w+: \{\n    does: "[^\n]*never the shared team link/.test(sa), 'no Frame.io action still says the team link is never allowed');

  // The flag is data: a column, default false; no names in code, nobody set by the migration.
  const mig = fs.readdirSync(path.join(ROOT, 'supabase/migrations')).filter((x) => /hf_frame_access/.test(x));
  assert.strictEqual(mig.length, 1);
  const sql = read('supabase/migrations/' + mig[0]);
  assert.ok(/add column if not exists frame_access boolean not null default false/.test(sql) && /hf_team_members/.test(sql) && /ef-auto-deploy: functions-cope-without-this/.test(sql));
  assert.ok(!/\bupdate\b|\binsert\b/i.test(sql.replace(/--.*$/gm, '')), 'the migration sets no flag for anyone');

  console.log('higgsfield-frame-access: flagged personal link or flagged name on Team; never the Team row or no name; fails closed ✅');
})().catch((e) => { console.error(e); process.exit(1); });

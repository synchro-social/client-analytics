#!/usr/bin/env node
// studio_action "frame_comment" (framecomment.mjs): post a comment on a Frame.io video. Offline: Frame.io is faked.
'use strict';
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');
const ACCT = 'aaaaaaaa-0000-4000-8000-000000000002', FILE = 'dddddddd-0000-4000-8000-000000000001';

(async () => {
  const fc = await import(pathToFileURL(path.join(dir, 'framecomment.mjs')).href);
  const posts = [];
  const mk = (over = {}) => ({
    allowed: async () => true,
    lookup: async () => ({ video: { file_id: FILE, account_id: ACCT, fps: 24, name: 'Sample.mp4' } }),
    post: async (p, b) => { posts.push({ p, b }); return { status: 201, json: { data: { id: 'c-new' } } }; },
    ...over,
  });
  assert.deepStrictEqual(fc.parseSeconds('1:15'), { seconds: 75 });
  assert.deepStrictEqual(fc.parseSeconds('0:01:15.5'), { seconds: 75.5 });
  assert.deepStrictEqual(fc.parseSeconds(12), { seconds: 12 });
  assert.deepStrictEqual(fc.parseSeconds(''), { none: true });
  assert(fc.parseSeconds('soon').bad && fc.parseSeconds(-1).bad);

  // a timed comment: frame = seconds x fps, labelled, posted to the right file
  let t = await fc.frameComment(mk(), { video: 'https://f.io/abc', text: 'Cut the pause here', time: '0:02' });
  assert(/^Posted on Frame\.io \(Sample\.mp4\) at 2 s: \[ALFRED\] Cut the pause here/.test(t) && /comment_id: c-new/.test(t));
  assert.deepStrictEqual(posts[0], { p: `/accounts/${ACCT}/files/${FILE}/comments`, b: { data: { text: '[ALFRED] Cut the pause here', timestamp: 48 } } });
  // no time: no timestamp; custom label cleaned
  await fc.frameComment(mk(), { video: 'https://f.io/abc', text: 'Overall good', label: 'Kasper<bot>' });
  assert.deepStrictEqual(posts[1].b, { data: { text: '[Kasperbot] Overall good' } });

  // refusals post nothing
  const before = posts.length;
  const refuse = async (deps, args, re) => { const r = await fc.frameComment(deps, args); assert(re.test(r), r); assert(/Nothing was posted/.test(r)); };
  await refuse(mk({ allowed: async () => false }), { video: 'x', text: 'y' }, /^Not allowed/);
  await refuse(mk(), { text: 'y' }, /^Give video/);
  await refuse(mk(), { video: 'x' }, /^Give text/);
  await refuse(mk(), { video: 'x', text: 'y'.repeat(2001) }, /longer than 2000/);
  await refuse(mk(), { video: 'x', text: 'y', time: 'soon' }, /Give time/);
  await refuse(mk({ lookup: async () => { throw new Error('This link is not a Frame.io link'); } }), { video: 'x', text: 'y' }, /Could not find that video/);
  await refuse(mk({ lookup: async () => ({ video: { file_id: 'nope', account_id: ACCT } }) }), { video: 'x', text: 'y' }, /did not say which video/);
  await refuse(mk({ lookup: async () => ({ video: { file_id: FILE, account_id: ACCT, fps: null } }) }), { video: 'x', text: 'y', time: '5' }, /frame rate/);
  for (const [status, re] of [[401, /signed in again/], [403, /not allowed to comment/], [404, /any more/], [429, /busy/], [500, /refused \(500\)/]]) {
    await refuse(mk({ post: async () => ({ status, json: {} }) }), { video: 'x', text: 'y' }, re);
  }
  await refuse(mk({ post: async () => { throw new Error('timeout'); } }), { video: 'x', text: 'y' }, /did not answer/);
  assert.strictEqual(posts.length, before);

  // wired into studio_action and the handler; the viewer's own file still only reads
  const { studioAction, ACTION_NAMES } = await import(pathToFileURL(path.join(dir, 'studioaction.mjs')).href);
  assert(ACTION_NAMES.includes('frame_comment'));
  assert(/^Not allowed/.test(await studioAction({ frameWrite: () => mk({ allowed: async () => false }) }, 'frame-comment', { video: 'x', text: 'y' })));
  const index = fs.readFileSync(path.join(dir, 'index.ts'), 'utf8');
  assert(/frameWrite: \(\) => frameWriteDeps\(member, isTeamLink\(member\)(, \(\) => frameAccessFor\([^)]*\))?\)/.test(index));
  assert(/"https:\/\/api\.frame\.io\/v4" \+ path, \{ method: "POST"/.test(index));
  assert(!/method:\s*['"](POST|PUT|PATCH|DELETE)['"]/.test(fs.readFileSync(path.join(dir, '..', 'frameio-view', 'logic.mjs'), 'utf8').replace(/method: 'POST', headers: \{ 'x-broker-key'/, '')));
  console.log('frame comment: ok');
})().catch((e) => { console.error(e); process.exit(1); });

'use strict';
/* The undo button (scripts/site-undo.js, .github/workflows/syncview-undo.yml) puts the right release back, says so only
 * when the real site serves it, and changes nothing when it cannot be sure. Cloudflare is a stand-in here whose answers
 * have the shape of the real ones: tried on a throwaway Pages project on 23 Dec 2026, where the list kept its order
 * after a rollback and only `canonical_deployment` moved. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pickRelease, undo } = require('../scripts/site-undo.js');

const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const commit = c => c.repeat(40);
const release = (id, c, more = {}) => ({
  id, environment: 'production', is_skipped: false, created_on: '2026-12-23T23:53:10Z', url: `https://${id}.syncview.pages.dev`,
  latest_stage: { name: 'deploy', status: 'success' }, deployment_trigger: { metadata: { commit_hash: commit(c) } }, ...more,
});

// Newest first: d is live, c failed, b was published twice, a is the oldest.
const LIST = [release('d1', 'd'), release('c1', 'c', { latest_stage: { name: 'deploy', status: 'failure' } }), release('b2', 'b'), release('b1', 'b'), release('a1', 'a')];
const picked = (live, to) => pickRelease(LIST, live, to).target.id;

assert.equal(picked('d1', 'previous'), 'b2', 'previous skips a release that failed');
assert.equal(picked('b2', 'previous'), 'a1', 'a second undo goes one further back, past the same commit published twice');
assert.equal(picked('b2', commit('d')), 'd1', 'a commit can also go forward again');
assert.equal(picked('d1', 'aaaaaaa'), 'a1', 'the start of a commit is enough');
assert.throws(() => picked('a1', 'previous'), /no earlier release/);
assert.throws(() => picked('d1', 'ddddddd'), /already the live release/);
assert.throws(() => picked('d1', commit('c')), /no release of commit/, 'a release that failed is never put back');
assert.throws(() => picked('gone', 'previous'), /not in the list/);
for (const bad of ['', 'main', 'abc', 'previous; ls', 'DDDDDDD']) assert.throws(() => picked('d1', bad), /--to must be/, `refused: ${bad}`);

// `serves` is the release the real site answers with; a rollback moves it unless the case says it does not.
function cloudflare({ live = 'd1', silent = null, stays = false, refuse = false } = {}) {
  const state = { live, posts: [] };
  const answer = (status, body) => ({ ok: status < 400, status, json: async () => body });
  state.fetchImpl = async (url, options = {}) => {
    const u = new URL(url);
    if (u.pathname === '/version.json') {
      const id = u.hostname === 'syncview.synchrosocial.com' ? (stays ? live : state.live) : u.hostname.split('.')[0];
      return id === silent ? answer(404, {}) : answer(200, { build: 'build-' + id });
    }
    if (options.method === 'POST') {
      if (refuse) return answer(403, { success: false, errors: [{ code: 10000, message: 'Authentication error' }] });
      state.posts.push(u.pathname);
      state.live = u.pathname.split('/').at(-2);
      return answer(200, { success: true, result: {} });
    }
    if (/\/deployments$/.test(u.pathname)) return answer(200, { success: true, result: LIST });
    return answer(200, { success: true, result: { canonical_deployment: { id: state.live } } });
  };
  return state;
}
const press = (cf, more = {}) => {
  const lines = [];
  return undo({ token: 'secret-token', account: 'secret-account', fetchImpl: cf.fetchImpl, wait: async () => {}, log: l => lines.push(l), ...more })
    .then(r => ({ ...r, lines }), error => ({ error, lines }));
};

(async () => {
  let cf = cloudflare();
  let r = await press(cf);
  assert.equal(r.done, true);
  assert.deepEqual(cf.posts, ['/client/v4/accounts/secret-account/pages/projects/syncview/deployments/b2/rollback'], 'one rollback, to the right release');
  assert.match(r.lines.join('\n'), /revert the merge/, 'it says what is left to do');
  assert.doesNotMatch(r.lines.join('\n'), /secret-/, 'nothing secret is printed');

  cf = cloudflare();
  r = await press(cf, { check: true });
  assert.equal(r.done, false);
  assert.equal(cf.posts.length, 0, 'the check changes nothing');

  cf = cloudflare({ silent: 'b2' });
  r = await press(cf);
  assert.match(r.error.message, /nothing was changed/);
  assert.equal(cf.posts.length, 0, 'a release that does not answer is not put back');

  r = await press(cloudflare({ stays: true }));
  assert.match(r.error.message, /real site does not answer/, 'never says done while the real site serves the old page');

  r = await press(cloudflare({ refuse: true }));
  assert.match(r.error.message, /Cloudflare answered 403/);

  const button = read('.github/workflows/syncview-undo.yml');
  const deploy = read('.github/workflows/syncview-cloudflare-deploy.yml');
  assert(/^on:\n  workflow_dispatch:\n/m.test(button) && !/^  (push|schedule|pull_request):/m.test(button), 'by hand only');
  const group = text => (text.match(/^concurrency:\n  group: (.+)$/m) || [])[1];
  assert.equal(group(button), group(deploy), 'an undo and a publish wait for each other');
  assert(!/\$\{\{ inputs\.to/.test(button.replace(/^ +UNDO_TO:.*$/m, '')), 'the typed commit reaches the shell as a variable only');
  for (const [name, text] of [['undo', button], ['deploy', deploy]]) {
    assert(/node qa\/live-look\.js/.test(text), `${name} ends with a look at the real site`);
  }
  assert(deploy.indexOf('cloudflare-site-deploy.js --dir') < deploy.indexOf('qa/live-look.js --site=.pages-site'), 'the look comes after the publish');
  console.log('site-undo: the right release goes back, once, and only when it answers; the button is by hand and shares the publish queue');
})().catch(e => { console.error(e); process.exit(1); });

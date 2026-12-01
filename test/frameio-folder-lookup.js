'use strict';
// frameio-view part "folder": a file link answers with the Frame project folder the file sits in. Frame faked.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const ACCT = 'aaaaaaaa-0000-4000-8000-000000000001', FILE = 'dddddddd-0000-4000-8000-000000000001';
const PROJ = 'eeeeeeee-0000-4000-8000-000000000001', DIR = 'ffffffff-0000-4000-8000-000000000001';
const resp = (status, data) => ({ status, ok: status < 300, headers: { get: () => '' }, json: async () => data });
function fake(file, folder, stack) {
  return async (url) => {
    const p = String(url).replace('https://api.frame.io/v4', '');
    if (p === '/accounts') return resp(200, { data: [{ id: ACCT }] });
    if (p === '/accounts/' + ACCT + '/files/' + FILE) return resp(200, { data: file });
    if (stack && p === '/accounts/' + ACCT + '/version_stacks/' + stack.id) return resp(200, { data: stack });
    if (p === '/accounts/' + ACCT + '/folders/' + DIR) return resp(200, { data: folder });
    return resp(404, {});
  };
}
(async () => {
  const { lookup } = await import(pathToFileURL(path.resolve(__dirname, '../supabase/functions/frameio-view/logic.mjs')).href);
  const link = 'https://next.frame.io/project/' + PROJ + '/view/' + FILE;
  const run = (f, fo, st) => lookup(link, { fetchFn: fake(f, fo, st), getToken: async () => 't', dropToken() {}, clientId: 'c', now: Date.now }, { part: 'folder' });
  const want = 'https://next.frame.io/project/' + PROJ + '/' + DIR;
  assert.equal((await run({ id: FILE, type: 'file', parent_id: DIR, project_id: PROJ }, {})).folder_url, want);
  assert.equal((await run({ id: FILE, type: 'file', parent_id: DIR }, { project_id: PROJ })).folder_url, want);
  const STK = 'cccccccc-0000-4000-8000-000000000001';
  assert.equal((await run({ id: FILE, type: 'file', parent_id: STK, project_id: PROJ }, {}, { id: STK, type: 'version_stack', parent_id: DIR, project_id: PROJ })).folder_url, want);
  await assert.rejects(run({ id: FILE, type: 'file' }, {}), (e) => e.code === 'link_not_found');
  console.log('frameio-folder-lookup: ok');
})();

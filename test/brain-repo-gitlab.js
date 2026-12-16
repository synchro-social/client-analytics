// The brain repository adapter (supabase/functions/_shared/brain-repo.mjs):
// GitHub-shaped requests answered from GitLab when BRAIN_GITLAB_TOKEN is set,
// with the old optimistic-concurrency behaviour on writes. Offline: fetch is mocked.
const assert = require('assert');
const path = require('path');

(async () => {
  const mod = await import(path.join(__dirname, '..', 'supabase', 'functions', '_shared', 'brain-repo.mjs'));
  const calls = [];
  const files = { 'clients/demo/questions.md': { blob: 'b1', commit: 'c1', text: 'hello' } };
  const realFetch = global.fetch;
  global.fetch = async (url, init = {}) => {
    const u = new URL(url);
    calls.push({ url: u.toString(), method: init.method || 'GET', headers: init.headers || {}, body: init.body });
    const m = /repository\/files\/([^/]+)(\/raw)?$/.exec(u.pathname.replace(/^.*?\/projects\/[^/]+\//, ''));
    if (m) {
      const f = files[decodeURIComponent(m[1])];
      if (!f) return new Response('{"message":"404 File Not Found"}', { status: 404 });
      if (m[2]) return new Response(f.text);
      return Response.json({ file_name: 'questions.md', file_path: decodeURIComponent(m[1]), blob_id: f.blob, last_commit_id: f.commit, size: f.text.length, content: Buffer.from(f.text).toString('base64') });
    }
    if (u.pathname.endsWith('/repository/tree')) {
      if (u.searchParams.get('path') !== 'clients') return Response.json([]);
      const page = Number(u.searchParams.get('page'));
      const items = page === 1 ? Array.from({ length: 100 }, (_, i) => ({ id: 't' + i, name: 'c' + i, path: 'clients/c' + i, type: 'tree' })) : [{ id: 'x', name: 'readme.md', path: 'clients/readme.md', type: 'blob' }];
      return new Response(JSON.stringify(items), { headers: { 'x-next-page': page === 1 ? '2' : '' } });
    }
    if (u.pathname.endsWith('/repository/commits') && init.method === 'POST') return Response.json({ id: 'newcommit', web_url: 'https://gitlab.example/c' }, { status: 201 });
    return new Response('{}', { status: 500 });
  };
  try {
    process.env.BRAIN_GITLAB_TOKEN = 'test-token';
    assert.strictEqual(mod.brainBackend(), 'gitlab');

    let r = await mod.brainFetch('contents/clients?ref=main');
    let j = await r.json();
    assert.strictEqual(r.status, 200);
    assert.strictEqual(j.length, 101, 'the folder listing follows GitLab pagination');
    assert.deepStrictEqual(j[0], { name: 'c0', path: 'clients/c0', sha: 't0', type: 'dir' });
    assert.strictEqual(j[100].type, 'file');
    assert.ok(calls.every((c) => c.headers['PRIVATE-TOKEN'] === 'test-token'), 'GitLab is called with PRIVATE-TOKEN');
    assert.ok(calls[0].url.includes('/projects/synchro-social%2Fsynchro-brain/'), 'the default project, url-encoded');

    r = await mod.brainFetch('contents/clients/demo/questions.md?ref=main', {}, 'application/vnd.github.raw+json');
    assert.strictEqual(await r.text(), 'hello', 'raw read');
    r = await mod.brainFetch('contents/clients/demo/missing.md?ref=main', { headers: { Accept: 'application/vnd.github.raw+json' } });
    assert.strictEqual(r.status, 404, 'a missing file stays a 404');
    r = await mod.brainFetch('contents/clients/demo/questions.md?ref=main');
    j = await r.json();
    assert.strictEqual(j.sha, 'b1');
    assert.strictEqual(Buffer.from(j.content, 'base64').toString(), 'hello', 'JSON read carries GitHub-style base64 content and blob sha');

    const put = (body) => mod.brainFetch('contents/clients/demo/questions.md', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    r = await put({ message: 'm', content: Buffer.from('x').toString('base64'), sha: 'stale', branch: 'main' });
    assert.strictEqual(r.status, 409, 'a stale sha is refused like GitHub');
    r = await put({ message: 'm', content: Buffer.from('x').toString('base64'), branch: 'main' });
    assert.strictEqual(r.status, 422, 'an update without sha is refused like GitHub');
    calls.length = 0;
    r = await put({ message: 'm', content: Buffer.from('x').toString('base64'), sha: 'b1', branch: 'main' });
    assert.strictEqual(r.status, 200);
    const commit = JSON.parse(calls.find((c) => c.method === 'POST').body);
    assert.strictEqual(commit.actions[0].action, 'update');
    assert.strictEqual(commit.actions[0].last_commit_id, 'c1', 'the commit is conditional on the file not moving');
    assert.strictEqual(commit.actions[0].encoding, 'base64');

    calls.length = 0;
    r = await mod.brainFetch('contents/inputs/syncview-changes/new.md', { method: 'PUT', body: JSON.stringify({ message: 'n', content: 'eA==', branch: 'main' }) });
    assert.strictEqual(r.status, 201);
    assert.strictEqual(JSON.parse(calls.find((c) => c.method === 'POST').body).actions[0].action, 'create', 'a new file is created');

    delete process.env.BRAIN_GITLAB_TOKEN;
    process.env.BRAIN_GITHUB_TOKEN = 'gh';
    calls.length = 0;
    await mod.brainFetch('contents/clients?ref=main');
    assert.ok(calls[0].url.startsWith('https://api.github.com/repos/'), 'without the GitLab token the old GitHub path is used');
    r = await mod.brainFetch('contents/clients?ref=main');
    assert.ok(calls[calls.length - 1].url.includes('/repos/synchro-social/synchro-brain/'), 'the GitHub default repo is the synchro-social one');

    // BRAIN_BACKEND: a non-secret switch between the two hosts.
    process.env.BRAIN_GITLAB_TOKEN = 'gl';
    assert.strictEqual(mod.brainBackend(), 'gitlab', 'unset keeps the GitLab-first rule');
    process.env.BRAIN_BACKEND = 'github';
    assert.strictEqual(mod.brainBackend(), 'github', '"github" forces GitHub when its token exists');
    mod._clearListCacheForTests();
    calls.length = 0;
    await mod.brainFetch('contents/clients?ref=main');
    assert.ok(calls[0].url.startsWith('https://api.github.com/repos/'), 'forced GitHub reaches GitHub');
    process.env.BRAIN_BACKEND = 'GitLab';
    assert.strictEqual(mod.brainBackend(), 'gitlab', '"gitlab" forces GitLab (any letter case)');
    delete process.env.BRAIN_GITLAB_TOKEN;
    assert.strictEqual(mod.brainBackend(), 'github', 'a forced host without its token falls back to the other');
    process.env.BRAIN_BACKEND = 'github';
    delete process.env.BRAIN_GITHUB_TOKEN;
    assert.strictEqual(mod.brainBackend(), '', 'no token at all means not configured');
    delete process.env.BRAIN_BACKEND;
    assert.strictEqual(mod.brainConfigured(), false);
    console.log('brain-repo-gitlab: ok');
  } finally {
    global.fetch = realFetch;
  }
})().catch((e) => { console.error(e); process.exit(1); });

// Brain reads that meet a 429 ("too many requests") wait and try again, and the
// clients folder list is kept for 60 seconds. Offline: fetch and the clock are mocked.
const assert = require('assert');
const path = require('path');

(async () => {
  const mod = await import(path.join(__dirname, '..', 'supabase', 'functions', '_shared', 'brain-repo.mjs'));
  const realFetch = global.fetch;
  const realNow = Date.now;
  const realWarn = console.warn;
  console.warn = () => {};
  const waits = [];
  mod._setSleepForTests(async (ms) => { waits.push(ms); });
  let script = [];
  let calls = 0;
  global.fetch = async () => { calls++; const next = script.shift(); return next ? next() : new Response('[]', { status: 200 }); };
  const tooMany = (retryAfter) => () => new Response('{}', { status: 429, headers: retryAfter === undefined ? {} : { 'retry-after': String(retryAfter) } });
  const ok = (body = '"ok"') => () => new Response(body, { status: 200 });
  try {
    process.env.BRAIN_GITHUB_TOKEN = 'gh';

    // one 429 then success: retried once, the host's wait is honoured
    script = [tooMany(2), ok()]; calls = 0;
    let r = await mod.brainFetch('contents/clients/a/voice.md?ref=main', {}, 'application/vnd.github.raw+json');
    assert.strictEqual(r.status, 200); assert.strictEqual(calls, 2); assert.deepStrictEqual(waits, [2000]);

    // 429 forever: two retries, then the 429 comes back
    waits.length = 0; script = [tooMany(1), tooMany(1), tooMany(1)]; calls = 0;
    r = await mod.brainFetch('contents/clients/a/voice.md?ref=main');
    assert.strictEqual(r.status, 429); assert.strictEqual(calls, 3, 'one try plus two retries'); assert.deepStrictEqual(waits, [1000, 1000]);

    // a long Retry-After is capped; a missing one gets a short default; a date works
    waits.length = 0; script = [tooMany(120), tooMany(), ok()]; calls = 0;
    await mod.brainFetch('contents/clients/a/voice.md?ref=main');
    assert.deepStrictEqual(waits, [mod.RETRY_WAIT_CAP_MS, 2000]);
    const inThree = new Date(Date.now() + 3500).toUTCString();
    const ms = mod.retryAfterMs(new Response('', { headers: { 'retry-after': inThree } }));
    assert.ok(ms >= 1000 && ms <= 3500, 'an HTTP date is read');

    // other errors are not retried
    waits.length = 0; script = [() => new Response('{}', { status: 500 })]; calls = 0;
    r = await mod.brainFetch('contents/clients/a/voice.md?ref=main');
    assert.strictEqual(r.status, 500); assert.strictEqual(calls, 1); assert.strictEqual(waits.length, 0);

    // a write that met a 429 is sent again with the same body
    const bodies = [];
    global.fetch = async (u, init) => { bodies.push(init.body); return bodies.length === 1 ? tooMany(0)() : new Response('{"content":{}}', { status: 200 }); };
    r = await mod.brainFetch('contents/inputs/x.md', { method: 'PUT', body: '{"a":1}' });
    assert.strictEqual(r.status, 200); assert.deepStrictEqual(bodies, ['{"a":1}', '{"a":1}']);

    // the clients folder list: kept 60 seconds, then read again; a failure is not kept
    let now = 1000000; Date.now = () => now;
    mod._clearListCacheForTests();
    const list = '[{"name":"c1","type":"dir"}]';
    calls = 0; global.fetch = async () => { calls++; return new Response(list, { status: 200 }); };
    for (let i = 0; i < 3; i++) { r = await mod.brainFetch('contents/clients?ref=main'); assert.strictEqual(await r.text(), list); }
    assert.strictEqual(calls, 1, 'three reads, one call to the host');
    now += 59000; await mod.brainFetch('contents/clients?ref=main'); assert.strictEqual(calls, 1, 'still kept at 59 s');
    now += 2000; await mod.brainFetch('contents/clients?ref=main'); assert.strictEqual(calls, 2, 'read again after 60 s');
    await mod.brainFetch('contents/clients/c1?ref=main'); await mod.brainFetch('contents/clients/c1?ref=main');
    assert.strictEqual(calls, 4, 'only the clients folder list is kept, not a client folder');
    mod._clearListCacheForTests(); calls = 0;
    global.fetch = async () => { calls++; return new Response('{}', { status: 502 }); };
    await mod.brainFetch('contents/clients?ref=main'); await mod.brainFetch('contents/clients?ref=main');
    assert.strictEqual(calls, 2, 'a failed list is never kept');
    console.log('brain-repo-retry: ok');
  } finally {
    global.fetch = realFetch; Date.now = realNow; console.warn = realWarn; delete process.env.BRAIN_GITHUB_TOKEN;
    mod._setSleepForTests(null);
  }
})().catch((e) => { console.error(e); process.exit(1); });

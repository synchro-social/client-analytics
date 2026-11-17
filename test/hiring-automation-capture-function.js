'use strict';
/*
 * hiring-automation capture_application, run offline (Sidney, 17 Nov 2026: an application reaches
 * Kasper even without a video; 16 Nov: Account Manager and Community Manager forms are shorter).
 * The real Edge Function source runs under Node with its Supabase client swapped for a recorder,
 * so these checks see exactly what would reach hiring_capture_application_v1. Fixture data only.
 */
const { spawnSync } = require('child_process');
const path = require('path');

if (process.argv[2] !== 'child') {
  const hook = path.join(__dirname, 'fixtures/hiring-automation-register.mjs');
  const r = spawnSync(process.execPath, ['--no-warnings', '--experimental-strip-types', '--import', hook, __filename, 'child'], { stdio: 'inherit' });
  process.exit(r.status === null ? 1 : r.status);
}

const assert = require('assert/strict');
const { pathToFileURL } = require('url');
const KEY = 'h'.repeat(40);
const env = { HIRING_AUTOMATION_KEY: KEY, SUPABASE_URL: 'https://example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'service-test' };
globalThis.Deno = { env: { get: k => env[k] }, serve: h => { globalThis.__handler = h; } };

const answers = n => Array.from({ length: n }, (_, i) => ({ question: 'Question ' + (i + 1), answer: 'Answer ' + (i + 1) }));
const base = (over = {}) => Object.assign({
  action: 'capture_application', role: 'client-success-content-manager',
  sourceContactId: 'fixture-contact-1', sourceSubmissionKey: 'fixture-submission-1',
  name: 'Fixture Applicant', email: 'fixture.applicant@example.invalid', location: 'Remote', whenCanStart: 'Soon',
  answers: answers(10), videoUrl: 'https://www.loom.com/share/fixture', previewUrl: 'https://example.invalid/preview',
  submittedAt: '2026-11-17T10:00:00Z', sourceUpdatedAt: '2026-11-17T10:00:00Z',
}, over);

async function call(body) {
  globalThis.__RPC_CALLS = [];
  const res = await globalThis.__handler(new Request('https://example.invalid/hiring-automation', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-hiring-automation-key': KEY }, body: JSON.stringify(body),
  }));
  const rpc = globalThis.__RPC_CALLS[0] || null;
  return { status: res.status, json: await res.json(), args: rpc && rpc.args };
}

let checks = 0;
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; console.log('  ok  ' + m); };

(async () => {
  await import(pathToFileURL(path.join(__dirname, '..', 'supabase/functions/hiring-automation/index.ts')).href);
  assert.equal(typeof globalThis.__handler, 'function', 'the function registered its handler');

  const withoutKey = Object.assign({}, base()); delete withoutKey.videoUrl;
  let r = await call(withoutKey);
  eq([r.status, r.args && r.args.p_video_url], [200, null], 'no video field at all: captured, video stored as null');

  for (const junk of ['', '   ', '-', 'no', 'N/A', 'none yet', 'ftp://example.invalid/x', 'javascript:alert(1)', 'localhost/x']) {
    r = await call(base({ videoUrl: junk }));
    eq([r.status, r.args && r.args.p_video_url], [200, null], `video ${JSON.stringify(junk)}: captured, video stored as null`);
  }

  r = await call(base({ videoUrl: 'loom.com/share/abc123' }));
  eq([r.status, r.args.p_video_url], [200, 'https://loom.com/share/abc123'], 'a bare loom.com link is made https');
  r = await call(base({ videoUrl: 'www.loom.com/share/abc123' }));
  eq(r.args.p_video_url, 'https://www.loom.com/share/abc123', 'a bare www. link is made https');
  r = await call(base({ videoUrl: 'http://www.loom.com/share/abc123' }));
  eq(r.args.p_video_url, 'https://www.loom.com/share/abc123', 'an http:// link is made https');
  r = await call(base({ videoUrl: 'https://www.loom.com/share/abc123?sid=1' }));
  eq(r.args.p_video_url, 'https://www.loom.com/share/abc123?sid=1', 'an https link is kept as it is');

  r = await call(base({ answers: answers(6) }));
  eq([r.status, r.args && r.args.p_answers.length], [200, 6], 'a 6-answer Account Manager form is captured');
  r = await call(base({ role: undefined, answers: answers(6) }));
  eq(r.status, 200, 'a 6-answer form with no role (Account Manager default) is captured');
  r = await call(base({ answers: answers(4) }));
  eq([r.status, r.json.code, r.args], [400, 'invalid_answers', null], 'a 4-answer Account Manager form is still refused');
  r = await call(base({ role: 'community-manager', answers: answers(5), videoUrl: '-' }));
  eq([r.status, r.args && r.args.p_video_url, r.args && r.args.p_source_event_slug], [200, null, 'community-manager-application'], 'a 5-answer Community Manager form without a video is captured');
  r = await call(base({ role: 'video-editor', answers: answers(9) }));
  eq([r.status, r.json.code, r.args], [400, 'invalid_answers', null], 'a 9-answer Video Editor form is refused before the database');
  r = await call(base({ role: 'video-editor', answers: answers(10), videoUrl: 'no' }));
  eq([r.status, r.args && r.args.p_video_url], [200, null], 'a 10-answer Video Editor form without a usable video is captured');

  r = await call(base({ email: 'not-an-email' }));
  eq([r.status, r.json.code], [400, 'invalid_email'], 'other checks are unchanged: a bad email is still refused');
  r = await call(base({ previewUrl: 'http://example.invalid/x' }));
  eq([r.status, r.json.code], [400, 'invalid_previewUrl'], 'other checks are unchanged: a non-https preview link is still refused');

  console.log(`\nhiring-automation-capture-function: ${checks} checks passed`);
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });

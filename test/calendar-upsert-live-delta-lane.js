'use strict';
/*
 * The calendar-upsert live-delta script (OPEN_REPAIRS 402; its GitHub lane was deleted 2026-12-14).
 * calendar-upsert is frozen: its repo source re-applies the client-link gate and
 * 401s every client review link, so the only allowed deploy is a downloaded LIVE copy plus the one
 * auto-posted line. This suite pins the lane's rules as text (it cannot run Actions) and runs the
 * script's directory modes on invented files:
 *   - dispatch only, production environment, typed confirmation, hashes validated before any secret;
 *   - every deploy is calendar-upsert, from a temp folder outside the checkout, with --no-verify-jwt;
 *     nothing ever deploys the repo's supabase/functions/calendar-upsert;
 *   - verify_jwt must be false before and after; a second download must match by hash;
 *   - idempotent: "already applied" deploys nothing;
 *   - the Supabase CLI is pinned to the version every other production lane uses;
 *   - only supabase/functions/** is hashed or copied (the CLI's supabase/.temp state is not);
 *   - a rollback step redeploys the step-1 original when the deploy or the verification fails or
 *     the run is cancelled there, then checks every file and verify_jwt, and always says when
 *     the rollback did not verify.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let passed = 0;
let failed = 0;
const ok = (name, value) => {
  if (value) { passed += 1; console.log(`  ok ${name}`); }
  else { failed += 1; console.log(`  FAIL ${name}`); }
};

const BEFORE = '67511f6763a2e3b7edd951ce473e5b3fa878c53cbf4d25e2efd564d3f2e91185';
const AFTER = '7312f7fc5fbbd3cbcc805800f56a447bef6cd1ac009164b6d3d701f7b6dff843';
const script = read('scripts/calendar-upsert-live-delta.js');

/* ---- the lane's workflow is gone (2026-12-14); what must still hold without it ----
 * GitHub allows Actions only to build, test or deploy this repository's code, and the owner removed the
 * manual workflows that left GitHub. calendar-upsert therefore has NO CI deploy route, and the rules the
 * lane enforced (repo source is never deployed, the live copy plus one line only, hashes, rollback) are
 * now followed by hand with this script's directory modes, which are still tested below. */
ok('the lane workflow is deleted, and the scripts, manifest and docs say so rather than pointing at it',
  !fs.existsSync(path.join(ROOT, '.github/workflows/calendar-upsert-live-delta.yml'))
  && !read('scripts/ef-deploy-manifest.js').includes("file: '.github/workflows/calendar-upsert-live-delta.yml'")
  && /NO CI route/.test(script) && script.includes('4e523b87'));
ok('input defaults are the measured v83 hashes, kept in the script', script.includes(BEFORE) && script.includes(AFTER));
ok('the deploy manifest keeps calendar-upsert as DELIBERATE-MANUAL with the frozen note and no CI deploy path',
  read('docs/ops/EF_DEPLOY_MANIFEST.md').includes('| `calendar-upsert` | NONE | **NO CI DEPLOY PATH - DELIBERATE-MANUAL.** FROZEN: the repo source is never deployed')
  && !/\| `calendar-upsert` \| \[/.test(read('docs/ops/EF_DEPLOY_MANIFEST.md')));
ok('the one-function lane still refuses calendar-upsert', !/calendar-upsert\b(?!-)/.test(
  read('.github/workflows/deploy-single-function.yml').replace(/^#.*$/gm, '')));
ok('the auto deploy plan keeps calendar-upsert manual-only and frozen',
  /calendar-upsert': 'FROZEN: its repository source is never deployed/.test(read('scripts/ef-auto-deploy-plan.js')));
ok('script: states verify_jwt false and has no runnable deploy command of its own',
  script.includes('verify_jwt') && script.includes('--no-verify-jwt') && !/supabase functions deploy calendar-upsert/.test(script.replace(/^ \*.*$/gm, '')));

/* ---- the directory modes, on invented files ---- */
const D = require(path.join(ROOT, 'scripts/calendar-upsert-live-delta.js'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cu-lane-'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const tree = (dir, files) => {
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
};
const entrySrc = 'import { x } from "../_shared/thumbnail-revisions.ts";\nfunction actorFrom() {\n' + D.ANCHOR + '\n}\n';
const shared = 'export const x = 1;\n';
const live = tree(path.join(tmp, 'live'), { 'supabase/functions/calendar-upsert/index.ts': entrySrc, 'supabase/functions/_shared/thumbnail-revisions.ts': shared, 'supabase/config.toml': 'project_id = "x"\n', 'supabase/.temp/linked-project.json': '{"ref":"one"}', 'supabase/.temp/cli-latest': 'v2.109.0' });
const before = sha(entrySrc);
const patchedText = D.applyDelta(entrySrc).text;
const after = sha(patchedText);
const quiet = (fn) => { const l = console.log; console.log = () => {}; try { return fn(); } catch (e) { return 'refused: ' + e.message; } finally { console.log = l; } };
const snap = D.snapshot(live);
ok('snapshot: every function file hashed, the CLI project stub and .temp state ignored',
  Object.keys(snap).join() === 'supabase/functions/_shared/thumbnail-revisions.ts,supabase/functions/calendar-upsert/index.ts' && snap['supabase/functions/calendar-upsert/index.ts'] === before);
const snapFile = path.join(tmp, 'snap.json');
fs.writeFileSync(snapFile, JSON.stringify({ files: snap }));
const out = path.join(tmp, 'patched');
ok('apply: patched copy hashes to the after-hash', quiet(() => D.dirMain('--dir-apply', [live, out, '--expect-sha=' + before, '--expect-after=' + after])) === 0
  && sha(fs.readFileSync(path.join(out, 'supabase/functions/calendar-upsert/index.ts'))) === after);
ok('apply: the CLI state in supabase/.temp is not copied into the patched folder', !fs.existsSync(path.join(out, 'supabase/.temp')));
ok('apply: refuses when the after-hash does not match', /not the expected after-hash/.test(String(quiet(() => D.dirMain('--dir-apply', [live, path.join(tmp, 'p2'), '--expect-sha=' + before, '--expect-after=' + 'b'.repeat(64)])))));
ok('apply: refuses a live source that is not the before-hash', /is not the expected/.test(String(quiet(() => D.dirMain('--dir-apply', [live, path.join(tmp, 'p3'), '--expect-sha=' + 'c'.repeat(64), '--expect-after=' + after])))));
ok('apply: refuses an output folder inside the repository', /inside the repository/.test(String(quiet(() => D.dirMain('--dir-apply', [live, path.join(ROOT, 'tmp-lane-out'), '--expect-sha=' + before, '--expect-after=' + after]))))
  && !fs.existsSync(path.join(ROOT, 'tmp-lane-out')));
const gatedTree = tree(path.join(tmp, 'gated'), { 'supabase/functions/calendar-upsert/index.ts': 'authorizeBrowserWrite();\n' + entrySrc, 'supabase/functions/_shared/thumbnail-revisions.ts': shared });
ok('any file carrying authorizeBrowserWrite is refused', /authorizeBrowserWrite/.test(String(quiet(() => D.dirMain('--snapshot', [gatedTree])))));
const odd = tree(path.join(tmp, 'odd'), { 'functions/calendar-upsert/index.ts': entrySrc, 'functions/_shared/thumbnail-revisions.ts': shared });
ok('an unexpected download layout is refused before anything else', /expected exactly one entrypoint/.test(String(quiet(() => D.dirMain('--snapshot', [odd])))));
const missingImport = tree(path.join(tmp, 'noimport'), { 'supabase/functions/calendar-upsert/index.ts': entrySrc });
ok('a download missing an imported file is refused', /not in the downloaded tree/.test(String(quiet(() => D.dirMain('--snapshot', [missingImport])))));
ok('state: before, then after, else refused',
  quiet(() => D.dirMain('--dir-state', [live, '--expect-sha=' + before, '--expect-after=' + after])) === 0
  && /neither/.test(String(quiet(() => D.dirMain('--dir-state', [live, '--expect-sha=' + 'd'.repeat(64), '--expect-after=' + after])))));
tree(out, { 'supabase/config.toml': 'project_id = "y"\n', 'supabase/.temp/linked-project.json': '{"ref":"two","name":"other"}', 'supabase/.temp/cli-latest': 'v2.200.0' });
ok('verify: passes on the patched tree even when its supabase/.temp differs from the step-1 download', quiet(() => D.dirMain('--dir-verify', [out, '--snapshot=' + snapFile, '--expect-after=' + after])) === 0);
ok('verify: fails when live still has the old index.ts', /index.ts is/.test(String(quiet(() => D.dirMain('--dir-verify', [live, '--snapshot=' + snapFile, '--expect-after=' + after])))));
fs.writeFileSync(path.join(out, 'supabase/functions/_shared/thumbnail-revisions.ts'), shared + '// drift\n');
ok('verify: fails when any other file changed', /changed after deploy/.test(String(quiet(() => D.dirMain('--dir-verify', [out, '--snapshot=' + snapFile, '--expect-after=' + after])))));
fs.writeFileSync(path.join(out, 'supabase/functions/_shared/thumbnail-revisions.ts'), shared);
fs.writeFileSync(path.join(out, 'supabase/functions/_shared/extra.ts'), 'x');
ok('verify: fails when a file was added', /new after deploy/.test(String(quiet(() => D.dirMain('--dir-verify', [out, '--snapshot=' + snapFile, '--expect-after=' + after])))));
fs.rmSync(path.join(out, 'supabase/functions/_shared/extra.ts'));
const rolled = tree(path.join(tmp, 'rolled'), { 'supabase/functions/calendar-upsert/index.ts': entrySrc, 'supabase/functions/_shared/thumbnail-revisions.ts': shared, 'supabase/.temp/cli-latest': 'v9' });
ok('match: a rolled-back tree equal to the snapshot passes, whatever its .temp holds', quiet(() => D.dirMain('--dir-match', [rolled, '--snapshot=' + snapFile])) === 0);
ok('match: still-patched index.ts fails the rollback check', /changed: supabase\/functions\/calendar-upsert\/index.ts/.test(String(quiet(() => D.dirMain('--dir-match', [out, '--snapshot=' + snapFile])))));
fs.writeFileSync(path.join(rolled, 'supabase/functions/_shared/thumbnail-revisions.ts'), shared + '// drift\n');
ok('match: any other changed file fails the rollback check', /changed: supabase\/functions\/_shared/.test(String(quiet(() => D.dirMain('--dir-match', [rolled, '--snapshot=' + snapFile])))));
fs.rmSync(tmp, { recursive: true, force: true });

console.log(`\n${passed} passed, ${failed} failed`);
assert.equal(failed, 0);

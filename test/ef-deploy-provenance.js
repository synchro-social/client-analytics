'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const {
  closureFingerprint,
  dispositionValue,
  multipartBoundary,
  normalizeLiveEntrypoint,
  normalizeLivePath,
  parseMultipart,
} = require('../scripts/ef-fingerprint.js');

const ROOT = path.resolve(__dirname, '..');
const fingerprintSource = fs.readFileSync(path.join(ROOT, 'scripts', 'ef-fingerprint.js'), 'utf8');
const manifest = fs.readFileSync(path.join(ROOT, 'docs', 'ops', 'EF_DEPLOY_MANIFEST.md'), 'utf8');
let failures = 0;

function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures += 1; console.error('FAIL  ' + message); }
}

function throws(fn) {
  try { fn(); } catch (_) { return true; }
  return false;
}

ok(normalizeLivePath('functions/pto/index.ts', 'pto', 'functions/pto/index.ts') === 'functions/pto/index.ts'
  && normalizeLivePath('linear-outbound/mapping.mjs', 'linear-outbound', 'linear-outbound/index.ts') === 'functions/linear-outbound/mapping.mjs'
  && normalizeLivePath('source/index.ts', 'onboarding-capture', 'source/index.ts') === 'functions/onboarding-capture/index.ts'
  && normalizeLivePath('index.ts', 'fixture', 'index.ts') === 'functions/fixture/index.ts',
'live source paths normalize across modern, slug-root, legacy-root, and plain multipart layouts');
ok(throws(() => normalizeLivePath('../outside.ts', 'fixture', 'fixture/index.ts'))
  && throws(() => normalizeLivePath('/absolute.ts', 'fixture', 'fixture/index.ts'))
  && throws(() => normalizeLivePath('unknown/index.ts', 'fixture', 'fixture/index.ts')),
'live source path normalization rejects traversal, absolute, and unmapped files');
ok(normalizeLiveEntrypoint('linear-outbound', 'file:///tmp/source/index.ts')
    === 'functions/linear-outbound/index.ts'
  && normalizeLiveEntrypoint('fixture', 'functions/fixture/index.ts')
    === 'functions/fixture/index.ts'
  && throws(() => normalizeLiveEntrypoint('fixture', '../outside.ts')),
'live entrypoint normalization is canonical and fails closed on unsafe paths');

const boundary = 'syncview-fingerprint-fixture';
const multipart = Buffer.from([
  `--${boundary}\r\n`,
  'Content-Disposition: form-data; name="metadata"\r\n\r\n',
  '{"deno2_entrypoint_path":"source/index.ts"}',
  `\r\n--${boundary}\r\n`,
  'Content-Disposition: form-data; name="index.ts"; filename="index.ts"\r\n',
  'Supabase-Path: source/index.ts\r\n',
  'Content-Type: text/plain\r\n\r\n',
  `const embedded = "\r\n--${boundary}-not-a-delimiter";\n`,
  `\r\n--${boundary}--\r\n`,
].join(''), 'utf8');
const parts = parseMultipart(multipart, multipartBoundary(`multipart/form-data; boundary="${boundary}"`));
ok(parts.length === 2
  && parts[1].headers.get('supabase-path') === 'source/index.ts'
  && parts[1].body.toString('utf8').includes('-not-a-delimiter'),
'multipart parser preserves source bytes/headers and ignores boundary prefixes inside a file');
ok(dispositionValue(parts[1].headers.get('content-disposition'), 'name') === 'index.ts'
  && dispositionValue(parts[1].headers.get('content-disposition'), 'filename') === 'index.ts',
'multipart parser supports official source parts whose field name is the filename');

const lf = new Map([['functions/example/index.ts', Buffer.from('one\ntwo\n')]]);
const crlf = new Map([['functions/example/index.ts', Buffer.from('one\r\ntwo\r\n')]]);
ok(closureFingerprint(lf) !== closureFingerprint(crlf),
'source fingerprints retain exact deployed bytes instead of hiding line-ending drift');

ok(/method:\s*['"]GET['"]/.test(fingerprintSource)
  && !/method:\s*['"](?:POST|PUT|PATCH|DELETE)['"]/.test(fingerprintSource)
  && fingerprintSource.includes("const API_ORIGIN = 'https://api.supabase.com'")
  && fingerprintSource.includes("redirect: 'error'"),
'fingerprint readback is pinned to redirect-free GET requests on the official Management API');

// (The group deploy lanes whose step order this test used to read were deleted on 2026-12-16.
// The merge lane's own order, gate, deploy, attest, is checked in test/ef-auto-deploy.js.)

// Finding P2 #8 — the attestor folds the verify_jwt posture into the verdict.
const { EXPECTED_VERIFY_JWT, jwtPostureOk, reasonFor } = require('../scripts/ef-fingerprint.js');
const jwtPass = { result: 'PASS', verify_jwt: false, comparison: { missing: [], extra: [], changed: [] } };
const jwtFlipped = { result: 'FAIL', verify_jwt: true, status: 'ACTIVE', comparison: { missing: [], extra: [], changed: [] } };
ok(EXPECTED_VERIFY_JWT === false
  && jwtPostureOk(false) === true && jwtPostureOk(true) === false && jwtPostureOk(null) === false
  && /verify_jwt=true \(expected false\)/.test(reasonFor(jwtFlipped))
  && !/verify_jwt/.test(reasonFor(jwtPass)),
'the attestor treats verify_jwt=false as the only sound posture and folds a flipped posture into the FAIL reason');
ok(fingerprintSource.includes('comparison.pass && entrypointMatch && active && jwtPostureOk(verifyJwt)'),
'source closure, entrypoint, and verify_jwt are all part of the live PASS verdict');

// B2 Slice 7 (2026-09-24): linear-inbound was deleted from production and its
// dispatch lane retired. The lane must stay gone, so nothing can redeploy it.
ok(!fs.existsSync(path.join(ROOT, '.github', 'workflows', 'deploy-f27-linear-inbound.yml')),
'the retired linear-inbound deploy lane is absent');

const manifestCheck = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'ef-deploy-manifest.js'), '--check'], {
  cwd: ROOT,
  encoding: 'utf8',
});
const slugRows = manifest.split(/\r?\n/).filter(line => /^\| `[a-z0-9-]+` \|/.test(line));
// write-diagnostics is now registered DELIBERATE-MANUAL (2026-09-22, ledger
// 240) rather than merely absent from every lane. The assertion still requires
// that it has no CI deploy path -- the wording changes, the property does not --
// and additionally that its manual release states the --no-verify-jwt posture
// it needs, since it accepts unauthenticated browser refusal claims by design.
const writeDiagnosticsRow = slugRows.find(line => line.startsWith('| `write-diagnostics` |')) || '';
// 2026-09-23: its manual release now runs through the one-function exact-SHA
// lane, dispatch-only, and the deliberate-manual note stays on its row.
ok(manifestCheck.status === 0 && slugRows.length === 94
  && writeDiagnosticsRow.includes('[deploy-single-function]')
  && writeDiagnosticsRow.includes('| main push (auto, in order)<br>workflow_dispatch only (pinned SHA guard)<br>**Manual release note:**')
  // 2026-10-16: it deploys on merge too (its first operator release is long
  // done, live v41); the merge lane deploys it --no-verify-jwt and attests it,
  // which is what its release note asks, and the note stays on its row.
  && writeDiagnosticsRow.includes('[deploy-on-merge]')
  && writeDiagnosticsRow.includes('--no-verify-jwt')
  && writeDiagnosticsRow.includes('WRITE_DIAGNOSTICS_ENABLED=true'),
`generated deploy manifest is current and contains all 94 slugs (posts-live-read added 2026-12-31, robot-posts-live added 2026-12-31, robot-crm-calls added 2026-12-26, staff-sign-in added 2026-12-25, robot-frameio-space and frame-notes added 2026-12-23, note-reactions added 2026-12-22, staff-usage added 2026-12-21, monitoring-watchdog-tick removed 2026-12-16 with the watchdog, robot-roster-sync removed 2026-12-16 on the owner's decision, weekly-backup added 2026-12-15, robot-n8n-quota added 2026-12-14, team-media added 2026-12-11, graphic-bot-wake added 2026-12-08, edit-bot-wake added 2026-12-05, trial-request added 2026-12-03, cloud-edit-links added 2026-12-02, post-media-refresh added 2026-12-02, projects-hub-read added 2026-11-24, ads-hub-read and ads-hub-refresh added 2026-11-23, calendar-placeholder-write added 2026-11-23, read-feed added 2026-11-18, analytics-weekly-slack-post added 2026-11-04, analytics-weekly-posts added 2026-11-04, analytics-weekly-followers added 2026-11-04, post-source added 2026-11-02, crm-gmail added 2026-10-27, trial-reels added 2026-10-27, crm-leads added 2026-10-26, pipeline-social added 2026-10-23, pipeline-google added 2026-10-16, calendar-card-write added 2026-10-16, client-review-alert added 2026-10-14, frameio-view added 2026-10-14, frameio-token added 2026-10-13, calendar-auto-posted added 2026-10-10, thumbnail-title-prompts and thumbnail-titles added 2026-10-09, monitoring-watchdog-tick added 2026-10-09, caption-generate added 2026-10-09, tiktok-upload added 2026-10-07, tiktok-upload-cancel added 2026-10-07, analytics-market-research-collect 2026-10-02, analytics-top-videos-collect 2026-10-02, client-hubspot-sync added 2026-10-02, higgsfield-mcp added 2026-09-28, filming-plan-tabs 2026-09-29, caption-jobs 2026-09-30, instagram-upload 2026-09-30, roster-read and roster-write 2026-10-02, analytics-metrics-collect 2026-10-01, client-onboarding 2026-10-01) including dormant write-diagnostics on the dispatch-only one-function lane (${(manifestCheck.stderr || '').trim()})`);
/*
 * 2026-08-08: client-review-link left the deliberate-manual set, and since
 * 2026-10-16 it deploys on merge like the rest. The per-function by-hand lanes
 * (client-review-link, the two hiring functions) were deleted on 2026-12-16;
 * these pins assert the merge lane owns each, so a regression back to NONE fails CI.
 */
ok(/\| `client-review-link` \| \[deploy-on-merge\]\([^)]*\) \| main push \(auto, in order\) \|/.test(manifest)
  && !/\| `client-review-link` \| NONE \|/.test(manifest),
'client-review-link deploys on merge, not from an operator laptop');
ok(/\| `hiring-applications` \| \[deploy-on-merge\]\([^)]*\) \| main push \(auto, in order\) \| `_shared\/staff-pass\.ts`<br>`_shared\/staff-role-auth\.ts` \|/.test(manifest),
  'the manifest records that the hiring API deploys on merge, and its auth dependency');
ok(/\| `hiring-automation` \| \[deploy-on-merge\]\([^)]*\) \| main push \(auto, in order\) \| - \|/.test(manifest),
  'the manifest records the server-to-server hiring bridge and its no-shared-import closure');
ok(/\| `client-review-link` \|[^|]*\|[^|]*\| `_shared\/browser-write-auth-policy\.mjs`<br>`_shared\/browser-write-auth\.ts`<br>`_shared\/client-review-token-policy\.mjs`<br>`_shared\/staff-pass\.ts`<br>`_shared\/staff-role-auth\.ts` \|/.test(manifest),
'the manifest records the shared review-token policy in the client-review-link deploy closure');
ok(/\| `client-token-verify` \| NONE \| \*\*NO CI DEPLOY PATH - DELIBERATE-MANUAL\.\*\* Strict client-entry v1 is deliberate-manual: deploy and read back the exact reviewed function source before serving its matching browser caller; no runtime-flag change is part of this release\./.test(manifest),
'client-token-verify pins the fail-closed provider-before-browser manual release order');
ok(/\| `production-archive` \| \[deploy-on-merge\]\([^)]*\) \| main push \(auto, in order\) \|/.test(manifest)
  && /\| `production-comments` \| \[deploy-on-merge\]\([^)]*\) \| main push \(auto, in order\) \|/.test(manifest),
'production-comments and production-archive deploy on merge after the write gateway, never from local credentials');
ok(/\| `notify` \| \[deploy-on-merge\]\([^)]*\)<br>\[deploy-single-function\]\([^)]*\) \| main push \(auto, in order\)<br>workflow_dispatch only \(pinned SHA guard\) \|/.test(manifest),
'notify deploys on merge through the planned lane (Linear-exit preflight, before the gateway) or by the pinned-SHA one-function lane, never from a laptop');
ok(/\| `linear-inbound` \| NONE \| \*\*NO CI DEPLOY PATH - DELIBERATE-MANUAL\.\*\* RETIRED 2026-09-24 \(B2 Slice 7\)/.test(manifest),
'linear-inbound is recorded as retired, with no deploy path (B2 Slice 7)');
ok(/\| `linear-outbound` \| NONE \| \*\*NO CI DEPLOY PATH - DELIBERATE-MANUAL\.\*\* RETIRED \(B2 Slice 8/.test(manifest)
  && /\| `production-write` \| \[deploy-on-merge\]\([^)]*\) \| main push \(auto, in order\) \|/.test(manifest)
  && /\| `deliverable-write` \| \[deploy-on-merge\]\([^)]*\) \| main push \(auto, in order\) \|/.test(manifest)
  && /\| `batch-write` \| \[deploy-on-merge\]\([^)]*\) \| main push \(auto, in order\) \|/.test(manifest),
'the manifest records that the Section 4 three deploy on merge and nowhere else (OPEN_REPAIRS 802; the sealed lane was deleted on 2026-12-16), and linear-outbound retired (B2 Slice 8)');
ok(!/\| `workload-linear` \|/.test(manifest),
'workload-linear is gone from the manifest (deleted in B2 Slice 7)');

if (failures) {
  console.error(`\n${failures} Edge Function deploy provenance check(s) failed`);
  process.exit(1);
}
console.log('\nEdge Function deploy provenance checks passed');

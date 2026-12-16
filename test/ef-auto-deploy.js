'use strict';
/*
 * Edge Functions on merge (deploy-edge-functions-on-merge.yml,
 * scripts/ef-auto-deploy-plan.js) and the Section 4 lane's in-run capture.
 *
 * 1. The plan, on a throwaway git repository: what a merge changes (its folder
 *    or anything it imports), the order, the Section 4 three as one unit, the
 *    holds (migration, stale pins, JWT config, a held predecessor) and the
 *    manual-only functions.
 * 2. The merge lane's YAML keeps the safety the manual lanes have.
 * 3. The Section 4 lane seals the live three itself only through the reviewed
 *    capture, store and fetch path, and never on a restore.
 * 4. The failure notice passes the relay's public-safety screen.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
let failures = 0;
function ok(cond, msg) { if (cond) console.log('  ok  ' + msg); else { failures++; console.error('FAIL  ' + msg); } }
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

(async () => {
// ---- 1. the plan, on a throwaway repository ---------------------------------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ef-auto-plan-'));
try {
  const g = (...args) => execFileSync('git', ['-C', tmp, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true }); fs.writeFileSync(path.join(tmp, rel), text); };
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 'test@example.invalid');
  g('config', 'user.name', 'test');
  for (const f of ['ef-fingerprint.js', 'ef-auto-deploy-plan.js', 'ef-deploy-manifest.js', 'repo-vs-live.js']) {
    put(`scripts/${f}`, read(`scripts/${f}`));
  }
  put('supabase/config.toml', 'project_id = "uzltbbrjidmjwwfakwve"\n');
  put('supabase/functions/_shared/x.ts', 'export const x = 1;\n');
  for (const slug of ['alpha', 'beta', 'notify', 'production-write', 'deliverable-write', 'batch-write', 'production-comments', 'calendar-upsert']) {
    put(`supabase/functions/${slug}/index.ts`, slug === 'alpha' ? 'import { x } from "../_shared/x.ts";\nDeno.serve(() => new Response(String(x)));\n' : `Deno.serve(() => new Response("${slug}"));\n`);
  }
  const plan = path.join(tmp, 'scripts', 'ef-auto-deploy-plan.js');
  const fp = (sha) => JSON.parse(execFileSync(process.execPath, [path.join(tmp, 'scripts', 'ef-fingerprint.js'), sha, '--expected-only', '--format=json'], { cwd: tmp, encoding: 'utf8' })).results;
  const pinLane = () => {
    g('add', '.'); g('commit', '-q', '-m', 'functions');
    const rows = fp(g('rev-parse', 'HEAD'));
    const pin = slug => rows.find(r => r.slug === slug).expected_fingerprint;
    put('.github/workflows/deploy-f27-section4-closures.yml', [
      'jobs:', '  deploy:', '    env:',
      `      BATCH_WRITE_SOURCE_SHA256: ${pin('batch-write')}`,
      `      DELIVERABLE_WRITE_SOURCE_SHA256: ${pin('deliverable-write')}`,
      `      PRODUCTION_WRITE_SOURCE_SHA256: ${pin('production-write')}`, '',
    ].join('\n'));
    g('add', '.'); g('commit', '-q', '-m', 'pin');
    return g('rev-parse', 'HEAD');
  };
  const run = (base, head, extra = []) => JSON.parse(execFileSync(process.execPath, [plan, 'plan', `--base=${base}`, `--head=${head}`, `--root=${tmp}`, ...extra], { cwd: tmp, encoding: 'utf8' }));
  const units = p => require(path.join(ROOT, 'scripts', 'ef-auto-deploy-plan.js')).units(p);
  const decision = (p, slug) => (p.functions.find(r => r.slug === slug) || {}).decision;

  const c0 = pinLane();

  put('supabase/functions/_shared/x.ts', 'export const x = 2;\n');
  g('add', '.'); g('commit', '-q', '-m', 'shared');
  const c1 = g('rev-parse', 'HEAD');
  let p = run(c0, c1);
  ok(JSON.stringify(units(p)) === '["alpha"]', 'a change to a shared import deploys exactly the functions that import it');

  put('supabase/functions/notify/index.ts', 'Deno.serve(() => new Response("notify 2"));\n');
  put('supabase/functions/production-write/index.ts', 'Deno.serve(() => new Response("pw 2"));\n');
  put('supabase/functions/production-comments/index.ts', 'Deno.serve(() => new Response("pc 2"));\n');
  put('supabase/functions/beta/index.ts', 'Deno.serve(() => new Response("beta 2"));\n');
  const c2 = pinLane();
  p = run(c1, c2);
  ok(JSON.stringify(units(p)) === '["beta","notify","production-write","production-comments"]',
    'order: notify before production-write, the comment reader after it, the rest by name: ' + units(p).join(' '));
  ok(units(p).includes('production-write') && !units(p).includes('@f27-section4') && decision(p, 'production-write') === 'deploy',
    'production-write deploys here like any function; the Section 4 lane is never dispatched (OPEN_REPAIRS 802)');
  ok(JSON.stringify(p.functions.find(r => r.slug === 'production-write').preconditions) === '["linear-exit-sql-preflight"]',
    'production-write keeps the safeguard the Section 4 lane ran before its first deploy');

  put('supabase/functions/production-write/index.ts', 'Deno.serve(() => new Response("pw 3"));\n');
  put('supabase/functions/production-comments/index.ts', 'Deno.serve(() => new Response("pc 3"));\n');
  g('add', '.'); g('commit', '-q', '-m', 'unpinned');
  const c3 = g('rev-parse', 'HEAD');
  p = run(c2, c3);
  ok(decision(p, 'production-write') === 'deploy' && decision(p, 'production-comments') === 'deploy',
    'a stale Section 4 pin no longer holds production-write or its reader: that lane is a by-hand tool only');

  put('supabase/functions/calendar-upsert/index.ts', 'Deno.serve(() => new Response("frozen 2"));\n');
  put('migrations/2026-10-16-new-table.sql', 'create table if not exists t (id int);\n');
  put('supabase/functions/beta/index.ts', 'Deno.serve(() => new Response("beta 3"));\n');
  g('add', '.'); g('commit', '-q', '-m', 'migration');
  const c4 = g('rev-parse', 'HEAD');
  p = run(c3, c4, ['--functions=beta,calendar-upsert']);
  ok(decision(p, 'calendar-upsert') === 'manual', 'a frozen function is manual even when named by hand');
  ok(decision(p, 'beta') === 'held' && /migration/.test(p.functions.find(r => r.slug === 'beta').reason),
    'a merge that adds a migration holds its functions');
  p = run(c3, c4, ['--functions=beta', '--migrations-applied']);
  ok(decision(p, 'beta') === 'deploy', 'and the manual run with migrations_applied releases them');

  put('migrations/2026-10-17-optional.sql', '-- ef-auto-deploy: functions-cope-without-this\nalter table t add column if not exists n int;\n');
  put('supabase/functions/beta/index.ts', 'Deno.serve(() => new Response("beta 4"));\n');
  g('add', '.'); g('commit', '-q', '-m', 'optional migration');
  const c5 = g('rev-parse', 'HEAD');
  p = run(c4, c5);
  ok(decision(p, 'beta') === 'deploy', 'a migration that says the functions cope without it does not hold them');

  // A rollback file ships beside its migration and is never applied: it must not hold anything
  // (OPEN_REPAIRS 678: an unmarked .ROLLBACK.sql held client-profile-write after its migration was live).
  put('migrations/2026-10-17-optional-b.sql', '-- ef-auto-deploy: functions-cope-without-this\nalter table t add column if not exists m int;\n');
  put('migrations/2026-10-17-optional-b.ROLLBACK.sql', '-- ROLLBACK of 2026-10-17-optional-b.sql\nalter table t drop column if exists m;\n');
  put('supabase/functions/beta/index.ts', 'Deno.serve(() => new Response("beta 4b"));\n');
  g('add', '.'); g('commit', '-q', '-m', 'optional migration with its rollback');
  const c5b = g('rev-parse', 'HEAD');
  p = run(c5, c5b);
  ok(decision(p, 'beta') === 'deploy', 'a rollback file beside its migration does not hold the functions');
  put('migrations/2026-10-17-needs-b.sql', 'create table if not exists w (id int);\n');
  put('migrations/2026-10-17-needs-b.ROLLBACK.sql', 'drop table if exists w;\n');
  put('supabase/functions/beta/index.ts', 'Deno.serve(() => new Response("beta 4c"));\n');
  g('add', '.'); g('commit', '-q', '-m', 'unmarked migration with its rollback');
  const c5c = g('rev-parse', 'HEAD');
  p = run(c5b, c5c);
  const why = (p.functions.find(r => r.slug === 'beta') || {}).reason || '';
  ok(decision(p, 'beta') === 'held' && /needs-b\.sql/.test(why) && !/ROLLBACK/.test(why),
    'an unmarked migration still holds, and its rollback file is not named as a migration');

  put('supabase/config.toml', 'project_id = "uzltbbrjidmjwwfakwve"\n\n[functions.beta]\nverify_jwt = true\n');
  put('supabase/functions/beta/index.ts', 'Deno.serve(() => new Response("beta 5"));\n');
  g('add', '.'); g('commit', '-q', '-m', 'jwt');
  const c6 = g('rev-parse', 'HEAD');
  p = run(c5c, c6);
  ok(decision(p, 'beta') === 'held', 'a function whose config asks for verify_jwt = true is held (this lane deploys JWT-off only)');

  // The Section 4 lane deploys all three together: one held sibling holds the group.
  put('supabase/functions/production-write/index.ts', 'Deno.serve(() => new Response("pw 7"));\n');
  put('supabase/functions/deliverable-write/index.ts', 'Deno.serve(() => new Response("dw 7"));\n');
  const cg = pinLane();
  p = run(c6, cg, ['--functions=production-write,deliverable-write']);
  ok(units(p).includes('production-write') && units(p).includes('deliverable-write') && !units(p).includes('@f27-section4'), 'each of the three is its own unit');
  // Only deliverable-write is held (a hand-chosen run, its pin removed); production-write is fine on its own.
  const laneFile = path.join(tmp, '.github/workflows/deploy-f27-section4-closures.yml');
  fs.writeFileSync(laneFile, fs.readFileSync(laneFile, 'utf8').replace(/DELIVERABLE_WRITE_SOURCE_SHA256: [0-9a-f]{64}/, 'DELIVERABLE_WRITE_SOURCE_SHA256: ' + '0'.repeat(64)));
  g('add', '.'); g('commit', '-q', '-m', 'one bad pin'); const cgBad = g('rev-parse', 'HEAD');
  p = run(c6, cgBad, ['--functions=production-write,deliverable-write']);
  ok(decision(p, 'deliverable-write') === 'deploy' && decision(p, 'production-write') === 'deploy' && !units(p).includes('@f27-section4'),
    'a bad Section 4 pin holds none of the three any more');

  // A run can span several merges: a migration holds only the functions its own merge changed.
  put('migrations/2026-10-18-needs-apply.sql', 'create table if not exists u (id int);\n');
  put('supabase/functions/beta/index.ts', 'Deno.serve(() => new Response("beta 6"));\n');
  g('add', '.'); g('commit', '-q', '-m', 'merge with migration');
  const c7 = g('rev-parse', 'HEAD');
  put('supabase/functions/_shared/x.ts', 'export const x = 3;\n');
  g('add', '.'); g('commit', '-q', '-m', 'later unrelated merge');
  const c8 = g('rev-parse', 'HEAD');
  p = run(c6, c8);
  ok(decision(p, 'beta') === 'held' && decision(p, 'alpha') === 'deploy',
    'over two merges the migration holds the function its merge changed and not the function a later merge changed');

  // Order across runs: a follower planned alone is held unless its predecessor is live at the head's source.
  const fpOf = (sha, slug) => fp(sha).find(r => r.slug === slug).expected_fingerprint;
  put('supabase/functions/production-comments/index.ts', 'Deno.serve(() => new Response("pc 4"));\n');
  g('add', '.'); g('commit', '-q', '-m', 'comments only');
  const c9 = g('rev-parse', 'HEAD');
  // The gate runs inside the throwaway repository (its own copy of the scripts), with the live reads supplied.
  const gateWith = async (pwLivePasses, dispatch = false) => {
    const live = {
      'production-write': pwLivePasses
        ? { result: 'PASS', verify_jwt: false, live_fingerprint: fpOf(c9, 'production-write'), version: 7 }
        : { result: 'FAIL', verify_jwt: false, live_fingerprint: fpOf(c2, 'production-write'), version: 6 },
      '*': { result: 'FAIL', verify_jwt: false, live_fingerprint: fpOf(c8, 'production-comments'), version: 1 },
    };
    const r = spawnSync(process.execPath, ['-e', `
      const m = require(${JSON.stringify(path.join(tmp, 'scripts', 'ef-auto-deploy-plan.js'))});
      const live = ${JSON.stringify(live)};
      const p = m.plan({ root: ${JSON.stringify(tmp)}, base: ${JSON.stringify(c8)}, head: ${JSON.stringify(c9)} });
      m.gate({ root: ${JSON.stringify(tmp)}, p, dispatch: ${dispatch},
        readLive: (root, sha, slugs) => new Map(slugs.map(slug => [slug, { slug, ...(live[slug] || live['*']) }])),
        checks: new Proxy({}, { get: () => async () => null }) })
        .then(g => { g.__summary = m.summary(g); process.stdout.write(JSON.stringify(g)); }).catch(e => { console.error(e); process.exit(1); });`], { cwd: tmp, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(r.stderr);
    return JSON.parse(r.stdout);
  };
  let gated = await gateWith(false);
  ok(JSON.stringify(units(run(c8, c9))) === '["production-comments"]' && decision(gated, 'production-comments') === 'held'
    && /waits for production-write/.test(gated.functions[0].reason),
    'a later merge touching only production-comments is held while the live production-write is older than the head');
  gated = await gateWith(true);
  ok(decision(gated, 'production-comments') === 'deploy', 'and it deploys once the live production-write is the head source');
  gated = await gateWith(false, true);
  ok(decision(gated, 'production-comments') === 'held' && /skipped/.test(gated.drift_guard)
    && /Drift guard: skipped/.test(gated.__summary), 'a manual run keeps the order rule, and its summary says it skipped the drift guard');
  gated = await gateWith(true, true);
  ok(/DRIFT|recent main version/.test(gated.functions[0].drift) && gated.functions[0].decision === 'deploy', 'a manual run reports drift per function instead of holding');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ---- 2. the merge lane keeps the manual lanes' safety ------------------------
const lane = read('.github/workflows/deploy-edge-functions-on-merge.yml');
const at = s => lane.indexOf(s);
ok(/^  push:\n    branches: \[main\]/m.test(lane) && /^  workflow_dispatch:/m.test(lane), 'runs on a merge to main and keeps a manual dispatch');
ok(/\n    environment: production\n/.test(lane) && /cancel-in-progress: false/.test(lane), 'production Environment, one run at a time, never cancelled midway');
ok(at('merge-base --is-ancestor "$DEPLOY_COMMIT" origin/main') > 0 && at('merge-base --is-ancestor "$DEPLOY_COMMIT" origin/main') < lane.search(/secrets\./)
  && at('ref: ${{ github.event.repository.default_branch }}') < at('ref: ${{ env.DEPLOY_COMMIT }}'),
'main ancestry is proven from the trusted default branch before any secret or checkout of the commit');
ok(!/^    env:\n(?:      [^\n]*\n)*      SUPABASE_ACCESS_TOKEN:/m.test(lane), 'the token is never job-wide');
const deployLines = lane.match(/supabase functions deploy [^\n]*/g) || [];
ok(deployLines.length === 1 && deployLines[0].includes('--no-verify-jwt'), 'one deploy command, verify_jwt off');
ok(/\n {14}calendar-upsert\|sample-review-upsert\|linear-inbound\|linear-outbound\|client-token-verify\)\n\s+# Defense in depth/.test(lane),
  'every manual function is refused by name before the deploy command (the Section 4 three deploy here since OPEN_REPAIRS 802)');
const attest = lane.slice(at('- name: Attest every function this job deployed'), at('- name: Report'));
ok(attest.includes('x.result!=="PASS"||x.verify_jwt!==false') && /^\s+if: always\(\) && steps\.plan\.outputs\.any == 'true' && steps\.deploy_units\.outputs\.deployed != ''/m.test(attest),
  'every deployed function is attested (fingerprint and JWT), also when a later deploy failed, and only what was deployed');
ok(lane.includes('(IFS=,; echo "deployed=${deployed[*]}" >> "$GITHUB_OUTPUT")') && lane.indexOf('deployed+=("$unit")') < lane.indexOf('echo "deployed=${deployed[*]}"'),
  'the deployed list is written after every deploy, so a later failure cannot lose it');
ok(lane.includes('status=success&per_page=1') && !/status=completed/.test(lane) && lane.includes('exit 1') && lane.includes('Failing instead of guessing from the push\'s own before'),
  'a run starts from the last FULLY successful run, and a failed runs lookup fails the run instead of falling back to the push before');
ok(at('- name: Gate on live state') < at('- name: Deploy in order') && at('- name: Deploy in order') < at('- name: Attest every function'), 'gate, then deploy, then attest');
ok(lane.includes('scripts/ef-auto-deploy-notice.js') && lane.includes('SLACK_ALERT_WEBHOOK: ${{ secrets.SLACK_ALERT_WEBHOOK }}'), 'failure or hold pages the owner relay');
ok(['deploy-onboarding-edge-functions', 'deploy-pto-edge-functions', 'deploy-thumbnail-edge-functions', 'deploy-description-image-upload', 'deploy-f27-section4-closures']
  .every(old => !fs.existsSync(path.join(ROOT, `.github/workflows/${old}.yml`))),
  'the old group lanes and the sealed Section 4 lane are gone (deleted 2026-12-16); this lane, also run by hand, is the only deploy path besides the one-function lane');
for (const file of fs.readdirSync(path.join(ROOT, '.github/workflows'))) {
  const text = read(`.github/workflows/${file}`);
  if (!/^  push:/m.test(text)) continue;
  ok(!/supabase functions deploy[^\n]*\b(production-write|deliverable-write|batch-write)\b/.test(text)
    && !/for fn in [^\n]*\b(production-write|deliverable-write|batch-write)\b/.test(text),
  `${file}: a workflow that runs on a push never deploys a Section 4 function itself`);
}

// ---- 3. (the Section 4 lane's in-run capture: that lane and its dispatch script were deleted on 2026-12-16) ----
ok(!fs.existsSync(path.join(ROOT, 'scripts', 'ef-auto-deploy-f27.sh')) && !lane.includes('ef-auto-deploy-f27.sh')
  && /@f27-section4\)\n[^\n]*\n\s+echo "::error::Refused: the Section 4 lane no longer exists[^\n]*\n\s+record "\$unit" refused; exit 1 ;;/.test(lane),
  'nothing dispatches the deleted Section 4 lane, and a Section 4 unit, which the plan no longer produces, is refused');

// ---- 4. the notice is public-safe -------------------------------------------
const { noticeSpec } = require(path.join(ROOT, 'scripts', 'ef-auto-deploy-notice.js'));
const spec = noticeSpec({ head: 'a'.repeat(40), functions: [{ slug: 'beta', decision: 'held' }] }, { alpha: 'failed' });
const r = spawnSync(process.execPath, ['--input-type=module', '-e',
  `import { relayPayload } from ${JSON.stringify(path.join(ROOT, 'supabase/functions/_shared/monitoring-alert-relay-core.mjs'))};
   const p = relayPayload(${JSON.stringify(spec)}); process.stdout.write(p.type + ' ' + p.issue_identifier);`], { encoding: 'utf8' });
ok(r.status === 0 && r.stdout.startsWith('ef_auto_deploy failed_alpha_held_beta'), 'the notice names what failed and what is held, through the relay screen');
ok(noticeSpec({ head: 'a'.repeat(40), functions: [] }, { '@f27-section4': 'handed-over' }, 'success') === null, 'handing Section 4 to the newer tip pages nobody (that run pages if it fails)');
ok(noticeSpec({ head: 'a'.repeat(40), functions: [] }, { '@f27-section4': 'handed-over', alpha: 'failed' }, 'failure') !== null, 'but a real failure alongside it still pages');

if (failures) { console.error(`\n${failures} Edge-Functions-on-merge check(s) failed`); process.exit(1); }
console.log('\nEdge Functions on merge checks passed');
})().catch(e => { console.error(e); process.exit(1); });

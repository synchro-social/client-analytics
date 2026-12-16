#!/usr/bin/env node
'use strict';

/*
 * GitLab interim Edge Function lane (docs/ops/EF_AUTO_DEPLOY.md, "GitLab interim lane").
 *
 * Usage (from .gitlab-ci.yml only):
 *   node scripts/gitlab-ef-deploy.js bom-check
 *   node scripts/gitlab-ef-deploy.js auto      # push to main: functions changed by the push
 *   node scripts/gitlab-ef-deploy.js manual    # .gitlab/deploy-functions.txt, or FUNCTIONS="a b,c"
 *   node scripts/gitlab-ef-deploy.js auto --plan-only   # no secret, no deploy
 *
 * Environment: CI_COMMIT_SHA, CI_COMMIT_BEFORE_SHA (auto), FUNCTIONS (manual),
 * SUPABASE_ACCESS_TOKEN (deploy), SUPABASE_CLI_VERSION.
 *
 * Never prints the token or the project ref. Every function it deploys goes out
 * with --no-verify-jwt, and only when live already has verify_jwt=false (or, for
 * a brand-new function, config.toml says false). It is attested afterwards with
 * scripts/ef-fingerprint.js: live source must equal the committed source.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { MANUAL_ONLY, PRECONDITIONS } = require('./ef-auto-deploy-plan');
// This GitLab lane is switched off (GitHub is the home since 14 Dec 2026) and keeps its own rule for the three:
// the GitHub merge lane deploys them like any function since OPEN_REPAIRS 802, this lane still does not.
const F27_LANE = Object.freeze(['production-write', 'deliverable-write', 'batch-write']);
const { functionDependencies } = require('./ef-deploy-manifest');

const ROOT = path.resolve(__dirname, '..');
const FN_DIR = path.join(ROOT, 'supabase', 'functions');
const DRIFT_WINDOW = 40;
const REQUEST_FILE = path.join(ROOT, '.gitlab', 'deploy-functions.txt');

// Refused by this lane, in both modes. The reason is printed.
// Section 4 functions the owner has allowed the MANUAL job to deploy (the live-source gate and the
// attestation still run; the automatic job keeps refusing them). production-write: owner go, 30 Nov 2026,
// for graphic "Not assigned". The sealed backup step is skipped; the previous source stays in git.
const MANUAL_SECTION4_ALLOWED = Object.freeze(['production-write']);
// Functions whose PRECONDITIONS safeguard is not ported but that the owner has allowed the MANUAL job to
// deploy (the automatic job keeps refusing them). production-comments: owner go, 3 Dec 2026.
// client-onboarding: owner go, 9 Dec 2026 (profile Sales band from Leads); its onboarding-schema
// readback passed by hand the same day (7 of 7 tables and views, both functions present).
const MANUAL_PRECONDITION_ALLOWED = Object.freeze(['production-comments', 'client-onboarding']);
function refusal(slug, mode) {
  if (MANUAL_ONLY[slug]) return MANUAL_ONLY[slug];
  if (F27_LANE.includes(slug) && mode === 'manual' && MANUAL_SECTION4_ALLOWED.includes(slug)) return null;
  if (F27_LANE.includes(slug)) {
    return 'SECTION 4: needs the sealed-bundle lane (capture, seal, store, verify before deploy), which is not ported to GitLab. Not deployed.';
  }
  if (PRECONDITIONS[slug] && !(mode === 'manual' && MANUAL_PRECONDITION_ALLOWED.includes(slug))) {
    return `SAFEGUARD NOT PORTED: its deploy needs the ${PRECONDITIONS[slug].join(', ')} check, which this interim lane does not run. Not deployed.`;
  }
  return null;
}

function git(args) {
  return execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}

function slugs() {
  return fs.readdirSync(FN_DIR, { withFileTypes: true })
    .filter(e => e.isDirectory() && e.name !== '_shared' && fs.existsSync(path.join(FN_DIR, e.name, 'index.ts')))
    .map(e => e.name).sort();
}

function closure(slug) {
  const deps = functionDependencies(slug, FN_DIR);
  return new Set([`supabase/functions/${slug}/`, ...[...deps.shared, ...deps.local].map(r => `supabase/functions/${r}`)]);
}

function configVerifyJwt(slug) {
  const text = fs.readFileSync(path.join(ROOT, 'supabase', 'config.toml'), 'utf8');
  const start = text.indexOf(`[functions.${slug}]`);
  if (start < 0) return null;
  const rest = text.slice(start + 1);
  const next = rest.search(/^\[/m);
  const block = next < 0 ? rest : rest.slice(0, next);
  const m = block.match(/^verify_jwt\s*=\s*(true|false)\s*$/m);
  return m ? m[1] === 'true' : null;
}

function projectRef() {
  const text = fs.readFileSync(path.join(ROOT, 'supabase', 'config.toml'), 'utf8');
  const m = text.match(/^project_id\s*=\s*"([a-z0-9]{20})"/m);
  if (!m) throw new Error('no 20-character project_id in supabase/config.toml');
  return m[1];
}

function redact(s) {
  let out = String(s || '');
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (token) out = out.split(token).join('***');
  try { out = out.split(projectRef()).join('<project>'); } catch (e) { /* no ref: nothing to hide */ }
  return out;
}

function fail(msg) {
  console.error(`ERROR: ${msg}`);
  process.exit(1);
}

// ---- BOM ----------------------------------------------------------------------

function bomCheck() {
  const hits = [];
  const walk = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        const fd = fs.openSync(p, 'r');
        const buf = Buffer.alloc(3);
        const n = fs.readSync(fd, buf, 0, 3, 0);
        fs.closeSync(fd);
        if (n === 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) hits.push(path.relative(ROOT, p));
      }
    }
  };
  walk(FN_DIR);
  if (hits.length) {
    console.error('Byte-order mark at the start of:');
    for (const h of hits) console.error(`  ${h}`);
    fail('strip the three leading bytes (never re-pin a fingerprint to them); see CLAUDE.md');
  }
  console.log('BOM check: no file under supabase/functions starts with a byte-order mark.');
}

// ---- selection ----------------------------------------------------------------

function selectAuto(sha) {
  const before = String(process.env.CI_COMMIT_BEFORE_SHA || '');
  if (!/^[0-9a-f]{40}$/.test(before) || /^0+$/.test(before)) {
    fail('this push has no previous commit to compare with; run the manual job with FUNCTIONS instead');
  }
  const changed = git(['diff', '--name-status', '--no-renames', before, sha]).split('\n').filter(Boolean)
    .map(l => { const [st, ...p] = l.split('\t'); return { status: st[0], path: p.join('\t') }; });
  const files = changed.map(c => c.path);
  const picked = slugs().filter(slug => {
    const cl = closure(slug);
    return files.some(f => cl.has(f) || f.startsWith(`supabase/functions/${slug}/`));
  });
  // A merge that adds a migration holds its functions (same rule as the GitHub lane),
  // unless the migration says the functions cope without it.
  const added = changed.filter(c => c.status === 'A' && /^(supabase\/)?migrations\/.*\.sql$/i.test(c.path) && !/\.rollback\.sql$/i.test(c.path));
  const unmarked = added.filter(c => !/^--\s*ef-auto-deploy:\s*functions-cope-without-this\s*$/m.test(
    git(['show', `${sha}:${c.path}`]).split('\n').slice(0, 40).join('\n')));
  return { picked, before, migrationHold: unmarked.map(c => c.path) };
}

function selectManual() {
  // The project forbids user-defined CI variables (pipeline variables minimum role:
  // no one), so the usual source is the committed request file; FUNCTIONS wins
  // only where variables are allowed.
  let raw = String(process.env.FUNCTIONS || '').trim();
  let source = 'FUNCTIONS';
  if (!raw && fs.existsSync(REQUEST_FILE)) {
    raw = fs.readFileSync(REQUEST_FILE, 'utf8').split('\n').map(l => l.replace(/#.*/, '').trim()).filter(Boolean).join(' ');
    source = path.relative(ROOT, REQUEST_FILE);
  }
  if (!raw) fail(`no functions named: list them in ${path.relative(ROOT, REQUEST_FILE)} (one per line) and merge, or set FUNCTIONS`);
  console.log(`Manual list from ${source}.`);
  const list = [...new Set(raw.split(/[\s,]+/).filter(Boolean))];
  const known = new Set(slugs());
  const bad = list.filter(s => !/^[a-z0-9][a-z0-9-]*$/.test(s) || !known.has(s));
  if (bad.length) fail(`unknown function name(s): ${bad.join(', ')}`);
  return { picked: list.sort(), before: null, migrationHold: [] };
}

// ---- live reads (read-only Management API, via ef-fingerprint.js) ------------

function fingerprints(sha, list, live) {
  const args = [path.join(ROOT, 'scripts', 'ef-fingerprint.js'), sha, `--slugs=${list.join(',')}`, '--format=json'];
  if (!live) args.push('--expected-only');
  const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, env: process.env });
  let parsed;
  try { parsed = JSON.parse(r.stdout); } catch (e) {
    fail(`fingerprint read failed: ${redact((r.stderr || '').trim().split('\n').pop())}`);
  }
  return new Map(parsed.results.map(row => [row.slug, row]));
}

function recentMainCommits(sha) {
  return git(['log', '--format=%H', `-n${DRIFT_WINDOW}`, sha, '--', 'supabase/functions']).split('\n').filter(Boolean);
}

// ---- deploy -------------------------------------------------------------------

function deploy(slug, ref) {
  const version = process.env.SUPABASE_CLI_VERSION;
  if (!/^\d+\.\d+\.\d+$/.test(String(version || ''))) fail('SUPABASE_CLI_VERSION must be an exact version');
  const r = spawnSync('npx', ['--yes', `supabase@${version}`, 'functions', 'deploy', slug,
    '--project-ref', ref, '--no-verify-jwt', '--use-api'], { cwd: ROOT, encoding: 'utf8', env: process.env, maxBuffer: 64 * 1024 * 1024 });
  const out = redact(`${r.stdout || ''}${r.stderr || ''}`).trim();
  if (out) console.log(out.split('\n').map(l => `    ${l}`).join('\n'));
  return r.status === 0;
}

function main() {
  const [mode, ...rest] = process.argv.slice(2);
  const planOnly = rest.includes('--plan-only');
  if (mode === 'bom-check') return bomCheck();
  if (mode !== 'auto' && mode !== 'manual') fail('mode must be bom-check, auto or manual');

  bomCheck();
  const sha = String(process.env.CI_COMMIT_SHA || git(['rev-parse', 'HEAD']).trim());
  const { picked, migrationHold } = mode === 'auto' ? selectAuto(sha) : selectManual();
  console.log(`Mode: ${mode}. Commit: ${sha.slice(0, 12)}. Functions considered: ${picked.length ? picked.join(', ') : 'none'}`);

  const refused = picked.filter(s => refusal(s, mode));
  for (const s of refused) console.log(`REFUSED ${s}: ${refusal(s, mode)}`);
  if (mode === 'manual' && refused.length) fail('the list names function(s) this lane refuses (above); nothing was deployed');

  let candidates = picked.filter(s => !refusal(s, mode));
  if (migrationHold.length && candidates.length) {
    for (const s of candidates) console.log(`HELD ${s}: this push adds migration(s) ${migrationHold.join(', ')} without the cope marker. Apply them, then run the manual job with FUNCTIONS.`);
    fail('held for a migration');
  }
  if (!candidates.length) {
    console.log('Nothing to deploy.');
    // A changed Section 4 function needs a person; frozen/retired ones are only a warning.
    if (refused.some(s => F27_LANE.includes(s))) fail('a Section 4 function changed; it is not deployed by this lane');
    return;
  }
  if (planOnly) { console.log(`Plan only: would gate and deploy ${candidates.join(', ')}`); return; }
  if (!String(process.env.SUPABASE_ACCESS_TOKEN || '').trim()) {
    fail('SUPABASE_ACCESS_TOKEN is not available; this job only gets it on the protected main branch');
  }

  // Gate on live state, read only.
  const ref = projectRef();
  const live = fingerprints(sha, candidates, true);
  const history = recentMainCommits(sha);
  const past = history.map(c => fingerprints(c, candidates.filter(s => {
    try { git(['cat-file', '-e', `${c}:supabase/functions/${s}/index.ts`]); return true; } catch (e) { return false; }
  }), false));
  const held = [];
  const toDeploy = [];
  for (const s of candidates) {
    const row = live.get(s);
    const absent = row && /absent from the live function list/.test(String(row.error || ''));
    if (!row || (row.result === 'ERROR')) { held.push([s, `live read failed: ${redact(row && row.error)}`]); continue; }
    if (absent) {
      if (configVerifyJwt(s) !== false) { held.push([s, 'new function without verify_jwt = false in supabase/config.toml']); continue; }
      toDeploy.push([s, 'new']); continue;
    }
    if (row.verify_jwt !== false) { held.push([s, `live verify_jwt is ${row.verify_jwt}; this lane deploys JWT-off functions only`]); continue; }
    if (configVerifyJwt(s) === true) { held.push([s, 'supabase/config.toml says verify_jwt = true but live is false; deploy by hand after review']); continue; }
    if (row.live_fingerprint === row.expected_fingerprint) { console.log(`ALREADY LIVE ${s} (v${row.version})`); continue; }
    const known = past.some(m => m.get(s) && m.get(s).expected_fingerprint === row.live_fingerprint);
    if (!known && mode === 'manual') {
      // A person named this function on purpose (docs/ops/EF_AUTO_DEPLOY.md: a manual run skips the drift guard).
      console.log(`DRIFT ${s}: live v${row.version} is not any of the last ${DRIFT_WINDOW} main versions of this function; manual run, deploying over it on purpose.`);
    } else if (!known) {
      held.push([s, `DRIFT: live v${row.version} is not any of the last ${DRIFT_WINDOW} main versions of this function; it may hold unmerged work. Not overwritten.`]);
      continue;
    }
    toDeploy.push([s, known ? `live v${row.version} is a main version` : `live v${row.version} is not a recent main version; manual run, on purpose`]);
  }
  for (const [s, why] of held) console.log(`HELD ${s}: ${why}`);

  const deployed = [];
  for (const [s, why] of toDeploy) {
    console.log(`DEPLOY ${s} (${why}) --no-verify-jwt`);
    if (!deploy(s, ref)) { console.log(`FAILED ${s}; stopping, nothing after it is deployed`); break; }
    deployed.push(s);
  }

  let attestOk = true;
  if (deployed.length) {
    const after = fingerprints(sha, deployed, true);
    for (const s of deployed) {
      const r = after.get(s);
      const ok = r && r.result === 'PASS';
      if (!ok) attestOk = false;
      console.log(`ATTEST ${s}: ${ok ? 'PASS' : 'FAIL'} v${r && r.version} verify_jwt=${r && r.verify_jwt} source=${String(r && r.live_fingerprint || '-').slice(0, 12)}`);
    }
  }
  if (held.length || deployed.length !== toDeploy.length || !attestOk) fail('see HELD / FAILED / ATTEST lines above');
  if (refused.some(s => F27_LANE.includes(s))) fail('a Section 4 function changed; it is not deployed by this lane');
}

main();

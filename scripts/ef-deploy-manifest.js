'use strict';

/*
 * Generate the Edge Function deploy-ownership manifest from repository truth.
 *
 * Usage:
 *   node scripts/ef-deploy-manifest.js
 *   node scripts/ef-deploy-manifest.js --check
 *   node scripts/ef-deploy-manifest.js --stdout
 *
 * The generator reads function entrypoints and the workflows that can deploy
 * them. It never contacts Supabase or any other external service. Its only
 * write is docs/ops/EF_DEPLOY_MANIFEST.md in the default mode.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const FUNCTIONS_ROOT = path.join(ROOT, 'supabase', 'functions');
const WORKFLOWS_ROOT = path.join(ROOT, '.github', 'workflows');
const OUTPUT_FILE = path.join(ROOT, 'docs', 'ops', 'EF_DEPLOY_MANIFEST.md');

// The merge lane deploys from a planned list, not a literal one: its slugs are
// every function scripts/ef-auto-deploy-plan.js does not keep manual or route
// through the Section 4 lane.
const AUTO_WORKFLOW = Object.freeze({
  id: 'deploy-on-merge',
  file: '.github/workflows/deploy-edge-functions-on-merge.yml',
});

const WORKFLOWS = Object.freeze([
  Object.freeze({
    id: 'deploy-f27-section4',
    file: '.github/workflows/deploy-f27-section4-closures.yml',
  }),
  Object.freeze({
    id: 'deploy-onboarding',
    file: '.github/workflows/deploy-onboarding-edge-functions.yml',
  }),
  Object.freeze({
    id: 'deploy-single-function',
    file: '.github/workflows/deploy-single-function.yml',
  }),
  Object.freeze({
    id: 'deploy-pto',
    file: '.github/workflows/deploy-pto-edge-functions.yml',
  }),
  Object.freeze({
    id: 'deploy-thumbnail',
    file: '.github/workflows/deploy-thumbnail-edge-functions.yml',
  }),
  Object.freeze({
    id: 'deploy-client-review-link',
    file: '.github/workflows/deploy-client-review-link.yml',
  }),
  Object.freeze({
    id: 'deploy-hiring-applications',
    file: '.github/workflows/deploy-hiring-applications.yml',
  }),
  Object.freeze({
    id: 'deploy-hiring-automation',
    file: '.github/workflows/deploy-hiring-automation.yml',
  }),
  Object.freeze({
    id: 'deploy-description-image-upload',
    file: '.github/workflows/deploy-description-image-upload.yml',
  }),
]);

// These two functions retain the existing pinned onboarding release path
// because production-write must precede its comment/archive readers. F27
// Section 4 has a separately confirmed exact-four path. Every other duplicate
// deploy owner remains a generator error.
const REVIEWED_MULTI_OWNER = Object.freeze({
  'production-write': Object.freeze(['deploy-f27-section4', 'deploy-onboarding']),
  // notify also has the one-function exact-SHA lane, so it can ship without
  // redeploying the Track-B write/read set.
  notify: Object.freeze(['deploy-single-function', 'deploy-onboarding']),
});

const DELIBERATE_MANUAL = Object.freeze({
  'calendar-upsert': 'FROZEN: the repo source is never deployed (it re-gates client links). The lane that did this (download the LIVE function, add the one auto-posted line, deploy that copy with --no-verify-jwt, verify by hash, roll back on failure; OPEN_REPAIRS 402) was deleted on 2026-12-14, so there is no CI route: do it by hand with scripts/calendar-upsert-live-delta.js directory modes, following the lane in git history (commit 4e523b87).',
  'client-token-verify': 'Strict client-entry v1 is deliberate-manual: deploy and read back the exact reviewed function source before serving its matching browser caller; no runtime-flag change is part of this release.',
  'linear-outbound': 'RETIRED (B2 Slice 8, 2026-09-24): deleted live after the three-function Section 4 release (run 36023623936) was green; no deploy path. Source kept frozen as a contract-test reference until Slice 10.',
  'linear-inbound': 'RETIRED 2026-09-24 (B2 Slice 7): deleted from production and its dispatch lane removed. The source stays only as the frozen reference its contract tests read, until B2 Slice 10. Do not redeploy it except as the rollback in ROLLBACK.md.',
  'workload-plan': 'Live v2 deployed by operator from `fd3e0eaa` on 2026-07-20; future redeploys require `--no-verify-jwt` and exact-SHA fingerprint readback.',
  'write-diagnostics': 'WR-101 refusal-receipt endpoint is deliberate-manual: the first deploy is an exact-SHA operator release with `--no-verify-jwt` (it accepts unauthenticated browser refusal claims by design; operator actions keep their own runner-key check) and a fingerprint readback. It stays dormant, answering 503, until `WRITE_DIAGNOSTICS_ENABLED=true`, and its SQL owner must be applied first.',
});

function slash(value) {
  return value.split(path.sep).join('/');
}

function repoRelative(file) {
  return slash(path.relative(ROOT, file));
}

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch (_) {
    return false;
  }
}

function listFunctionSlugs() {
  const slugs = fs.readdirSync(FUNCTIONS_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== '_shared')
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  if (!slugs.length) throw new Error('found no deployable Edge Function directories');
  for (const slug of slugs) {
    if (!isFile(path.join(FUNCTIONS_ROOT, slug, 'index.ts'))) {
      throw new Error(`function directory is missing index.ts: supabase/functions/${slug}`);
    }
  }
  return slugs;
}

function localImportSpecifiers(file) {
  const source = fs.readFileSync(file, 'utf8');
  const specifiers = [];
  const pattern = /\bfrom\s*["']([^"']+)["']|\bimport\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    const specifier = match[1] || match[2] || match[3];
    if (specifier.startsWith('.')) specifiers.push(specifier);
  }
  return Array.from(new Set(specifiers)).sort((a, b) => a.localeCompare(b));
}

function resolveLocalImport(fromFile, specifier, functionsRoot = FUNCTIONS_ROOT) {
  const base = path.resolve(path.dirname(fromFile), specifier);
  const functionsRelative = path.relative(functionsRoot, base);
  if (functionsRelative === '..' || functionsRelative.startsWith(`..${path.sep}`)) {
    throw new Error(`${repoRelative(fromFile)} imports outside supabase/functions: ${specifier}`);
  }

  const candidates = [
    base,
    `${base}.ts`,
    `${base}.js`,
    `${base}.mjs`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.js'),
    path.join(base, 'index.mjs'),
  ];
  const resolved = candidates.find(isFile);
  if (!resolved) {
    throw new Error(`cannot resolve ${specifier} imported by ${repoRelative(fromFile)}`);
  }
  return resolved;
}

// functionsRoot defaults to this checkout; scripts/ef-auto-deploy-plan.js
// passes another checkout's supabase/functions for its history dry run.
function functionDependencies(slug, functionsRoot = FUNCTIONS_ROOT) {
  const entrypoint = path.join(functionsRoot, slug, 'index.ts');
  const visited = new Set([entrypoint]);
  const pending = [entrypoint];

  while (pending.length) {
    const current = pending.pop();
    for (const specifier of localImportSpecifiers(current)) {
      const dependency = resolveLocalImport(current, specifier, functionsRoot);
      if (visited.has(dependency)) continue;
      visited.add(dependency);
      pending.push(dependency);
    }
  }

  const shared = [];
  const local = [];
  for (const dependency of visited) {
    if (dependency === entrypoint) continue;
    const relative = slash(path.relative(functionsRoot, dependency));
    if (relative.startsWith('_shared/')) shared.push(relative);
    else local.push(relative);
  }
  shared.sort((a, b) => a.localeCompare(b));
  local.sort((a, b) => a.localeCompare(b));
  return { shared, local };
}

function workflowStepBlocks(source) {
  const lines = source.split(/\r?\n/);
  const starts = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (/^ {6}- (?:name|uses):/.test(lines[index])) starts.push(index);
  }
  return starts.map((start, index) => {
    const end = index + 1 < starts.length ? starts[index + 1] : lines.length;
    return lines.slice(start, end).join('\n');
  });
}

function deployedSlugsFromStep(step) {
  if (!/\bsupabase\s+functions\s+deploy\b/.test(step)) return [];

  const found = [];
  const loopPattern = /for\s+fn\s+in\s+([^;\r\n]+);\s*do/g;
  let loop;
  while ((loop = loopPattern.exec(step)) !== null) {
    found.push(...loop[1].trim().split(/\s+/).filter(Boolean));
  }

  const literalPattern = /\bsupabase\s+functions\s+deploy\s+["']?([a-z0-9][a-z0-9-]*)["']?/g;
  let literal;
  while ((literal = literalPattern.exec(step)) !== null) found.push(literal[1]);

  if (!found.length) {
    throw new Error('found an unrecognized `supabase functions deploy` command in a deploy workflow');
  }
  return Array.from(new Set(found));
}

function inspectAutoWorkflow(slugs) {
  const { F27_LANE, MANUAL_ONLY } = require('./ef-auto-deploy-plan');
  const source = fs.readFileSync(path.join(ROOT, AUTO_WORKFLOW.file), 'utf8');
  if (!/^  push:\n    branches: \[main\]/m.test(source) || !/^  workflow_dispatch:/m.test(source)) {
    throw new Error(`${AUTO_WORKFLOW.file} must run on a push to main and on workflow_dispatch`);
  }
  const deploys = source.match(/\bsupabase\s+functions\s+deploy\s+[^\n]*/g) || [];
  if (deploys.length !== 1 || !deploys[0].startsWith('supabase functions deploy "$unit" ') || !deploys[0].includes('--no-verify-jwt')) {
    throw new Error(`${AUTO_WORKFLOW.file} must deploy exactly one planned unit at a time, JWT off`);
  }
  // Defense in depth in the YAML itself: the Section 4 three and every manual
  // function are refused by name before any deploy command.
  const refusal = source.match(/^ {14}([a-z0-9|-]+)\)\n {16}# Defense in depth/m);
  const refused = new Set(refusal ? refusal[1].split('|') : []);
  for (const slug of [...F27_LANE, ...Object.keys(MANUAL_ONLY)]) {
    if (!refused.has(slug)) throw new Error(`${AUTO_WORKFLOW.file} does not refuse ${slug} by name`);
  }
  return slugs.filter(slug => !F27_LANE.includes(slug) && !MANUAL_ONLY[slug]);
}

function inspectDeployWorkflows(slugs) {
  const knownWorkflowFiles = new Set([...WORKFLOWS.map((workflow) => workflow.file), AUTO_WORKFLOW.file]);
  for (const entry of fs.readdirSync(WORKFLOWS_ROOT, { withFileTypes: true })) {
    if (!entry.isFile() || !/\.ya?ml$/i.test(entry.name)) continue;
    const file = path.join(WORKFLOWS_ROOT, entry.name);
    const source = fs.readFileSync(file, 'utf8');
    if (!/\bsupabase\s+functions\s+deploy\b/.test(source)) continue;
    const relative = repoRelative(file);
    if (!knownWorkflowFiles.has(relative)) {
      throw new Error(`unmapped Edge Function deploy workflow: ${relative}`);
    }
  }

  const owners = new Map();
  const slugSet = new Set(slugs);
  for (const workflow of WORKFLOWS) {
    const file = path.join(ROOT, workflow.file);
    const source = fs.readFileSync(file, 'utf8');
    const hasPush = /^  push:/m.test(source);
    const hasDispatch = /^  workflow_dispatch:/m.test(source);
    let deployStepCount = 0;

    for (const step of workflowStepBlocks(source)) {
      const deployedSlugs = deployedSlugsFromStep(step);
      if (!deployedSlugs.length) continue;
      deployStepCount += 1;
      const dispatchOnly = /^ {8}if:\s*github\.event_name\s*==\s*['"]workflow_dispatch['"](?:\s*&&\s*inputs\.[a-z_]+\s*==\s*['"][^'"]+['"])?\s*$/m.test(step);
      if (dispatchOnly && !hasDispatch) {
        throw new Error(`${workflow.file} has a dispatch-only deploy step without workflow_dispatch`);
      }
      const deployPath = dispatchOnly
        ? 'workflow_dispatch only (pinned SHA guard)'
        : hasPush && hasDispatch
          ? 'main push + workflow_dispatch'
          : hasPush
            ? 'main push'
            : hasDispatch
              ? 'workflow_dispatch'
              : 'unreachable';

      for (const slug of deployedSlugs) {
        if (!slugSet.has(slug)) {
          throw new Error(`${workflow.file} deploys unknown function slug: ${slug}`);
        }
        if (hasPush && !dispatchOnly && ['production-write', 'deliverable-write', 'batch-write'].includes(slug)) {
          throw new Error(`${workflow.file} could deploy ${slug} on a push; only the Section 4 lane may deploy it`);
        }
        if (hasPush && !dispatchOnly) {
          const sourcePath = `supabase/functions/${slug}/**`;
          if (!source.includes(sourcePath)) {
            throw new Error(`${workflow.file} auto-deploys ${slug} without push path ${sourcePath}`);
          }
        }
        if (!owners.has(slug)) owners.set(slug, []);
        // One workflow is one owner, however many of its steps deploy the slug
        // (calendar-upsert-live-delta deploys once and, on failure, rolls back).
        if (!owners.get(slug).some(row => row.workflow === workflow.id)) {
          owners.get(slug).push({ workflow: workflow.id, deployPath });
        }
      }
    }

    if (!deployStepCount) {
      throw new Error(`${workflow.file} contains no recognized Edge Function deploy step`);
    }
  }
  for (const [slug, ownerRows] of owners) {
    if (ownerRows.length < 2) continue;
    const actual = ownerRows.map(row => row.workflow).sort();
    const expected = [...(REVIEWED_MULTI_OWNER[slug] || [])].sort();
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(`${slug} has an unreviewed multiple-workflow deploy owner set`);
    }
  }
  for (const [slug, expectedOwners] of Object.entries(REVIEWED_MULTI_OWNER)) {
    const actual = (owners.get(slug) || []).map(row => row.workflow).sort();
    const expected = [...expectedOwners].sort();
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(`${slug} is missing its exact reviewed multiple-workflow deploy owner set`);
    }
  }
  return { owners, auto: new Set(inspectAutoWorkflow(slugs)) };
}

function markdownCodeList(values) {
  if (!values.length) return '-';
  return values.map((value) => `\`${value}\``).join('<br>');
}

function workflowLink(id) {
  const workflow = [...WORKFLOWS, AUTO_WORKFLOW].find((candidate) => candidate.id === id);
  if (!workflow) return 'NONE';
  return `[${id}](../../${workflow.file})`;
}

function generateManifest() {
  const slugs = listFunctionSlugs();
  const { owners, auto } = inspectDeployWorkflows(slugs);
  const f27 = ['production-write', 'deliverable-write', 'batch-write'];
  const rows = slugs.map((slug) => {
    const dependencies = functionDependencies(slug);
    const manualRows = owners.get(slug) || [];
    const ownerRows = auto.has(slug)
      ? [{ workflow: AUTO_WORKFLOW.id, deployPath: 'main push (auto, in order)' }, ...manualRows]
      : manualRows;
    let deployPath;
    if (ownerRows.length) {
      deployPath = ownerRows.map(owner => owner.deployPath).join('<br>');
      if (f27.includes(slug)) deployPath += '<br>dispatched on merge by deploy-on-merge (the lane captures the rollback bundle itself)';
      // A deliberate-manual note still binds a lane that can deploy the slug.
      if (DELIBERATE_MANUAL[slug]) deployPath += `<br>**Manual release note:** ${DELIBERATE_MANUAL[slug]}`;
    } else if (DELIBERATE_MANUAL[slug]) {
      deployPath = `**NO CI DEPLOY PATH - DELIBERATE-MANUAL.** ${DELIBERATE_MANUAL[slug]}`;
    } else {
      deployPath = '**NO CI DEPLOY PATH.**';
    }
    return {
      slug,
      workflow: ownerRows.length
        ? ownerRows.map(owner => workflowLink(owner.workflow)).join('<br>')
        : 'NONE',
      deployPath,
      deliberateManual: Boolean(DELIBERATE_MANUAL[slug]),
      shared: dependencies.shared,
      local: dependencies.local,
    };
  });

  const pushCount = rows.filter((row) => row.deployPath.startsWith('main push') || f27.includes(row.slug)).length;
  const dispatchOnlyCount = rows.filter((row) => row.deployPath.startsWith('workflow_dispatch only')).length;
  const noCiCount = rows.filter((row) => row.workflow === 'NONE').length;
  const deliberateManualCount = rows.filter((row) => row.deliberateManual).length;

  const lines = [
    '# Edge Function Deploy Manifest',
    '',
    '> Generated by `node scripts/ef-deploy-manifest.js`. Do not hand-edit; rerun the generator after changing an Edge Function, its relative imports, or a deploy workflow.',
    '',
    'This inventory treats each `supabase/functions/<slug>/index.ts` directory as one deployable Edge Function. Workflow ownership comes from actual `supabase functions deploy` commands in the repository. Dependency columns are the transitive static relative imports reachable from each `index.ts`; external `npm:` and HTTP imports are excluded.',
    '',
    'A workflow-dispatch-only entry has a CI deploy path but never deploys from a merge/push. `NO CI DEPLOY PATH` means no GitHub Actions workflow in this repository invokes a deploy for that slug; it does not by itself assert the live deployment state.',
    '',
    '## Coverage summary',
    '',
    '| Coverage | Count |',
    '| --- | ---: |',
    `| Deployable function slugs | ${rows.length} |`,
    `| Main-push plus manual-dispatch paths | ${pushCount} |`,
    `| Manual-dispatch-only paths | ${dispatchOnlyCount} |`,
    `| No CI deploy path | ${noCiCount} |`,
    `| Deliberate-manual subset of no-CI paths | ${deliberateManualCount} |`,
    '',
    '## Per-function ownership and dependencies',
    '',
    '| Function slug | Owning deploy workflow(s) | Deploy path(s) | `_shared` dependencies | Slug-local dependencies |',
    '| --- | --- | --- | --- | --- |',
  ];

  for (const row of rows) {
    lines.push(
      `| \`${row.slug}\` | ${row.workflow} | ${row.deployPath} | ${markdownCodeList(row.shared)} | ${markdownCodeList(row.local)} |`,
    );
  }

  lines.push(
    '',
    '## Regeneration',
    '',
    'Run `node scripts/ef-deploy-manifest.js` to regenerate this file, or `node scripts/ef-deploy-manifest.js --check` to fail when the committed manifest is stale. The generator is repository-local: it does not call Supabase, deploy functions, or modify live state.',
    '',
  );

  return {
    markdown: `${lines.join('\n')}`,
    counts: {
      slugs: rows.length,
      push: pushCount,
      dispatchOnly: dispatchOnlyCount,
      noCi: noCiCount,
      deliberateManual: deliberateManualCount,
    },
  };
}

function parseMode(argv) {
  const allowed = new Set(['--check', '--stdout']);
  for (const arg of argv) {
    if (!allowed.has(arg)) throw new Error(`unexpected argument: ${arg}`);
  }
  if (argv.includes('--check') && argv.includes('--stdout')) {
    throw new Error('--check and --stdout are mutually exclusive');
  }
  if (argv.includes('--check')) return 'check';
  if (argv.includes('--stdout')) return 'stdout';
  return 'write';
}

function printCounts(prefix, counts) {
  process.stderr.write(`${prefix}\n`);
  process.stderr.write(`Deployable slugs: ${counts.slugs}\n`);
  process.stderr.write(`Main-push plus manual paths: ${counts.push}\n`);
  process.stderr.write(`Manual-dispatch-only paths: ${counts.dispatchOnly}\n`);
  process.stderr.write(`No CI deploy path: ${counts.noCi}\n`);
  process.stderr.write(`Deliberate-manual exceptions: ${counts.deliberateManual}\n`);
}

function main() {
  const mode = parseMode(process.argv.slice(2));
  const generated = generateManifest();

  if (mode === 'stdout') {
    process.stdout.write(generated.markdown);
    printCounts('Generated manifest on stdout.', generated.counts);
    return;
  }

  if (mode === 'check') {
    const current = isFile(OUTPUT_FILE) ? fs.readFileSync(OUTPUT_FILE, 'utf8') : '';
    if (current !== generated.markdown) {
      throw new Error(`${repoRelative(OUTPUT_FILE)} is stale; run node scripts/ef-deploy-manifest.js`);
    }
    printCounts(`Verified ${repoRelative(OUTPUT_FILE)}.`, generated.counts);
    return;
  }

  fs.writeFileSync(OUTPUT_FILE, generated.markdown, 'utf8');
  printCounts(`Wrote ${repoRelative(OUTPUT_FILE)}.`, generated.counts);
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`ef-deploy-manifest: ${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = { listFunctionSlugs, functionDependencies, generateManifest };

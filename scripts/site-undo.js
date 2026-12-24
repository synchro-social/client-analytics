#!/usr/bin/env node
'use strict';
/*
 * site-undo.js -- put an earlier release of the page back, within seconds and without a build.
 *
 * Cloudflare Pages keeps every release of the last 30 days (and always the newest 100). This makes one of them the
 * live one again. Only the page goes back: Edge Functions and the database stay as they are.
 * Button and runbook: .github/workflows/syncview-undo.yml, docs/ops/HOW_WE_SHIP.md "Undo".
 *
 *   node scripts/site-undo.js [--to=previous|<commit>] [--check] [--project=syncview]
 *
 *   --to=previous  (the default) the release before the one that is live now
 *   --to=<commit>  the release of that commit, 7 to 40 characters; an earlier or a later one
 *   --check        say what would happen and change nothing
 *
 * The next publish of main replaces the undone page, so the merge that caused the trouble is reverted as well.
 * Env: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, never printed.
 */
const API = 'https://api.cloudflare.com/client/v4';
const SITE = 'https://syncview.synchrosocial.com';
const PAGES_TO_READ = 6; // 25 releases a page

const sleep = ms => new Promise(r => setTimeout(r, ms));
const commitOf = d => String((d && d.deployment_trigger && d.deployment_trigger.metadata && d.deployment_trigger.metadata.commit_hash) || '');
const nameOf = d => `${commitOf(d).slice(0, 12) || 'no commit'} (published ${String(d.created_on || '').slice(0, 16).replace('T', ' ')} UTC)`;

// The release to put back. `releases` is Cloudflare's list, newest first; `liveId` is the one that is served now, which
// after an earlier undo is not the newest.
function pickRelease(releases, liveId, to) {
  const usable = releases.filter(d => d.environment === 'production' && !d.is_skipped && d.latest_stage && d.latest_stage.status === 'success');
  const live = usable.findIndex(d => d.id === liveId);
  if (live === -1) throw new Error('the live release is not in the list, so "previous" and "already live" cannot be told');
  if (to === 'previous') {
    const target = usable.slice(live + 1).find(d => commitOf(d) !== commitOf(usable[live]));
    if (!target) throw new Error('there is no earlier release to go back to');
    return { live: usable[live], target };
  }
  if (!/^[0-9a-f]{7,40}$/.test(to)) throw new Error('--to must be "previous" or a commit of 7 to 40 characters');
  const matches = usable.filter(d => commitOf(d).startsWith(to));
  if (!matches.length) throw new Error(`no release of commit ${to} is kept`);
  if (new Set(matches.map(commitOf)).size > 1) throw new Error(`more than one commit starts with ${to}; give more characters`);
  if (matches.some(d => d.id === liveId)) throw new Error(`commit ${to} is already the live release`);
  return { live: usable[live], target: matches[0] };
}

async function undo({ to = 'previous', check = false, project = 'syncview', token, account, fetchImpl = fetch, wait = sleep, log = console.log }) {
  const base = `${API}/accounts/${account}/pages/projects/${project}`;
  const call = async (method, path) => {
    const r = await fetchImpl(base + path, { method, headers: { Authorization: `Bearer ${token}` } });
    let j = null;
    try { j = await r.json(); } catch (e) { /* reported below */ }
    if (r.ok && j && j.success) return j.result;
    const why = j && Array.isArray(j.errors) ? j.errors.map(e => `${e.code}: ${e.message}`).join('; ') : 'no details';
    throw new Error(`Cloudflare answered ${r.status} (${why})`);
  };
  const liveId = async () => { const p = await call('GET', ''); return p.canonical_deployment && p.canonical_deployment.id; };
  const build = async address => {
    try { const r = await fetchImpl(`${address}/version.json?undo=${Date.now()}`, { cache: 'no-store' }); return r.ok ? String((await r.json()).build || '') : ''; } catch (e) { return ''; }
  };

  const releases = [];
  for (let page = 1; page <= PAGES_TO_READ; page++) {
    const part = await call('GET', `/deployments?env=production&per_page=25&page=${page}`);
    releases.push(...part);
    if (part.length < 25) break;
  }
  const { live, target } = pickRelease(releases, await liveId(), to);
  log(`Live now: ${nameOf(live)}`);
  log(`${check ? 'Would put back' : 'Putting back'}: ${nameOf(target)}`);
  // Read before the change: a release whose own address does not answer is not one to put in front of clients.
  const want = await build(target.url);
  if (!want) throw new Error('that release does not answer on its own address, so nothing was changed');
  if (check) return { live, target, done: false };

  await call('POST', `/deployments/${target.id}/rollback`);
  for (let attempt = 1; attempt <= 8; attempt++) {
    if (await liveId() === target.id && await build(SITE) === want) {
      log(`Done: ${SITE} serves ${commitOf(target).slice(0, 12)} again.`);
      log('Now revert the merge that caused the trouble: the next publish of main replaces this page.');
      return { live, target, done: true };
    }
    await wait(attempt * 1500);
  }
  throw new Error('Cloudflare took the undo, but the real site does not answer with that release yet; open it and look');
}

module.exports = { pickRelease, undo };

if (require.main === module) {
  const opt = name => { const a = process.argv.find(x => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3).trim() : ''; };
  const token = String(process.env.CLOUDFLARE_API_TOKEN || '').trim();
  const account = String(process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  const redact = text => [token, account].filter(v => v.length >= 6).reduce((out, v) => out.split(v).join('***'), String(text));
  const run = token && account
    ? undo({ to: opt('to') || 'previous', check: process.argv.includes('--check'), project: opt('project') || 'syncview', token, account })
    : Promise.reject(new Error('CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are needed'));
  run.catch(e => { console.error(`ERROR: ${redact(e && e.message)}`); process.exit(1); });
}

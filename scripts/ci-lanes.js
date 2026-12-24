'use strict';
/*
 * Run several test commands side by side inside ONE CI job (session Express, 2026-10-19).
 *
 * GitHub gives the account 20 jobs at once, and the browser suites spend most of
 * their time waiting (a measured 128 s suite used 39 s of CPU), so a 4-CPU runner
 * can run three or four of them together. Packing them into one job gives a pull
 * request the same coverage with a third of the job-minutes.
 *
 * Usage (the commands arrive on stdin, one per line, `name|command`):
 *   node scripts/ci-lanes.js --lanes=3 <<'LANES'
 *   Dialogs stay open on a press that starts inside them|node test/dialog-backdrop-press-browser.js
 *   LANES
 *
 * What it guarantees:
 *   - every command runs, even after another one fails (one red run names every
 *     broken suite), and the job fails when any command failed;
 *   - the commands start in the order listed, so put the slowest first;
 *   - each command has its own TMPDIR, so two suites never share a temp file;
 *   - each command's output is printed as one collapsed group when it finishes (so
 *     the log of a failed one is whole), with a heartbeat while it runs;
 *   - the end of the log is a table of every command with its time and result;
 *   - a command that fails is tried once more (--retries=0 turns that off); it passes
 *     only if the second try passes, and the log names every command that needed it;
 *   - a line whose name starts with [night] is left out unless CI_DEEP=true, and the log
 *     lists what was left for the nightly run;
 *   - a cancelled job stops its children;
 *   - the end of the log names the runner's headroom while the commands ran: the
 *     lowest available memory, the peak use of /dev/shm and the peak load against
 *     the CPU count (OPEN_REPAIRS 698: two "browser died" reds were CPU timing
 *     races, not memory, and this line is the measurement that tells them apart).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

function parseLines(text) {
  const out = [];
  for (const raw of String(text).split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const at = line.indexOf('|');
    if (at < 1) throw new Error('lane line needs "name|command": ' + line);
    // A name that starts with [night] marks a slow walk that runs only in a deep run (the nightly run, a manual
    // run, or a change to saving, permissions, the database or the checks themselves): OPEN_REPAIRS 799.
    const name = line.slice(0, at).trim();
    const night = /^\[night\]\s+/.test(name);
    out.push({ name: night ? name.replace(/^\[night\]\s+/, '') : name, cmd: line.slice(at + 1).trim(), ...(night ? { night: true } : {}) });
  }
  return out;
}

// Samples the runner every few seconds while the commands run (Linux; elsewhere it reports what it can).
function readAvailMb() {
  try {
    const m = /MemAvailable:\s+(\d+) kB/.exec(fs.readFileSync('/proc/meminfo', 'utf8'));
    if (m) return Math.round(Number(m[1]) / 1024);
  } catch (e) { /* not Linux */ }
  return Math.round(os.freemem() / 1048576);
}
function readShmMb() {
  try { const st = fs.statfsSync('/dev/shm'); return Math.round(((st.blocks - st.bfree) * st.bsize) / 1048576); } catch (e) { return null; }
}
function startResourceSampler(everyMs) {
  const r = { totalMb: Math.round(os.totalmem() / 1048576), minAvailMb: Infinity, peakShmMb: null, peakLoad: 0, cpus: os.cpus().length, samples: 0 };
  const sample = () => {
    r.samples++;
    r.minAvailMb = Math.min(r.minAvailMb, readAvailMb());
    const shm = readShmMb();
    if (shm !== null) r.peakShmMb = Math.max(r.peakShmMb || 0, shm);
    r.peakLoad = Math.max(r.peakLoad, os.loadavg()[0]);
  };
  sample();
  const timer = setInterval(sample, everyMs || 3000);
  if (timer.unref) timer.unref();
  return { stop() { clearInterval(timer); sample(); return r; } };
}
function resourceLine(r) {
  return 'runner headroom: lowest available memory ' + r.minAvailMb + ' MB of ' + r.totalMb + ' MB (' + Math.round(100 * r.minAvailMb / r.totalMb) + '% free)'
    + (r.peakShmMb === null ? '' : ', /dev/shm peak ' + r.peakShmMb + ' MB')
    + ', peak 1-minute load ' + r.peakLoad.toFixed(2) + ' on ' + r.cpus + ' CPUs (' + r.samples + ' samples)';
}

function fmt(sec) { return sec >= 60 ? Math.floor(sec / 60) + ' min ' + String(Math.round(sec % 60)).padStart(2, '0') + ' s' : sec.toFixed(1) + ' s'; }

async function runLanes(items, opts) {
  const lanes = Math.max(1, Math.min(opts.lanes || 3, items.length || 1));
  const log = opts.log || (s => process.stdout.write(s + '\n'));
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-lanes-'));
  const results = [];
  const running = new Map();
  const children = new Set();
  let next = 0;
  let stopping = false;
  const t0 = Date.now();
  const sampler = startResourceSampler(opts.sampleMs);

  const beat = setInterval(() => {
    if (!running.size) return;
    const now = Date.now();
    log('... still running: ' + [...running].map(([n, t]) => n + ' (' + fmt((now - t) / 1000) + ')').join('; '));
  }, opts.heartbeatMs || 60000);

  function stop() {
    stopping = true;
    for (const c of children) { try { c.kill('SIGTERM'); } catch (e) { /* already gone */ } }
  }
  process.once('SIGTERM', () => { stop(); });
  process.once('SIGINT', () => { stop(); });

  async function worker(lane) {
    while (!stopping && next < items.length) {
      const idx = next++;
      const item = items[idx];
      const tmp = path.join(tmpRoot, 'job-' + idx);
      fs.mkdirSync(tmp, { recursive: true });
      const start = Date.now();
      running.set(item.name, start);
      const chunks = [];
      const once = () => new Promise(resolve => {
        const child = spawn('bash', ['-c', item.cmd], { env: Object.assign({}, process.env, { TMPDIR: tmp }), stdio: ['ignore', 'pipe', 'pipe'] });
        children.add(child);
        child.stdout.on('data', d => chunks.push(d));
        child.stderr.on('data', d => chunks.push(d));
        child.on('error', e => { chunks.push(Buffer.from(String(e) + '\n')); resolve(127); });
        child.on('close', (c, sig) => { children.delete(child); resolve(c === null ? (sig ? 128 : 1) : c); });
      });
      let code = await once();
      let tries = 1;
      let firstCode = 0;
      // A second try (owner, 2026-12-15, OPEN_REPAIRS 798): a command that fails is run once
      // more, by itself in its lane. It passes only if the second try passes, and the log and
      // the table say it needed two tries, so a suite that fails at random stays visible.
      while (code !== 0 && tries <= (opts.retries || 0) && !stopping) {
        firstCode = code;
        chunks.push(Buffer.from('\n--- try ' + tries + ' exited with code ' + code + '; trying once more ---\n'));
        fs.rmSync(tmp, { recursive: true, force: true });
        fs.mkdirSync(tmp, { recursive: true });
        tries++;
        code = await once();
      }
      running.delete(item.name);
      const sec = (Date.now() - start) / 1000;
      const r = { name: item.name, cmd: item.cmd, code, sec, lane, tries, firstCode };
      results[idx] = r;
      log('::group::' + (code === 0 ? 'PASS ' : 'FAIL ') + item.name + ' (' + fmt(sec) + ', lane ' + lane + (tries > 1 ? ', ' + tries + ' tries' : '') + ')');
      log('$ ' + item.cmd);
      log(Buffer.concat(chunks).toString('utf8').replace(/\s+$/, ''));
      log('::endgroup::');
      if (code !== 0) log('::error title=' + item.name.replace(/[,:\r\n]/g, ' ') + '::exited with code ' + code + (tries > 1 ? ' on both tries' : ''));
      else if (tries > 1) log('::warning title=' + item.name.replace(/[,:\r\n]/g, ' ') + '::passed only on its second try (first try exited with code ' + firstCode + ')');
    }
  }

  await Promise.all(Array.from({ length: lanes }, (_, i) => worker(i + 1)));
  clearInterval(beat);
  const resources = sampler.stop();
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) { /* best effort */ }
  const done = results.filter(Boolean);
  const failed = done.filter(r => r.code !== 0);
  const wall = (Date.now() - t0) / 1000;
  const serial = done.reduce((a, r) => a + r.sec, 0);
  const table = [
    '| Result | Time | Lane | Check |', '|---|---|---|---|',
    ...done.map(r => '| ' + (r.code === 0 ? (r.tries > 1 ? 'pass on try 2' : 'pass') : 'FAIL (' + r.code + ')') + ' | ' + fmt(r.sec) + ' | ' + r.lane + ' | ' + r.name.replace(/\|/g, '/') + ' |'),
  ];
  log('');
  log(done.length + ' of ' + items.length + ' commands ran in ' + fmt(wall) + ' on ' + lanes + ' lanes (' + fmt(serial) + ' if run one after another); ' + failed.length + ' failed');
  for (const r of done) log((r.code === 0 ? '  pass ' : '  FAIL ') + fmt(r.sec).padStart(9) + '  ' + r.name + (r.code === 0 && r.tries > 1 ? '  (second try)' : ''));
  log(resourceLine(resources));
  if (stopping) log('stopped early by a signal: ' + (items.length - done.length) + ' command(s) never started');
  if (opts.summaryFile) {
    try { fs.appendFileSync(opts.summaryFile, '### ' + (opts.title || 'Lanes') + ': ' + done.length + ' checks in ' + fmt(wall) + ' (' + fmt(serial) + ' one after another)\n\n' + table.join('\n') + '\n\n' + resourceLine(resources) + '\n\n'); } catch (e) { /* summary is optional */ }
  }
  return { results: done, failed, wall, serial, stopped: stopping, notStarted: items.length - done.length, resources };
}

module.exports = { parseLines, runLanes, fmt, resourceLine };

if (require.main === module) {
  const args = process.argv.slice(2);
  const get = k => { const a = args.find(x => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : null; };
  const lanes = Number(get('lanes') || 3);
  if (!(lanes >= 1 && lanes <= 8)) throw new Error('--lanes must be 1 to 8');
  const listed = parseLines(fs.readFileSync(0, 'utf8'));
  if (!listed.length) throw new Error('no commands on stdin');
  // CI_DEEP=true runs every line; anything else leaves the [night] lines for the nightly run and says so.
  const deep = process.env.CI_DEEP === 'true';
  const items = deep ? listed : listed.filter(i => !i.night);
  const left = listed.length - items.length;
  if (left) {
    console.log(left + ' slow check(s) left for the nightly run (they run on every deep run):');
    for (const i of listed.filter(x => x.night)) console.log('  night  ' + i.name);
    if (process.env.GITHUB_STEP_SUMMARY) { try { fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '_' + left + ' slow check(s) of this part run in the nightly run, not here._\n\n'); } catch (e) { /* optional */ } }
  }
  if (!items.length) { console.log('every check of this part runs in the nightly run'); process.exit(0); }
  // One more try for a failed command unless --retries=0 says otherwise.
  const retries = get('retries') === null ? 1 : Number(get('retries'));
  if (!(retries >= 0 && retries <= 1)) throw new Error('--retries must be 0 or 1');
  runLanes(items, { lanes, retries, title: get('title') || 'Checks', summaryFile: process.env.GITHUB_STEP_SUMMARY })
    // Exit only once the log is written: it goes down a pipe, and leaving at once cut its end off, the table of
    // results and the last checks' output with it (seen on every run of one part, 23 Dec 2026).
    .then(r => (r.failed.length || r.stopped ? 1 : 0), e => { console.error(e); return 2; })
    .then(code => process.stdout.write('', () => process.exit(code)));
}

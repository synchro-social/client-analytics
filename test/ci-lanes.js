'use strict';
/*
 * scripts/ci-lanes.js runs several browser suites side by side in one CI job
 * (session Express, 2026-10-19). What must hold: every command runs even after
 * one fails, the job fails when any did, commands really overlap, each gets its
 * own TMPDIR, the order listed is the order started, and the line format is strict.
 * Offline: only sleeps and echoes.
 */
const assert = require('assert/strict');
const path = require('path');
const { parseLines, runLanes } = require('../scripts/ci-lanes');
let checks = 0;
const ok = (c, m) => { assert(c, m); checks++; };

(async () => {
  const lines = parseLines('# comment\n\nOne|echo a | cat\nTwo: with colon|exit 3\n');
  ok(lines.length === 2 && lines[0].name === 'One' && lines[0].cmd === 'echo a | cat', 'a line is name|command and the command may hold pipes');
  ok(lines[1].name === 'Two: with colon', 'a name may hold a colon');
  assert.throws(() => parseLines('no separator here'), /name\|command/); checks++;

  const quiet = () => {};
  const t0 = Date.now();
  const r = await runLanes(parseLines('a|sleep 1\nb|sleep 1\nc|sleep 1'), { lanes: 3, log: quiet });
  const wall = (Date.now() - t0) / 1000;
  ok(r.failed.length === 0 && r.results.length === 3, 'three passing commands all pass');
  ok(wall < 2.4, 'three one-second commands on three lanes overlap (took ' + wall.toFixed(1) + ' s, serial would be 3 s)');

  const f = await runLanes(parseLines('bad|exit 3\ngood1|true\ngood2|true\ngood3|true'), { lanes: 1, log: quiet });
  ok(f.results.length === 4, 'a failure does not stop the commands after it');
  ok(f.failed.length === 1 && f.failed[0].name === 'bad' && f.failed[0].code === 3, 'the failed command and its exit code are reported');

  const out = [];
  const o = await runLanes(parseLines('first|echo FIRST\nsecond|echo SECOND'), { lanes: 1, log: s => out.push(s) });
  const text = out.join('\n');
  ok(text.indexOf('FIRST') < text.indexOf('SECOND'), 'commands start in the order listed');
  ok(/::group::PASS first/.test(text) && /::endgroup::/.test(text), 'each command prints as a collapsed group');
  ok(o.results[0].lane === 1, 'lane numbers start at 1');

  const t = await runLanes(parseLines('x|echo "$TMPDIR"\ny|echo "$TMPDIR"'), { lanes: 2, log: s => out.push(s) });
  const dirs = out.filter(s => /ci-lanes-.*job-\d/.test(s) && !s.startsWith('$'));
  ok(new Set(dirs).size === 2, 'every command gets its own TMPDIR');
  ok(t.failed.length === 0, 'the TMPDIR commands passed');

  const m = await runLanes(parseLines('nope|this-command-does-not-exist-xyz'), { lanes: 2, log: quiet });
  ok(m.failed.length === 1 && m.failed[0].code !== 0, 'a command that cannot start is a failure');

  // The headroom line (OPEN_REPAIRS 698): every run says how much memory, /dev/shm and CPU the commands left.
  const hr = [];
  const h = await runLanes(parseLines('a|sleep 0.3'), { lanes: 1, log: s => hr.push(s), sampleMs: 100 });
  const line = hr.find(s => s.startsWith('runner headroom:')) || '';
  ok(/lowest available memory \d+ MB of \d+ MB \(\d+% free\)/.test(line) && /peak 1-minute load [\d.]+ on \d+ CPUs/.test(line), 'the log ends with the runner headroom (' + line + ')');
  ok(h.resources && h.resources.samples >= 2 && h.resources.minAvailMb > 0 && h.resources.minAvailMb <= h.resources.totalMb, 'the headroom is sampled while the commands run');

  // One more try (OPEN_REPAIRS 798): off unless asked for; a second pass is a pass that says so; two failures fail.
  const os = require('os'), fs = require('fs');
  const mark = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ci-lanes-retry-')), 'seen');
  const flaky = 'if [ -e ' + mark + ' ]; then exit 0; else touch ' + mark + '; exit 7; fi';
  const n0 = await runLanes(parseLines('flaky|' + flaky), { lanes: 1, log: quiet });
  ok(n0.failed.length === 1 && n0.results[0].tries === 1, 'without retries a failed command is not run again');
  fs.rmSync(mark, { force: true });
  const rl = [];
  const n1 = await runLanes(parseLines('flaky|' + flaky + '\nsteady|true'), { lanes: 1, retries: 1, log: s => rl.push(s) });
  ok(n1.failed.length === 0 && n1.results[0].tries === 2 && n1.results[0].firstCode === 7 && n1.results[1].tries === 1, 'a command that passes on its second try passes, and only it is run twice');
  ok(/::warning title=flaky::passed only on its second try \(first try exited with code 7\)/.test(rl.join('\n')) && /\(second try\)/.test(rl.join('\n')), 'the log names the command that needed a second try');
  const n2 = await runLanes(parseLines('dead|exit 4'), { lanes: 1, retries: 1, log: s => rl.push(s) });
  ok(n2.failed.length === 1 && n2.results[0].tries === 2 && /exited with code 4 on both tries/.test(rl.join('\n')), 'a command that fails twice fails');

  // [night] lines: left out of an ordinary run, run in a deep one (CI_DEEP=true), never dropped silently.
  const nl = parseLines('[night] Slow walk|exit 9\nQuick walk|true');
  ok(nl[0].night === true && nl[0].name === 'Slow walk' && !nl[1].night, 'a [night] name marks the line and is not part of its name');
  const { spawnSync } = require('child_process');
  const cli = (text, deep) => spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'ci-lanes.js'), '--lanes=1', '--retries=0'],
    { input: text, encoding: 'utf8', env: { ...process.env, CI_DEEP: deep, GITHUB_STEP_SUMMARY: '' } });
  const plain = cli('[night] Slow walk|exit 9\nQuick walk|true', 'false');
  ok(plain.status === 0 && /night {2}Slow walk/.test(plain.stdout), 'an ordinary run leaves the [night] line out and names it');
  ok(cli('[night] Slow walk|exit 9\nQuick walk|true', 'true').status !== 0, 'a deep run runs the [night] line, and its failure fails the job');
  const only = cli('[night] Slow walk|exit 9', '');
  ok(only.status === 0 && /runs in the nightly run/.test(only.stdout), 'a part with only [night] lines passes outside a deep run');

  // A long log read slowly still arrives whole, with its table at the end.
  const { spawn } = require('child_process');
  const long = spawn(process.execPath, [path.join(__dirname, '..', 'scripts', 'ci-lanes.js'), '--lanes=1', '--retries=0'], { stdio: ['pipe', 'pipe', 'inherit'] });
  long.stdin.end(`Long log|node -e "process.stdout.write('x'.repeat(100).concat('\\n').repeat(8000))"`);
  let tail = '';
  await new Promise(resolve => setTimeout(resolve, 1500));
  long.stdout.on('data', d => { tail = (tail + d).slice(-2000); });
  const longCode = await new Promise(resolve => long.on('close', resolve));
  ok(longCode === 0 && /1 of 1 commands ran/.test(tail) && /runner headroom/.test(tail), 'the end of a long log is not cut off');

  console.log(`ci-lanes: ${checks} checks passed`);
})().catch(e => { console.error(e); process.exit(1); });

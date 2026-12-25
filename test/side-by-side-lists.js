'use strict';
/*
 * SYNCLINEAR'S BIG LISTS ARE READ SIDE BY SIDE (24 Dec 2026).
 *
 * The list comes in blocks of 1,000, and each block used to wait for the one before it: from Argentina three blocks took
 * 2.9 s, and the database worked through the rest of the list again for every block. Now the ids are cut into stretches
 * (PROD_LIVE_CUTS and its two neighbours in 210) and each is walked on its own.
 *
 * What may never happen is a row that is missing, or there twice. So the SHIPPED reader runs here against a small server
 * that answers the way PostgREST does, with ids of every shape there is, and has to come back with exactly the list the
 * one walk gives. The <head> starts the first block of every stretch early: its addresses must be the reader's own, or
 * they are downloaded for nothing.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { extractFunction } = require('./helpers/extract-function.js');

const ROOT = path.resolve(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'src/index/210-production-state-writes.js.part'), 'utf8');
const HEAD = fs.readFileSync(path.join(ROOT, 'src/index/005-head-boot.html.part'), 'utf8');
let passed = 0;
const ok = (c, m) => { assert.ok(c, m); passed++; console.log('  ok  ' + m); };
const whole = name => (SRC.includes('async function ' + name + '(') ? 'async ' : '') + extractFunction(SRC, name).replace(/^async /, '');
const constant = name => vm.runInNewContext((SRC.match(new RegExp('const ' + name + ' = ([^;]+);')) || [])[1]);

function server(rows, opts = {}) {
  const log = { urls: [], now: 0, most: 0 };
  const sorted = rows.slice().sort((a, b) => (a.id < b.id ? -1 : 1));
  const ctx = {
    CAL_SUPABASE_URL: 'https://db.test', CAL_SUPABASE_ANON_KEY: 'k', Error, Promise, Map, Math, Number, String, Array, encodeURIComponent,
    _prodRestPage: async url => {
      log.urls.push(url);
      log.most = Math.max(log.most, ++log.now);
      await new Promise(r => setTimeout(r, 1 + (log.urls.length * 7) % 5));   // answers do not come in the order asked
      log.now--;
      if (opts.fail && opts.fail(url)) throw new Error('down');
      if (opts.deaf) return sorted.slice();
      let out = sorted;
      for (const [, op, v] of url.matchAll(/&id=(gte|gt|lt)\.([^&]+)/g)) {
        const cut = decodeURIComponent(v);
        out = out.filter(r => (op === 'gte' ? r.id >= cut : op === 'gt' ? r.id > cut : r.id < cut));
      }
      return out.slice(0, Number(url.match(/&limit=(\d+)/)[1]));
    }
  };
  vm.createContext(ctx);
  vm.runInContext('const PROD_LIVE_FILTER = "or=(live)", PROD_TERMINAL_FILTER = "status=in.(finished)";'
    + ['PROD_LIVE_CUTS', 'PROD_BATCH_CUTS', 'PROD_FINISHED_CUTS'].map(n => 'const ' + n + ' = ' + JSON.stringify(constant(n)) + ';').join('')
    + 'const _prodReceiptsOver = rows => rows;\n'
    + whole('_prodRestRows') + '\n' + whole('_prodBrowserProjectionRows')
    + '\nthis.rows = _prodRestRows; this.projection = _prodBrowserProjectionRows;', ctx);
  return { ctx, log };
}
const hex = n => n.toString(16).padStart(4, '0');
const cuts = { live: constant('PROD_LIVE_CUTS'), finished: constant('PROD_FINISHED_CUTS'), batches: constant('PROD_BATCH_CUTS') };
// Ids as they are (old, new, and a few bare ones), one exactly on every cut, one just before and one just after it.
const table = [];
for (let i = 0; i < 65536; i += 11) table.push({ id: 'b1_d_' + hex(i) });
for (let i = 0; i < 65536; i += 17) table.push({ id: 'del_' + hex(i) + '-9' });
for (const id of ['00aa', '7a1db', 'e41bd', 'f06b2', 'zz', 'Upper', 'c&d']) table.push({ id });
for (const cut of new Set([...cuts.live, ...cuts.finished, ...cuts.batches])) table.push({ id: cut }, { id: cut + '!' }, { id: cut.slice(0, -1) + '~x' + cut });
const all = [...new Map(table.map(r => [r.id, r])).values()];
const ids = rows => rows.map(r => r.id).join(' ');

(async () => {
  for (const [name, list] of Object.entries(cuts)) {
    ok(list.length > 1 && list.every((c, i) => /^[a-z0-9_]+$/.test(c) && (!i || list[i - 1] < c)), name + ': the cuts go up, and need no encoding');
    const one = server(all), side = server(all);
    const a = await one.ctx.rows('t', 'id', 'f=1', 1000, 50, { keysetColumn: 'id' });
    const b = await side.ctx.rows('t', 'id', 'f=1', 1000, 50, { keysetColumn: 'id', cuts: list });
    ok(a.length === all.length && ids(a) === ids(b), name + ': side by side gives exactly the rows of the one walk, in the same order (' + b.length + ')');
    ok(side.log.most === list.length + 1 && side.log.urls.length > list.length + 1, name + ': the stretches are asked for together, and one with more than a block walks on');
  }
  const live = server(all);
  await live.ctx.projection('id', 'or=(live)');
  ok(live.log.most === cuts.live.length + 1, 'the open items are read side by side');
  const finished = server(all);
  await finished.ctx.projection('id', 'status=in.(finished)');
  ok(finished.log.most === 4 && finished.log.urls.length > cuts.finished.length, 'the finished ones too, never more than four at a time');
  const moved = server(all.slice(0, 5));
  await moved.ctx.projection('id', 'status=in.(finished)&updated_at=gte.x');
  await moved.ctx.projection('id', 'id=eq.del_1');
  ok(moved.log.urls.length === 2, 'any other question stays one question');
  ok((await server([]).ctx.projection('id', 'or=(live)')).length === 0, 'an empty list is an empty list');
  await assert.rejects(server(all, { fail: url => url.includes('id=gte.del_') }).ctx.projection('id', 'or=(live)'), /down/);
  passed++; console.log('  ok  one stretch that cannot be read fails the whole read: never a list with a hole in it');
  const deaf = server(all.slice(0, 50), { deaf: true });
  ok((await deaf.ctx.projection('id', 'or=(live)')).length === 50, 'a row that is answered twice counts once');

  // The <head>: its addresses are the reader's own first blocks.
  const at = HEAD.indexOf('var pdRest = function');
  const early = [];
  vm.runInNewContext(HEAD.slice(at, HEAD.indexOf('} catch (e) {}', at)).replace(/\}\s*$/, ''), {
    pdBase: 'https://db.test', pdKey: 'k', pdGate: { then: () => ({ catch() {} }) }, pdE: { reads: new Proxy({}, { set: (o, k) => { early.push(k); return true; } }) }, encodeURIComponent
  });
  const app = server([]);
  const terminal = constant('PROD_CACHE_TERMINAL').join(',');
  await app.ctx.rows('batches', constant('PROD_BATCH_SELECT'), '', 1000, 25, { keysetColumn: 'id', cuts: cuts.batches });
  await app.ctx.rows('production_deliverables_browser_v1', constant('PROD_DELIVERABLE_SELECT'), 'or=(status.not.in.(' + terminal + '),status.is.null)', 1000, 50, { keysetColumn: 'id', cuts: cuts.live });
  ok(early.length === app.log.urls.length && early.every((u, i) => u === app.log.urls[i]), 'the <head> starts exactly the first block of every stretch (' + early.length + ')');
  console.log('\nside-by-side-lists: ' + passed + ' checks passed');
})().catch(e => { console.error(e); process.exit(1); });

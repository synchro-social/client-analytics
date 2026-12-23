'use strict';
/* Told before it goes wrong (repairs/2026-12-23-hidden-posts-old-files-warnings.md): an Instagram that is signed out
   (_shared/account-health.mjs, and what a card is told by _shared/card-upload.mjs) and Frame.io filling up
   (_shared/frameio-space.mjs, robot-frameio-space). Offline: every answer is made up here. */
const fs = require('fs');
const path = require('path');
let failed = 0, passed = 0;
const ok = (c, m) => { if (c) { passed++; console.log('  ok  ' + m); } else { failed++; console.error('FAIL  ' + m); } };
const shared = (f) => import(path.join(__dirname, '..', 'supabase', 'functions', '_shared', f));
const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
(async () => {
  const { accountHealth } = await shared('account-health.mjs');
  const NEEDS = 'Your Instagram account needs to be reconnected.';
  const row = (status, day, error) => ({ status, created_at: day + 'T10:00:00Z', scheduled_for: null, error: error || '' });
  const acct = (more) => ({ status: 'connected', access_token_expires_at: null, ...more });
  const st = (a, rows) => accountHealth(a, rows).state;
  ok(st(acct({ status: 'disconnected' }), []) === 'disconnected', 'Post For Me says disconnected: believed at once');
  ok(st(acct(), []) === '' && st(null, []) === '' && st(null, null) === '', 'nothing known: nothing in the way');
  ok(st(acct(), [row('failed', '2026-12-10', NEEDS)]) === 'signed_out', 'the last post failed for it: signed out, though Post For Me says connected');
  ok(st(acct(), [row('failed', '2026-12-10', NEEDS), row('posted', '2026-12-12')]) === '', 'a later post went out: fine again');
  ok(st(acct(), [row('posted', '2026-12-08'), row('failed', '2026-12-10', 'The video is too long')]) === '', 'a post that failed for another reason says nothing about the account');
  ok(st(acct(), [row('failed', '2026-12-10', NEEDS), row('scheduled', '2026-12-20'), row('cancelled', '2026-12-21')]) === 'signed_out', 'posts still to go out, or cancelled, prove nothing');
  // A post made on the 1st for the 15th fails on the 15th, after one made and sent on the 10th.
  ok(st(acct(), [{ ...row('failed', '2026-12-01', NEEDS), scheduled_for: '2026-12-15T10:00:00Z' }, row('posted', '2026-12-10')]) === 'signed_out', 'the order is when the posts were due, not when they were made');
  ok(st(acct({ access_token_expires_at: '2027-02-12T00:00:00Z' }), [row('failed', '2026-12-10', NEEDS)]) === '', 'connected again after the failure (a newer sign-in): fine');
  ok(st(acct({ access_token_expires_at: '2027-01-20T00:00:00Z' }), [row('failed', '2026-12-10', NEEDS)]) === 'signed_out', 'the same old sign-in: still signed out');

  const U = await shared('card-upload.mjs');
  const post = (o) => ({ id: 'ig_1', status: 'scheduled', scheduled_for: '2026-12-24T01:00:00Z', timezone: 'America/New_York', created_at: '2026-12-20T10:00:00Z', posted_at: null, error: '', account_id: 'spc_out', title: 'x', options: { card_id: 'c1', card_client: 'fixture' }, ...o });
  const flag = (rows, out) => { const n = U.cardPosts(rows, [], out).c1.find((x) => x.name === 'instagram'); return n.signed_out === true; };
  ok(flag([post()], new Set(['spc_out'])), 'a scheduled post to a signed out Instagram is marked');
  ok(!flag([post()], new Set(['spc_other'])) && !flag([post()], new Set()) && !flag([post()]), 'no other post is');
  ok(!flag([post({ status: 'posted' })], new Set(['spc_out'])) && !flag([post({ status: 'failed' })], new Set(['spc_out'])), 'nor one that already went out or failed');
  ok(!/spc_/.test(JSON.stringify(U.cardPosts([post()], [], new Set(['spc_out'])))), 'and the account id never goes to the page');

  const F = await shared('frameio-space.mjs');
  const TB = 1e12, own = (used, total, role) => ({ storage_usage: used, storage_limit: total, roles: [role || 'owner'] });
  ok(F.readSpace({ data: [own(1, 9 * TB, 'member'), own(3.9 * TB, 4 * TB)] }).percent === 97.5, 'our own account is read, not one we are a guest in');
  ok(F.readSpace({ data: [own(1, 9 * TB, 'member')] }) === null && F.readSpace({}) === null && F.readSpace({ data: [own(null, 4 * TB)] }) === null && F.readSpace({ data: [own(5, 0)] }) === null, 'no usable figure: no answer, never "0 percent"');
  const runs = async (percents, o = {}) => {
    const w = { state: null, sent: [], saves: 0, to: o.to || ['U0FIXTURE1'] }, out = [];
    for (const p of percents) {
      const io = { space: async () => (p === null ? null : { used: p * TB / 25, total: 4 * TB, percent: p }), load: async (k) => (k === 'state' ? w.state : w.to),
        save: async (k, v) => { w.saves++; w.state = v; }, send: async (who, text) => { if (o.refuse && o.refuse(w)) { w.tried = 1; return false; } w.sent.push([p, who, text]); return true; } };
      out.push(await F.runSpaceCheck(io, { dryRun: !!o.dry }).catch((e) => ({ error: e.message })));
    }
    return Object.assign(w, { out });
  };
  const at = (w) => w.sent.map((s) => s[0]).join();
  ok(at(await runs([80, 89.9, 90, 91, 94.9, 95, 97, 98.2, 99])) === '90,95,98.2', 'one message per line passed, none in between');
  ok(at(await runs([96.9, 97])) === '96.9', 'already past two lines on the first day: one message, not two');
  ok(at(await runs([96, 88, 91, 92])) === '96,91', 'space was freed: the line is told again the next time');
  ok(at(await runs([96, 94, 95])) === '96,95', 'back under one line only: that line is told again, the lower one is not');
  let w = await runs([91, 92, 93], { refuse: (x) => !x.tried });
  ok(at(w) === '92' && w.out[0].ok === false, 'Slack refused the message: the next day tries again, once');
  w = await runs([97], { to: [] });
  ok(!w.sent.length && w.state.percent === 97 && !w.state.told.includes(95), 'nobody to tell: the figure is kept and the line stays untold');
  w = await runs([97], { dry: true });
  ok(!w.sent.length && !w.saves && w.out[0].line === 95, 'a dry run tells nobody and keeps nothing');
  w = await runs([97], { to: ['U0FIXTURE1', 'U0FIXTURE1', 'someone', ''] });
  ok(w.sent.length === 1, 'the same person once, and nothing that is not a Slack id');
  w = await runs([null]);
  ok(/did not say/.test(w.out[0].error) && !w.saves, 'Frame.io gave no figure: an error, and yesterday\'s figure stays');
  const text = F.messageText({ used: 3.877 * TB, total: 4 * TB, percent: 96.9 });
  ok(/^Frame\.io is 96% full: 3,877 of 4,000 GB, 123 GB left\./.test(text) && !/\u2014/.test(text), 'the message says how full and how much is left (' + text + ')');

  const fn = read('supabase', 'functions', 'robot-frameio-space', 'index.ts'), sql = read('supabase', 'migrations', '20261224020000_frameio_space_timer.sql');
  ok(/timingSafeEqual\(given, secret\)/.test(fn) && /secret\.length >= 32/.test(fn), 'only the timer, with its key, can start the check');
  ok(!/["'`][UCW]0[A-Z0-9]{8,}/.test(fn + sql + read('supabase', 'functions', '_shared', 'frameio-space.mjs')), 'no Slack id is in these public files');
  ok(/cron\.schedule\('robot-frameio-space', '23 13 \* \* \*'/.test(sql) && /name = 'monitoring_watchdog_key'/.test(sql), 'once a day, signed from the vault');
  console.log(failed ? `\nearly-warnings: ${failed} FAILED` : `\nearly-warnings: ${passed} checks passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

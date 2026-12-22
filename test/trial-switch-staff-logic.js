'use strict';
/*
 * Trial card polish, item 7 (Sidney, 17 Nov 2026: "I don't want other people to play around with the old or the new
 * version"), the server half. trial-reels refuses switch_set (turning a card's trial on or off) to every staff member
 * the runtime flag trial_reels_switch_staff does not list, on every client:
 *   - v2.mjs switchStaffAllows: { "staff": [id or full name] } or { "all": true }; missing, unreadable, wrongly shaped,
 *     or a "*" entry: nobody;
 *   - index.ts: switch_set calls assertSwitchStaff before anything is written, the check reads trial_reels_switch_staff,
 *     resolves the roster member as assertNotKasper does, and no other action calls it (a trial card that is on keeps
 *     working for everyone).
 * Fictional ids and names only.
 */
const fs = require('fs');
const path = require('path');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }

(async () => {
  const V = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'v2.mjs'));
  const allows = V.switchStaffAllows;
  ok(typeof allows === 'function', 'v2.mjs exports switchStaffAllows');
  if (typeof allows === 'function') {
    const me = { id: '00000000-0000-4000-8000-00000000aaaa', name: 'Fixture Owner' };
    const other = { id: '00000000-0000-4000-8000-00000000bbbb', name: 'Fixture Editor' };
    ok(allows({ staff: [me.id] }, me), 'a listed member id is allowed');
    ok(allows({ staff: ['fixture owner'] }, me), 'a listed full name is allowed (trimmed, any case)');
    ok(allows({ staff: ['  FIXTURE OWNER '] }, me), 'a listed name with spaces and capitals is allowed');
    ok(!allows({ staff: [me.id, 'Fixture Owner'] }, other), 'someone not listed is refused');
    ok(allows({ all: true }, other), '{ "all": true } allows every staff member');
    ok(!allows({ all: 'true' }, other), 'only the exact boolean true counts as all');
    ok(!allows({ staff: ['*'] }, other), 'a "*" entry is not a wildcard');
    ok(!allows(null, me) && !allows(undefined, me) && !allows([me.id], me) && !allows('x', me) && !allows({}, me), 'a missing or wrongly shaped flag allows nobody');
    ok(!allows({ staff: [me.id] }, null) && !allows({ all: true }, {}), 'no member: nobody');
  }
  const src = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'index.ts'), 'utf8');
  const fn = src.indexOf('async function assertSwitchStaff(');
  ok(fn > 0, 'index.ts has assertSwitchStaff');
  const body = fn > 0 ? src.slice(fn, src.indexOf('\n}\n', fn)) : '';
  ok(/"trial_reels_switch_staff"/.test(body) && /V2\.switchStaffAllows\(/.test(body) && /x-syncview-actor/.test(body) && /team_members/.test(body) && /Refusal\(403, "switch_not_allowed"\)/.test(body),
    'assertSwitchStaff reads trial_reels_switch_staff, resolves the roster member from the actor and refuses switch_not_allowed');
  ok(/flagError\) throw new Refusal\(503/.test(body), 'an unreadable flag refuses (fails closed)');
  const firstOf = (action) => (src.slice(src.indexOf('if (action === "' + action + '") {')).split('\n').slice(1).find((l) => l.trim()) || '').trim();
  const checks = /^await \(switchStaffP \|\| assertSwitchStaff\(supabase, req, principal\)\);$/;
  // The check is started beside the page's other reads (one round trip, not three) and awaited here, first, before anything is
  // written; a caller that arrives without that early start (it never does for switch_set) runs it right here instead.
  ok(checks.test(firstOf('switch_set')), 'switch_set checks the list first, before anything is written (' + firstOf('switch_set') + ')');
  ok(checks.test(firstOf('feed_set')), 'feed_set (Trial only) checks the same list first (' + firstOf('feed_set') + ')');
  ok(/const switchStaffP = action === "switch_set" \|\| action === "feed_set" \? begun\(principalP\.then\(\(who\) => assertSwitchStaff\(supabase, req, who\)\)\) : null;/.test(src), 'the early start is for switch_set and feed_set only, with the key holder the request was verified as');
  // switch_set, and feed_set (Trial only marker, 7 Dec 2026, the same people who may switch the trial on): no other action is gated.
  ok((src.match(/assertSwitchStaff\(supabase, req, /g) || []).length === 3 && (src.match(/switchStaffP/g) || []).length === 3, 'no other action is gated: a trial card that is on keeps working for everyone');
  console.log(`\ntrial-switch-staff-logic: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

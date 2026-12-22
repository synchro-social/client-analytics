'use strict';
/*
 * Trial version card, step 1b (plan 2.2): there is one route writer for a v2 trial card's status. On the page, every
 * function in these fragments that writes a card's or part's status, or clears its approval stamps, either asks the
 * route gate first (189 svTrialRouted) or is on the allowlist below with the reason it is not one of the paths that
 * move a card by themselves. A new direct writer, or a gate removed from one, fails this test.
 *
 * Between step 1b and step 4 the gated paths leave a v2 trial card's status where it is, by design: the versions'
 * state is in trial-reels, and the card's columns follow when the route writer pushes (step 4).
 * Out of scope until step 4 (server side, not scanned here): the work-item status sync, calendar-card-write and
 * production-write.
 */
const fs = require('fs');
const path = require('path');
const { extractFunction, stripNonCode } = require('./helpers/extract-function');

const DIR = path.join(__dirname, '..', 'src', 'index');
const FILES = ['140-calendar-legacy-outbox.js.part', '190-calendar-approval-comments.js.part', '195-review-stage.js.part'];
const GATE = 'svTrialRouted(';
// A write of a card's or part's status, or of the approval stamps through the stale-approval clear.
const WRITE = /\.(?:video|graphic|caption)_status\s*=(?!=)|\[subKey\]\s*=(?!=)|\.status\s*=\s*computeOverallStatus\(|\b_calClearStaleApprovals\(/g;

/* Functions that write a status directly and are NOT one of the paths that move a card by themselves. Each needs a
   reason a reviewer can check. */
const ALLOW = {
  '190-calendar-approval-comments.js.part': {
    _calReviewApplyApprove: 'A person\'s own Approve on the card. On a trial card it runs only once every version\'s stage is done (194 svTrialReviewApprove calls it back), the card-level path plan 743 keeps.',
    _calReviewRequestTweak: 'A person\'s own change request on the card. On a trial card the version\'s change is recorded first (195 _rsSendChange), and 194 svTrialReviewAfterChange decides keep or move.',
  },
};
// The paths the plan names, each of which must ask the gate (by function).
const GATED = {
  '190-calendar-approval-comments.js.part': ['_calApplyAutoStatus'],
  '195-review-stage.js.part': ['_rsTrialToTweaks'],
};

let passed = 0;
const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }

// Every named function declaration with its span in the source.
function spans(raw) {
  const out = [];
  const re = /function\s+([A-Za-z_$][\w$]*)\s*\(/g;
  const code = stripNonCode(raw);
  let m;
  while ((m = re.exec(code))) {
    const body = extractFunction(raw, m[1]);
    if (!body) continue;
    const at = raw.indexOf(body, Math.max(0, m.index - 20));
    if (at >= 0) out.push({ name: m[1], start: at, end: at + body.length });
  }
  return out;
}
function enclosing(list, pos) {
  let best = null;
  for (const f of list) if (f.start <= pos && pos < f.end && (!best || f.start > best.start)) best = f;
  return best;
}

const found = {};
for (const file of FILES) {
  const raw = fs.readFileSync(path.join(DIR, file), 'utf8');
  const code = stripNonCode(raw);
  const fns = spans(raw);
  const allow = ALLOW[file] || {};
  let m;
  WRITE.lastIndex = 0;
  while ((m = WRITE.exec(code))) {
    if (/^\s*function\b/.test(code.slice(Math.max(0, m.index - 9), m.index + 1))) continue;   // the clear's own definition
    const fn = enclosing(fns, m.index);
    const name = fn ? fn.name : '(top level)';
    const line = raw.slice(0, m.index).split('\n').length;
    (found[file] = found[file] || new Set()).add(name);
    if (allow[name]) continue;
    const before = fn ? code.slice(fn.start, m.index) : '';
    ok(before.includes(GATE), `${file}:${line}: ${name} writes a status ("${m[0].trim()}") after asking the route gate, or is on the allowlist`);
  }
}
for (const [file, names] of Object.entries(GATED)) {
  const raw = fs.readFileSync(path.join(DIR, file), 'utf8');
  for (const n of names) {
    const body = extractFunction(raw, n) || '';
    ok(stripNonCode(body).includes(GATE), `${file}: ${n} asks the route gate (a path the plan names)`);
  }
}
// Every allowlist entry is still a real writer, so the list cannot grow stale.
for (const [file, names] of Object.entries(ALLOW)) {
  for (const n of Object.keys(names)) ok(found[file] && found[file].has(n), `${file}: allowlisted ${n} still writes a status (else drop it from the list)`);
}
// The two calls that are not status assignments themselves: Kasper's Approve after tweaks and the approve after a
// client's caption edit.
const rs = fs.readFileSync(path.join(DIR, '195-review-stage.js.part'), 'utf8');
const send = stripNonCode(extractFunction(rs, '_rsSendChange') || '');
ok(/opts\.aat\s*&&\s*svTrialRouted\(m\.post\)\)\)\s*window\._kasperRequestTweakComp\([^)]*keepStatus:\s*true/.test(send.replace(/\s+/g, ' ')),
  '195: Kasper\'s Approve after tweaks on a v2 trial card takes the keep-status path (the note goes, no status)');
const edit = stripNonCode(extractFunction(rs, '_rsSaveEdit') || '').replace(/\s+/g, ' ');
ok(/if \(!svTrialRouted\(m\.post\)\) \{ _rsApprove\([^;]*; return; \} S\.acted\.add\(key\); _calCrqSendEdit\(m\.id\);/.test(edit) && edit.split('_rsApprove(').length === 2,
  '195: after a client\'s caption edit on a v2 trial card, the caption is saved and no approve is sent on the card');
{
  const queue = stripNonCode(fs.readFileSync(path.join(DIR, '185-client-review-queue.js.part'), 'utf8')), own = stripNonCode(fs.readFileSync(path.join(DIR, '194-review-trial-client.js.part'), 'utf8'));
  ok(/_crqTrialEdited\(post, entry\.edits\.caption/.test(queue) && /\}, svTrialClientEdited\);/.test(own),
    '185: once those words are on the card, now or on a later visit, the version gets the OK (194 svTrialClientEdited)');
}
const card = fs.readFileSync(path.join(DIR, '189-trial-reels-card.js.part'), 'utf8');
const gate = (extractFunction(card, 'svTrialRouted') || '').replace(/\s+/g, ' ');
ok(/svTrialVersionsV2On\(slug\)/.test(gate) && /shape\.rules === 'v2'/.test(gate) && /!shape\.winner_letter/.test(gate),
  '189: the gate is true only behind trial_versions_v2, on a v2 card with no winner');

console.log(`trial-route-gate-source: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);

'use strict';
/* The staff half of client-reconcile-after-posted.js. A designer's "Request changes" on a card of the graphics bot landed,
   the card moved on, and the page's question "did it land?" (reconcile_only) was refused 403 on every refresh, because it
   was judged against the card's current status and assignee. The question writes nothing; a real write keeps the gate. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let failures = 0;
const ok = (cond, msg) => { if (cond) console.log('ok - ' + msg); else { failures++; console.error('not ok - ' + msg); } };
const root = path.join(__dirname, '..');

(async () => {
  const policy = await import(path.join(root, 'supabase/functions/production-write/policy.mjs'));
  const edge = fs.readFileSync(path.join(root, 'supabase/functions/production-write/index.ts'), 'utf8');

  // Both checks as the gateway runs them: the write's own, then the question's.
  const cut = (from, after) => {
    const at = edge.indexOf(from, after || 0);
    return at < 0 ? '' : edge.slice(at, edge.indexOf('throw new GatewayError(403, "operation_forbidden");', at));
  };
  const write = cut('  if (principal.kind === "staff"\n      && body.reconcile_only !== true');
  const ask = cut('  if (body.reconcile_only === true) {\n    if (principal.kind === "staff"', edge.indexOf(write));
  ok(!!write && !!ask, 'handleEntityOperation judges a write and a question separately');
  const gate = write + 'return false; }\n' + ask + 'return false; } } return true;';
  const allowed = (reconcile, over) => vm.runInNewContext('(() => {' + gate + '})()', Object.assign({
    staffOperationAllowed: policy.staffOperationAllowed, staffReconcileAllowed: policy.staffReconcileAllowed,
    lower: v => String(v || '').toLowerCase(), clean: v => String(v || '').trim(),
    body: reconcile ? { reconcile_only: true } : {}, operation: 'status', nextStatus: 'tweak', team: 'graphics',
    principal: { kind: 'staff', keyRole: 'creative', memberTeam: 'graphics', memberId: 'designer' },
    existing: { status: 'kasper_approval', assignee_id: 'bot' }
  }, over));

  ok(allowed(true), 'the designer may ask about the press after the card moved on');
  ok(!allowed(false), 'the same press as a real write is still refused');
  ok(!allowed('yes', { body: { reconcile_only: 'true' } }), 'only a true reconcile_only skips the current row');
  ok(allowed(false, { existing: { status: 'rocio_approval', assignee_id: 'bot' } }), 'the press itself was allowed at the review gate');
  const editor = { kind: 'staff', keyRole: 'creative', memberTeam: 'video', memberId: 'editor' };
  ok(!allowed(true, { principal: editor }), 'another team\'s card cannot be asked about');
  ok(allowed(true, { team: 'video' }) && !allowed(true, { team: 'video', nextStatus: 'kasper_approval' }), 'except a video\'s two answers at Video Review, which any creative may give');
  ok(!allowed(true, { nextStatus: 'nonsense' }) && !allowed(true, { nextStatus: '' }), 'the asked status is still checked');
  ok(!allowed(true, { operation: 'description' }), 'an operation this role never has cannot be asked about');

  // The page: a question it may not ask is settled by the part's own status, and nothing else is swallowed.
  const page = fs.readFileSync(path.join(root, 'src/index/290-samples-writes-review.js.part'), 'utf8');
  const from = page.indexOf('    async function _writeUiReplayRepairIntents(');
  const replay = page.slice(from, page.indexOf('    async function _writeUiReplayJournalGroup(', from));
  const run = async (operation, code, moved) => {
    const seen = [];
    const err = c => Object.assign(new Error(c), { code: c });
    const box = {
      _writeUiReadRepairReceipt: async () => { throw err(code); },
      _writeUiAdoptRepairReceipt: async () => seen.push('adopted'),
      _writeUiReconcileReplayStatus: async () => { seen.push('looked at the part'); return moved; },
      _writeUiGatewayError: (s, c) => err(c), _writeUiRepairRecordForIntent: () => ({}),
      _calPostLinearComment: async () => { seen.push('sent'); }, _calLinearUrlFor: () => ''
    };
    vm.runInNewContext(replay + ';this.go = _writeUiReplayRepairIntents;', box);
    let said = '';
    await box.go({ surface: 'calendar', intents: [{ key: 'k', operation, component: 'graphic', comment: { id: 'c' } }] }, {}).catch(e => { said = e.code; });
    return seen.join(',') + '|' + said;
  };
  ok(await run('status', 'operation_forbidden', true) === 'looked at the part|', 'a refused question ends once the part has moved on');
  ok(await run('status', 'operation_forbidden', false) === 'looked at the part|status_reapply_required', 'a press that did not land is kept, never sent again by itself');
  ok(await run('status', 'intent_conflict', true) === '|intent_conflict', 'any other failure is kept as before');
  ok(await run('comment', 'operation_forbidden', true) === '|operation_forbidden', 'a refused note is kept as before');

  if (failures) { console.error(`\n${failures} check(s) failed`); process.exit(1); }
  console.log('\nstaff reconcile checks passed');
})().catch(e => { console.error(e); process.exit(1); });

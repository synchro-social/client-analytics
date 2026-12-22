'use strict';
/*
 * A change the gateway never sent must not be reported as saved.
 *
 * _prodGatewayWrite answers null (it does not throw) when a write for the same issue and field is still in flight. The
 * pickers used to count that null as a completed write: the second value was painted, "Status updated" was said, and the
 * FIRST change's receipt put the old value back a moment later. Two quick status changes on one SyncLinear card: the
 * second was dropped and the page said it was saved. After that the second was refused with "still saving", which was
 * honest and still lost the change. Since the save line (src/index/235) it waits for the first one and is sent then.
 *
 * The shipped code runs here against a stand-in for the gateway: test/helpers/prod-save-line-bench.js.
 */
const { world } = require('./helpers/prod-save-line-bench');

let failures = 0;
function ok(cond, label) {
  if (cond) console.log('  ok  ' + label);
  else { console.log('FAIL  ' + label); failures++; }
}

(async () => {
  // --- an earlier change is still saving ---------------------------------------
  {
    const w = world({ rows: [{ id: 'd1' }] });
    const page = w.page();
    page.pick('status', ['d1'], 'prog');
    await w.pass(500);
    page.pick('status', ['d1'], 'approved');
    ok(w.server.log.length === 1 && page.toasts.length === 0, 'a second change is not sent into the first, and not said to be saved');
    await w.pass(600);
    ok(w.server.rows.get('d1').status === 'in_progress' && page.toasts.length === 0 && page.shown('d1').status === 'approved',
      'the first change is saved: nothing is said yet, and its receipt does not put the old value back');
    await w.pass(1500);
    ok(w.server.rows.get('d1').status === 'approved' && page.toasts.join() === 'Status updated', 'only when the second is saved too, it is said');
    ok(page.recorded.length === 0, 'nothing is written to the refusal log, because nothing was refused by the server');
  }

  // --- the plain call says so when it sent nothing (labels, comments and titles still use it) ---
  {
    const w = world({ rows: [{ id: 'd1' }] });
    const page = w.page();
    const first = page.live._prodGatewayWrite(page.issue('d1'), 'comment', { comment: 'one' });
    const second = page.live._prodGatewayWrite(page.issue('d1'), 'comment', { comment: 'two' });
    ok(await second === null && w.server.log.length === 1, 'without the save line a second write of the same kind is not sent, and answers null');
    first.catch(() => {});
    await w.pass(2000);
  }

  // --- the ordinary success still reads as a success -----------------------------
  {
    const w = world({ rows: [{ id: 'd1' }] });
    const page = w.page();
    page.pick('status', ['d1'], 'approved');
    ok(page.toasts.length === 0, 'a change that is on its way says nothing yet');
    const waits = page.live._prodSavesStatus('d1');
    await w.pass(2000);
    ok(page.toasts.join() === 'Status updated' && page.shown('d1').status === 'approved', 'a sent change still toasts "Status updated" and keeps the new value');
    // Trials: the versions follow the status in this line until it is saved, and are read again then.
    ok(waits === 'approved' && page.live._prodSavesStatus('d1') === null && page.trial.join(' | ') === 'moved d1 approved', 'a trial follows the waiting status, and hears when it is saved (' + waits + ', ' + page.trial.join(' | ') + ')');
  }

  // --- a real refusal still goes back, reports and records -----------------------
  {
    const w = world({ rows: [{ id: 'd1' }] });
    const page = w.page();
    w.server.next({ status: 400, error: 'write_failed' });
    page.pick('due', ['d1'], '2027-07-20');
    ok(page.shown('d1').due_date === '2027-07-20', 'a picked date shows at once');
    await w.pass(2000);
    ok(page.toasts.join() === 'd1: refused: write_failed', 'a refused change says which issue, with the gateway reason');
    ok(page.recorded.join() === 'due:write_failed', 'and is recorded in the refusal log as before');
    ok(page.shown('d1').due_date === null, 'and the old value is back');
    ok(!page.trial.length, 'a due date is nothing to a trial');
  }

  // --- a selection where one issue is still saving -------------------------------
  {
    const w = world({ rows: [{ id: 'd1' }, { id: 'd2' }] });
    const page = w.page();
    w.server.next({ delay: 5000 });
    page.pick('status', ['d2'], 'prog');
    await w.pass(500);
    page.pick('status', ['d1', 'd2'], 'approved');
    await w.pass(2000);
    ok(w.server.rows.get('d1').status === 'approved' && !page.toasts.some(t => /issues updated/.test(t)),
      'a selection with one held-back issue does not claim that every issue was updated');
    await w.pass(5000);
    ok(w.server.rows.get('d2').status === 'approved' && page.toasts.join() === '2 issues updated', 'it says so when the held-back one is saved as well');
  }

  // --- a bulk change keeps going after one card is refused (2026-11-30) ----------
  {
    const w = world({ rows: [{ id: 'd1' }, { id: 'd2' }] });
    const page = w.page();
    w.server.next({ status: 400, error: 'write_failed' });
    page.pick('status', ['d1', 'd2'], 'approved');
    await w.pass(3000);
    ok(w.server.log.length === 2, 'the second card is still sent after the first is refused');
    ok(page.shown('d1').status === 'todo', 'only the refused card goes back');
    ok(page.shown('d2').status === 'approved', 'the card that was sent keeps its new value');
    ok(page.toasts.length === 1 && /^1 of 2 updated/.test(page.toasts[0]), 'the toast says how many landed');
    ok(page.live._prodSavesStatus('d1') === null && page.trial.join(' | ') === 'moved d2 approved', 'a trial hears nothing of the refused card (' + page.trial.join(' | ') + ')');
  }

  // --- what may not be changed is never sent, and the rest still is --------------
  {
    const w = world({ rows: [{ id: 'd1', title: 'Closed' }, { id: 'd2' }] });
    const page = w.page({ stubs: { _prodCanWrite: issue => issue.id !== 'd1' } });
    page.pick('status', ['d1', 'd2'], 'approved');
    await w.pass(3000);
    ok(w.server.log.map(one => one.body.id).join() === 'd2' && page.shown('d1').status === 'todo', 'an issue this person may not change is neither painted nor sent');
    ok(page.toasts.join() === '1 of 2 updated, 1 not changed. Closed: not yours', 'and the one sentence at the end says which and why');
  }

  if (failures) { console.log('\n' + failures + ' check(s) failed'); process.exit(1); }
  console.log('\nprod-picker-pending-write: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });

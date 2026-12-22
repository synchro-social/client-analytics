'use strict';
/*
 * A change that is taken back must not discard the server's own answer.
 *
 * A pick is on the page before the gateway has answered. When the gateway refuses it, the old value comes back. That is
 * right for a refusal that touched nothing. It is WRONG for a 409 write_conflict: that answer carries the row as it is
 * now, and the page takes it over. Putting the old value on top of it would
 *   - throw away the very change that the reader is told about, and
 *   - leave an OLD value on the SERVER's time stamp. That pair is refused on every retry, so the "pick again" that the
 *     reader is asked to do could never succeed.
 *
 * Found by adversarial review of the change that introduced the optimistic paint, before it shipped. Since the save line
 * (src/index/235) a pick lies over the row instead of being written into it, so there is nothing to roll back; what the
 * reader sees is the same promise, and it is checked here on the shipped code. The second half (an equal value, a row
 * that moved without the field moving) was raised by automated review on PR #1143.
 */
const { world } = require('./helpers/prod-save-line-bench');

let failures = 0;
function ok(cond, label) {
  if (cond) console.log('  ok  ' + label);
  else { console.log('FAIL  ' + label); failures++; }
}

(async () => {
  // --- the ordinary refusal: nothing touched the row, so the old value is back --
  {
    const w = world({ rows: [{ id: 'd1', status: 'in_progress', due_date: '2026-09-01', assignee_id: 'm1' }] });
    const page = w.page();
    w.server.next({ status: 400, error: 'invalid_status' }, { status: 400, error: 'invalid_due' }, { status: 400, error: 'invalid_assignee' });
    page.pick('status', ['d1'], 'approved');
    page.pick('due', ['d1'], '2026-10-15');
    page.pick('assign', ['d1'], '_');
    await w.pass(5000);
    const row = page.shown('d1');
    ok(w.server.log.length === 3 && row.status === 'in_progress' && row.due_date === '2026-09-01' && row.assignee_id === 'm1',
      'a refused status, date and person go back to what they were');
  }

  // --- the write_conflict: the server's row landed, leave it alone --------------
  {
    const w = world({ rows: [{ id: 'd1', status: 'in_progress' }] });
    const page = w.page();
    w.server.change('d1', { status: 'client_approval' });
    page.pick('status', ['d1'], 'approved');
    await w.pass(3000);
    const [held] = page.state.deliverables;
    ok(page.shown('d1').status === 'client_approval', 'a status that somebody else just changed is shown as it is now, not as it was');
    ok(held.status === 'client_approval' && held.updated_at === w.server.rows.get('d1').updated_at, 'and the value and its time stamp belong together');
    page.pick('status', ['d1'], 'approved');
    await w.pass(3000);
    ok(w.server.rows.get('d1').status === 'approved', 'so picking again, as the page asks, is saved');
  }

  // --- the same for a cleared field: the gateway answers null for "nothing" -----
  {
    const w = world({ rows: [{ id: 'd1', assignee_id: 'm1' }] });
    const page = w.page();
    w.server.change('d1', { assignee_id: null });
    page.pick('assign', ['d1'], '_');
    await w.pass(3000);
    ok(page.shown('d1').assignee_id === null && page.recorded.length === 0, 'null and an empty choice count as the same cleared value');
  }

  // --- the SAME-VALUE conflict: another tab already set what is picked here -----
  {
    const w = world({ rows: [{ id: 'd1', status: 'in_progress' }] });
    const page = w.page();
    w.server.change('d1', { status: 'approved' });
    page.pick('status', ['d1'], 'approved');
    await w.pass(3000);
    ok(page.shown('d1').status === 'approved' && page.state.deliverables[0].status === 'approved',
      'a conflict row that happens to CARRY our value stays, the old one does not come back');
  }

  // --- the row moved but the field did not: the pick still stands ----------------
  {
    const w = world({ rows: [{ id: 'd1', status: 'in_progress' }] });
    const page = w.page();
    w.server.change('d1', { title: 'Renamed' });
    page.pick('status', ['d1'], 'approved');
    await w.pass(3000);
    ok(w.server.rows.get('d1').status === 'approved' && w.server.log[1].body.expected_updated_at !== w.server.log[0].body.expected_updated_at,
      'a row that moved for another reason: the pick is sent once more, counting from the row as it is now');
  }

  // --- the issue left the list while its save was on the way ---------------------
  {
    const w = world({ rows: [{ id: 'd1' }, { id: 'd2' }] });
    const page = w.page();
    w.server.next({ status: 404, error: 'deliverable_not_found' });
    page.pick('status', ['d1'], 'approved');
    page.state.deliverables = page.state.deliverables.filter(row => row.id !== 'd1');
    await w.pass(3000);
    ok(page.shown('d1') === null && page.shown('d2').status === 'todo' && page.live.saves.size === 0, 'a refusal for an issue that is gone brings nothing back');
  }

  console.log(failures === 0 ? '\nAll optimistic-rollback checks passed.' : '\n' + failures + ' check(s) FAILED.');
  process.exit(failures === 0 ? 0 : 1);
})().catch(error => { console.error(error); process.exit(1); });

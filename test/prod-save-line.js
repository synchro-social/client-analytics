'use strict';
/*
 * SYNCLINEAR'S SAVE LINE: a change shows at the press, and it is never lost (owner, 21 Dec 2026).
 *
 * Status, assignee, due date, name, links and descriptions all go through src/index/235. What it promises:
 *
 *   1. the page shows a change at the press, before any answer;
 *   2. every change of a selection is saved, several at a time, and a change on top of one that is still being saved too;
 *   3. a dropped connection, a lost answer, a refresh or a closed tab loses nothing, and nothing is saved twice;
 *   4. somebody else's change is never overwritten without a word;
 *   5. only a real refusal takes a change back, and then it is said, with what was typed back in its editor.
 *
 * The shipped code runs here against a stand-in for the production-write function, on a clock that the test moves: see
 * test/helpers/prod-save-line-bench.js. Measured on the site before this: assigning 8 sub issues saved 1 of them, a
 * second pick within the same second was refused, and a refresh or one dropped request lost the change.
 */
const { world } = require('./helpers/prod-save-line-bench');

let failures = 0;
function ok(condition, message) {
  if (condition) console.log('  ok  ' + message);
  else { failures++; console.error('FAIL  ' + message); }
}
const issues = count => Array.from({ length: count }, (_, i) => ({ id: 'd' + (i + 1), title: 'Post ' + (i + 1) }));
const ids = count => issues(count).map(row => row.id);
const sent = w => w.server.log.map(one => one.body);
const outbox = w => Object.keys(w.storage.box).filter(key => key.startsWith('syncview_prod_save_outbox_v1:'));

(async () => {
  console.log('1. At the press');
  {
    const w = world({ rows: [{ id: 'd1', due_date: '2026-12-01', assignee_id: 'm1' }] });
    const page = w.page();
    page.pick('status', ['d1'], 'smm');
    page.pick('assign', ['d1'], 'm2');
    page.pick('due', ['d1'], '2026-12-24');
    const now = page.shown('d1');
    ok(now.status === 'smm_approval' && now.assignee_id === 'm2' && now.due_date === '2026-12-24',
      'a new status, assignee and due date are on the page before any answer');
    ok(page.state.deliverables[0].status === 'todo', 'what the server said stays as it is underneath');
    await w.pass(0);
    ok(sent(w).length === 1 && outbox(w).length === 1, 'the first is on its way, and all of them are written down in the browser');
    await w.pass(3000);
    const saved = w.server.rows.get('d1');
    ok(saved.status === 'smm_approval' && saved.assignee_id === 'm2' && saved.due_date === '2026-12-24',
      'three changes to one issue are saved one after the other, none runs into the other');
    ok(sent(w).length === 3 && page.recorded.length === 0, 'with one request each');
    ok(page.toasts.join() === 'Status updated,Assignee updated,Due date updated', 'and each says so when it is saved');
    ok(outbox(w).length === 0, 'then nothing is left to remember');
    page.pick('assign', ['d1'], '_');
    page.pick('due', ['d1'], '');
    ok(page.shown('d1').assignee_id === null && page.shown('d1').due_date === null, 'taking the assignee and the date off shows at once too');
    await w.pass(2000);
    ok(w.server.rows.get('d1').assignee_id === null && w.server.rows.get('d1').due_date === null, 'and is saved');
    page.pick('status', ['d1'], 'smm');
    await w.pass(2000);
    ok(sent(w).length === 5, 'picking what it is already sends nothing');
  }

  console.log('2. Many, and again before the first is saved');
  {
    const w = world({ rows: issues(8) });
    const page = w.page();
    page.pick('assign', ids(8), 'm2');
    ok(ids(8).every(id => page.shown(id).assignee_id === 'm2'), 'eight issues show their new person at once');
    await w.pass(0);
    ok(sent(w).length === 4, 'four are being saved at a time');
    await w.pass(2000);
    ok(ids(8).every(id => w.server.rows.get(id).assignee_id === 'm2'), 'all eight are saved, within two answers');
    ok(page.toasts.join() === '8 issues updated', 'and there is one word for all of them');
  }
  {
    const w = world({ rows: [{ id: 'v', card_id: 'card' }, { id: 'g', card_id: 'card', team: 'graphics' }, { id: 'other' }] });
    const page = w.page();
    page.pick('due', ['v', 'g', 'other'], '2026-12-24');
    await w.pass(0);
    ok(sent(w).map(body => body.id).join() === 'v,other', 'the video and the thumbnail of one calendar card go one after the other');
    await w.pass(2000);
    ok(w.server.rows.get('g').due_date === '2026-12-24', 'and both land');
  }
  {
    const w = world({ rows: issues(1) });
    const page = w.page();
    page.pick('status', ['d1'], 'prog');
    await w.pass(300);
    page.pick('status', ['d1'], 'smm');
    await w.pass(300);
    page.pick('status', ['d1'], 'tweak');
    ok(page.shown('d1').status === 'tweak', 'picked three times in a second: the page shows the last one');
    ok(sent(w).length === 1, 'nothing overtakes the save that is running');
    await w.pass(2000);
    ok(w.server.rows.get('d1').status === 'tweak' && sent(w).length === 2, 'then only the last one is sent');
    ok(sent(w)[1].expected_status === w.server.log[0].body.status && page.recorded.length === 0, 'counting from what the first save left behind');
    ok(page.toasts.join() === 'Status updated', 'and one word is said, not three');
  }
  {
    const w = world({ rows: issues(5) });
    const page = w.page();
    page.pick('status', ids(5), 'approved');
    page.pick('status', ['d5'], 'todo');
    await w.pass(3000);
    ok(!sent(w).some(body => body.id === 'd5') && w.server.rows.get('d5').status === 'todo', 'back to the old value before it was sent: nothing to save');
    ok(page.toasts.join() === '4 issues updated', 'and the word counts the ones that changed');
  }

  console.log('3. Nothing is lost, and nothing is saved twice');
  {
    const w = world({ rows: issues(1) });
    const page = w.page();
    w.server.next({ drop: true }, { lose: true });
    page.pick('due', ['d1'], '2026-12-24');
    await w.pass(1200);
    ok(page.shown('d1').due_date === '2026-12-24' && page.toasts.length === 0, 'a dropped connection: the change stays on the page');
    ok(page.live._prodSavesWaiting().text === '1 change not saved yet, trying again', 'and the page says that it is not saved yet');
    await w.pass(20000);
    const [first, second, third] = sent(w);
    ok(w.server.log.length === 3 && first.request_id === second.request_id && second.request_id === third.request_id
      && first.source_edited_at === third.source_edited_at, 'it is sent again by itself, as the same request');
    ok(w.server.rows.get('d1').due_date === '2026-12-24' && page.recorded.length === 0,
      'an answer that got lost is not mistaken for somebody else\'s change');
    ok(page.toasts.join() === 'Due date updated' && page.live._prodSavesWaiting() === null, 'and in the end it is saved and said');
  }
  {
    const w = world({ rows: issues(1) });
    const page = w.page();
    w.server.next({ hang: true });
    page.pick('status', ['d1'], 'approved');
    await w.pass(19000);
    ok(sent(w).length === 1, 'a request that never answers');
    await w.pass(5000);
    ok(sent(w).length === 2 && w.server.rows.get('d1').status === 'approved', 'is given up after 20 seconds and sent again');
  }
  {
    const w = world({ rows: issues(3) });
    const page = w.page();
    page.online = false;
    page.pick('status', ids(3), 'approved');
    await w.pass(60000);
    ok(sent(w).length === 0 && page.live._prodSavesWaiting().text === 'No connection. 3 changes will be saved when it is back', 'without internet they wait, and the page says so');
    page.online = true;
    page.fire('online');
    await w.pass(1500);
    ok(ids(3).every(id => w.server.rows.get(id).status === 'approved'), 'when it is back they are saved at once');
  }
  {
    const w = world({ rows: issues(6) });
    const before = w.page();
    const old = before.state.deliverables.map(row => Object.assign({}, row));
    before.pick('status', ids(6), 'approved');
    await w.pass(200);
    before.close();
    const byHand = w.server.log.slice(4);
    ok(byHand.length === 6 && byHand.every(one => one.keepalive === true), 'a page that is closed sends what it can on its way out');
    const after = w.page({ held: old });   // a refresh paints the list it kept, from before the change
    ok(ids(6).every(id => after.shown(id).status === 'approved'), 'after a refresh the changes are on the page from the first moment');
    await w.pass(15000);
    ok(ids(6).every(id => w.server.rows.get(id).status === 'approved') && outbox(w).length === 0, 'and all of them are saved');
    ok(ids(6).every(id => new Set(sent(w).filter(body => body.id === id).map(body => body.request_id)).size === 1), 'under the request they had before');
    ok(after.recorded.length === 0 && after.toasts.length === 0, 'without a false alarm');
  }
  {
    // GitHub's computers, 24 Dec 2026, 62 of 270 refreshes: the retry without internet failed 4 ms after the page had said
    // goodbye, and wrote "this page is open" over it. The next page then showed the old value for 25 seconds.
    const w = world({ rows: issues(1) });
    const before = w.page();
    const old = before.state.deliverables.map(row => Object.assign({}, row));
    w.server.plan.push({ drop: true, delay: 20 }, { drop: true, delay: 20 });
    before.pick('status', ['d1'], 'approved');
    await w.pass(10);
    before.fire('pagehide', {});
    await w.pass(50);   // the page is on its way out, and both its answers still reach it
    before.close({ crash: true });
    const after = w.page({ held: old });
    ok(after.shown('d1').status === 'approved', 'a save that fails just after the page said goodbye does not hide the change from the next page');
    await w.pass(1000);
    ok(w.server.rows.get('d1').status === 'approved' && outbox(w).length === 0, 'which saves it at once');
  }
  {
    const w = world({ rows: issues(1) });
    const before = w.page();
    w.server.plan.push({ status: 403, error: 'scope_forbidden', delay: 20 }, { status: 403, error: 'scope_forbidden', delay: 20 }, { status: 403, error: 'scope_forbidden' });
    before.pick('status', ['d1'], 'approved');
    await w.pass(10);
    before.fire('pagehide', {});
    await w.pass(50);
    before.close({ crash: true });
    const after = w.page();
    after.shown('d1');
    await w.pass(1000);
    ok(after.toasts.length === 1 && /scope_forbidden/.test(after.toasts[0]) && outbox(w).length === 0, 'a refusal that comes in after the goodbye is said on the next page');
  }
  {
    const w = world({ rows: issues(1) });
    const page = w.page();
    page.pick('status', ['d1'], 'approved');
    await w.pass(10);
    page.fire('pagehide', {});
    await w.pass(3000);
    page.fire('pageshow', { persisted: true });
    ok(w.server.rows.get('d1').status === 'approved' && outbox(w).length === 0, 'Back to a page the browser had put aside: what landed meanwhile is not kept any longer');
    page.pick('status', ['d1'], 'todo');
    ok(outbox(w).length === 1, 'and a new change is written down again');
    await w.pass(3000);
    ok(w.server.rows.get('d1').status === 'todo' && outbox(w).length === 0, 'and saved');
  }
  {
    const w = world({ rows: issues(2) });
    const other = w.page();
    const page = w.page();
    page.online = false;
    page.pick('status', ['d1'], 'approved');
    page.close({ crash: true });
    await w.pass(20000);
    ok(sent(w).length === 0, 'a tab that dies without a word');
    const next = w.page();
    await w.pass(20000);
    ok(w.server.rows.get('d1').status === 'approved' && outbox(w).length === 0, 'leaves its changes to the next page, or to another one that is open');
    ok(next.shown('d1').status === 'approved' || other.shown('d1').status === 'approved', 'which shows them as well');
  }
  {
    const w = world({ rows: issues(1) });
    w.storage.state.full = true;
    const page = w.page();
    page.pick('status', ['d1'], 'approved');
    const typed = page.put('description', 'd1', 'a text', { value: '' });
    ok(typed.kept === false, 'with no room in the browser an editor is told that its text is not kept');
    await w.pass(3000);
    ok(w.server.rows.get('d1').status === 'approved' && w.server.rows.get('d1').brief === 'a text', 'and the changes are saved all the same');
  }
  {
    const w = world({ rows: issues(1) });
    const first = w.page();
    first.online = false;
    first.pick('status', ['d1'], 'approved');
    first.close({ crash: true });
    await w.pass(40000);
    w.storage.state.full = true;
    const second = w.page();
    second.online = false;
    await w.pass(40000);
    ok(second.shown('d1').status === 'approved' && outbox(w).length === 1, 'a page that has no room for what an earlier visit left lets it stay written down');
    second.close({ crash: true });
    await w.pass(40000);
    const third = w.page();
    await w.pass(40000);
    ok(third.shown('d1').status === 'approved' && w.server.rows.get('d1').status === 'approved', 'so it survives a second crash');
    ok(outbox(w).length === 0, 'and it is gone once it is saved');
  }

  console.log('4. Two people');
  {
    const w = world({ rows: issues(1) });
    const page = w.page();
    page.editors = { m9: { name: 'Somebody' } };
    w.server.change('d1', { assignee_id: 'm9' });
    page.pick('assign', ['d1'], 'm2');
    await w.pass(3000);
    ok(w.server.rows.get('d1').assignee_id === 'm9', 'the same field, changed by somebody else a moment before: theirs stays');
    ok(page.shown('d1').assignee_id === 'm9' && /just assigned to Somebody, so your change was not saved/.test(page.toasts[0]), 'the page shows it and says it');
    ok(page.recorded.join() === 'assign:write_conflict', 'and it is in the list of refused saves');
    page.pick('assign', ['d1'], 'm2');
    await w.pass(3000);
    ok(w.server.rows.get('d1').assignee_id === 'm2', 'picked again it is saved: now it was seen');
  }
  {
    const w = world({ rows: issues(1) });
    const page = w.page();
    w.server.change('d1', { due_date: '2026-12-30' });
    page.pick('status', ['d1'], 'approved');
    await w.pass(3000);
    const row = w.server.rows.get('d1');
    ok(row.status === 'approved' && row.due_date === '2026-12-30' && page.recorded.length === 0, 'another field, changed by somebody else: both changes stand');
    ok(page.shown('d1').due_date === '2026-12-30' && page.toasts.join() === 'Status updated', 'and the page shows both');
  }
  {
    const w = world({ rows: issues(1) });
    const page = w.page();
    w.server.change('d1', { status: 'approved' });
    page.pick('status', ['d1'], 'approved');
    await w.pass(3000);
    ok(page.toasts.join() === 'Status updated' && page.recorded.length === 0, 'the same value by both: that is saved, not a conflict');
  }
  {
    const w = world({ rows: issues(1) });
    const page = w.page();
    w.server.next({ lose: true });
    page.pick('status', ['d1'], 'prog');
    await w.pass(1200);
    page.pick('status', ['d1'], 'smm');
    await w.pass(20000);
    ok(w.server.rows.get('d1').status === 'smm_approval' && page.recorded.length === 0,
      'my own first pick, saved without an answer, is not taken for somebody else\'s when I pick again');
  }
  {
    const w = world({ rows: issues(2) });
    const page = w.page();
    page.online = false;
    page.pick('status', ['d1'], 'approved');
    w.server.change('d1', { status: 'tweak' });
    page.read();
    page.online = true;
    page.fire('online');
    await w.pass(3000);
    ok(sent(w).length === 0 && page.shown('d1').status === 'tweak' && /The status was just changed to tweak/.test(page.toasts[0]),
      'a refresh that brings somebody else\'s value while mine waits: theirs stays, before anything is sent');
  }
  {
    const w = world({ rows: issues(5).map(row => Object.assign(row, { brief: 'The old text' })) });
    const page = w.page();
    const old = page.state.deliverables.map(row => Object.assign({}, row));
    page.pick('status', ids(5), 'approved');
    page.put('description', 'd5', 'Mine', { value: 'The old text', shelf: 'client-a' });
    await w.pass(200);
    page.close();   // four were on their way; of the fifth only the status goes out now
    await w.pass(2000);
    ok(w.server.rows.get('d5').status === 'approved' && w.server.rows.get('d5').brief === 'The old text', 'a tab closed with two changes of one issue: the first is saved on the way out');
    w.server.change('d5', { brief: 'Somebody else\'s text' });
    const next = w.page({ held: old });   // it paints the list it kept, from before both
    await w.pass(60000);
    const [kind, item] = next.textCalls.pop() || [];
    ok(w.server.rows.get('d5').brief === 'Somebody else\'s text' && kind === 'refused' && item.value === 'Mine' && item.theirs,
      'and the second does not overwrite what somebody else wrote since: mine is back in the editor');
  }
  {
    const w = world({ rows: issues(5) });
    const page = w.page();
    const old = page.state.deliverables.map(row => Object.assign({}, row));
    page.pick('status', ids(5), 'approved');
    await w.pass(200);
    page.close();
    await w.pass(2000);
    const next = w.page({ held: old });
    next.pick('status', ['d5'], 'todo');
    await w.pass(60000);
    ok(w.server.rows.get('d5').status === 'todo', 'picked back on the next page: the first pick may be saved already, so the old value is sent too');
  }
  {
    const w = world({ rows: issues(1) });
    const page = w.page();
    page.editors = { m9: { name: 'Somebody' } };
    w.server.next({ lose: true });
    page.pick('status', ['d1'], 'approved');
    page.pick('assign', ['d1'], 'm2');
    await w.pass(1200);
    w.server.change('d1', { assignee_id: 'm9' });
    await w.pass(20000);
    ok(w.server.rows.get('d1').status === 'approved' && w.server.rows.get('d1').assignee_id === 'm9' && /just assigned to Somebody/.test(page.toasts.join()),
      'an answer that got lost, and somebody else picked another person before it was asked for again: theirs stays');
  }

  console.log('5. A real refusal');
  {
    const w = world({ rows: issues(3) });
    const page = w.page();
    w.server.next({ status: 403, error: 'operation_forbidden' });
    page.pick('status', ids(3), 'approved');
    await w.pass(3000);
    ok(page.shown('d1').status === 'todo' && w.server.rows.get('d2').status === 'approved' && w.server.rows.get('d3').status === 'approved',
      'one of three is refused: only that one goes back, the others are saved');
    ok(page.toasts.join() === '2 of 3 updated, 1 not changed. Post 1: refused: operation_forbidden', 'and one sentence says which and why');
    ok(page.recorded.join() === 'status:operation_forbidden', 'and it is in the list of refused saves');
  }
  {
    const w = world({ rows: issues(1) });
    const page = w.page();
    w.server.next(...Array(5).fill({ status: 500 }));
    page.pick('status', ['d1'], 'approved');
    await w.pass(120000);
    ok(sent(w).length === 6 && w.server.rows.get('d1').status === 'approved', 'a server in trouble is asked again, with longer and longer breaks');
    w.server.next(...Array(6).fill({ status: 500 }));
    page.pick('status', ['d1'], 'tweak');
    await w.pass(300000);
    ok(page.shown('d1').status === 'approved' && /could not save this change, so the old value is back/.test(page.toasts.pop()), 'but not for ever: then the old value is back, and it is said');
  }
  {
    const w = world({ rows: issues(1) });
    const page = w.page();
    w.server.next({ status: 401, error: 'credentials_required' });
    page.pick('status', ['d1'], 'approved');
    await w.pass(3000);
    ok(page.shown('d1').status === 'approved' && page.live._prodSavesWaiting().text === 'Sign in again to save 1 change', 'an expired sign-in keeps the change and asks to sign in');
    page.live._prodSavesNow();
    ok(page.signInOpened === true, 'its button opens the sign-in');
    await w.pass(120000);
    ok(w.server.rows.get('d1').status === 'approved', 'and then it is saved');
  }
  {
    const w = world({ rows: issues(1) });
    const one = w.page({ owner: 'staff:one' });
    one.online = false;
    one.pick('status', ['d1'], 'approved');
    one.close();
    const two = w.page({ owner: 'staff:two' });
    await w.pass(60000);
    ok(two.shown('d1').status === 'todo' && sent(w).length === 0, 'somebody else at the same computer neither sees nor sends it');
    two.close();
    w.page({ owner: 'staff:one' });
    await w.pass(60000);
    ok(w.server.rows.get('d1').status === 'approved', 'it waits for the person who made it');
  }

  console.log('6. Links and descriptions');
  {
    const w = world({ rows: [{ id: 'd1', batch_id: 'b1' }], batches: [{ id: 'b1' }, { id: 'b2', links: { raw_footage: 'https://drive.test/old' } }] });
    const page = w.page();
    const seen = { slot: 'raw_footage', value: 'https://drive.test/old', stamp: w.server.batches.get('b2').updated_at, batch: 'b2' };
    page.put('batch_asset', 'd1', 'https://drive.test/new', seen);
    ok(page.live._prodSavesLink(page.issue('d1'), 'raw_footage') === 'https://drive.test/new', 'a new link is on the page at the press');
    await w.pass(1500);
    const [body] = sent(w);
    ok(body.entity === 'batch' && body.id === 'b2' && body.expected_updated_at === seen.stamp && body.slot === 'raw_footage' && body.url === 'https://drive.test/new',
      'it is saved on the batch that holds this link, counting from that batch\'s own time stamp');
    ok(w.server.batches.get('b2').links.raw_footage === 'https://drive.test/new' && page.linkCalls[0][0] === 'saved', 'and the panels go on from it');
    page.state.batches.find(one => one.id === 'b2').title = 'The batch';
    const refuse = async () => {
      w.server.next({ status: 400, error: 'invalid_artifact_url' });
      page.put('batch_asset', 'd1', 'https://example.com/a', Object.assign({}, seen, { value: 'https://drive.test/new', stamp: w.server.batches.get('b2').updated_at }));
      await w.pass(3000);
      return page.toasts.pop();
    };
    ok(/^The batch: /.test(await refuse()), 'one that is refused later names the batch, not the sub-issue it was sent with');
    page.state.openBatchId = 'b2';
    const here = await refuse();
    ok(!!here && !/^The batch: /.test(here), 'and nothing when that batch is still open');
  }
  {
    const w = world({ rows: issues(1) });
    const page = w.page();
    page.put('attachment', 'd1', 'https://drive.google.com/file/d/abc_123/view?usp=sharing', { slot: 'deliverable_file', value: '' });
    page.pick('status', ['d1'], 'smm');
    await w.pass(200);
    ok(sent(w).map(body => body.operation).join() === 'attachment', 'a file goes before the status that needs it');
    await w.pass(2500);
    ok(w.server.rows.get('d1').status === 'smm_approval', 'and then the status');
  }
  {
    const w = world({ rows: issues(1) });
    const page = w.page();
    w.server.next({ status: 409, error: 'artifact_not_resolvable' });
    page.put('attachment', 'd1', 'https://drive.google.com/file/d/closed', { slot: 'deliverable_file', value: '' });
    page.pick('status', ['d1'], 'smm');
    await w.pass(3000);
    const [kind, item, why] = page.linkCalls[0];
    ok(kind === 'refused' && item.value.endsWith('/closed') && /artifact_not_resolvable The status was not changed either\./.test(why),
      'a refused file is back in its editor with the reason');
    ok(page.shown('d1').status === 'todo' && sent(w).length === 1, 'and the status is not sent without it');
  }
  {
    const w = world({ rows: [{ id: 'd1', brief: 'The old text' }] });
    const page = w.page();
    const text = '  A new text\n\n- with a list  \n';
    page.put('description', 'd1', text, { value: 'The old text', shelf: 'client-a' });
    ok(page.live._prodSavesText(page.issue('d1')) === text, 'a description is on the page at the press');
    await w.pass(1500);
    ok(w.server.rows.get('d1').brief === text, 'and is saved letter by letter');
    w.server.change('d1', { brief: 'Somebody else\'s text' });
    page.put('description', 'd1', 'Mine', { value: text, shelf: 'client-a' });
    await w.pass(3000);
    const [kind, item, why] = page.textCalls.pop();
    ok(w.server.rows.get('d1').brief === 'Somebody else\'s text' && kind === 'refused' && item.value === 'Mine' && item.theirs && /Save again to replace theirs/.test(why),
      'changed by somebody else meanwhile: theirs stays, mine is back in the editor');
    page.put('description', 'd1', 'Mine', { value: item.base, stamp: item.stamp, shelf: 'client-a' });
    await w.pass(3000);
    ok(w.server.rows.get('d1').brief === 'Mine', 'and saving again, having seen theirs, replaces it');
  }

  console.log('7. A new name');
  {
    const w = world({ rows: [{ id: 'd1', title: 'Video 4 \u2014 Old name' }] });
    const page = w.page();
    page.rename('d1');
    page.type('  New   name ');
    page.enter();
    ok(page.shown('d1').title === 'Video 4 \u2014 New name', 'is on the page at the press, with its number');
    await w.pass(200);
    page.rename('d1');
    page.type('Newer name');
    page.enter();
    await w.pass(3000);
    ok(sent(w).map(body => body.name).join() === 'New name,Newer name' && w.server.rows.get('d1').title === 'Video 4 \u2014 Newer name' && page.recorded.length === 0,
      'only the name is sent, and a second name while the first is being saved is saved too');
    ok(page.toasts.join() === 'Renamed. The card will follow.' && page.pokes === 1, 'then the calendar card is told to follow');
    page.rename('d1');
    page.enter();
    await w.pass(2000);
    ok(sent(w).length === 2, 'a name that was left as it was sends nothing');
  }
  {
    const w = world({ rows: [{ id: 'd1', title: 'Video 4 \u2014 Old name' }] });
    const page = w.page();
    w.server.next({ drop: true });
    page.rename('d1');
    page.type('New name');
    page.enter();
    await w.pass(1200);
    page.close({ crash: true });
    const after = w.page();
    await w.pass(30000);
    ok(after.shown('d1').title === 'Video 4 \u2014 New name' && w.server.rows.get('d1').title === 'Video 4 \u2014 New name', 'a dropped connection and a refresh do not lose it');
  }
  {
    const w = world({ rows: [{ id: 'd1', title: 'Video 4 \u2014 Old name' }] });
    const page = w.page();
    page.openId = 'd1';
    page.rename('d1');
    page.type('Mine');
    w.server.change('d1', { title: 'Video 4 \u2014 Theirs' });
    page.read();
    page.enter();
    await w.pass(2000);
    ok(w.server.rows.get('d1').title === 'Video 4 \u2014 Theirs' && sent(w).length === 0, 'somebody else renamed it while I was typing: theirs stays');
    ok(page.toasts[0] === 'Somebody else just renamed this to "Video 4 \u2014 Theirs", so your name "Mine" was not saved.', 'and it is said, with the name I typed');
    page.rename('d1');
    page.type('Mine');
    w.server.change('d1', { status: 'approved' });
    page.read();
    page.enter();
    await w.pass(2000);
    ok(w.server.rows.get('d1').title === 'Video 4 \u2014 Mine' && w.server.rows.get('d1').status === 'approved', 'a new status while I was typing is no conflict');
  }
  {
    const w = world({ rows: [{ id: 'd1', title: 'Promo clip' }] });
    const page = w.page();
    page.rename('d1');
    const refused = ['x'.repeat(161), 'Video 7', ' '].map(name => { page.type(name); page.enter(); return page.toasts.pop(); });
    ok(/too long/.test(refused[0]) && /numbered/.test(refused[1]) && /Type a name/.test(refused[2]), 'a name that cannot be used is refused with the reason');
    page.type('Promo clip, short');
    page.enter();
    await w.pass(2000);
    ok(sent(w).length === 1 && w.server.rows.get('d1').title === 'Promo clip, short', 'and the box stays open, so it can be put right');
  }

  console.log('8. Before the page reloads itself');
  {
    const w = world({ rows: issues(2) });
    const page = w.page();
    const busy = () => page.live.window.svProdSaveBusy();
    ok(busy() === false, 'with nothing to save it may');
    page.pick('status', ['d1'], 'approved');
    ok(busy() === true, 'a save that is on its way holds it back');
    await w.pass(2000);
    page.online = false;
    page.pick('status', ['d1'], 'todo');
    ok(busy() === false, 'one that waits for the internet does not: it is written down');
    w.storage.state.full = true;
    page.pick('status', ['d2'], 'approved');
    ok(busy() === true, 'unless there was no room for it');
  }

  console.log('9. A list that was read before the save landed');
  {
    const w = world({ rows: issues(2) });
    const page = w.page();
    const old = page.state.deliverables.map(row => Object.assign({}, row));
    const readAt = w.clock.now();
    await w.pass(100);
    page.pick('status', ['d1'], 'approved');
    await w.pass(2000);
    const over = page.live._prodReceiptsOver(old, readAt);
    ok(over.find(row => row.id === 'd1').status === 'approved' && over.find(row => row.id === 'd2').status === 'todo', 'does not bring the old value back');
    ok(page.live._prodReceiptsOver(old, w.clock.now() + 1).find(row => row.id === 'd1').status === 'todo', 'a list that was read later is taken as it is');
    page.live._prodReceiptsPurge();
    ok(page.live._prodReceiptsOver(old, readAt).find(row => row.id === 'd1').status === 'todo' && Object.keys(w.storage.box).length === 0, 'and signing out forgets it');
  }

  console.log('Another tab writes while this page is still loading');
  {
    // The listener is live as soon as its part of the page has run; _isClientLink comes with a later part. A write from
    // another tab in between threw "_isClientLink is not defined" (/today, 24 Dec 2026).
    const vm = require('vm'), fs = require('fs'), path = require('path');
    const part = name => fs.readFileSync(path.join(__dirname, '..', 'src', 'index', name), 'utf8');
    const cut = (src, end) => { const at = src.indexOf("    window.addEventListener('storage', ev => "); return src.slice(at, src.indexOf(end, at) + end.length); };
    const fire = (code, globals, ev) => {
      let heard; const calls = [];
      const ctx = vm.createContext(Object.assign({ window: { addEventListener: (_, fn) => { heard = fn; } }, calls, setTimeout: () => calls.push('load') }, globals));
      vm.runInContext("const PROD_SAVES_KEY = 'line:', NOTE_ACTS_KEY = 'notes', PROD_SAVES_LEFT_MS = 1; let _prodSavesTimer = 0; function _prodSavesLoad() {} function _prodSavesArm() { calls.push('arm'); } function _noteActsArm() { calls.push('arm'); }\n" + code, ctx);
      try { heard(ev); } catch (e) { calls.push(e.name); }
      return calls.join();
    };
    const line = cut(part('235-production-save-line.js.part'), '\n    });'), notes = cut(part('196-note-actions.js.part'), ' });');
    for (const [name, code, ev] of [['the save line', line, { key: 'line:1', newValue: '{"beat":5,' }], ['the note answers', notes, { key: 'notes', newValue: '{}' }]]) {
      ok(fire(code, {}, ev) === '', name + ': nothing is thrown before the page knows whose it is');
      ok(fire(code, { _isClientLink: false }, ev) === 'arm', name + ': the team\'s page still hears the other tab');
      ok(fire(code, { _isClientLink: true }, ev) === '', name + ': a client link does not');
    }
  }

  console.log(failures ? '\nprod-save-line: ' + failures + ' FAILED' : '\nprod-save-line: all checks passed');
  process.exit(failures ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });

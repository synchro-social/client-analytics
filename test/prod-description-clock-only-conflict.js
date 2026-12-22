'use strict';
/*
 * A description save that loses only the CLOCK goes again by itself.
 *
 * A server job (the thumbnail titles job) stamps a freshly created card with a new updated_at while leaving the
 * description text alone. A person saving in that window used to be refused with write_conflict and had to press Save
 * again. The shipped editor and save line run here against a stand-in for the gateway
 * (test/helpers/prod-save-line-bench.js): a conflict where only the clock moved is sent again with the winner's clock, a
 * conflict where the TEXT changed is shown to the person and never sent over it, and a clock that keeps moving does not
 * make the page hammer the server.
 */
const { world } = require('./helpers/prod-save-line-bench');

let failed = 0;
function ok(cond, msg) {
  if (cond) console.log('  ok  ' + msg);
  else { failed++; console.log('FAIL  ' + msg); }
}

// An issue with its description on screen and the editor open on it.
function opened() {
  const w = world({ rows: [{ id: 'del_1', brief: 'old text' }] });
  const page = w.page({ editor: true });
  const state = () => page.state.descriptions.get('del_1');
  page.openId = 'del_1';
  page.live._prodAdoptDescriptionValue('del_1', 'old text', w.server.rows.get('del_1').updated_at);
  page.live._prodBeginDescriptionEdit('del_1');
  return {
    w, page, state, sent: () => w.server.log.map(one => one.body), saved: () => w.server.rows.get('del_1'),
    save(text) { state().draft = text; page.live._prodSaveDescription(null, 'del_1'); }
  };
}

(async () => {
  console.log('clock moved, text did not: sent again with the winner\'s clock');
  {
    const { w, page, state, sent, saved, save } = opened();
    w.server.change('del_1', { title: 'A title from the job' });
    const winner = saved().updated_at;
    save('my new text');
    ok(!state().editing && page.live._prodSavesText(page.issue('del_1')) === 'my new text', 'the editor closes on the new text at the press');
    await w.pass(3000);
    ok(sent().length === 2 && sent()[0].expected_updated_at !== winner && sent()[1].expected_updated_at === winner,
      'the second send carries the clock the server answered with');
    ok(sent()[1].description === 'my new text' && saved().brief === 'my new text', 'and the same text, which is saved');
    ok(!state().editing && state().value === 'my new text' && !state().error, 'the person ends on a saved description with no error');
    ok(page.recorded.length === 0 && page.toasts.join() === 'Description updated', 'a refusal that healed itself is not reported as a failed save');
  }

  console.log('text changed under us: a real conflict, shown, never sent over it');
  {
    const { w, page, state, sent, saved, save } = opened();
    w.server.change('del_1', { brief: 'someone else wrote this' });
    save('my new text');
    await w.pass(60000);
    ok(sent().length === 1 && saved().brief === 'someone else wrote this', 'only one send, and their text stays');
    ok(state().editing && state().draft === 'my new text', 'the editor is open again with what was typed');
    ok(state().value === 'someone else wrote this' && /just changed this description.*Save again to replace theirs/.test(state().error), 'over the winner\'s text, and it says so');
    ok(page.recorded.join() === 'description:write_conflict', 'the refusal is reported');
    save('my new text');
    await w.pass(3000);
    ok(saved().brief === 'my new text' && !state().editing, 'saving again, having seen theirs, replaces it');
  }

  console.log('a clock that keeps moving does not make the page hammer the server');
  {
    const { w, state, sent, saved, save } = opened();
    const answer = w.server.answer;
    let moving = true;
    w.server.answer = body => { if (moving) w.server.change('del_1', { title: 'again' }); return answer(body); };
    save('my new text');
    await w.pass(10 * 60 * 1000);
    ok(sent().length > 2 && sent().length < 30, 'ten minutes of it: ' + sent().length + ' sends');
    ok(!state().editing && saved().brief === 'old text', 'the text stays on the page and in the line');
    moving = false;
    await w.pass(2 * 60 * 1000);
    ok(saved().brief === 'my new text', 'and is saved when the clock stands still');
  }

  if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
  console.log('description clock-only conflict checks passed');
})().catch(error => { console.error(error); process.exit(1); });

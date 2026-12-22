'use strict';
/*
 * Calendar and Samples Notes: one send at a time, and a late answer never
 * clears another card's box.
 *
 * The composer keeps its text and stays live while a note is on its way. A
 * second Enter (or Enter, then Send) started a second send of the same note:
 * two notes on the work item, each copy overwriting the other's view of the
 * thread. And when the answer came back after the person had opened another
 * card's Notes, the code emptied the box that was on screen by then.
 *
 * The real functions are lifted out of the app and run against stand-ins.
 */
const fs = require('fs');
const path = require('path');
const { extractFunction } = require('./helpers/extract-function.js');

let failures = 0;
function ok(cond, label) {
  if (cond) console.log('  ok  ' + label);
  else { console.log('FAIL  ' + label); failures++; }
}
const INDEX = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
const liftAsync = name => 'async ' + extractFunction(INDEX, name);

// A run that stops before its last line (a promise nobody answers) must not read as a pass.
let finished = false;
process.on('exit', code => { if (!finished && code === 0) { console.log('FAIL  the suite stopped before its last check'); process.exitCode = 1; } });

/* Calendar since the note outbox (2026-10-15), Samples since 21 Dec 2026: the click hands the note to
   the outbox (190, _noteOutboxPut / _noteOutboxSend) and frees the box at
   once; the send runs behind it and a failed one stays in the thread as "Not
   sent" with Retry (docs/syncview-design/tests/note-send-outbox-browser.js).
   What this suite still holds both to: one note per click, the box
   free at the click, and nothing done to another card's box. */
function build(P) {
  const env = { queued: [], sent: [], rendered: 0, state: { open: 'card-1', root: 'A note' } };
  const api = new Function('env', `
    let ${P}ComposerSending = false;
    let ${P}OpenCommentsPid = env.state.open;
    let ${P}RootDraft = env.state.root;
    let ${P}RootDraftRestored = '';
    let ${P}ReplyTarget = null;
    let ${P}EditTarget = null;
    let ${P}ComposeComp = 'video', ${P}ComposeAudience = 'internal', ${P}ComposeIsTweak = false;
    const ${P}EditDrafts = {};
    const ${P}ReplyDrafts = {};
    const ${P === '_cal' ? 'calState' : 'sxrState'} = { posts: [{ id: 'card-1' }, { id: 'card-2' }] };
    const ${P}CaptureModalDrafts = () => {};
    const ${P}SaveCommentEdit = async () => true;
    const ${P}NoteDraftSet = () => {};
    const ${P}ReplyDraftsPersist = () => {};
    const ${P}RenderCommentsModal = () => { env.rendered++; };
    const ${P}FindCompForCommentId = () => 'video';
    const ${P}ComponentsFor = () => ['video'];
    // OPEN_REPAIRS 733: the part comes from the parts the card offers; these cards offer the video.
    const ${P}ComposeCompOf = (post, picked) => ${P}ComponentsFor(post).indexOf(picked) >= 0 ? picked : ${P}ComponentsFor(post)[0];
    const _prodCanonicalCommentGate = () => ({ linked: false, ready: true });
    const ${P}CommentSendPending = () => false;
    const ${P}CommentRole = () => 'smm';
    const ${P}CurrentAuthor = () => 'Fixture';
    const _calCurrentAuthorId = () => 'm1';   // both surfaces ask the Calendar's
    const ${P}NextTweakRound = () => 1;
    const svTrialNotesBody = (post, body) => body;   // trial reels (189): no trial on these cards, the words go as typed
    let n = 0;
    const ${P}MintCommentId = () => 'c_' + (++n);
    const _noteOutboxPut = e => { env.queued.push(e); return e; };
    const _noteOutboxSend = id => { env.sent.push(id); return Promise.resolve(true); };
    const showNotify = () => {};
    const _noteIsDoublePress = () => false, _noteBackInBoxSet = () => {};   // a real double press: comments-instant-send-browser.js, case Q
    const document = { getElementById: () => null };
    const setTimeout = () => 0;
    const sessionStorage = { removeItem() {} };
    const SXR_COMPONENTS = ['video', 'graphic'];
    // OPEN_REPAIRS 639: a dropped second send is reported; counted here, test/calendar-reports-browser.js runs the real one.
    const ${P}ReportDropped = (action, pid, part) => { (env.dropped = env.dropped || []).push([action, pid, part]); };
    ${liftAsync(P + 'SubmitComposerNow')}
    ${liftAsync(P + 'SubmitComposer')}
    return {
      submit: ${P}SubmitComposer,
      openOther: (pid, text) => { ${P}OpenCommentsPid = pid; ${P}RootDraft = text; },
      root: () => ${P}RootDraft,
    };
  `)(env);
  return { env, api };
}

(async () => {
  for (const [surface, prefix] of [['Calendar', '_cal'], ['Samples', '_sxr']]) {
    const { env, api } = build(prefix);
    const first = api.submit();
    const second = api.submit();
    await Promise.all([first, second]);
    ok(env.queued.length === 1 && env.sent.length === 1, surface + ': Enter twice sends the note once');
    ok(api.root() === '', surface + ': the box is free the moment the note is sent');
    ok(env.queued[0].body === 'A note' && env.queued[0].pid === 'card-1' && env.sent[0] === env.queued[0].id, surface + ': the outbox gets the note, with its own id, for its own card');
    api.openOther('card-2', 'Half a note on another card');
    ok(api.root() === 'Half a note on another card', surface + ': what is typed on another card is left alone');
    api.openOther('card-1', 'A second note');
    await api.submit();
    ok(env.queued.length === 2 && env.queued[1].body === 'A second note' && env.queued[1].id !== env.queued[0].id, surface + ': the next note sends normally, with a new id');
  }
  finished = true;
  if (failures) { console.log('\n' + failures + ' check(s) failed'); process.exit(1); }
  console.log('\nnotes-composer-one-send: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });

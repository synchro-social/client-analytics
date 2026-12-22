'use strict';
// Refusal-log triage 25 Sep 2026: real people clicked Reply or Mark done on a note before the card's thread had loaded,
// and the write path refused its own action (canonical_comment_read_required). The first fix drew the buttons switched
// off until the thread was read, which people met as a dead "Notes are still loading" button (owner, 14 and 21 Dec
// 2026). Now the buttons always work: a click made while the notes are being read is shown at once, and the save itself
// waits for the thread, so the refusal cannot come back either.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeWorld } = require('./helpers/note-actions-world.js');

const INDEX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const { extractFunction } = require('./helpers/extract-function.js');
const extract = name => extractFunction(INDEX, name);
const canonicalRoot = { id: 'c1', canonical: true, can_edit: true, can_resolve: true, can_delete: true, done: false };
const buttons = html => html.match(/<button[^>]*>/g) || [];
for (const p of ['_cal', '_sxr']) {
  const ctx = { _jsAttrArg: v => JSON.stringify(String(v)), _sxrJsArg: v => JSON.stringify(String(v)), svReactBtnsHtml: () => '' };
  for (const n of ['CommentRole', 'MsgIsTweak', 'CanDeleteComment', 'CanResolveComment']) ctx[p + n] = () => n === 'CommentRole' ? 'smm' : true;
  vm.createContext(ctx);
  vm.runInContext(extract(p + 'CommentActionsHtml'), ctx);
  for (const done of [false, true]) {
    const drawn = buttons(ctx[p + 'CommentActionsHtml']({ ...canonicalRoot, done }, false, false));
    assert(drawn.length >= 3, p + ': the note has its buttons');
    for (const b of drawn) assert.doesNotMatch(b, /\sdisabled\b|loading/i, p + ': no button is ever switched off or says loading: ' + b);
  }
}
for (const f of fs.readdirSync(path.join(__dirname, '..', 'src', 'index'))) {
  if (f.endsWith('.part')) assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'src', 'index', f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''), /Notes are still loading/, f + ' tells nobody that notes are still loading');
}

(async () => {
  for (const surface of ['calendar', 'sxr']) {
    const w = makeWorld({ surface, link: 'unlooked' });
    w.toggle('n1');
    assert.equal(w.shown('n1'), 'done', surface + ': a click before the notes are read shows at once');
    w.remove('n2');
    assert.equal(w.shown('n2'), 'deleted');
    await w.settle();
    assert.equal(w.saved('n1') + ' ' + w.saved('n2'), 'done deleted', surface + ': and is saved on the thread, not only on the card');
    assert.equal(w.stored('n1'), 'done');
    assert.equal(w.failure(), '');
  }
  console.log('cal-comment-actions-wait-for-thread: a click never waits for the comment thread \u2705');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });

// Plain words for a stale-thread refusal, no code; other failures keep theirs.
const failureHtml = extract('_writeUiCommentActionFailureHtml');
const fctx = { _calEsc: v => String(v) };
vm.createContext(fctx);
vm.runInContext(failureHtml, fctx);
const stale = fctx._writeUiCommentActionFailureHtml({ action: 'resolve', message: 'canonical_comment_read_required' }, 'retry()');
assert.match(stale, /This note changed while you were looking at it\. It's been refreshed; try again if needed\./);
assert.doesNotMatch(stale, /canonical_comment_read_required|code:/, 'no technical code for a stale-thread refusal');
assert.match(stale, /Retry/);
const other = fctx._writeUiCommentActionFailureHtml({ action: 'resolve', message: 'comment_forbidden' }, 'retry()');
assert.match(other, /That change to the note was not saved\. \(code: comment_forbidden\)/, 'other refusals keep their code for support');

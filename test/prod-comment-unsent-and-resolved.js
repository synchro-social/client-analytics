'use strict';
/*
 * SyncLinear comments: two things the reader could lose or misread.
 *
 * 1. One composer per card. A comment typed and not yet sent was wiped the
 *    moment Reply or Edit was clicked on another comment. Reply must carry the
 *    typed text; Edit must ask before replacing it.
 * 2. A resolved thread printed its stored timestamp as it came
 *    ("Resolved 2026-10-07T18:22:11.482+00:00"). It must read like every other
 *    comment time.
 *
 * The real functions are lifted out of the app and run against stand-ins.
 */
const fs = require('fs');
const path = require('path');
const { extractFunction, stripNonCode } = require('./helpers/extract-function.js');

let failures = 0;
function ok(cond, label) {
  if (cond) console.log('  ok  ' + label);
  else { console.log('FAIL  ' + label); failures++; }
}

const INDEX = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
const lift = name => extractFunction(INDEX, name);

function composer(draft) {
  const env = { draft, confirms: [], kept: [], renders: 0 };
  env.begin = new Function('env', `
    const comments = { c1: { id: 'c1', body: 'old comment text', audience: 'internal', version: 3, row_updated_at: 'T1', parent_id: '' } };
    const _prodComments = { find: (id, commentId) => comments[commentId] || null };
    const _prodCommentDraftFor = () => env.draft;
    const _prodCommentDraftKeep = (id, draft) => env.kept.push({ body: draft.body, parentId: draft.parentId });
    const _prodRender = () => { env.renders++; };
    const showConfirm = (title, msg, onYes, yesLabel) => env.confirms.push({ title, msg, onYes, yesLabel });
    const setTimeout = () => 0;
    ${lift('_prodCommentBegin')}
    return _prodCommentBegin;
  `)(env);
  return env;
}
const fresh = body => ({ body, audience: 'internal', requestId: '', action: 'add', commentId: '', parentId: '', error: '' });

// --- Reply keeps what was typed ------------------------------------------------
{
  const env = composer(fresh('half a thought I have not sent'));
  env.begin('d1', 'add', 'c1');
  ok(env.draft.body === 'half a thought I have not sent', 'Reply keeps the unsent text in the box');
  ok(env.draft.parentId === 'c1', 'and aims it at the comment being replied to');
  ok(env.kept.length === 1 && env.kept[0].parentId === 'c1', 'the stored copy follows it to that thread');
  ok(env.confirms.length === 0, 'with no question asked');
}

// --- Edit asks before replacing unsent text -----------------------------------
{
  const env = composer(fresh('half a thought I have not sent'));
  env.begin('d1', 'edit', 'c1');
  ok(env.confirms.length === 1, 'Edit asks before replacing an unsent comment');
  ok(env.draft.body === 'half a thought I have not sent' && env.draft.action === 'add',
    'and nothing changes until the reader answers');
  env.confirms[0].onYes();
  ok(env.draft.action === 'edit' && env.draft.body === 'old comment text' && env.draft.commentId === 'c1',
    'saying yes starts the edit');
}

// --- no unsent text: both behave as before --------------------------------------
{
  const env = composer(fresh(''));
  env.begin('d1', 'edit', 'c1');
  ok(env.confirms.length === 0 && env.draft.action === 'edit' && env.draft.body === 'old comment text',
    'Edit with an empty box starts at once');
  const reply = composer(fresh('   '));
  reply.begin('d1', 'add', 'c1');
  ok(reply.draft.body === '' && reply.draft.parentId === 'c1', 'Reply with an empty box starts empty');
}

// --- an edit in progress is not lost to another comment's Reply or Edit ----------
{
  const editing = Object.assign(fresh('old comment text, being edited'), { action: 'edit', commentId: 'c1', currentBody: 'old comment text' });
  const env = composer(editing);
  env.begin('d1', 'add', 'c1');
  ok(env.confirms.length === 1 && env.draft.action === 'edit' && env.draft.body === 'old comment text, being edited',
    'Reply asks before dropping a changed edit');
  env.confirms[0].onYes();
  ok(env.draft.action === 'add' && env.draft.body === '', 'and its text is not turned into a reply');
  const again = composer(Object.assign({}, editing, { action: 'edit', commentId: 'c1', body: 'old comment text, being edited' }));
  again.begin('d1', 'edit', 'c1');
  ok(again.confirms.length === 0 && again.draft.body === 'old comment text, being edited', 'Edit on the comment being edited keeps the change');
}

// --- what was discarded stays gone, and an edit survives a refresh ----------------
{
  const page = store => new Function('store', `
    const comments = { c1: { id: 'c1', body: 'old comment text', audience: 'client', version: 3, row_updated_at: 'T1', parent_id: '' } };
    const _prodState = { commentDrafts: new Map() };
    const _prodComments = { find: (id, commentId) => comments[commentId] || null };
    const _prodCommentDraftClient = () => 'fixture';
    const _svDraftSave = (s, c, card, f, text, meta) => { if (String(text).trim()) store.set(card, JSON.parse(JSON.stringify({ text, meta: meta || {} }))); else store.delete(card); return true; };
    const _svDraftRead = (s, c, card) => store.get(card) || null;
    const _svDraftClear = (s, c, card) => { store.delete(card); };
    const _prodRender = () => {};
    const showConfirm = (title, msg, onYes) => onYes();
    const setTimeout = () => 0;
    ${lift('_prodCommentDraftFor')}
    ${lift('_prodCommentDraftKeep')}
    ${lift('_prodDraftDiscard')}
    ${lift('_prodCommentDraftInput')}
    ${lift('_prodCommentCancel')}
    ${lift('_prodCommentBegin')}
    return { begin: _prodCommentBegin, input: _prodCommentDraftInput, draft: _prodCommentDraftFor, discard: _prodDraftDiscard, cancel: _prodCommentCancel };
  `)(store);
  const store = new Map();
  const a = page(store);
  a.input('d1', 'a new comment, not sent');
  a.begin('d1', 'edit', 'c1');   // "Discard and edit"
  ok(page(store).draft('d1').body === '', 'the comment the person discarded does not come back after a refresh');
  a.input('d1', 'old comment text, made better');
  const back = page(store).draft('d1');
  ok(back.action === 'edit' && back.commentId === 'c1' && back.body === 'old comment text, made better' && back.restored === true,
    'an unsaved edit comes back after a refresh, as that edit');
  ok(back.expectedVersion === 3 && back.expectedUpdatedAt === 'T1' && back.currentBody === 'old comment text' && back.audience === 'client',
    'against the version it was started from');
  a.input('d1', 'old comment text');
  ok(!store.size, 'an edit put back to the original leaves nothing behind');
  a.input('d1', 'changed again');
  a.cancel('d1');
  ok(page(store).draft('d1').action === 'add' && page(store).draft('d1').body === '', 'Cancel ends it for good');
  const b = page(store);
  b.begin('d1', 'edit', 'c1'); b.input('d1', 'changed a third time');
  const c = page(store); c.draft('d1'); c.discard('d1');
  ok(c.draft('d1').action === 'add' && c.draft('d1').body === '' && !store.size, 'Discard on a restored edit goes back to an empty comment');
  ok(/_prodState\.commentDrafts\.delete\(String\(id\)\);\s*_svDraftClear\('prod', _prodCommentDraftClient\(id\), String\(id\), 'comment'\);\s*\}\s*_prodComments\.adopt/.test(lift('_prodSubmitComment')),
    'a saved edit drops its stored copy');
}

// --- a reply stands under the comment it answers -----------------------------------
{
  const order = new Function(`${lift('_prodCommentThreadOrder')} return _prodCommentThreadOrder;`)();
  const ids = list => order(list.map(([id, parent_id]) => ({ id, parent_id: parent_id || '' }))).map(c => c.id).join(',');
  ok(ids([['a'], ['b'], ['a1', 'a'], ['b1', 'b'], ['a2', 'a']]) === 'a,a1,a2,b,b1', 'replies follow their own comment, by time');
  ok(ids([['x1', 'gone'], ['a'], ['a1', 'a']]) === 'x1,a,a1', 'a reply to a comment that is not loaded keeps its place');
  ok(ids([['a', 'b'], ['b', 'a']]).split(',').length === 2, 'two that name each other are both still shown');
}

// --- resolved time ---------------------------------------------------------------
{
  const when = new Function(`
    ${lift('_prodCommentTime')}
    ${lift('_prodCommentResolvedWhen')}
    return _prodCommentResolvedWhen;
  `)();
  const twoHoursAgo = new Date(Date.now() - 2 * 3600000).toISOString();
  ok(when(twoHoursAgo) === '2h ago', 'a resolved time two hours old reads "2h ago"');
  ok(!/T\d\d:\d\d/.test(when(new Date(Date.now() - 40 * 86400000).toISOString())),
    'an older one reads as a date, never a raw timestamp');
  ok(when('some time') === 'some time', 'a value that is not a date is shown as it is');
  const html = stripNonCode(lift('_prodCommentHTML'));
  ok(/_prodCommentResolvedWhen\(c\.resolved_at\)/.test(html) && !/_calEsc\(c\.resolved_at\)/.test(html),
    'the comment line prints the readable form, not the stored value');
}

if (failures) { console.log('\n' + failures + ' check(s) failed'); process.exit(1); }
console.log('\nprod-comment-unsent-and-resolved: all checks passed');

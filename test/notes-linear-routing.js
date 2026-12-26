'use strict';
/*
 * Part B — Notes component picker + Linear routing regression.
 *
 * Run: node test/notes-linear-routing.js   (exit 0 = all good)
 *
 * Extracts the REAL _calLinearUrlFor from ../index.html and asserts the routing
 * contract, plus shipped-code assertions that tie the regression to index.html:
 *  - a NEW root note targets the picked component (_calComposeComp, default Video);
 *  - a note is posted to Linear ONLY for video/thumbnail (never caption/title),
 *    via _calLinearUrlFor, gated explicitly on comp === 'video' || 'graphic';
 *  - the composer renders the component picker over the card's active components;
 *  - the modal open resets the picker to Video;
 *  - reply->component resolution iterates the full CAL_REVIEW_COMPONENTS set.
 */
const fs = require('fs');
const path = require('path');
const INDEX = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');

/* OPEN_REPAIRS item 96: the hand-rolled scanner this replaced could not
   read a regex literal, so it mis-extracted this file's own subjects --
   silently, while still passing, because an assertion made with
   `/pattern/.test(source)` can be satisfied by a NEIGHBOURING function in
   the over-extracted text. Measured before the swap, in this file's
   targets alone: see test/extract-function-integrity.js, which now fails
   if any suite's extraction diverges again. */
const { extractFunction } = require('./helpers/extract-function.js');
function grabFunc(name) {
  return extractFunction(INDEX, name);
}

const mod = new Function(grabFunc('_calLinearUrlFor') + '\n;return { _calLinearUrlFor };')();
const { _calLinearUrlFor } = mod;

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; } else { fail++; console.log('  ❌ ' + m); } };

// ---- 1) _calLinearUrlFor resolves video/graphic ids; caption/title -> '' ----
const post = { linear_issue_id: 'https://linear.app/x/issue/VID-1', graphic_linear_issue_id: 'https://linear.app/x/issue/GRA-1' };
ok(_calLinearUrlFor(post, 'video') === 'https://linear.app/x/issue/VID-1', "video -> linear_issue_id");
ok(_calLinearUrlFor(post, 'graphic') === 'https://linear.app/x/issue/GRA-1', "graphic -> graphic_linear_issue_id");
ok(_calLinearUrlFor(post, 'caption') === '', "caption -> '' (no Linear)");
ok(_calLinearUrlFor(post, 'title') === '', "title -> '' (no Linear)");
// the helper historically falls through to the video id for an unknown comp —
// which is exactly why _calAppendComment gates explicitly on video/graphic.
ok(_calLinearUrlFor(post, 'something-else') === 'https://linear.app/x/issue/VID-1', "unknown comp falls through to video id (so the caller MUST gate)");

// ---- 2) routing gate mirrors the shipped _calAppendComment ----
function wouldPostTo(comp) { return (comp === 'video' || comp === 'graphic') ? _calLinearUrlFor(post, comp) : null; }
ok(wouldPostTo('video') === 'https://linear.app/x/issue/VID-1', "video note routes to Linear");
ok(wouldPostTo('graphic') === 'https://linear.app/x/issue/GRA-1', "thumbnail note routes to Linear");
ok(wouldPostTo('caption') === null, "caption note NEVER routes to Linear");
ok(wouldPostTo('title') === null, "title note NEVER routes to Linear");
ok(_calLinearUrlFor({}, 'video') === '', "unlinked video -> empty url (post no-ops, no error)");

// ---- 3) shipped-code assertions ----
const append = grabFunc('_calAppendComment');
ok(/_calComposeCompOf\(post, _calComposeComp\)/.test(append),
   "root comp uses the picked _calComposeComp, validated against the parts the card offers");
ok(/if \(comp === 'video' \|\| comp === 'graphic'\) \{[\s\S]*?_calPostLinearComment\(_calLinearUrlFor\(post, comp\), msg\.body, msg\.author, \{[\s\S]*?post, component: comp/.test(append),
   "native comment routing is gated on video/graphic and carries the card/component identity");
const composer = grabFunc('_calComposerHtml');
ok(/data-cm-toggle="comp"/.test(composer) && /_calSetComposeComp\(/.test(composer) && /_calComposeCompsFor\(post\)\.map/.test(composer),
   "composer renders the component picker over the parts the card offers");
const find = grabFunc('_calFindCompForCommentId');
ok(/for \(const c of CAL_REVIEW_COMPONENTS\)/.test(find),
   "reply->component resolution iterates the full CAL_REVIEW_COMPONENTS set");
ok(/_calComposeComp = _calComposeCompOf\(calState\.posts\.find\(p => p\.id === pid\), 'video'\);/.test(INDEX), "modal open resets the picker to Video, or to the first part the post has");

// ---- 4) the parts a new note can be about (OPEN_REPAIRS 733) ----
// A Video or Thumbnail with no work item and no file of its own is not on the post, so it is not offered.
const offerFor = client => new Function('_calComponentsFor', 'CAL_COMPONENTS', '_calCompLinked', 'svTrialNotesLetter', '_isClientLink', '_calNormStatus',
  grabFunc('_calComposeCompsFor') + grabFunc('_calComposeCompOf') + '; return { list: _calComposeCompsFor, pick: _calComposeCompOf };')(
  () => ['video', 'graphic', 'caption'], ['video', 'graphic', 'caption'],
  (post, c) => !!(c === 'graphic' ? post.graphic_deliverable_id : c === 'video' ? post.video_deliverable_id : true),
  post => post.trial || '', client, s => s);
const offer = offerFor(false), offerClient = offerFor(true);
const pictures = { graphic_deliverable_id: 'del_g', thumbnail_url: 'https://media.fixture.test/folder' };
ok(offer.list(pictures).join() === 'graphic,caption', "a post with no video (no work item, no file) offers Thumbnail and Caption");
const oldVideo = Object.assign({ video_deliverable_id: 'del_v', video_status: 'N/A' }, pictures);
ok(offerClient.list(oldVideo).join() === 'graphic,caption' && offer.list(oldVideo).join() === 'video,graphic,caption', "a client is never offered a part marked N/A; the team still is");
ok(offerClient.list(Object.assign({}, oldVideo, { graphic_status: 'N/A', caption_status: 'N/A' })).length === 3, "a post with every part at N/A still leaves the client a part to write about");
ok(offer.pick(pictures, 'video') === 'graphic', "and a note aimed at its video goes to the first part it has");
ok(offer.list({ video_deliverable_id: 'del_v', graphic_deliverable_id: 'del_g' }).join() === 'video,graphic,caption', "a post with both work items offers all three");
ok(offer.list({ asset_url: 'https://f.io/x', thumbnail_url: 'https://media.fixture.test/t.png' }).join() === 'video,graphic,caption', "media with no work item is still offered (a card from before work items)");
ok(offer.list({ trial: 'B' }).join() === 'video,caption', "a trial card's video is offered");
ok(offer.list({}).join() === 'caption' && offer.pick({}, 'video') === 'caption', "a post with neither falls to the caption");
ok(offer.list(null).join() === 'video,graphic,caption', "no card: the plain list");
const auto = grabFunc('_calApplyAutoStatus');
ok(/\(which === 'video' \|\| which === 'graphic'\) && !_calCompLinked\(post, which\) && _writeUiUnlinkedStatusRefused\(which\)\) return false;/.test(auto),
   "an automatic status move is not started on a Video or Thumbnail with no work item");
const refused = new Function('_writeUiAuthoritySnapshot', '_writeUiTeam', grabFunc('_writeUiUnlinkedStatusRefused') + '; return _writeUiUnlinkedStatusRefused;');
const team = c => c === 'graphic' ? 'graphics' : 'video';
ok(refused(() => null, team)('video') === true, "before the first flag read, a status on a part with no work item counts as refused");
ok(refused(() => ({ video: 'syncview', graphics: 'syncview' }), team)('graphic') === true, "SyncView-owned work: refused");
ok(refused(() => ({ video: 'linear', graphics: 'syncview' }), team)('video') === false, "only a team read as Linear-owned is let through");

console.log(`\nnotes-linear-routing: ${pass} passed, ${fail} failed  ${fail ? '❌' : '✅'}`);
process.exit(fail ? 1 : 0);

'use strict';
/* "Write a comment first." leaves the screen as soon as words are typed. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'index', '230-production-create-comments.js.part'), 'utf8');
const start = src.indexOf('function _prodCommentDraftInput(');
const fn = src.slice(start, src.indexOf('function _prodCommentBegin(', start));

const draft = { body: '', error: 'Write a comment first.', requestId: '' };
const nag = { outerHTML: 'red words' };
const run = new Function('_prodCommentDraftFor', '_prodCommentDraftKeep', 'document', 'CSS', fn + 'return _prodCommentDraftInput;')(
    () => draft, () => {}, { querySelector: () => nag }, { escape: String });

run('card', '   ');
assert.strictEqual(nag.outerHTML, 'red words', 'spaces alone do not answer the note');
draft.error = 'Write a comment first.';
run('card', 'hello');
assert(/Ctrl\/Cmd Enter/.test(nag.outerHTML), 'the note gives way to the key hint');
assert.strictEqual(draft.error, '');

nag.outerHTML = 'save failed';
draft.error = 'The save was refused.';
run('card', 'hello again');
assert.strictEqual(nag.outerHTML, 'save failed', 'other errors stay on screen');
console.log('prod-comment-empty-note-clears OK');

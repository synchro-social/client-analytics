'use strict';
/*
 * Production's default "Active" list must show cards in Alfred Review, between
 * For SMM approval and For Kasper approval. The Active tab keeps an explicit list of
 * statuses; Alfred Review was missing from it, so a card moved to Alfred Review
 * vanished from the default list (it stayed in "All issues").
 */
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { extractFunction } = require('./helpers/extract-function');

const INDEX = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
const source = extractFunction(INDEX, '_prodTabAllows');
// eslint-disable-next-line no-new-func
const make = tab => new Function('_prodState', '_prodArtifactStatus', source + '\nreturn _prodTabAllows;')({ tab }, s => s);

const active = make('active');
for (const s of ['todo', 'prog', 'smm', 'alfred', 'kasper', 'client', 'tweak', 'scheduled']) {
  assert.equal(active(s), true, 'Active tab shows ' + s);
}
assert.equal(active('approved'), false, 'Active still hides approved');
assert.equal(make('all')('alfred'), true, 'All issues shows alfred');
assert.equal(make('backlog')('alfred'), false, 'Backlog does not show alfred');
console.log('production active tab includes alfred review checks passed');

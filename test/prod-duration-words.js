'use strict';
// SyncLinear writes "1 minute", never "1 minutes": a time under a minute was counted as 1 after the plural was chosen.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'src/index/220-production-attribution-views.js.part'), 'utf8');
const start = src.indexOf('function _prodDurationText(ms) {');
const end = src.indexOf('\n        }', start);
assert(start > 0 && end > start, '_prodDurationText is found');
const words = new Function(src.slice(start, end + 10) + '\nreturn _prodDurationText;')();
assert.strictEqual(words(20000), '1 minute');
assert.strictEqual(words(60000), '1 minute');
assert.strictEqual(words(150000), '2 minutes');
assert.strictEqual(words(3600000), '1 hour');
assert.strictEqual(words(8 * 86400000), '8 days');
assert.strictEqual(words(0), '');
console.log('prod-duration-words: all checks passed');

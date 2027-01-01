'use strict';

/* Every search box compares through _svFold: a name typed with or without its accents is found. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const src = f => fs.readFileSync(path.join(__dirname, '..', 'src/index', f), 'utf8');
const line = (text, name) => text.split('\n').find(l => l.trim().startsWith('function ' + name + '('));

const names = src('070-core-client-names.js.part');
const briefs = src('050-market-briefs.js.part');
const shared = src('095-shared-client.js.part');
const picker = shared.slice(shared.indexOf('function _svClientMatches('), shared.indexOf('function _svClientMatches(') + 600);
const body = picker.slice(0, picker.indexOf('\n    }') + 6);

const { clientSearchMatches, highlightMatch, _svClientMatches } = new Function('WL_CLIENT_NAMES', [
    line(names, '_svFold'), line(briefs, 'clientSearchMatches'), line(briefs, 'highlightMatch'),
    'const _svCanon = n => n;', body,
    'return { clientSearchMatches, highlightMatch, _svClientMatches };',
].join('\n'))(['Zoë Vale', 'Renée Lark', 'Rene Plain']);

assert.deepStrictEqual(clientSearchMatches('zoe', ['Zoë Vale', 'Rene Plain']), ['Zoë Vale']);
assert.deepStrictEqual(clientSearchMatches('PLAÍN', ['Rene Plain']), ['Rene Plain']);
assert.deepStrictEqual(_svClientMatches('renee'), ['Renée Lark']);
assert.deepStrictEqual(_svClientMatches('rene'), ['Rene Plain', 'Renée Lark']);
assert.strictEqual(highlightMatch('Zoë Vale', 'zoe'), '<span class="s-match">Zoë</span> Vale');

assert.deepStrictEqual(clientSearchMatches('zoe   VALE', ['Zoë Vale']), ['Zoë Vale']);
assert.strictEqual(highlightMatch('Zoë Vale', 'zoe  va'), '<span class="s-match">Zoë Va</span>le');

const jumpSrc = src('096-quick-jump.js.part');
const jumpBody = jumpSrc.slice(jumpSrc.indexOf('function _svJumpClients('));
const jump = new Function('WL_CLIENT_NAMES', [line(names, '_svFold'), jumpBody.slice(0, jumpBody.indexOf('\n    }') + 6), 'return _svJumpClients;'].join('\n'))(['Zoë Vale', 'Rene Plain']);
assert.deepStrictEqual(jump('zoe  VALE'), ['Zoë Vale']);

console.log('PASS search-accents');

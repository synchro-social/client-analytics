'use strict';
/*
 * The page's real client names module (src/index/070-core-client-names.js.part) run on its own, starting from a
 * made-up list of names: what a name's address is, and what the page learns about renamed clients.
 *
 *   const names = clientNames({ seed: ['Ada Stone'] });
 *   names.wlLearnClientIds([{ client_slug: 'adastone', client_name: 'Stone Studio' }]);
 *   names.wlNormalizeClient('Stone Studio')   // 'adastone'
 *
 * `store` is the browser's saved data: pass the same object again for the next page load. `search` is the part of the
 * address after the "?" (a client link has c=).
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.resolve(__dirname, '../../src/index/070-core-client-names.js.part'), 'utf8');
const SEED = /const WL_CLIENT_NAMES = \[[\s\S]*?\n {4}\];/;
const EXPORTS = /\nexport \{([\s\S]*?)\};\s*$/;
if (!SEED.test(SRC) || !EXPORTS.test(SRC)) throw new Error('070-core-client-names.js.part no longer has the shape this helper reads');
const page = new vm.Script(SRC.replace(SEED, 'const WL_CLIENT_NAMES = SEED;').replace(EXPORTS, '\n({$1});'));

module.exports = function clientNames({ seed = [], store = {}, search = '' } = {}) {
  return page.runInNewContext({
    SEED: seed.slice(),
    URLSearchParams,
    svRoute: { search: () => search },
    localStorage: {
      getItem: key => (key in store ? store[key] : null),
      setItem: (key, value) => { store[key] = String(value); },
    },
  });
};

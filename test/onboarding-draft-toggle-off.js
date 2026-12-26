'use strict';
/*
 * REGRESSION GUARD: a switch the client turned OFF on the onboarding form stays
 * off when their draft is restored.
 *
 * "Build my own thumbnail look" starts ON. The restore only ever turned switches
 * on, so a client who chose "you design it for me" and refreshed (or came back
 * later) had the switch flip back, and the form then went out saying they had
 * picked a font and style themselves. Found by the click test of 23 Dec 2026.
 *
 * The real restore runs here against a small stand-in for the form.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { extractFunction } = require('./helpers/extract-function.js');

const INDEX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const lift = name => extractFunction(INDEX, name);

function restored(draft, startsOn) {
  const toggles = Object.keys(startsOn).map(key => ({
    checked: startsOn[key],
    getAttribute: a => (a === 'data-ob-toggle' ? key : null)
  }));
  const form = {
    querySelectorAll: sel => (sel === '[data-ob-toggle]' ? toggles : []),
    insertAdjacentHTML: () => {}
  };
  const document = { getElementById: id => (id === 'obForm' ? form : null), querySelector: () => null };
  const localStorage = { getItem: () => JSON.stringify(draft) };
  const noop = ['_obRebuildRep', '_obToggleAi', '_obUpdateLikeness', '_obStyleSel', '_obBrollSync', '_obFilmSync',
    '_obThumbSync', '_obThumbBuildSync', '_obSyncSelects', '_obTogglePodcast'].map(n => `const ${n} = () => {};`).join('\n');
  new Function('document', 'localStorage', `const OB_DRAFT_KEY = 'draft';\n${noop}\n${lift('_obRestoreDraft')}\n_obRestoreDraft();`)(document, localStorage);
  return Object.fromEntries(toggles.map(t => [t.getAttribute('data-ob-toggle'), t.checked]));
}

const form = { thumbnail_build: true, thumb_hl: false };
assert.deepStrictEqual(restored({ thumbnail_build: false, thumb_hl: false }, form), { thumbnail_build: false, thumb_hl: false },
  'a switch that starts on and was turned off comes back off');
assert.deepStrictEqual(restored({ thumbnail_build: true, thumb_hl: true }, form), { thumbnail_build: true, thumb_hl: true },
  'a switch that was turned on comes back on');
assert.deepStrictEqual(restored({ first_name: 'Test' }, form), form,
  'a draft from before the switch existed leaves it where the form starts it');

console.log('onboarding-draft-toggle-off: a switch turned off stays off when the draft comes back ✅');

// The dot of a subtitle look is a required choice: it is drawn like a tick box, not in the faint border colour that
// nobody could see on the dark page (26 Dec 2026).
assert.match(INDEX, /\.ob-stp-dot\{[^}]*border:1\.7px solid var\(--text-muted\)/, 'the empty dot of a subtitle look can be seen');

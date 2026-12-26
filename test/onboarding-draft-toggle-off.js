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

/* "Can we use that to build your avatar?" (required) is drawn only once the photos or the clip are on the form, so the
 * restore finds no such question while it puts the other answers back. Its answer was lost on every refresh, under a
 * line that said nothing was lost (26 Dec 2026). The question's own drawing is the real one. */
function likeness(draft) {
  let radios = [];
  const photos = { value: '', getAttribute: () => 'photos_link' };
  const wrap = { set innerHTML(html) { radios = [...html.matchAll(/type="radio" name="ai_use_existing" value="(\w+)"/g)].map(m => ({ value: m[1], checked: false })); },
    querySelector: sel => find(sel) };
  const extra = { style: {} };
  const find = sel => (/^input\[name="ai_use_existing"\]/.test(sel)
    ? radios.find(r => (/:checked/.test(sel) ? r.checked : r.value === (sel.match(/value="(\w+)"/) || [])[1])) || null
    : sel === '[data-ob="photos_link"]' ? photos : null);
  const form = { querySelector: find, querySelectorAll: sel => (sel === '[data-ob]' ? [photos] : []), insertAdjacentHTML: () => {} };
  const document = { getElementById: id => ({ obForm: form, obAiLikenessWrap: wrap, obAiNew: extra })[id] || null, querySelector: find };
  const noop = ['_obRebuildRep', '_obToggleAi', '_obStyleSel', '_obBrollSync', '_obFilmSync', '_obThumbSync', '_obThumbBuildSync',
    '_obSyncSelects', '_obTogglePodcast'].map(n => `const ${n} = () => {};`).join('\n');
  new Function('document', 'localStorage', `const OB_DRAFT_KEY = 'draft', OB_DRIVE_NOTE = '';\n${noop}\n${['_obFieldVal', '_obUpdateLikeness', '_obUpdateLikenessVisibility', '_obRestoreDraft'].map(lift).join('\n')}\n_obRestoreDraft();`)(
    document, { getItem: () => JSON.stringify(draft) });
  return [(radios.find(r => r.checked) || {}).value, extra.style.display];
}
assert.deepStrictEqual(likeness({ photos_link: 'https://example.com/p', ai_use_existing: 'yes' }), ['yes', 'none'], '"Yes, use those" comes back');
assert.deepStrictEqual(likeness({ photos_link: 'https://example.com/p', ai_use_existing: 'no' }), ['no', 'block'], '"No" comes back, with the box for the new link');
assert.deepStrictEqual(likeness({ photos_link: 'https://example.com/p' }), [undefined, 'none'], 'no answer stays no answer');

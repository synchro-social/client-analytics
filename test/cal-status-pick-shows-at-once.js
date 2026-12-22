'use strict';
// Calendar card status pick shows on screen at once, and the card save starts its "is saving on" read early
// (owner, 4 Dec 2026: "I prefer the status to change immediately even if it's not saved yet").
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
require('./helpers/single-file-index.js');
const INDEX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const { extractFunction } = require('./helpers/extract-function.js');

// 1) The pick paints in place first, then identifies the edited post for the repaint before saving.
const pick = extractFunction(INDEX, '_calStatusPick');
for (const source of [pick, extractFunction(INDEX, '_calSetAllStatus')]) {
  assert.ok(/_calPaintStatusNow\(pid\);\s*requestAnimationFrame\(\(\) => setTimeout\(\(\) => \{\s*_calRenderBody\(\{ preserveScroll: true, statusPost: post \}\);\s*_calFlushCardSave\(pid\);/.test(source),
    'the pick paints in place, then repaints the edited post and saves after the next paint');
}
assert.ok(pick.indexOf('_calPaintStatusNow') < pick.indexOf('_calRenderBody'), 'paint comes before the repaint');

// 2) The in-place paint changes only labels and the colour class, from the card as it is.
const paintSrc = extractFunction(INDEX, '_calPaintStatusNow');
const els = {};
function el(attrs) {
  const o = { attrs: Object.assign({}, attrs), className: 'cal-fld-substatus-trigger cal-fld-status-approved', textContent: 'Approved', kids: {} };
  o.getAttribute = k => o.attrs[k]; o.setAttribute = (k, v) => { o.attrs[k] = v; };
  o.querySelector = sel => o.kids[sel] || null;
  return o;
}
const trig = el({}); trig.className = 'cal-fld-substatus-trigger cal-fld-status-approved';
const lbl = el({}); lbl.textContent = 'Approved';
const wrap = el({ 'data-val': 'Approved' });
wrap.kids['.cal-fld-substatus-trigger'] = trig; wrap.kids['.cal-fld-substatus-label'] = lbl;
// The same part can have two bars on the page: the card's, and the video window's over it (198).
const wrap2 = el({ 'data-val': 'Approved' }), lbl2 = el({});
wrap2.kids['.cal-fld-substatus-trigger'] = el({}); wrap2.kids['.cal-fld-substatus-label'] = lbl2;
const top = el({ 'data-val': 'Approved' }); const topLbl = el({}); top.kids['.cal-fld-status-label'] = topLbl;
const post = { id: 'c1', video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Tweaks Needed', status: 'Tweaks Needed' };
const ctx = {
  CSS: { escape: s => s }, CAL_COMPONENTS: ['video', 'graphic', 'caption'], calState: { posts: [post] },
  window: { CSS: { escape: s => s } },
  document: { querySelector: sel => /status-wrap\[data-status-pid/.test(sel) ? top : null, querySelectorAll: sel => /substatus-comp="caption"/.test(sel) ? [wrap, wrap2] : [] },
  _calStatusSlug: s => s.toLowerCase().replace(/ /g, '-'), _calCompStatusLabel: (p, c, s) => s, _calStatusLabel: s => s,
};
vm.createContext(ctx); vm.runInContext(paintSrc + '\n_calPaintStatusNow("c1");', ctx);
assert.equal(wrap.attrs['data-val'], 'Tweaks Needed');
assert.equal(lbl.textContent, 'Tweaks Needed');
assert.ok(/cal-fld-status-tweaks-needed/.test(trig.className) && !/status-approved/.test(trig.className));
assert.equal(wrap2.attrs['data-val'] + lbl2.textContent, 'Tweaks NeededTweaks Needed', 'the bar in the video window is painted as well');
assert.equal(top.attrs['data-val'], 'Tweaks Needed');

// 3) The save starts the "is saving on" read before the conflict read, and the first attempt uses it.
const flush = extractFunction(INDEX, '_calFlushCardSave');
assert.ok(flush.indexOf('_calPrefetchSaveGuards(_saveSlug)') > 0 && flush.indexOf('_calPrefetchSaveGuards(_saveSlug)') < flush.indexOf('_calConflictGate('),
  'the early read starts before the conflict read');
assert.ok(/attempt === 0 && _calTakePrefetchedFlag\(flagKey\)/.test(INDEX), 'only the first attempt takes the early read; a retry reads again');
console.log('calendar status pick shows at once checks passed');

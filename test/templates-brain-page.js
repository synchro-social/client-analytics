'use strict';
// Source checks for the brain section of the Templates page (index.html is a build output).
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const INDEX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const checks = [
  ['brain URL resolves lazily (CAL_SUPABASE_URL is declared in a later fragment)', /function _tplBrainUrl\(\) \{ return CAL_SUPABASE_URL \+ '\/functions\/v1\/brain'; \}/.test(INDEX) && !/const BRAIN_EF_URL\s*=\s*CAL_SUPABASE_URL/.test(INDEX)],
  ['a background rerender never wipes a change being typed', INDEX.includes("ae.matches('input, textarea') && (ae.closest('.tpl-brain-form') || ae.closest('.tpl-spec-form'))")],
  ['unsent change text is kept per fact and restored on render', INDEX.includes("_tplBrainDraft[key] || ''") && INDEX.includes('oninput="tplBrainTyped(this)"')],
  // Sent changes are filed by a check every three hours, so the page says that instead of re-reading after 90 seconds.
  ['after sending, the page says when the change shows', INDEX.includes('Change sent. It shows here within about three hours.') && !/\[90, 240\]\.forEach\(sec/.test(INDEX) && !INDEX.includes('Updating in a minute or two')],
  ['a stale ready copy refreshes on revisit', INDEX.includes('Date.now() - (cur.at || 0) < TPL_BRAIN_STALE_MS')],
  ['errors do not auto-retry on every render', INDEX.includes("(cur.state !== 'ready' ||")],
  ['a sent change can be followed by another', INDEX.includes('function tplBrainAnother(key)')],
  ['unreachable brain falls back to last SyncView values', INDEX.includes('${_tplBrainFallback(name)}')],
  ['working links list recent Frame folders and Raw footage from batches', INDEX.includes("action: 'folders'") && INDEX.includes('_tplRecentFolders(name)')],
  ['the editor brief is shown first, facts folded under "All facts, with sources"', INDEX.includes('function _tplBriefView(name, b)') && INDEX.includes('All facts, with sources')],
  ['brain buttons pass keys through data attributes, not quoted JS (names with apostrophes)', !/onclick="tpl(Brain(Open|Send|Another)|Brief(Change|ToggleSource))\('\$\{/.test(INDEX) && INDEX.includes('onclick="tplBriefToggleSource(this.dataset.k)"')],
  ['Quick look always shows Subtitles and Thumbnails with an Add or Edit form that sends a SPEC UPDATE', INDEX.includes('function tplSpecSave(key)') && INDEX.includes('SPEC UPDATE, entered in the Quick look form') && INDEX.includes("spec ? 'Edit' : 'Add'")],
  ['spec form: buttons rerender, focus moves in and back, saved note stays until the values are in, short hex accepted', INDEX.includes('function tplSpecOpen(key) {') && INDEX.includes('[data-f=font]` : `.tpl-spec-btn') && INDEX.includes('_tplSpecWaiting(key, spec)') && INDEX.includes('[0-9a-fA-F]{3}|[0-9a-fA-F]{6}')],
  ['brief labels use the darker ink tokens and swatches skip links', INDEX.includes('color: var(--kink)') && INDEX.includes('--brief-about-ink:') && INDEX.includes('never inside a link')],
  ['brief sections are colour-coded panels with shared labels shown once', INDEX.includes('function _tplBriefKind(heading)') && INDEX.includes('tpl-brief-label') && INDEX.includes('--brief-look:')],
  ['only the clicked brief row opens a change form, never a second copy in All facts', INDEX.includes('_tplBriefFormRow === srcKey') && INDEX.includes('if (fact && !fromBrief && _tplBriefFormRow)')],
  ['the optional call-notes file has its own tab next to Editor spec', INDEX.includes("['editor-spec', 'Editor spec'], ['call-notes', 'Call notes']") && fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'brain', 'index.ts'), 'utf8').includes('"editor-spec", "call-notes"')],
  ['a failed folders load says so and can be retried', INDEX.includes('function tplFoldersRetry()') && INDEX.includes("Couldn't load recent folders.")],
];
// Run it: a saved copy that is being refreshed is asked for once, however often the page redraws.
{
  const { extractFunction } = require('./helpers/extract-function.js');
  let asked = 0;
  const ensure = new Function('asks', `
    const _tplBrain = {}, TPL_BRAIN_STALE_MS = 180000, _templatesSelected = '';
    const _tplCacheGet = () => ({ facts: ['kept'] }), _tplCachePut = () => {}, _maybeRerenderTemplates = () => {};
    const _tplBrainPost = () => { asks(); return new Promise(() => {}); };
    ${extractFunction(fs.readFileSync(path.join(__dirname, '..', 'src', 'index', '060-templates-filming.js.part'), 'utf8'), '_tplBrainEnsure')}
    return _tplBrainEnsure;`)(() => asked++);
  ensure('a'); ensure('a'); ensure('a');
  checks.push(['three redraws during one refresh ask the brain once (' + asked + ')', asked === 1]);
  ensure('a', true);
  checks.push(['the Try again button still asks', asked === 2]);
}
let fail = 0;
for (const [name, ok] of checks) { console.log((ok ? '  ok  ' : 'FAIL  ') + name); if (!ok) fail++; }
assert.strictEqual(fail, 0, fail + ' templates-brain-page check(s) failed');
console.log('templates-brain-page checks passed');

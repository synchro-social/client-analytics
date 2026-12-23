'use strict';
/*
 * test/calendar-card-deep-link.js
 *
 * OWNER REPORT 2026-09-03: "I click on the link and it just goes to the first
 * thing. It doesn't show the card that I'm opening."
 *
 * Two independent silent failures produced that one sentence, and both are
 * pinned here because both are SILENT — the defining property. A link that
 * opens the wrong thing without saying so is indistinguishable, to the reader,
 * from a broken link, which is why the report could not say which had happened.
 *
 *   1. The card is on the calendar but hidden by the per-client Organize
 *      filters, which are saved and re-applied when that client opens. The
 *      reader lands on the calendar's ordinary first card.
 *   2. The link's client slug does not resolve, and the code opened the first
 *      PINNED client instead, saying nothing.
 *
 * Source assertions, because the focus path needs a painted DOM, a live client
 * load and rAF timing. They pin the properties whose loss reproduces the
 * report, and they say plainly that they are the weaker kind of check.
 */
const fs = require('fs');
const path = require('path');
const { extractFunction } = require('./helpers/extract-function.js');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ' + m); } else { fail++; console.log('  FAIL ' + m); } };

// --- the focus path -------------------------------------------------------
/* Since 23 Dec 2026 the card is shown by 199-card-links. calendar-deep-link-focus.js runs that code (it waits for the
   card, gives up aloud, abandons on a client switch); card-links-browser.js sees it in a browser. Here: the two roads
   meet, and the filters are passed, never cleared. */
const focus = extractFunction(SRC, '_calApplyFocusRequest');
const visit = extractFunction(SRC, '_clVisit');
const show = extractFunction(SRC, 'svCalShowLinked');
ok(/svCalShowLinked\(post, req\.how\);/.test(focus), 'a card that was found is shown by the one road (199)');
ok(/if \(post\) calState\.focusPid = post\.id;/.test(visit) && visit.indexOf('onCalViewChange(') < visit.indexOf('calState.focusPid = post.id'),
  'the visit pins focusPid, bypassing the filters, after the view change that would drop it');
ok(!/onCalClearFilters/.test(focus + visit + show), 'and it never clears or persists over the reader\'s saved view');
ok(show.indexOf('_clVisit(view, post)') < show.indexOf('_clBringCal(post)'),
  'the view and the pin are settled BEFORE the frame budget starts, not after it is spent');
ok(/showNotify\('Card not shown'/.test(extractFunction(SRC, 'svCalBring')), 'a card that still will not render says so: the path never ends in silence');
ok(/svArxMissing\('cal'/.test(focus), 'a card that is not on the board says so');

// --- the unresolved-slug path --------------------------------------------
{
  const at = SRC.indexOf('// Slug never resolved to a known client.');
  ok(at > 0, 'the unresolved-slug fallback is still where the deep link resolves');
  const block = SRC.slice(at - 200, at + 900);
  ok(/showNotify\('Calendar link not opened'/.test(block),
    'an unresolved slug SAYS SO instead of silently opening a different client');
  const notify = block.indexOf("showNotify('Calendar link not opened'");
  const open = block.indexOf('_calOpenClientTab(pins[0])');
  ok(notify > 0 && open > notify,
    'and it says so BEFORE falling back, so the message is not buried under a fresh render');
}

console.log(`\ncalendar-card-deep-link: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

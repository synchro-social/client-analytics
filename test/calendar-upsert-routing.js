'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

function ok(cond, msg) {
  if (!cond) {
    console.error('FAIL calendar-upsert-routing:', msg);
    process.exit(1);
  }
}

/* The count is the point: every calendar write must go through this ONE
   routing helper, so a new call site has to be a deliberate edit here rather
   than something that slips in. The ninth is _calFillWriteCardLink, which
   writes ONLY the two link columns of the component a card just gained --
   partial by key presence, so a fill cannot disturb the scheduled date,
   caption or the other component on a card that already carries real work.
   2026-09-20 (LINEAR_EXIT_STEP26_NATIVE_WORKLOAD.md): one call site dropped
   out of 10 -- _writeLinearVideoCardsToCalendar's own per-card write loop was
   retired outright in favor of an all-or-nothing hold, so it no longer calls
   _calUpsertFetch at all. 2026-09-22 (EXECUTION_LOG.md, "Kasper video tweak
   comments were self-conflicting out of the Calendar row"): back to 10 -- a
   NEW call site inside _kasperPersistPostWrite, a single bounded retry (never
   a loop) issued only when calendar-upsert's own conflict guard refused a
   write that this same action's native status push had just made stale out
   from under it. 2026-09-29: 11 -- the archived-card restore (_arxRestore in
   186-archived-restore.js.part) writes the card's live status through the same
   helper archive uses, with the same minimal body. Now: 13 -- _crqPatch
   (185-client-review-queue.js.part), a client's words sent again after a closed
   tab or a dropped line: only the fields named, never this page's whole copy. And 14
   (OPEN_REPAIRS 860) -- a client's scrap still on its way when they close the page
   goes out from _cscLeave (197), the same row save sent without waiting. And 15
   (OPEN_REPAIRS 868) -- a trial's press that finishes after another client was
   opened saves its card for that card's own client (_trlSaveCard, 189).
   OPEN_REPAIRS 866: 14 -- Kasper's card save and its conflict retry are one call site now. And 16 -- a client's ten minute
   undo on the new phone interface (svpUndoTidy, 465): only the mark and the card's own status, once the server said yes. */
const frontendCalls = (INDEX.match(/_calUpsertFetch\(/g) || []).length;
ok(frontendCalls === 17, 'expected _calUpsertFetch definition plus sixteen frontend call sites including native Submit materialization, deliverable-link adoption, component fill, the archived-card restore, a scrap sent as the page closes, the card save of a trial after a change of client, and the two urgent-marker writes (n8n exit PR 4: they now use the guarded step instead of a bare fetch) and the client words that go again, and an answer from Messages on the new phone interface (326, _msgSendAway), and a client\'s undo there (465, svpUndoTidy), got ' + frontendCalls);
ok(!/fetch\(CALENDAR_UPSERT_URL/.test(INDEX), 'frontend must not fetch CALENDAR_UPSERT_URL directly');
ok(/CALENDAR_UPSERT_N8N_URL/.test(INDEX), 'frontend n8n fallback URL constant missing');
ok(/CALENDAR_UPSERT_EF_URL/.test(INDEX), 'frontend EF URL constant missing');
ok(/CALENDAR_UPSERT_FLAG_KEY = 'calendar_upsert_ef_clients'/.test(INDEX), 'frontend runtime flag key missing');
ok(/syncview_runtime_flags\?select=value/.test(INDEX), 'frontend must read runtime flag table once');
ok(/_calUpsertFlagPromise/.test(INDEX), 'frontend runtime flag must be cached');
ok(/postgres_changes'[\s\S]*table: 'syncview_runtime_flags'/.test(INDEX), 'frontend runtime flag must refresh via realtime');
ok(!/_calUpsertUrlForClient|_calUpsertUseEf/.test(INDEX), 'step K: the per-client flag-or-n8n router must stay removed (a client link always goes to the function)');
ok(/X-Syncview-Actor/.test(INDEX) && /X-Syncview-Role/.test(INDEX) && /X-Syncview-Source/.test(INDEX),
  'frontend upsert headers missing actor/role/source');

console.log('calendar-upsert routing source checks passed');

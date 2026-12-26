'use strict';
/*
 * OPEN_REPAIRS 314, item 2: two people on one Calendar card get a notice, not a
 * silent overwrite. Source-shape checks (offline); the behaviour is proven in a
 * browser by docs/syncview-design/tests/lost-work-conflict-browser.js (mocked).
 *
 *   - the comparison is by VALUE of the one field being saved (not by updated_at,
 *     which triggers bump after the person's own write);
 *   - the fresh read is narrow, time-limited, and a failed or slow read lets the
 *     save go ahead (the permissive choice);
 *   - it never runs for a new card, and on a client link (since 22 Dec 2026) only for a caption typed on the Sheet;
 *   - the Calendar still sends no comments_base_at, and nothing server-side moved.
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { stripComments } = require('./helpers/strip-comments');
const ROOT = path.resolve(__dirname, '..');
const raw = fs.readFileSync(path.join(ROOT, 'src/index/170-calendar-links-status.js.part'), 'utf8');
const src = stripComments(raw);
let failures = 0;
const ok = (c, m) => { console.log((c ? '  ok  ' : 'FAIL  ') + m); if (!c) failures++; };

ok(/const CAL_TEXT_FIELDS = \['caption', 'name', 'cta', 'caption_alt', 'youtube_title'\];/.test(src)
  && /const CAL_PLAIN_FIELDS = \['scheduled_date', 'asset_url', 'thumbnail_url', 'platforms'\];/.test(src)
  && /const CAL_CONFLICT_FIELDS = \[\.\.\.CAL_TEXT_FIELDS, \.\.\.CAL_PLAIN_FIELDS, 'video_status', 'graphic_status', 'caption_status', 'title_status'\];/.test(src),
  'covers both captions, title, call to action, the day, both links, the platforms and four component statuses, nothing else');
const gate = (src.match(/async function _calConflictGate\([\s\S]*?\n    \}\n/) || [''])[0];
ok(gate.length > 500, 'gate found');
// Since 23 Dec 2026 (OPEN_REPAIRS 919) also a status this person pressed just before: that one landed late, nobody else set it.
ok(/says\(f, theirs\) === says\(f, mine\) \|\| says\(f, theirs\) === says\(f, base\)\s*\|\| \(!CAL_TEXT_FIELDS\.includes\(f\) && svTypedMine\('cal', slug, pid, f, theirs\)\)\) return;/.test(gate), 'no notice when the server value equals mine, what the person was looking at, or their own press before this one');
ok(/const says = \(f, v\) => f === 'scheduled_date' \? String\(v \?\? ''\)\.slice\(0, 10\) : _calNormForCompare\(v\);/.test(gate), 'a day is compared as a day, everything else as text');
// Every place that sets one of the four without a box to type in says what the card showed before it.
for (const [file, fn, field] of [['160-calendar-organize-ui', '_calMovePostToDate', 'scheduled_date'], ['198-pick-several', '_pickStageDay', 'scheduled_date'], ['130-calendar-model-cache', '_calTogglePostPlatform', 'platforms']]) {
  const body = (stripComments(fs.readFileSync(path.join(ROOT, 'src/index/' + file + '.js.part'), 'utf8')).match(new RegExp('function ' + fn + '\\([\\s\\S]*?\\n    \\}\\n')) || [''])[0];
  const at = body.search(new RegExp("_calNotePlainBase\\([\\w.]+, '" + field + "'\\)")), set = body.search(new RegExp('post\\.' + field + ' = '));
  ok(at > 0 && set > at, fn + ' notes what the card showed before it changes the ' + field);
}
// The one mention is after the question is asked (OPEN_REPAIRS 924): with nothing left to save, the card stops looking newer than the server's.
ok((gate.match(/updated_at/g) || []).length === 1 && / post\.updated_at = post\._baseAt;/.test(gate), 'the gate never compares updated_at');
ok(/const fresh = fields\.length \? await _calFreshFields/.test(gate) && /if \(fresh\) \{/.test(gate), 'a missing fresh read holds nothing (save proceeds)');
const read = (src.match(/async function _calFreshRow\([\s\S]*?\n    \}\n/) || [''])[0];
const fields = (src.match(/async function _calFreshFields\([\s\S]*?\n    \}\n/) || [''])[0];
ok(/_calFreshRow\(slug, pid, \['id'\]\.concat\(fields\)\.join\(','\)\)/.test(fields) && /return read && read\.row;/.test(fields)
  && /select=' \+ select/.test(read) && /&limit=1/.test(read), 'the read asks for the edited field(s) of one row only');
ok(/catch \(e\) \{ return null; \}/.test(read) && /if \(!resp\.ok\) return null;/.test(read), 'a failed read returns nothing instead of blocking');
ok(/CAL_CONFLICT_READ_TIMEOUT_MS = 2500/.test(src) && /ctl\.abort\(\)/.test(read), 'a slow read is cut off after 2.5 seconds');
ok(/if \(!isBlank && \(!_isClientLink \|\| \('caption' in edits && !clientAnswer && !_calPageGoing\)\) && calState\.posts\.some\(p => p\.id === realId\)\) \{[\s\S]*?_calConflictGate\(realId, _saveSlug, edits, failedBefore\)/.test(src),
  'only on an existing card: for staff always, on a client link for a caption typed on the Sheet');
ok(/if \(hadKeys && !Object\.keys\(edits\)\.length\) return;/.test(src), 'when every field was held or unchanged nothing is sent');
ok(/_calBaseAfterSave\(realId, edits, saved\);/.test(src), 'a landed save moves the base forward (continued typing stays unflagged)');
ok(/const _baseAtToSend = _isClientLink && _calFailedNewCards\.has\(realId\) \? CAL_NEW_ROW_ONLY\s*: _calV2Enabled\(\) \? '' : /.test(src)
  && /const CAL_NEW_ROW_ONLY = new Date\(0\)\.toISOString\(\);/.test(src),
  'the Calendar still sends no comments_base_at, but for a client\'s new post going again, which may only create the row');
ok(/data-conflict-mine/.test(src) && /data-conflict-theirs/.test(src) && /data-conflict-restore/.test(src), 'Keep mine, Use theirs and Put mine back are all offered');
ok(/_calKeepMineNext/.test(src) && /< 60000/.test(gate), 'Keep mine skips the check once, for a short time');
// Frozen writers and server code are not part of this change.
try {
  const base = execSync('git merge-base HEAD origin/main', { cwd: ROOT, encoding: 'utf8' }).trim();
  const changed = execSync('git diff --name-only ' + base + ' HEAD', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  // Scoped to the frozen Calendar writer this change must not touch. Checking
  // every function made any later branch that edits an unrelated function fail.
  ok(!changed.some(f => /^supabase\/functions\/calendar-upsert\//.test(f)), 'the frozen Calendar write function (calendar-upsert) is not changed on this branch');
} catch (e) { console.log('  --  skipped the server-source check (no origin/main here)'); }

if (failures) { console.error('\nlost-work-conflict-gate: ' + failures + ' FAILED'); process.exit(1); }
console.log('\nlost-work-conflict-gate: all checks passed');

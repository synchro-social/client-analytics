'use strict';
// Who did what, and who had the problem (docs/ops/SITE_LOGGING.md): the parts that need no database.
//   - a Samples save writes one named row for each field it changed, and none for a new card or an unchanged field;
//   - a problem report keeps a name only from a page whose staff key verified;
//   - the staff page sends the signed-in person's name, a client link does not;
//   - the card's history is staff only and copes with a database that does not have it yet.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stripTypeScriptTypes } = require('node:module');
const root = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8');

(async () => {
  const src = read('supabase/functions/sample-review-upsert/index.ts');
  const start = src.indexOf('const ALLOWED = ['), end = src.indexOf('async function insertEvents(');
  assert(start > 0 && end > start, 'the Samples writer moved: update this cut');
  const cut = (name) => { const i = src.indexOf('function ' + name + '('); return src.slice(i, src.indexOf('\n}\n', i) + 3); };
  const js = stripTypeScriptTypes(['clean', 'has', 'sv', 'parseComments', 'commentIds', 'buildEvents'].map(cut).join('\n'));
  const buildEvents = new Function(js + '\nreturn buildEvents;')();
  const actor = { actor: 'Staff', role: 'smm', source: 'ui' };
  const before = { id: 's1', name: 'Old', asset_url: 'a', status: 'In Progress' };
  const patch = { id: 's1', name: 'New', asset_url: 'a', thumbnail_url: 't' };
  const rows = buildEvents('fixture', patch, patch, before, actor, 'now').filter(e => e.action === 'field_change');
  assert.deepEqual(rows.map(e => [e.payload.field, e.payload.from, e.payload.to, e.actor, e.component]), [['name', 'Old', 'New', 'Staff', null], ['thumbnail_url', '', 't', 'Staff', null]]);
  assert(!buildEvents('fixture', patch, patch, null, actor, 'now').some(e => e.action === 'field_change'), 'a new sample is one row');

  const detail = await import(path.join(root, 'supabase/functions/write-diagnostics/browser-detail.mjs'));
  assert.equal(detail.browserPerson({ person: ' Dana Designer ' }, 'smm'), 'Dana Designer');
  assert.equal(detail.browserPerson({ person: 'Dana Designer' }, null), null, 'no verified key, no name');
  for (const person of [undefined, '', 5, {}, 'x'.repeat(81)]) assert.equal(detail.browserPerson({ person }, 'admin'), null);

  const beacon = read('src/index/120-calendar-flags-write-repair.js.part');
  const at = beacon.indexOf('claim.person = person'), gate = beacon.lastIndexOf("if (claim.page === 'staff_page') {", at);
  assert(at > 0 && gate > 0 && at - gate < 900, 'the name is sent from a staff page only');

  const history = await import(path.join(root, 'supabase/functions/caption-generate/history.mjs'));
  assert.equal(history.cardHistoryMissing({ code: 'PGRST202' }), true);
  assert.equal(history.cardHistoryMissing({ code: '42501' }), false);
  assert.equal(history.cardHistoryMissing(null), false);
  const fn = read('supabase/functions/caption-generate/index.ts');
  const refuse = fn.indexOf('req.headers.get("x-syncview-client-token")'), ask = fn.indexOf('if (action === "card_history")');
  assert(refuse > 0 && ask > refuse && /authorizeStaffKey|staff/i.test(fn.slice(refuse, ask)), 'a client link and a page without a staff key are refused before the history is read');
  console.log('site-logging-logic: OK');
})().catch(e => { console.error(e); process.exit(1); });

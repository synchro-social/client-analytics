'use strict';
/* A sample in the calendar, as the saving function (calendar-card-write/logic.mjs) reads it: the mark is a field of the card, a
   save that would give a sample a day or a posted status is refused in words, and every other save goes as before. */
const assert = require('node:assert/strict');
(async () => {
  const { ALLOWED, SCALAR_FIELDS, applyGuards } = await import('../supabase/functions/calendar-card-write/logic.mjs');
  assert.ok(ALLOWED.includes('sample') && SCALAR_FIELDS.includes('sample'), 'the mark is saved, and compared when two people save');
  const post = { id: 'c1', client: 'fixture', name: 'A card', updated_at: '2026-03-01T00:00:00.000Z', scheduled_date: '', sample: '' };
  const sample = { ...post, sample: '1' };
  const go = (incoming, existing) => applyGuards({ id: 'c1', ...incoming }, existing, [], false, Date.parse('2026-03-02T00:00:00.000Z'));
  const refused = (incoming, existing, words) => { const r = go(incoming, existing); assert.equal(r._conflict, true, JSON.stringify(r)); assert.match(r.error, words); };
  const saved = (incoming, existing) => assert.ok(!go(incoming, existing)._conflict, JSON.stringify(incoming));
  refused({ scheduled_date: '2026-03-05' }, sample, /cannot have a day/);
  refused({ scheduled_date: '2026-03-05', sample: '1' }, post, /cannot have a day/);
  refused({ video_status: 'Posted' }, sample, /never scheduled or posted/);
  refused({ status: 'Scheduled' }, sample, /never scheduled or posted/);
  saved({ video_status: 'Approved', scheduled_date: '' }, sample);
  saved({ sample: '1', scheduled_date: '' }, { ...post, scheduled_date: '2026-03-04' });
  saved({ sample: '', scheduled_date: '2026-03-05' }, sample);
  saved({ scheduled_date: '2026-03-05', status: 'Posted' }, post);
  console.log('calendar samples (saving function): all passed');
})().catch(error => { console.error(error); process.exit(1); });

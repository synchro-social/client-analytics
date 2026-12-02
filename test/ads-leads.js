// Ads tab rows from iClosed booked calls (supabase/functions/_shared/ads-leads-core.mjs).
const assert = require('assert');
(async () => {
  const m = await import('../supabase/functions/_shared/ads-leads-core.mjs');
  const now = Date.parse('2026-12-02T12:00:00Z');
  const call = (o) => Object.assign({ id: 1, inviteeName: 'Pat Example', inviteeEmail: 'Pat@Example.com', event: { name: 'Doctor Strategy Call' },
    createdAt: '2026-12-01T10:00:00Z', dateTimeUTC: '2026-12-05T15:00:00Z',
    utm: [{ utmKey: 'utm_content', utmValue: 'old ad' }, { utmKey: 'utm_content', utmValue: 'new ad' }, { utmKey: 'utm_source', utmValue: 'facebook' }],
    questions: [{ statement: 'Full Name', answer: 'Pat Example' }],
    secondaryAnswers: [
      { statement: 'Call Outcome', answer: [{ answer: 'x' }] },
      { statement: 'Instagram handle (e.g. @yourhandle)', answer: [{ answer: '@pat.example' }] },
      { statement: 'When do you want to start?', answer: [{ answer: 'Now' }] }] }, o);
  let r = m.adRow(call({}), now);
  assert.strictEqual(r.ad, 'new ad');
  assert.strictEqual(r.email, 'pat@example.com');
  assert.strictEqual(r.status, 'booked');
  assert.strictEqual(r.instagram, 'pat.example');
  assert.deepStrictEqual(r.answers.map(a => a.q), ['Instagram handle (e.g. @yourhandle)', 'When do you want to start?']);
  assert.strictEqual(r.test, false);
  assert.strictEqual(m.adRow(call({ rescheduledBy: 'Invitee' }), now).status, 'rescheduled');
  assert.strictEqual(m.adRow(call({ cancelledBy: 'Invitee' }), now).status, 'cancelled');
  assert.strictEqual(m.adRow(call({ dateTimeUTC: '2026-11-30T10:00:00Z' }), now).status, 'call_done');
  assert.strictEqual(m.adRow(call({ dateTimeUTC: '2026-11-30T10:00:00Z', task: [{ outcome: 'NO_SHOW' }] }), now).status, 'no_show');
  assert.strictEqual(m.adRow(call({ inviteeEmail: 'sidney.laruel+x@gmail.com' }), now).test, true);
  assert.strictEqual(m.adRow(call({ utm: [{ utmKey: 'utm_source', utmValue: 'test' }] }), now).test, true);
  const rows = m.adRows([call({ id: 2, event: { name: 'Account Manager Application' } }), call({ id: 3, createdAt: '2026-11-01T00:00:00Z' }), call({ id: 4 })], now);
  assert.deepStrictEqual(rows.map(x => x.id), ['4', '3']);
  console.log('ads-leads: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });

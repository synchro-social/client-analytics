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
(async () => {
  const m = await import('../supabase/functions/_shared/ads-leads-core.mjs');
  const row = { id: '7', name: 'Pat', email: 'p@example.com', calendar: 'Doctor Strategy Call', ad: 'Static', campaign: 'C', utm_source: 'facebook', booked_at: '2026-12-01T00:00:00Z', call_at: '2026-12-05T00:00:00Z', status: 'booked', instagram: 'pat', answers: [{ q: 'Instagram', a: '@pat' }, { q: 'Start', a: 'Now' }] };
  const b = m.ingestBodyFor(row);
  assert.strictEqual(b.idempotency_key, 'iclosed-7-booked');
  assert.strictEqual(b.event, 'form_submit');
  assert.strictEqual(b.detail.q2, 'Start'); assert.strictEqual(b.detail.a2, 'Now');
  assert.ok(Object.keys(b.detail).length <= 30);
  // The Ads page merges everything stored about a person (shapes copied from real rows, made-up values).
  const ev = (person_id, occurred_at, detail, kind = 'imported') => ({ person_id, kind, occurred_at, detail });
  const people = [
    { id: 'u1', display_name: 'Pat', email: 'p@example.com', created_at: '2026-11-30T00:00:00Z', tags: [], source_id: 's1', stage: 'to_contact' },
    { id: 'u2', display_name: 'Form Only', email: 'f@example.com', created_at: '2026-12-02T00:00:00Z', tags: ['test'], source_id: 's1', stage: 'to_contact' },
    { id: 'u3', display_name: '', email: 'nobody.here@example.com', created_at: '2026-12-01T00:00:00Z', tags: [], source_id: null, stage: 'to_contact', lead_type: 'ad_lead' },
    { id: 'u4', display_name: 'Capture Only', email: 'c@example.com', created_at: '2026-11-25T00:00:00Z', tags: [], source_id: 's2', stage: 'to_contact' },
    { id: 'u5', display_name: 'Imported Doctor', email: 'i@example.com', created_at: '2026-10-27T00:00:00Z', tags: [], source_id: 's2', stage: 'to_contact', phone: '+15550100' },
  ];
  const events = [
    ev('u1', '2026-12-01', Object.assign({}, b.detail, { source: 'iclosed-ads', status: 'booked' })),
    ev('u1', '2026-12-02', Object.assign({}, b.detail, { source: 'iclosed-ads', status: 'cancelled' })),
    ev('u3', '2026-12-01', { event: 'cancelled', calendar: 'account-manager-application', old_call_at: '2026-12-04T15:00:00Z' }, 'call'),
    ev('u4', '2026-11-25T13:00:00Z', { event: 'form_capture', source: 'educators-ad', calendar: 'educator-strategy-call', utm_content: 'Static | Members 0 to 900', utm_campaign: 'Camp+One', utm_source: 'facebook' }),
    ev('u4', '2026-11-25T14:00:00Z', { event: 'recovery_email_sent', calendar: 'educator-strategy-call' }, 'message_sent'),
    ev('u4', '2026-11-25T14:00:10Z', { event: 'recovery_email_sent', calendar: 'educator-strategy-call' }, 'message_sent'),
  ];
  const rows = m.tabRows(people, events, [{ id: 's1', name: 'iclosed-ads' }, { id: 's2', name: 'educators-ad' }]);
  assert.deepStrictEqual(rows.map(r => [r.id, r.status, r.test]), [['u2', 'form_only', true], ['u1', 'cancelled', false], ['u4', 'form_only', false], ['u5', 'form_only', false]]);
  const u1 = rows.find(r => r.id === 'u1'), u4 = rows.find(r => r.id === 'u4'), u5 = rows.find(r => r.id === 'u5');
  assert.strictEqual(u1.ad, 'Static'); assert.strictEqual(u1.answers.length, 2); assert.strictEqual(u1.instagram, 'pat');
  assert.strictEqual(u4.ad, 'Static | Members 0 to 900'); assert.strictEqual(u4.campaign, 'Camp One'); assert.strictEqual(u4.niche, 'Educators');
  assert.deepStrictEqual(u4.timeline.map(t => t.label), ['Started the form', 'Reminder email sent']);   // the near-duplicate second email is folded in
  assert.strictEqual(u4.call_at, null);
  assert.strictEqual(u5.ad, ''); assert.strictEqual(u5.phone, '+15550100');
  assert.ok(!rows.find(r => r.id === 'u3'), 'a job applicant never shows as an ad lead');
  assert.strictEqual(m.nameOf({ display_name: '', email: 'jo.smith42@example.com' }, []), 'Jo Smith');
  assert.strictEqual(m.cleanAd('Video+++|+Danny+Training'), 'Video | Danny Training');
  console.log('ads-leads: storage checks passed');
})().catch(e => { console.error(e); process.exit(1); });

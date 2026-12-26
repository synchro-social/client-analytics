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

// What the Ads page says about people whose link, call or calendar is unclear (26 Dec 2026).
(async () => {
  const m = await import('../supabase/functions/_shared/ads-leads-core.mjs');
  const now = Date.parse('2026-12-26T12:00:00Z');
  const person = (o) => Object.assign({ id: 'p', display_name: 'Made Up', email: 'made.up@example.com', created_at: '2026-12-01T00:00:00Z', tags: [], source_id: 's1', stage: 'call1_booked' }, o);
  const ic = (id, booked, call, status, o) => ({ person_id: 'p', kind: 'imported', occurred_at: '2026-12-02T10:00:00Z', detail: Object.assign({ source: 'iclosed-ads', iclosed_id: id, calendar: 'Doctor Strategy Call', booked_at: booked, iclosed_call_at: call, status, utm_content: 'Static | One' }, o) });
  const one = (p, evs) => m.tabRows([person(p)], evs, [{ id: 's1', name: 'iclosed-ads' }, { id: 's2', name: 'doctors-ad' }], {}, now)[0];
  const past = '2026-12-05T15:00:00Z', ahead = '2026-12-29T15:00:00Z', b = '2026-12-01T10:00:00Z';

  // Facebook's placeholder is not a name, plain or encoded, and never replaces a real one.
  let r = one({}, [ic('1', b, ahead, 'booked', { utm_content: '{{ad.name}}', utm_campaign: '{{campaign.name}}' })]);
  assert.deepStrictEqual([r.ad, r.campaign, r.ad_missing, r.status], ['', '', true, 'booked']);
  assert.strictEqual(m.isPlaceholder('%7B%7Bad.name%7D%7D'), true); assert.strictEqual(m.isPlaceholder('Static | One'), false);
  r = one({}, [ic('1', b, ahead, 'booked'), ic('1', b, ahead, 'booked', { utm_content: '{{ad.name}}' })]);
  assert.deepStrictEqual([r.ad, r.ad_missing], ['Static | One', false]);
  // The link on our Instagram profile is not an ad, but the same person coming back through an ad is.
  assert.strictEqual(one({}, [ic('1', b, ahead, 'booked', { utm_content: 'link_in_bio' })]), undefined);
  assert.ok(one({ source_id: 's2' }, [ic('1', b, ahead, 'booked', { utm_content: 'link_in_bio' })]));

  // iClosed only knows the time passed: "Call done" needs someone to have marked it.
  const status = (p, evs) => one(p, evs).status;
  assert.strictEqual(status({}, [ic('1', b, past, 'call_done')]), 'unmarked');
  assert.strictEqual(status({}, [ic('1', b, past, 'booked')]), 'unmarked');
  assert.strictEqual(status({ stage: 'call1_done' }, [ic('1', b, past, 'call_done')]), 'call_done');
  assert.strictEqual(status({ stage: 'nurture', call_showed: true }, [ic('1', b, past, 'call_done')]), 'call_done');
  assert.strictEqual(status({ stage: 'no_show' }, [ic('1', b, past, 'call_done')]), 'no_show');
  assert.strictEqual(status({ stage: 'won' }, [ic('1', b, past, 'call_done')]), 'won');
  assert.strictEqual(status({ stage: 'no_show' }, [ic('1', b, ahead, 'booked')]), 'booked');
  assert.strictEqual(status({ stage: 'no_show' }, [ic('1', b, past, 'cancelled')]), 'cancelled');
  const marked = (at) => ({ person_id: 'p', kind: 'call_outcome', occurred_at: at, detail: { outcome: 'showed' } });
  assert.strictEqual(status({ stage: 'nurture' }, [ic('1', b, past, 'call_done'), marked('2026-12-06T10:00:00Z')]), 'call_done');
  assert.strictEqual(status({}, [ic('1', b, past, 'call_done'), marked('2026-12-03T10:00:00Z')]), 'unmarked', 'a mark about an earlier call does not count');
  const no = (at) => ({ person_id: 'p', kind: 'stage_changed', occurred_at: at, detail: { from: 'call1_booked', to: 'no_show' } });
  assert.strictEqual(status({ stage: 'no_show', call_showed: false }, [ic('1', b, past, 'call_done'), no('2026-12-03T10:00:00Z')]), 'unmarked', 'a stored No-show from an earlier call does not count');
  assert.strictEqual(status({ stage: 'no_show' }, [ic('1', b, past, 'call_done'), no('2026-12-06T10:00:00Z')]), 'no_show');
  // Booked twice: the newest booking counts, in whichever order the two were stored.
  assert.strictEqual(status({}, [ic('2', '2026-12-20T10:00:00Z', ahead, 'booked'), ic('1', b, past, 'cancelled')]), 'booked');

  // Old records hold a day at midnight UTC and no hour; a real booking at that moment keeps its hour.
  assert.strictEqual(one({ source_id: 's2', stage: 'no_show', call_at: '2026-08-26T00:00:00+00:00' }, []).call_at, '2026-08-26');
  assert.strictEqual(one({}, [ic('1', b, '2026-12-29T00:00:00.000Z', 'booked')]).call_at, '2026-12-29T00:00:00.000Z');
  assert.deepStrictEqual(['Spiritual Guide Strategy Call', 'spiritual-guide-strategy-call', 'Strategy Call with Synchro Social', 'Strategy Call with Synchro Social (Check in)', ''].map(m.calendarName),
    ['Spiritual guide', 'Spiritual guide', 'Strategy call', 'Check in', '']);
  console.log('ads-leads: unclear link, call and calendar checks passed');
})().catch(e => { console.error(e); process.exit(1); });

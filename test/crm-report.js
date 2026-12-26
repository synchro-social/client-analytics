// The Report's rows and periods (crm-report-core.mjs), and whether an n8n automation changed after its wording was copied (crm-n8n-core.mjs).
const assert = require('assert');
(async () => {
  const r = await import('../supabase/functions/_shared/crm-report-core.mjs');
  assert.strictEqual(r.monthStart('2026-12-26'), '2026-12-01');
  assert.strictEqual(r.monthStart('2026-01-15', 2), '2025-11-01');

  // The day someone came in: what was worked out for them wins, also when that is "not known"; else the day we stored them, in the team's day.
  const facts = new Map([['old', { came: '2025-03-04' }], ['list', {}]]);
  assert.strictEqual(r.cameOn({ id: 'old', created_at: '2026-10-26T12:00:00Z' }, facts), '2025-03-04');
  assert.strictEqual(r.cameOn({ id: 'list', created_at: '2026-10-26T12:00:00Z' }, facts), '');
  assert.strictEqual(r.cameOn({ id: 'new', created_at: '2026-12-01T03:00:00Z' }, facts), '2026-11-30');
  assert.strictEqual(r.cameOn({ id: 'x' }, facts), '');

  const p = (id, day, over) => Object.assign({ id, source_id: 's1', stage: 'to_contact', lead_type: 'ad_lead', created_at: day + 'T18:00:00Z' }, over);
  const people = [
    p('a', '2026-12-05', { stage: 'won' }), p('b', '2026-12-20'), p('c', '2026-10-02', { stage: 'lost' }), p('d', '2026-09-30', { source_id: 's2', stage: 'call1_done' }),
    p('old', '2026-12-24', { source_id: null, lead_type: 'past_call', call_showed: true }), p('list', '2026-12-10', { source_id: 's2', lead_type: 'dream100' }),
  ];
  const events = [
    { person_id: 'c', kind: 'stage_changed', detail: { to: 'call1_booked' } }, { person_id: 'c', kind: 'call_outcome', detail: { outcome: 'no_show' } },
    { person_id: 'list', kind: 'imported', detail: { event: 'form_capture' } }, { person_id: 'b', kind: 'booked', detail: null },
  ];
  const out = r.buildReport({ people, events, values: { a: 3000 }, facts, today: '2026-12-26' });
  const of = (rows, s) => { const x = rows.find((y) => y.source_id === s); return x && [x.people, x.form, x.booked, x.showed, x.won]; };
  assert.deepStrictEqual([of(out.rows, 's1'), of(out.rows, 's2'), of(out.rows, null)], [[3, 3, 3, 1, 1], [2, 2, 1, 1, 0], [1, 0, 1, 1, 0]]);
  assert.strictEqual(out.rows[0].won_value, 3000);
  assert.strictEqual(out.periods.month.from, '2026-12-01');
  assert.deepStrictEqual(out.periods.month.rows.map((x) => [x.source_id, x.people]), [['s1', 2]], 'someone typed in this month from an old list did not come in this month');
  assert.strictEqual(out.periods.quarter.from, '2026-10-01');
  assert.deepStrictEqual(out.periods.quarter.rows.map((x) => [x.source_id, x.people]), [['s1', 3]]);
  assert.strictEqual(out.undated, 1);
  assert.deepStrictEqual(r.buildReport({ people: [], events: [], values: {}, facts, today: '2026-12-26' }).rows, []);

  // Someone in Leads twice, once as a client: one person, and what happened to the other entry counts for them.
  const twice = r.buildReport({ people: [p('w', '2026-12-02', { stage: 'won', display_name: 'Made Up' }), p('t', '2026-12-03', { display_name: 'made  up', lead_type: 'email', source_id: 's2' }), p('u', '2026-12-03', { display_name: 'Made' })],
    events: [{ person_id: 't', kind: 'booked', detail: {} }], values: {}, facts, today: '2026-12-26' });
  assert.deepStrictEqual(twice.rows.map((x) => [x.source_id, x.people, x.won]), [['s1', 2, 1]]);

  const n = await import('../supabase/functions/_shared/crm-n8n-core.mjs');
  assert.deepStrictEqual(n.workflowsFor('left_early_doctors'), n.workflowsFor('didnt_book_other'));
  assert.notDeepStrictEqual(n.workflowsFor('before_call_experts'), n.workflowsFor('before_call_experts_page'), 'the longest start wins');
  assert.strictEqual(n.workflowsFor('after_sign_onboarding').length, 2);
  assert.deepStrictEqual(n.workflowsFor('something_new'), []);
  const [doc] = n.workflowsFor('after_form_doctors'), [ai] = n.workflowsFor('booked_ai'), two = n.workflowsFor('after_sign_onboarding');
  const asked = [];
  const fetchImpl = async (url, o) => {
    asked.push([url, o.method, o.headers['X-N8N-API-KEY']]);
    if (url.endsWith(ai)) throw new Error('timeout');
    if (url.endsWith(two[1])) return { ok: false, json: async () => ({}) };
    return { ok: true, json: async () => ({ updatedAt: '2027-01-03T10:00:00.000Z' }) };
  };
  const times = await n.readChangedAt([doc, ai, ...two], { fetchImpl, base: 'https://n8n.invalid', key: 'made-up' });
  assert(asked.length === 4 && asked.every((x) => x[1] === 'GET' && x[0].startsWith('https://n8n.invalid/api/v1/workflows/') && x[2] === 'made-up'), 'n8n is only ever read');
  const row = (key, day) => ({ key, synced_at: day + 'T00:00:00Z' });
  assert.deepStrictEqual(n.changedSince([row('after_form_doctors', '2026-12-26'), row('after_form_educators', '2027-01-04'), row('booked_ai', '2026-12-26'), row('after_sign_onboarding', '2026-12-26'), row('something_new', '2026-12-26')], times),
    { changed: { after_form_doctors: '2027-01-03T10:00:00.000Z', after_sign_onboarding: '2027-01-03T10:00:00.000Z' }, unread: ['booked_ai', 'after_sign_onboarding', 'something_new'] });
  console.log('crm-report: periods and n8n changes passed');
})().catch((e) => { console.error(e); process.exit(1); });

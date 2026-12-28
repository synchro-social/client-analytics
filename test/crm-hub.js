'use strict';
// The client timeline and lead paths at /crm (docs/features/CRM_HUB.md): how the rows are joined, who may read them,
// and the wiring of the switch, the table and the page. Made-up people only. Offline.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let passed = 0;
function ok(cond, msg) { assert.ok(cond, msg); passed++; }

(async () => {
  const h = await import(pathToFileURL(path.join(ROOT, 'supabase/functions/_shared/crm-hub-core.mjs')).href);

  // ── who may read it ──
  const team = [{ id: 'id-1', name: 'Made Up' }, { id: 'id-2', name: 'Second Person' }];
  ok(!h.hubAllowed(null, team, 'Made Up') && !h.hubAllowed({}, team, 'Made Up') && !h.hubAllowed({ all: 'yes' }, team, 'Made Up'), 'no switch, an empty one or a wrong one: nobody');
  ok(h.hubAllowed({ staff: ['id-1'] }, team, 'made up') && !h.hubAllowed({ staff: ['id-1'] }, team, 'Second Person'), 'only the person the switch names');
  ok(!h.hubAllowed({ staff: ['id-1'] }, team, '') && !h.hubAllowed({ staff: [''] }, team, ''), 'a call without a name is refused');
  ok(!h.hubAllowed({ staff: ['id-1'] }, team, 'id-1'), 'the id on the switch, which anybody can read, is not a name');
  ok(h.hubAllowed({ all: true }, team, 'Second Person'), 'all: true is everybody who may open Leads');

  // ── how far a lead got ──
  ok(h.stepOf({ stage: 'won' }) === 5 && h.stepOf({ stage: 'no_show' }) === 3 && h.stepOf({ stage: 'something new' }) === 0, 'stages become steps');
  ok(h.stepOf({ stage: 'lost', call_showed: true }) === 4 && h.stepOf({ stage: 'lost', call_showed: false }) === 3 && h.stepOf({ stage: 'lost' }) === 1, 'a lost lead stays at the furthest step it reached');

  // ── the join ──
  const today = '2026-06-15', client = (slug, name, more) => Object.assign({ slug, display_name: name, active: true, kind: 'client', created_at: '2026-05-01T00:00:00Z', updated_at: '2026-06-01T00:00:00Z' }, more);
  const person = (id, more) => Object.assign({ id, display_name: 'Made-up Lead ' + id, lead_type: 'ad_lead', source_id: 's1', stage: 'contacted', tags: [], created_at: '2026-06-02T00:00:00Z' }, more);
  const out = h.buildHub({
    today,
    clients: [client('a', 'Client A'), client('b', 'Client B', { active: false }), client('c', 'Client C'), client('d', 'Client D'), client('t', 'Staff Row', { kind: 'internal' })],
    managers: [{ client_name: 'client  a', social_media_manager: 'New Manager' }],
    facts: [
      { kind: 'client', key: 'a', data: { slug: 'a', name: 'Client A', manager: 'Old Manager', status: 'current', start: '2026-01-10', start_known: true, package: 'First package', package_on: '2026-01-10', followers: [['2026-05-01', 100]] } },
      { kind: 'client', key: 'b', data: { slug: 'b', name: 'Client B', manager: 'Old Manager', status: 'current', start: '2026-02-01' } },
      { kind: 'client', key: 'c', data: { slug: 'c', name: 'Client C', status: 'left', still_listed: true, start: '2026-01-01', end: '2026-04-01', end_known: true } },
      { kind: 'client', key: 'old', data: { name: 'Long Gone', status: 'left', start: '2024-01-01' } },
      { kind: 'client', key: 'x', data: { name: 'Hidden', hide: true, start: '2024-01-01' } },
      { kind: 'lead', key: 'p1', data: { came: '2026-03-03' } }, { kind: 'lead', key: 'p2', data: { hide: true } },
      { kind: 'payment', key: 'stripe:1', data: { on: '2026-01-10', amount: 1100.4, refunded: 100, client: 'a', package: 'Old words' } },
      { kind: 'payment', key: 'stripe:2', data: { on: '2026-01-20', amount: 500, refunded: 500, client: 'a' } }, { kind: 'payment', key: 'commas:3', data: { on: '2026-04-02', amount: 700, refunded: 0, client: 'd', package: 'New package' } },
      { kind: 'payment', key: 'commas:4', data: { on: '2026-04-03', amount: 50, refunded: 0, client: null } }, { kind: 'meta', key: 'hub', data: { managers: ['Old Manager'], payments_from: '2026-01-01', stripe_to: '2026-05-25', commas_to: '2026-06-10' } },
    ],
    posts: [{ client: 'a', name: 'Video', scheduled_date: '2026-06-01' }, { client: 'a', name: 'Later', scheduled_date: '2026-07-01' }].concat(Array.from({ length: 25 }, (x, i) => ({ client: 'a', name: 'Old ' + i, scheduled_date: '2026-03-01' }))),
    followers: [{ client_slug: 'a', week_of: '2026-04-20', followers: 90 }, { client_slug: 'a', week_of: '2026-06-08', followers: 150 }],
    people: [person('p1', { client_slug: 'a', lead_type: 'referral', stage: 'won', deal_value: '3000' }), person('p2'), person('p3'), person('p4', { tags: ['test'] }), person('p5', { display_name: 'someone@example.invalid' })],
    events: [{ person_id: 'p3', kind: 'message_sent', occurred_at: '2026-06-03T00:00:00Z', detail: {} }, { person_id: 'p3', kind: 'message_sent', occurred_at: '2026-06-04T00:00:00Z', detail: {} }, { person_id: 'p3', kind: 'message_sent', occurred_at: '2026-06-01T00:00:00Z', detail: { test: true } },
      { person_id: 'p3', kind: 'note', occurred_at: '2026-06-05T00:00:00Z', detail: { via: 'fathom', text: 'Sales call recorded in Fathom: made-up words', recording: 'javascript:alert(1)' } }],
    sources: [{ id: 's1', name: 'doctors-ad' }],
  });
  const by = (key) => out.clients.find((c) => c.key === key);
  ok(out.clients.map((c) => c.key).sort().join() === 'a,b,c,d,old', 'kept clients, live clients nobody wrote about, no staff rows and nothing hidden');
  ok(by('a').current && by('a').manager === 'New Manager' && by('a').start === '2026-01-10' && JSON.stringify(by('a').paid) === JSON.stringify([['2026-01-10', 1000, 'Old words', '']]) && by('a').package === 'First package', 'the live manager wins, the kept start and payments stay');
  ok(by('a').videos.length === 1 && by('a').undated_videos === 25, 'a video that is not out yet is left out, and an old batch typed in on one day has no date');
  ok(JSON.stringify(by('a').followers) === JSON.stringify([['2026-05-01', 100], ['2026-06-08', 150]]), 'live follower numbers carry on after the kept ones');
  ok(!by('b').current && by('b').end === '2026-06-01' && by('b').end_known === false, 'switched off since: ended around the day the row changed');
  ok(!by('c').current && by('c').end === '2026-04-01' && by('c').end_known, 'somebody who left on a known day has left, whatever the list still says');
  ok(by('d').current && by('d').start === '2026-04-02' && by('d').package === 'New package', 'a new client appears by itself, from the first payment');
  ok(by('old').end === null && !by('old').current, 'a leaving day nobody knows stays unknown');
  ok(JSON.stringify(out.unplaced_by_month) === JSON.stringify({ '2026-04': 50 }), 'a payment nobody could place is told apart from what clients paid, in its month');
  ok(by('a').start_added === false && by('b').slug === 'b' && by('old').slug === null, 'a row says which client in the list it is, and whether its start is only the day it was added');
  const lead = (id) => out.leads.find((l) => l.id === id);
  ok(out.leads.map((l) => l.id).join() === 'p1,p3,p5', 'hidden and test leads are left out');
  ok(lead('p1').client === 'a' && lead('p1').came === '2026-01-10' && lead('p1').group === 'Referrals' && lead('p1').value === 3000, 'a referral came when they started, and links to their client');
  ok(lead('p3').group === 'Ads for doctors' && lead('p3').story.some((s) => s[0] === '2026-06-03' && s[1] === 'Got 2 messages from us'), 'messages are one line, without the test one');
  ok(lead('p3').story.some((s) => s[2] === 'made-up words' && s[3] === ''), 'only an https recording becomes a link');
  ok(!/@/.test(lead('p5').name), 'an email address is never shown as a name');
  ok(out.payments_to === '2026-06-10' && out.paid_by_month['2026-01'] === 1000 && out.paid_by_month['2026-04'] === 750 && out.videos_from === '2026-06-01', 'how far the records reach is part of the answer');

  // ── what the records can and cannot say (walk of 26 Dec 2026) ──
  ok(h.houseDay('2026-07-01T02:00:00Z') === '2026-06-30' && h.houseDay('2026-07-01T06:30:00Z') === '2026-07-01', 'the last evening of a month is still that month');
  const guess = (f, more) => h.buildHub(Object.assign({ today, facts: [{ kind: 'client', key: 'g', data: Object.assign({ slug: 'g', name: 'Client G', status: 'left', start: '2026-01-01', end: '2026-03-01' }, f) }, { kind: 'payment', key: 'commas:9', data: { on: '2026-04-20', amount: 100, client: 'g' } }] }, more)).clients[0];
  ok(guess({}).end === '2026-04-20' && guess({}).end_known === false, 'a guessed leaving day is not before their last payment');
  ok(guess({}, { posts: [{ client: 'g', name: 'Video', scheduled_date: '2026-05-02' }] }).end === '2026-05-02', 'nor before their last video');
  ok(guess({ end_known: true }).end === '2026-03-01' && guess({ end: null }).end === null, 'a known leaving day stays, and an unknown one stays unknown');
  const eve = h.buildHub({ today, clients: [client('n', 'Client N', { created_at: '2026-06-16T01:00:00Z' })], facts: [{ kind: 'payment', key: 'commas:8', data: { on: '2026-06-16', amount: 100, client: null } }] });
  ok(eve.clients[0].start === today && !eve.clients[0].soon && eve.paid_by_month['2026-06'] === 100, 'what came in this evening, already tomorrow in UTC, counts as today');
  const named = (clients2) => h.buildHub({ today, clients: clients2, people: [person('w1', { stage: 'won', display_name: 'Client  Á' }), person('w2', { display_name: 'Client A', call_at: '2999-01-01T00:00:00Z' })] }).leads.map((l) => l.client).join();
  ok(named([client('a', 'Client A')]) === 'a,', 'a won lead nobody linked finds the client of the same name; a lead still open does not');
  ok(named([client('a', 'Client A'), client('a2', 'Client A')]) === ',', 'two clients of one name: no guess');

  // ── the same days for the Clients tab ──
  const spanRows = { today, clients: [client('a', 'Client A'), client('b', 'Client B'), client('c', 'Client C', { active: false }), client('x', 'Hidden')],
    facts: [{ kind: 'client', key: 'a', data: { slug: 'a', name: 'Client A', start: '2024-03-01', start_known: true } }, { kind: 'client', key: 'c', data: { slug: 'c', name: 'Client C', status: 'left', start: '2025-01-01', end: '2025-06-01' } },
      { kind: 'client', key: 'x', data: { slug: 'x', name: 'Hidden', hide: true } }, { kind: 'payment', key: 'p', data: { on: '2025-07-09', amount: 5, client: 'c' } }] };
  const spans = h.clientSpans(spanRows), drawn = h.buildHub(spanRows).clients;
  ok(JSON.stringify(spans.get('a')) === JSON.stringify({ start: '2024-03-01', kind: 'started', end: null }) && spans.get('b').kind === 'added' && spans.get('b').start === '2026-05-01', 'a known start is a start; with nothing on record it is the day they were added, and says so');
  ok(JSON.stringify(spans.get('c')) === JSON.stringify({ start: '2025-01-01', kind: 'around', end: '2025-07-09' }), 'a guessed start says so, and a guessed leaving day follows the last payment');
  ok(!spans.has('x') && drawn.every((r) => spans.get(r.slug).start === r.start && spans.get(r.slug).end === r.end), 'the Clients tab and the timeline never say different days');
  const story = (more) => h.storyOf(person('s1', Object.assign({ stage: 'call1_booked' }, more)), [], '2026-06-02', 'Ads for doctors', today).map((s) => s[0] + ' ' + s[1]).join();
  ok(/2026-06-20 Call with Kasper$/.test(story({ call_at: '2026-06-20T20:00:00Z' })), 'a call still to come is on their story, on its own day');
  ok(!/Call with Kasper/.test(story({ call_at: '2026-06-20T20:00:00Z', stage: 'lost' })) && !/Call with Kasper/.test(story({})), 'not for someone who is lost, or has no time');
  const twice = (more) => h.buildHub({ today, clients: [client('a', 'Client A')], people: [person('t1', Object.assign({ display_name: 'Made-Up  Twin' }, more)), person('t2', { stage: 'won', display_name: 'made up twin', client_slug: 'a' })], events: [{ person_id: 't1', kind: 'booked', occurred_at: '2026-06-05T00:00:00Z', detail: {} }] }).leads;
  ok(twice({}).map((l) => l.id).join() === 't2' && twice({})[0].story.some((s) => s[1] === 'Booked a call'), 'someone in twice, once as a client, counts once, like the list, and keeps what happened');
  ok(twice({ call_at: '2999-01-01T00:00:00Z' }).length === 2 && twice({ display_name: 'Twin' }).length === 2, 'a call still to come, or another name, stays a lead of its own');

  ok(JSON.stringify(out.payments_behind) === JSON.stringify([['Stripe', '2026-05-25']]), 'the place that is behind is named, with its day');
  const level = h.buildHub({ today, clients: [], managers: [], posts: [], followers: [], people: [], events: [], sources: [], facts: [{ kind: 'meta', key: 'hub', data: { stripe_to: '2026-06-10', commas_to: '2026-06-10' } }] });
  const one = h.buildHub({ today, clients: [], managers: [], posts: [], followers: [], people: [], events: [], sources: [], facts: [{ kind: 'meta', key: 'hub', data: { stripe_to: '2026-06-10' } }] });
  ok(JSON.stringify(one.payments_behind) === JSON.stringify([['Commas', null]]), 'a place that was never read is named too');
  ok(level.payments_behind.length === 0 && level.payments_to === '2026-06-10', 'read to the same day: nothing to say');

  // ── an account changed: no line between two accounts ──
  const counted = (week_of, followers) => ({ client_slug: 'a', week_of, followers, recorded_at: week_of + 'T05:10:00+00:00' });
  const marked = (accountEdits) => h.buildHub({ today, clients: [client('a', 'Client A')], followers: [counted('2026-06-01', 100), counted('2026-06-08', 9000), counted('2026-06-15', 9100)], accountEdits }).clients[0].followers;
  const changed = (at, was, now) => ({ slug: 'a', field: 'instagram_handle', old_value: was || 'wrong', new_value: now || 'right', edited_at: at });
  ok(JSON.stringify(marked([changed('2026-06-02T14:00:00+00:00')])) === JSON.stringify([['2026-06-01', 100], ['2026-06-08', 9000, 1], ['2026-06-15', 9100]]), 'the first count of the new account is marked, and only that one');
  ok(JSON.stringify(marked([changed('2026-06-08T14:00:00+00:00')])[2]) === JSON.stringify(['2026-06-15', 9100, 1]), 'changed on a Monday after the reading: the next count is the new one');
  ok(marked([changed('2026-06-02T14:00:00+00:00', '@Name', 'name'), Object.assign(changed('2026-06-02T14:00:00+00:00'), { slug: 'b' })]).every((q) => q.length === 2) && marked().length === 3, 'the same handle typed again, or another client, changes nothing');

  // ── the day it was for the team, and what was reached ──
  ok(h.dayOf('2026-06-16T01:00:00+00:00') === '2026-06-15' && h.dayOf('2026-06-16 01:00:00Z') === '2026-06-15' && h.dayOf('2026-06-16T00:00:00+00:00') === '2026-06-16' && h.dayOf('2026-06-16') === '2026-06-16' && h.dayOf('') === null,
    'an evening moment is that evening; a plain date, or a date stored as midnight, keeps its day');
  const booked = [{ person_id: 'l1', kind: 'booked', occurred_at: '2026-06-04T02:00:00Z', detail: {} }, { person_id: 'l1', kind: 'call', occurred_at: '2026-06-05T18:00:00Z', detail: { event: 'cancelled' } }];
  const lost = h.buildHub({ today, people: [person('l1', { stage: 'lost' })], events: booked }).leads[0];
  ok(lost.step === 2 && lost.story.some((s) => s[0] === '2026-06-03' && s[1] === 'Booked a call'), 'lost after a cancelled call: got as far as booking, on the evening it was booked');
  ok(h.buildHub({ today, people: [person('l1')], facts: [{ kind: 'lead', key: 'l1', data: { came: '2026-06-04' } }], events: booked }).leads[0].came === '2026-06-03', 'nobody came in after they booked');
  ok(h.stepOf({ stage: 'lost' }, [{ kind: 'booked', detail: { test: true } }]) === 1 && h.stepOf({ stage: 'contacted' }, booked) === 1, 'a test booking does not count, and an open lead stays where its stage says');

  ok(h.stepOf({ stage: 'lost' }, [{ kind: 'stage_changed', detail: { to: 'call1_done' } }]) === 4 && h.stepOf({ stage: 'lost' }, [{ kind: 'call_outcome', detail: { outcome: 'no_show' } }]) === 3 && h.stepOf({ stage: 'lost', call_at: '2026-06-01' }) === 2 && h.stepOf({ stage: 'lost' }, [{ kind: 'stage_changed', detail: { to: 'won' } }]) === 4,
    'lost: the history says how far, and a call day alone is only a booked call');
  ok(h.stepOf({ stage: 'nurture', call_showed: true }) === 4 && h.stepOf({ stage: 'nurture', call_showed: false }) === 3 && h.stepOf({ stage: 'nurture' }, booked) === 2 && h.stepOf({ stage: 'nurture' }) === 1,
    'gone quiet: the call they had still counts, as in the Report');
  const post = (name, d, more) => Object.assign({ client: 'v', name, scheduled_date: d }, more), past = [client('v', 'Client V', { active: false })];
  const vids = (facts, posts) => h.buildHub({ today, clients: past, posts, facts: [{ kind: 'client', key: 'v', data: Object.assign({ slug: 'v', name: 'Client V', status: 'left', start: '2026-01-01', end: '2026-05-01' }, facts) }] }).clients[0];
  const mix = vids({}, [post('Reel', '2026-05-02'), post('Carousel', '2026-05-09', { video_status: 'N/A' })]);
  ok(mix.videos.length === 1 && mix.videos[0][1] === 'Reel' && mix.end === '2026-05-09', 'a graphic is not a video, but shows they were still here');
  ok(vids({ first_video: '2026-02-01' }, [post('Reel', '2026-05-02')]).first_video === '2026-02-01' && vids({ first_video: '2026-05-03' }, [post('Reel', '2026-05-02')]).first_video === null && mix.first_video === null, 'a first video from the old task tool counts, unless an earlier one is on record here');
  const from = h.buildHub({ today, facts: [['x', '2026-04-02', 'Commas'], ['y', '2026-03-05', 'Stripe'], ['z', '2026-02-05', 'Stripe']].map(([key, on, source]) => ({ kind: 'payment', key, data: { on, amount: 10, source } })) });
  ok(from.payments_since.Stripe === '2026-02-05' && from.payments_since.Commas === '2026-04-02', 'since when each place has payments');

  // ── wiring ──
  const fn = read('supabase/functions/crm-leads/index.ts'), sql = read('supabase/migrations/20261225180000_crm_hub_facts.sql');
  const view = fn.slice(fn.indexOf('async function hubView'), fn.indexOf('Deno.serve('));
  ok(view.indexOf('hubAllowed(') > 0 && view.indexOf('hubAllowed(') < view.indexOf('crm_hub_facts'), 'the function checks the switch before it reads anything about a client');
  ok(/enable row level security/i.test(sql) && ['public', 'anon', 'authenticated', 'service_role'].every((r) => new RegExp('revoke all[^;]*\\b' + r + '\\b', 'i').test(sql)), 'the table has row security and every role revoked by name');
  ok(!/grant[^;]*to[^;]*\b(anon|authenticated|public)\b/i.test(sql), 'no browser role gets the table');
  const page = read('src/index/329-crm-hub.js.part');
  ok(!/_crmCall|fetch\(/.test(page), 'the picture itself never reads or writes');
  ok(!/Loading/.test(page), 'no Loading words');
  console.log(`crm-hub: ${passed} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });

'use strict';
// Sales calls that mark themselves (repairs/2026-12-26-calls-mark-themselves.md): which recording proves a call, which
// iClosed change moves one, and that a no-show is never decided here. Made-up people only. Offline.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let passed = 0;
function ok(cond, msg) { assert.ok(cond, msg); passed++; }

(async () => {
  const c = await import(pathToFileURL(path.join(ROOT, 'supabase/functions/_shared/crm-call-marks.mjs')).href);
  const now = Date.parse('2026-06-10T18:00:00Z'), CALL = '2026-06-10T15:00:00.000Z';
  const lead = (more) => Object.assign({ id: 'p1', display_name: 'Ada Example', email: 'ada@example.invalid', stage: 'call1_booked', call_at: CALL, call_showed: null, tags: [], state_version: 3, external_ids: {} }, more);
  const meeting = (more) => Object.assign({
    recording_id: 77, url: 'https://fathom.video/calls/77', scheduled_start_time: CALL, recording_start_time: '2026-06-10T15:01:00Z', recording_end_time: '2026-06-10T15:41:00Z',
    recorded_by: { name: 'Host Person', email: 'host@agency.invalid' },
    calendar_invitees: [{ name: 'Host Person', email: 'host@agency.invalid', is_external: false }, { name: null, email: 'Ada@Example.invalid', is_external: true }],
  }, more);
  const say = (name, words, email) => ({ speaker: { display_name: name, matched_calendar_invitee_email: email || null }, text: Array(words).fill('word').join(' ') });
  const team = ['Second Teammate', 'Mara'];

  // ── who talks ──
  const words = (m, t, p) => c.leadWords(p || lead(), m, t, team);
  ok(words(meeting(), [say('Host Person', 200), say('Ada Example', 40)]) === 40, 'the lead by name');
  ok(words(meeting(), [say('Host Person', 200, 'host@agency.invalid'), say('Example Clinic', 40)]) === 40, 'the lead under a company name, on a call with only the host');
  ok(words(meeting(), [say('Host Person', 200), say('Host Person G6', 50), say('Mara', 60), say('Second Teammate', 60)]) === 0, 'the host on two devices and teammates are not the lead');
  const joined = meeting({ calendar_invitees: meeting().calendar_invitees.concat({ name: 'Second Teammate', email: 's@agency.invalid', is_external: false }) });
  ok(words(joined, [say('Somebody Else', 90)]) === 0 && words(joined, [say('Ada', 90)]) === 90, 'with a teammate invited, only a name that fits counts');
  const alex = lead({ display_name: 'Alex Lead' }), withAlex = meeting({ calendar_invitees: meeting().calendar_invitees.concat({ name: 'Alex Staff', email: 'a@agency.invalid', is_external: false }) });
  ok(words(withAlex, [say('Alex Staff', 90)], alex) === 0 && words(withAlex, [say('Alex Lead', 90)], alex) === 90, 'a teammate with the first name of the lead is not the lead');
  ok(words(meeting(), [say('Mara', 90)], lead({ display_name: 'Mara Lead' })) === 0 && words(meeting(), [say('Mara Lead', 90)], lead({ display_name: 'Mara Lead' })) === 90, 'nor is one we only know by a first name');
  ok(words(meeting(), []) === 0 && words(meeting(), null) === 0, 'an empty transcript');

  // ── which recording ──
  ok(c.recordingsFor(lead(), [meeting()]).length === 1 && c.recordingsFor(lead({ email: 'x@example.invalid' }), [meeting()]).length === 0, 'only a call this person was invited to');
  ok(c.recordingsFor(lead({ email: 'x@example.invalid', external_ids: { alt_emails: ['ada@example.invalid'] } }), [meeting()]).length === 1, 'another address of the same person counts');
  ok(c.recordingsFor(lead(), [meeting({ recording_start_time: '2026-06-01T15:00:00Z' }), meeting({ recording_start_time: '2026-07-01T15:00:00Z' })]).length === 0, 'not an older call, not one weeks later');

  // ── iClosed moves ──
  const booked = { person_id: 'p1', kind: 'booked', occurred_at: '2026-06-05T10:00:05Z', detail: {} };
  const deal = (more) => Object.assign({ id: 9, inviteeEmail: 'ada@example.invalid', createdAt: '2026-06-05T10:00:00Z', updatedAt: '2026-06-08T10:00:00Z', dateTimeUTC: CALL, isRescheduled: false, isCancelled: false }, more);
  ok(c.bookingOf(lead(), [booked], [deal({ id: 8, createdAt: '2026-06-01T10:00:00Z' }), deal()]).id === 9, 'the booking made when the newest booked row was written');
  ok(c.bookingOf(lead(), [{ kind: 'booked', occurred_at: '2026-06-06T10:00:00Z', detail: { occurred_at: '2026-06-05T10:00:03Z' } }], [deal()]).id === 9, 'a booking logged a day late is still found by its own time');
  ok(c.moveOf(lead(), [booked], deal({ rescheduledBy: 'INVITEE', dateTimeUTC: '2026-06-12T15:00:00Z' })).event === 'rescheduled', 'a reschedule known only by who did it');
  ok(c.bookingOf(lead(), [], [deal()]) === null && c.bookingOf(lead(), [booked], [deal({ inviteeEmail: 'x@example.invalid' })]) === null, 'no guess without a booked row, or for somebody else');
  ok(c.moveOf(lead(), [booked], deal()) === null && c.moveOf(lead(), [booked], deal({ dateTimeUTC: '2026-06-12T15:00:00Z' })) === null, 'nothing moved: a time that differs without a reschedule stays');
  const moved = c.moveOf(lead(), [booked], deal({ isRescheduled: true, dateTimeUTC: '2026-06-12T15:00:00Z' }));
  ok(moved.event === 'rescheduled' && moved.call_at === '2026-06-12T15:00:00.000Z', 'a reschedule');
  ok(c.moveOf(lead(), [booked, { kind: 'call', detail: { idempotency_key: moved.idempotency_key } }], deal({ isRescheduled: true, dateTimeUTC: '2026-06-12T15:00:00Z' })) === null, 'once only');
  ok(c.moveOf(lead(), [booked, { kind: 'call_at_set', occurred_at: '2026-06-09T00:00:00Z' }], deal({ isRescheduled: true, dateTimeUTC: '2026-06-12T15:00:00Z' })) === null, 'a time set here later wins');
  ok(c.moveOf(lead(), [booked], deal({ isCancelled: true })).event === 'cancelled' && c.moveOf(lead(), [booked], deal({ isCancelled: true, updatedAt: '2026-06-10T20:00:00Z' })) === null, 'cancelled before the call, not after it');

  // ── whole runs ──
  const run = async (o, opts) => {
    const saves = [], asked = { meetings: 0, transcripts: 0 };
    const io = {
      people: async () => o.people, events: async () => o.events || [], team: async () => team,
      booking: async () => { if (o.iclosedDown) throw new Error('down'); return o.calls || []; },
      meetings: async () => { asked.meetings++; return o.meetings || []; },
      transcript: async (id) => { asked.transcripts++; if (o.badTranscript === id) throw new Error('429'); return o.transcript || []; },
      apply: async (p, patch, events) => { saves.push({ id: p.id, patch, events }); return o.clash ? null : Object.assign({}, p, patch, { call_at: 'call_at' in patch ? patch.call_at || null : p.call_at }); },
    };
    return { out: await c.runCallCheck(io, Object.assign({ now }, opts)), saves, asked };
  };
  const talk = [say('Host Person', 100), say('Ada Example', 100)];
  let r = await run({ people: [lead()], events: [booked], calls: [deal()], meetings: [meeting()], transcript: talk });
  ok(r.out.showed === 1 && r.out.waiting === 0 && r.saves.length === 1, 'a recorded call is marked');
  ok(JSON.stringify(r.saves[0].patch) === JSON.stringify({ stage: 'call1_done', call_showed: true }), 'the same change as the Showed button');
  ok(r.saves[0].events.map((e) => e.kind).join() === 'call_outcome,stage_changed,note' && r.saves[0].events[0].detail.outcome === 'showed' && /40 minutes.*fathom\.video\/calls\/77$/.test(r.saves[0].events[2].detail.text), 'with the proof as a note');
  ok(!('via' in r.saves[0].events[2].detail), 'a plain note, not one of the kept past calls of /crm');
  r = await run({ people: [lead()], meetings: [meeting({ scheduled_start_time: '2026-06-10T16:30:00Z', recording_start_time: '2026-06-10T16:31:00Z' })], transcript: talk });
  ok(r.saves[0].patch.call_at === '2026-06-10T16:30:00.000Z', 'a call moved by hand in the calendar gets its real time');

  r = await run({ people: [lead()], meetings: [] });
  ok(r.saves.length === 0 && r.out.waiting === 1, 'no recording: nothing is written, Today asks');
  r = await run({ people: [lead()], meetings: [meeting()], transcript: [say('Host Person', 300), say('Ada Example', 5)] });
  ok(r.saves.length === 0 && r.out.waiting === 1, 'the host alone in the room: nothing is written, Today asks');
  r = await run({ people: [lead()], events: [{ person_id: 'p1', kind: 'call_outcome', detail: { idempotency_key: 'fathom-77' } }], meetings: [meeting()], transcript: talk });
  ok(r.saves.length === 0 && r.asked.transcripts === 0, 'put back by a person: not marked again');

  r = await run({ people: [lead()], events: [booked], calls: [deal({ isRescheduled: true, dateTimeUTC: '2026-06-12T15:00:00Z' })], meetings: [meeting()], transcript: talk });
  ok(r.out.moved === 1 && r.saves.length === 1 && r.saves[0].patch.call_at === '2026-06-12T15:00:00.000Z' && r.asked.meetings === 0, 'a call that moved ahead only gets its new time');
  r = await run({ people: [lead({ call_at: '2026-06-11T15:00:00Z' })], events: [booked], calls: [deal({ isCancelled: true })] });
  const row = r.saves[0].events[0];
  ok(r.out.cancelled === 1 && r.saves[0].patch.call_at === '' && row.kind === 'call' && row.detail.event === 'cancelled' && !!row.detail.occurred_at, 'a cancelled call is cleared, with the row n8n writes');

  const two = [lead(), lead({ id: 'p2', email: 'bo@example.invalid', display_name: 'Bo Sample' })];
  const second = meeting({ recording_id: 78, calendar_invitees: [{ name: 'Bo Sample', email: 'bo@example.invalid', is_external: true }] });
  r = await run({ people: two, meetings: [meeting(), second], transcript: [say('Someone', 90)], badTranscript: 77 });
  ok(r.out.failed === 1 && r.out.showed === 1, 'one failed read does not stop the others');
  r = await run({ people: [lead()], iclosedDown: true, meetings: [meeting()], transcript: talk });
  ok(r.out.failed === 1 && r.out.showed === 1, 'iClosed down: recordings still count');
  r = await run({ people: [lead()], meetings: [meeting()], transcript: talk, clash: true });
  ok(r.out.showed === 0 && r.out.waiting === 1, 'somebody saved in between: next run');
  r = await run({ people: [lead()], meetings: [meeting()], transcript: talk }, { dryRun: true });
  ok(r.out.dry_run && r.out.showed === 1 && r.saves.length === 0, 'a dry run writes nothing');
  r = await run({ people: [lead()], meetings: [meeting()], transcript: talk }, { recordings: false });
  ok(r.out.recordings === 'not_connected' && r.saves.length === 0 && r.asked.meetings === 0, 'no Fathom key: nobody is marked');
  ok(!/Ada|example\.invalid/.test(JSON.stringify(r.out)), 'the answer holds counts only');

  // ── wiring ──
  const mod = read('supabase/functions/_shared/crm-call-marks.mjs'), fn = read('supabase/functions/robot-crm-calls/index.ts');
  const sql = read('supabase/migrations/20261226050000_crm_call_check.sql'), leads = read('supabase/functions/crm-leads/index.ts');
  ok(!/['"]no_show['"]/.test(mod + fn) && !/enrol\w*\(|crm_enrolments/.test(mod + fn), 'nothing here can mark a no-show or enrol somebody');
  ok(!/method:\s*["'](POST|PUT|PATCH|DELETE)/.test(fn), 'Fathom and iClosed are only read');
  ok(/timingSafeEqual\(given, secret\)/.test(fn) && /secret\.length >= 32/.test(fn), 'only the timer, with its key, can start it');
  ok(/cron\.schedule\('robot-crm-calls', '\*\/15 \* \* \* \*'/.test(sql) && /name = 'monitoring_watchdog_key'/.test(sql), 'every 15 minutes, signed from the vault');
  for (const f of ['crm_call_check_key()', 'crm_call_check_key_set(text)']) {
    ok(sql.includes(`revoke all on function public.${f} from public, anon, authenticated, service_role;`) && sql.includes(`grant execute on function public.${f} to service_role;`), f + ' is for the server only');
  }
  ok(/^import \{ ASK_AFTER_MS \} from "\.\.\/_shared\/crm-call-marks\.mjs";$/m.test(leads) && /Date\.now\(\) - ASK_AFTER_MS/.test(leads) && /"call1_booked"\)\.lt\("call_at", askFrom\)/.test(leads) && c.ASK_AFTER_MS === 90 * 60000, 'Today asks 90 minutes after the start');

  console.log(`crm-call-marks: ${passed} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });

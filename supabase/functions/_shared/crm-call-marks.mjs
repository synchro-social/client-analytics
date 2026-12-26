// crm-call-marks.mjs: which booked sales calls happened, worked out without asking anyone (the owner, 26 Dec 2026).
// Used by robot-crm-calls every 15 minutes. Pure rules plus one runner; every read and write comes in through `io`.
//
// Two jobs, in this order, for people still at "Call 1 booked" whose call is ahead or at most 14 days old:
//   1. A call moved or cancelled in iClosed gets its new time (or none) here, with the same rows n8n writes.
//   2. A call with a Fathom recording in which the lead really talks is marked Showed.
// It never marks a no-show: no recording proves nothing, so Today keeps asking. And it sends nothing: "Showed" enrols
// nobody (only the No-show button does), and no robot listens to these changes.
import { altEmails, changeEvents, effectivePatch, ingestPlan, normalizeEmail, validateIngest } from './crm-leads-core.mjs';

export const ACTOR = 'SyncView: call check';
export const WINDOW_DAYS = 14;
/** Today asks "Did they show up?" only from here on: a call takes up to an hour and its recording some minutes more. */
export const ASK_AFTER_MS = 90 * 60000;
/** Below this many words from the lead it could be a hello to an empty room, or a wrong number. */
export const MIN_WORDS = 30;
const MIN = 60000, DAY = 86400000;
const SAME_BOOKING_MS = 15 * MIN;

const ms = (v) => { const t = Date.parse(String(v || '')); return isNaN(t) ? null : t; };
const tokens = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1);

export function emailsOf(person) {
  return new Set([normalizeEmail(person.email), ...altEmails(person.external_ids)].filter(Boolean));
}

/* ── 1. Moved and cancelled in iClosed ─────────────────────────────────── */

/** The iClosed booking behind this person's current call: made at the moment of their newest `booked` row (its own time
 *  when it has one, because a row can be logged late).
 *  Someone with several bookings (a kickoff, an interview) never gets the time of another one. */
export function bookingOf(person, events, calls) {
  const mine = emailsOf(person);
  const booked = Math.max(...events.filter((e) => e.kind === 'booked').map((e) => ms(e.detail && e.detail.occurred_at) ?? ms(e.occurred_at) ?? 0), 0);
  if (!booked) return null;
  const near = calls.filter((c) => mine.has(normalizeEmail(c.inviteeEmail)) && ms(c.createdAt) !== null && Math.abs(ms(c.createdAt) - booked) <= SAME_BOOKING_MS)
    .sort((a, b) => Math.abs(ms(a.createdAt) - booked) - Math.abs(ms(b.createdAt) - booked));
  return near[0] || null;
}

/** The ingest body for a move or a cancellation we do not have yet, or null. A time somebody set here after iClosed's
 *  last change stays, and one iClosed change is applied once, so a later correction by hand is never undone. */
export function moveOf(person, events, booking) {
  if (!booking || !person.call_at) return null;
  const cancelled = !!(booking.isCancelled || booking.cancelledBy);
  const at = ms(booking.dateTimeUTC);
  if (!cancelled && (!(booking.isRescheduled || booking.rescheduledBy) || at === null || at === ms(person.call_at))) return null;
  const changed = ms(booking.updatedAt);
  // Cancelled only after its time: the call may well have happened, so the recording or a person answers that.
  if (cancelled && (changed === null || changed > ms(person.call_at))) return null;
  if (changed !== null && events.some((e) => e.kind === 'call_at_set' && ms(e.occurred_at) > changed)) return null;
  const key = 'call-check-' + booking.id + '-' + (cancelled ? 'cancelled' : new Date(at).toISOString());
  if (events.some((e) => e.detail && e.detail.idempotency_key === key)) return null;
  return {
    event: cancelled ? 'cancelled' : 'rescheduled', idempotency_key: key, actor: ACTOR,
    person: { email: person.email || booking.inviteeEmail }, call_at: cancelled ? null : new Date(at).toISOString(),
    occurred_at: changed === null ? null : new Date(changed).toISOString(), detail: { iclosed_id: String(booking.id) },
  };
}

/* ── 2. A recording in which the lead talks ─────────────────────────────── */

const startOf = (m) => ms(m.recording_start_time) ?? ms(m.scheduled_start_time);

/** Recordings this person was invited to, from their call's time on (a call moved by hand in the calendar is later). */
export function recordingsFor(person, meetings) {
  const mine = emailsOf(person), from = ms(person.call_at);
  if (from === null || !mine.size) return [];
  return meetings.filter((m) => {
    const at = startOf(m);
    return at !== null && at >= from - 15 * MIN && at <= from + WINDOW_DAYS * DAY && m.recording_id
      && (m.calendar_invitees || []).some((i) => i && i.is_external !== false && mine.has(normalizeEmail(i.email)));
  }).sort((a, b) => startOf(a) - startOf(b));
}

/** How many words the lead says. A speaker is the lead when the name or address fits; on a call where nobody else of
 *  ours was invited, whoever answers is the lead too (people show up as their company), unless it is a teammate. */
export function leadWords(person, meeting, transcript, team = []) {
  const mine = emailsOf(person), invitees = meeting.calendar_invitees || [], host = meeting.recorded_by || {};
  const ours = invitees.filter((i) => i && i.is_external === false);
  const oursEmails = new Set([host.email, ...ours.map((i) => i.email)].map(normalizeEmail).filter(Boolean));
  const oursNames = [host.name, ...ours.map((i) => i.name), ...team].filter((n) => n && !String(n).includes('@')).map(tokens).filter((t) => t.length);
  const leadNames = new Set(tokens(person.display_name).concat(...invitees.filter((i) => i && mine.has(normalizeEmail(i.email))).map((i) => tokens(i.name))));
  const hostNames = tokens(host.name);
  const onlyHost = ours.every((i) => normalizeEmail(i.email) === normalizeEmail(host.email));
  let words = 0;
  for (const line of Array.isArray(transcript) ? transcript : []) {
    const s = (line && line.speaker) || {}, email = normalizeEmail(s.matched_calendar_invitee_email), name = tokens(s.display_name);
    if (email && oursEmails.has(email)) continue;
    if (hostNames.length && hostNames.every((t) => name.includes(t))) continue;
    const isLead = email && mine.has(email), shared = name.filter((t) => leadNames.has(t)).length;
    // A teammate with the lead's first name is still a teammate: the name that fits more of the speaker's wins, ours on a tie.
    const isOurs = oursNames.some((n) => n.length >= shared && n.every((t) => name.includes(t)));
    if (isLead || (!isOurs && name.length && (shared || onlyHost))) words += String(line.text || '').split(/\s+/).filter(Boolean).length;
  }
  return words;
}

const recordingKey = (m) => 'fathom-' + m.recording_id;

/** The change that marks this call Showed: what the Showed button saves, plus a note with the proof. */
export function showedChange(person, meeting) {
  const at = ms(meeting.scheduled_start_time) ?? startOf(meeting);
  const patch = { stage: 'call1_done', call_showed: true };
  const moved = Math.abs(at - ms(person.call_at)) > 15 * MIN;
  if (moved) patch.call_at = new Date(at).toISOString();
  const end = ms(meeting.recording_end_time);
  const minutes = end === null ? 0 : Math.max(1, Math.round((end - startOf(meeting)) / MIN));
  const url = /^https:\/\/fathom\.video\//.test(String(meeting.url || '')) ? meeting.url : '';
  const note = 'Marked Showed by SyncView: there is a recording' + (minutes ? ' of ' + minutes + (minutes === 1 ? ' minute' : ' minutes') : '')
    + ' and they talk in it.' + (moved ? ' The call was moved, so its time was corrected too.' : '') + (url ? ' ' + url : '');
  const eff = effectivePatch(person, patch);
  // The button writes no tracking row of its own for call_showed; neither does this.
  const rows = changeEvents(person, eff, note).filter((e) => e.kind !== 'call_tracking_set');
  return { patch: eff, events: [{ kind: 'call_outcome', channel: 'call', detail: { outcome: 'showed', call_at: patch.call_at || person.call_at, idempotency_key: recordingKey(meeting) } }, ...rows] };
}

/* ── The run ────────────────────────────────────────────────────────────── */

/** io: { people(fromIso), events(ids), team(), booking(email) -> iClosed calls, meetings(fromIso), transcript(id),
 *        apply(person, patch, events) -> the new person or null when somebody saved in between }.
 *  One person's trouble never stops the others; the next run tries again. Returns counts only, never names. */
export async function runCallCheck(io, { dryRun = false, now = Date.now(), recordings = true } = {}) {
  const out = { ok: true, checked: 0, moved: 0, cancelled: 0, showed: 0, waiting: 0, failed: 0 };
  if (dryRun) out.dry_run = true;
  if (!recordings) out.recordings = 'not_connected';
  const people = await io.people(new Date(now - WINDOW_DAYS * DAY).toISOString());
  out.checked = people.length;
  if (!people.length) return out;
  const byPerson = new Map(people.map((p) => [p.id, []]));
  for (const e of await io.events(people.map((p) => p.id))) byPerson.get(e.person_id)?.push(e);
  const save = async (person, patch, events) => {
    if (dryRun) return Object.assign({}, person, patch, { call_at: 'call_at' in patch ? patch.call_at || null : person.call_at });
    return await io.apply(person, patch, events);
  };

  const past = [];
  for (let person of people) {
    const events = byPerson.get(person.id);
    try {
      const calls = [];
      for (const email of emailsOf(person)) calls.push(...await io.booking(email));
      const body = moveOf(person, events, bookingOf(person, events, calls));
      if (body) {
        const v = validateIngest(body);
        if (!v.ok) throw new Error(v.error);
        const plan = ingestPlan(person, v);
        const after = await save(person, plan.patch, plan.events);
        if (!after) continue;
        out[body.event === 'cancelled' ? 'cancelled' : 'moved']++;
        person = after;
      }
    } catch { out.failed++; }
    if (person.call_at && ms(person.call_at) <= now) past.push({ person, events });
  }
  out.waiting = past.length;
  if (!recordings || !past.length) return out;

  const meetings = await io.meetings(new Date(Math.min(...past.map((x) => ms(x.person.call_at))) - DAY).toISOString());
  let team = null;
  for (const { person, events } of past) {
    try {
      for (const m of recordingsFor(person, meetings)) {
        // Marked from this recording before, and somebody put it back: their word stands.
        if (events.some((e) => e.detail && e.detail.idempotency_key === recordingKey(m))) break;
        team ||= await io.team();
        if (leadWords(person, m, await io.transcript(m.recording_id), team) < MIN_WORDS) continue;
        const change = showedChange(person, m);
        if (await save(person, change.patch, change.events)) { out.showed++; out.waiting--; }
        break;
      }
    } catch { out.failed++; }
  }
  return out;
}

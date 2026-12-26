// The Report (/crm/report): where people came from and how far they got, for all time and for
// the people who came in lately (docs/features/CRM_LEADS.md, "Search, Report and merging").
// Pure: the crm-leads function reads the rows, test/crm-report.js runs the same code.
import { clientTwins, houseDay } from './crm-hub-core.mjs';

const BOOKED_STAGES = ['call1_booked', 'no_show', 'call1_done', 'call2_done', 'won'];
const SHOWED_STAGES = ['call1_done', 'call2_done', 'won'];
const dayOf = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : '');

/** The first of the month, `back` months before the month of `today` (YYYY-MM-DD). */
export function monthStart(today, back = 0) {
  const [y, m] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 - back, 1)).toISOString().slice(0, 10);
}

/** The day someone came in, or '' when nobody knows. People typed in from older lists carry the day they were typed
    in as created_at, so what was worked out for them (crm_hub_facts, kind lead) wins, also when it says "not known". */
export function cameOn(person, facts) {
  if (facts && facts.has(person.id)) return dayOf((facts.get(person.id) || {}).came);
  const at = Date.parse(person.created_at || '');
  return isNaN(at) ? '' : houseDay(at);
}

/** What each person's timeline says they reached. "Booked" and "showed" count anyone who ever got there, so a later stage still counts. */
export function reachedOf(events) {
  const reached = new Map();
  for (const e of events) {
    const set = reached.get(e.person_id) || new Set(), d = e.detail || {};
    if (e.kind === 'imported') { if (d.event === 'form_submit' || d.event === 'form_capture') set.add('form'); }
    else if (e.kind === 'booked') set.add('call1_booked');
    else if (e.kind === 'call_outcome') set.add(d.outcome === 'showed' ? 'call1_done' : 'no_show');
    else if (d.to) set.add(String(d.to));
    reached.set(e.person_id, set);
  }
  return reached;
}

/** One row per source, biggest first. */
export function sourceRows(people, reached, values = {}) {
  const rows = new Map();
  for (const p of people) {
    const k = p.source_id || 'none';
    const row = rows.get(k) || { source_id: p.source_id || null, people: 0, form: 0, booked: 0, showed: 0, won: 0, won_value: 0 };
    const set = new Set(reached.get(p.id) || []);
    set.add(p.stage);
    if (p.call_at) set.add('call1_booked');   // a call day on record: a call was booked, whatever the stage says now
    if (p.call_showed === true) set.add('call1_done');   // "Showed" set on the lead itself, whatever its stage says now
    row.people++;
    if (p.lead_type === 'ad_lead' || set.has('form')) row.form++;
    if (BOOKED_STAGES.some((s) => set.has(s))) row.booked++;
    if (SHOWED_STAGES.some((s) => set.has(s))) row.showed++;
    if (p.stage === 'won') { row.won++; row.won_value += values[p.id] || 0; }
    rows.set(k, row);
  }
  return Array.from(rows.values()).sort((a, b) => b.people - a.people);
}

/** All time, plus the same table for people who came in this month and in the last three (this month and the two before).
    `undated` counts the people whose day nobody knows: they are only in all time. Someone in Leads twice, once as a client,
    counts once, as everywhere in Leads. */
export function buildReport({ people: everyone, events, values, facts, today }) {
  const twins = clientTwins(everyone), people = everyone.filter((p) => !twins.has(p.id));
  const reached = reachedOf(events.map((e) => (twins.has(e.person_id) ? { ...e, person_id: twins.get(e.person_id).id } : e)));
  const days = new Map(people.map((p) => [p.id, cameOn(p, facts)]));
  const since = (from) => ({ from, rows: sourceRows(people.filter((p) => days.get(p.id) >= from), reached, values) });
  return {
    rows: sourceRows(people, reached, values),
    periods: { month: since(monthStart(today)), quarter: since(monthStart(today, 2)) },
    undated: people.filter((p) => !days.get(p.id)).length,
  };
}

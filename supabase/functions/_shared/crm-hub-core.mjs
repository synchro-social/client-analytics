// The client timeline and the lead paths at /crm (docs/features/CRM_HUB.md).
// Pure: the crm-leads function reads the rows, this file joins them, and
// test/crm-hub.js runs the same code. Live tables win over the kept facts
// (public.crm_hub_facts) wherever both know something.

import { changedAccounts } from './analytics-weekly-posts.mjs';
const day = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const text = (v) => String(v == null ? '' : v).trim();
const nameKey = (v) => text(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
/** A first and last name to match people by, or '' (one word is not enough to say two entries are one person). */
const fullName = (v) => { const k = text(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); return k.length >= 4 && k.includes(' ') ? k : ''; };
const list = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

/** The day it is where the team counts its days (as the time off page does). In UTC the page would be in tomorrow, and on
    the last evening of a month in the next month, from 6 in the evening on. */
export const HOUSE_TIME_ZONE = 'America/Guatemala';
export function houseDay(at) { return new Date(at).toLocaleDateString('en-CA', { timeZone: HOUSE_TIME_ZONE }); }
/** The team's day of a stored moment. A plain date, or midnight in UTC (how a plain date is stored), is already a day. */
export function dayOf(v) {
  const d = day(v);
  return !d || !/^.{10}[T ]\d/.test(v) || /^.{10}[T ]00:00(:00(\.0+)?)?(Z|\+00(:?00)?)?$/.test(v) || isNaN(Date.parse(v)) ? d : houseDay(v);
}

/** More posted cards than this on one day is an old batch typed in at once, not a day's work. */
export const SAME_DAY_IMPORT = 20;

/* How far a lead got, as the page draws it. */
export const HUB_STEPS = { to_contact: 0, contacted: 1, replied: 1, nurture: 1, call1_booked: 2, no_show: 3, call1_done: 4, call2_done: 4, won: 5 };
/** A lost lead stays at the furthest step its history says it reached, as in the Report: a call that was booked and then
    cancelled was still booked. A call day nobody marked is a booked call, not one that happened. So does one who went quiet
    (nurture): that is where most calls that did not close end up, and "Had a call" forgot them. */
export function stepOf(person, events) {
  if (person.stage !== 'lost' && person.stage !== 'nurture') return HUB_STEPS[person.stage] == null ? 0 : HUB_STEPS[person.stage];
  if (person.call_showed === false) return 3;
  let far = person.call_showed === true ? 4 : person.call_at ? 2 : 1;
  for (const e of list(events)) {
    const d = obj(e.detail);
    const at = d.test ? 0 : e.kind === 'booked' ? 2 : e.kind === 'call_outcome' ? (d.outcome === 'showed' ? 4 : 3) : e.kind === 'stage_changed' ? HUB_STEPS[d.to] || 0 : 0;
    far = Math.max(far, Math.min(at, 4));
  }
  return far;
}

/** Someone in Leads twice, once as a client, is one person, as the list says (_crmClientTwins): id of the other entry => the
    client's entry. A call still to come keeps them apart. */
export function clientTwins(people) {
  const isClient = (p) => p.stage === 'won' || !!p.client_slug, named = new Map(), out = new Map();
  for (const p of people) if (isClient(p) && fullName(p.display_name)) named.set(fullName(p.display_name), p);
  for (const p of people) {
    const c = isClient(p) || Date.parse(p.call_at) > Date.now() ? null : named.get(fullName(p.display_name));
    if (c) out.set(p.id, c);
  }
  return out;
}

const GROUPS = { 'doctors-ad': 'Ads for doctors', 'educators-ad': 'Ads for educators', 'spiritual-ad': 'Ads for spiritual teachers', 'Fathom past calls': 'Past sales calls', "Kasper's July CRM": "Kasper's July list" };
export const HUB_GROUPS = ['Ads for doctors', 'Ads for educators', 'Ads for spiritual teachers', 'Other ads and pages', 'Past sales calls', "Kasper's July list", 'Referrals', 'Dream 100'];
export function groupOf(person, sourceName) {
  if (person.lead_type === 'dream100') return 'Dream 100';
  if (person.lead_type === 'referral') return 'Referrals';
  return GROUPS[sourceName] || (person.lead_type === 'past_call' ? 'Past sales calls' : 'Other ads and pages');
}
const CAME = { 'Ads for doctors': 'Came in from an ad for doctors', 'Ads for educators': 'Came in from an ad for educators', 'Ads for spiritual teachers': 'Came in from an ad for spiritual teachers', 'Past sales calls': 'First sales call', Referrals: 'Came in by referral' };

/** A note written from a recorded call, without the words the importer added around it. */
function callNote(v) {
  return text(v).replace('Sales call recorded in Fathom: ', '').replace(/[,;] no signing recorded/, '').replace('Main objection:', 'Held back by:');
}
const link = (v) => (/^https:\/\//i.test(text(v)) ? text(v) : '');

/** What happened with one lead, oldest first: [day, what, more words, recording]. */
export function storyOf(person, events, came, group, today) {
  let out = [];
  if (came) out.push([came, CAME[group] || 'Came in', '', '']);
  const real = list(events).filter((e) => !obj(e.detail).test && day(e.occurred_at));
  const sent = real.filter((e) => e.kind === 'message_sent').map((e) => dayOf(e.occurred_at)).sort();
  if (sent.length) out.push([sent[0], 'Got ' + sent.length + (sent.length > 1 ? ' messages' : ' message') + ' from us', '', '']);
  for (const e of real) {
    const d = obj(e.detail), on = dayOf(e.occurred_at);
    if (e.kind === 'booked') out.push([on, 'Booked a call', '', '']);
    else if (e.kind === 'reply') out.push([on, 'Replied', '', '']);
    else if (e.kind === 'call' && d.event === 'cancelled') out.push([on, 'Cancelled the call', '', '']);
    else if (e.kind === 'note' && d.via === 'fathom') {
      out = out.filter((s) => !(s[1] === 'First sales call' && s[0] === on));
      out.push([on, 'Sales call', callNote(d.text), link(d.recording)]);
    }
  }
  const call = dayOf(person.call_at);
  if (call && call <= today && !out.some((s) => s[1] === 'Sales call' && s[0] === call)) out.push([call, stepOf(person) === 3 ? 'Did not show up' : 'Call day', '', '']);
  if (call > today && person.stage === 'call1_booked') out.push([call, 'Call with Kasper', '', '']);
  if (dayOf(person.contract_signed_at)) out.push([dayOf(person.contract_signed_at), 'Signed', '', '']);
  if (dayOf(person.first_paid_at)) out.push([dayOf(person.first_paid_at), 'First payment', '', '']);
  out.sort((a, b) => a[0].localeCompare(b[0]));
  return out.filter((s, i) => !i || s[0] !== out[i - 1][0] || s[1] !== out[i - 1][1]);
}

/** Who sees /crm while the switch (leads_hub_v1) names people: the ids on it, as team names. The caller already passed
    the Leads key check; the name is the signed-in name every Leads action goes by (docs/features/CRM_HUB.md, "Who"). */
export function hubAllowed(flag, admins, actor) {
  const f = obj(flag);
  if (f.all === true) return true;
  const who = text(actor).toLowerCase();
  if (!who) return false;
  const named = new Set(list(f.staff).map((x) => text(x).toLowerCase()));
  return list(admins).some((m) => text(m.name).toLowerCase() === who && named.has(text(m.id).toLowerCase()));
}

// A third value, 1, on a follower point: the Instagram account was changed since the point before it, so the
// two counts are of different accounts and the page draws no line between them.
function markAccounts(points, edits) {
  return points.map(([d, n, readAt], i) => {
    const before = points[i - 1];
    const since = before && (before[2] || before[0]), until = Date.parse(readAt || d);
    const fresh = before && changedAccounts({ instagram: since }, edits.filter((e) => !(Date.parse(e.edited_at) > until))).has('instagram');
    return fresh ? [d, n, 1] : [d, n];
  });
}

export function buildHub({ clients, managers, facts, posts, followers, people, events, sources, today, accountEdits }) {
  const fact = { client: new Map(), lead: new Map(), payment: new Map(), meta: new Map() };
  for (const f of list(facts)) if (fact[f.kind]) fact[f.kind].set(f.key, obj(f.data));
  const meta = fact.meta.get('hub') || {};
  const managerOf = new Map();
  for (const r of list(managers)) if (nameKey(r.client_name) && !managerOf.has(nameKey(r.client_name))) managerOf.set(nameKey(r.client_name), text(r.social_media_manager));
  const personOf = new Map();
  for (const p of list(people)) if (p.client_slug) personOf.set(p.client_slug, p);

  /* What each client paid, after refunds. A payment nobody could place still counts in its month. */
  const notLater = (d) => (d && d > today ? today : d);   // stamped in UTC, where tomorrow starts in our evening
  const payments = new Map(), paid = {}, since = {};   // since: the first payment on record from each place
  for (const f of fact.payment.values()) {
    const on = notLater(day(f.on)), kept = Number(f.amount) - (Number(f.refunded) || 0);
    if (!on || !(kept >= 1)) continue;
    paid[on.slice(0, 7)] = (paid[on.slice(0, 7)] || 0) + kept;
    const from = text(f.source);
    if (from && !(since[from] <= on)) since[from] = on;
    if (f.client) payments.set(f.client, (payments.get(f.client) || []).concat([[on, Math.round(kept), text(f.package), from]]));
  }
  for (const l of payments.values()) l.sort((a, b) => a[0].localeCompare(b[0]));

  const videos = new Map(), graphics = new Map();   // a card without a video is a graphic: proof they were still here, not a video
  for (const p of list(posts)) {
    const d = day(p.scheduled_date);
    if (!d || d > today) continue;
    if (p.video_status === 'N/A') { if (d > (graphics.get(p.client) || '')) graphics.set(p.client, d); continue; }
    const v = videos.get(p.client) || new Map();
    v.set(d, (v.get(d) || []).concat(text(p.name) || 'Untitled'));
    videos.set(p.client, v);
  }
  const numbers = new Map();
  for (const r of list(followers)) if (day(r.week_of) && Number(r.followers) > 0) numbers.set(r.client_slug, (numbers.get(r.client_slug) || []).concat([[day(r.week_of), Number(r.followers), r.recorded_at]]));

  /* The live row of a kept client: by its slug, or by its name when it had no slug yet. */
  const live = new Map(), used = new Set();
  for (const c of list(clients)) if (c.kind === 'client' && c.slug) live.set(c.slug, c);
  const byName = new Map(Array.from(live.values(), (c) => [nameKey(c.display_name), c]));
  const rows = [];
  const add = (key, f, c) => {
    const slug = c ? c.slug : f.slug || null;
    const person = slug ? personOf.get(slug) || {} : {};
    const money = payments.get(key) || [], bought = money.filter((x) => x[2] && x[0] > (day(f.package_on) || ''));
    const known = day(f.start) || (money.length && money[0][0]) || dayOf(person.first_paid_at) || notLater(dayOf(person.contract_signed_at));
    const start = known || notLater(c ? dayOf(c.created_at) : null);
    if (!start) return;
    // still_listed: they left, and SyncView's own list has not caught up yet.
    const now = c && !(f.still_listed && f.status === 'left') ? c.active === true : f.status !== 'left';
    // Switched off since the facts were written: the day its row last changed is the best we have.
    const turnedOff = !now && f.status !== 'left';
    const vids = [], bulk = [];
    for (const [d, names] of slug && videos.get(slug) || []) (names.length > SAME_DAY_IMPORT ? bulk : vids).push(...names.map((n) => [d, n]));
    vids.sort((a, b) => a[0].localeCompare(b[0]));
    // A leaving day that is only a guess is never before the last thing they paid or posted.
    const lastSeen = [money, vids].reduce((a, l) => (l.length && l[l.length - 1][0] > a ? l[l.length - 1][0] : a), slug && graphics.get(slug) || '');
    const left = now ? null : turnedOff ? notLater(dayOf(c && c.updated_at)) : day(f.end);
    const end = left && f.end_known !== true && lastSeen > left ? lastSeen : left;
    const kept = list(f.followers);
    const lastKept = kept.length ? kept[kept.length - 1][0] : '';
    rows.push({
      key, slug, name: (c && nameKey(c.display_name) !== nameKey(f.name) ? text(c.display_name) : text(f.name)) || key,
      manager: (now && c && managerOf.get(nameKey(c.display_name))) || text(f.manager),
      current: now, soon: now && start > today,
      start, start_known: f.start ? f.start_known === true : true, start_added: !known,   // added: only the day SyncView got them
      end, end_known: !turnedOff && f.end_known === true,
      package: bought.length ? bought[bought.length - 1][2] : text(f.package), paid: money, videos: vids, undated_videos: bulk.length,
      followers: markAccounts(kept.concat((numbers.get(slug) || []).filter((x) => x[0] > lastKept).sort((a, b) => a[0].localeCompare(b[0]))), list(accountEdits).filter((e) => e.slug === slug)),
      handovers: list(f.handovers), signed: dayOf(person.contract_signed_at) || day(f.signed), kickoff: day(f.kickoff), shoot: day(f.shoot),
      // Read from the old task tool for clients from before SyncView kept videos: the day their first one was finished.
      first_video: day(f.first_video) && !(vids.length && vids[0][0] < f.first_video) ? day(f.first_video) : null,
    });
  };
  for (const [key, f] of fact.client) {
    const c = live.get(f.slug) || byName.get(nameKey(f.name)) || null;
    if (c) { if (used.has(c.slug)) continue; used.add(c.slug); }
    if (!f.hide) add(key, f, c);
  }
  for (const c of live.values()) if (!used.has(c.slug)) add(c.slug, {}, c);

  const keyOfSlug = new Map();
  for (const [key, f] of fact.client) if (!f.hide) { const c = live.get(f.slug) || byName.get(nameKey(f.name)); if (c) keyOfSlug.set(c.slug, key); }
  for (const c of live.values()) if (!keyOfSlug.has(c.slug)) keyOfSlug.set(c.slug, c.slug);
  /* What came in for nobody on the page: a payer who could not be placed, or a client who is left out. */
  const shown = new Set(rows.map((r) => r.key)), unplaced = {};
  for (const f of fact.payment.values()) {
    const on = notLater(day(f.on)), kept = Number(f.amount) - (Number(f.refunded) || 0);
    if (on && kept >= 1 && !shown.has(f.client)) unplaced[on.slice(0, 7)] = (unplaced[on.slice(0, 7)] || 0) + kept;
  }
  for (const all of [paid, unplaced]) for (const k of Object.keys(all)) all[k] = Math.round(all[k]);

  const startOf = new Map(rows.map((r) => [r.key, r.start]));
  const sourceName = new Map(list(sources).map((s) => [s.id, text(s.name)]));
  const eventsOf = new Map();
  for (const e of list(events)) { const a = eventsOf.get(e.person_id); if (a) a.push(e); else eventsOf.set(e.person_id, [e]); }
  /* A lead who became a client but was never linked to them: the client with exactly the same name, if there is one. */
  const keyOfName = new Map();
  for (const r of rows) { const k = nameKey(r.name); if (k) keyOfName.set(k, keyOfName.has(k) ? '' : r.key); }
  const leads = [], counted = list(people).filter((p) => {
    const f = fact.lead.get(p.id), tags = list(p.tags);
    return !((f && f.hide) || tags.includes('test') || tags.includes('not-a-lead') || /@synchrosocial\.com$/i.test(text(p.email)));
  });
  /* Someone in Leads twice counts once. What happened moves to the client. */
  const twins = clientTwins(counted);
  for (const [id, c] of twins) if (eventsOf.has(id)) eventsOf.set(c.id, (eventsOf.get(c.id) || []).concat(eventsOf.get(id)));
  for (const p of counted) {
    if (twins.has(p.id)) continue;
    const f = fact.lead.get(p.id);
    const group = groupOf(p, sourceName.get(p.source_id) || '');
    const client = p.client_slug ? keyOfSlug.get(p.client_slug) || '' : p.stage === 'won' ? keyOfName.get(nameKey(p.display_name)) || '' : '';
    let came = (group === 'Referrals' && startOf.get(client)) || (f ? day(f.came) : dayOf(p.created_at));
    // Nobody books before they came in: some kept days are the day in UTC, one later than the evening they booked.
    const booked = list(eventsOf.get(p.id)).filter((e) => e.kind === 'booked').map((e) => dayOf(e.occurred_at)).sort()[0];
    if (came && booked && booked < came && group !== 'Referrals') came = booked;
    leads.push({
      id: p.id, name: text(p.display_name).replace(/@\S+$/, '') || text(p.instagram_handle) || 'No name yet', group, step: stepOf(p, eventsOf.get(p.id)), came: came || null,
      value: p.deal_value == null ? null : Number(p.deal_value), client: startOf.has(client) ? client : '',
      story: storyOf(p, eventsOf.get(p.id), came, group, today),
    });
  }
  const order = list(meta.managers).map(text).filter(Boolean);
  for (const m of Array.from(new Set(rows.filter((r) => r.current && r.manager).map((r) => r.manager))).sort()) if (!order.includes(m)) order.push(m);
  /* Payments are read from two places. The one that is behind the other is named, so a total never looks complete when it is not. */
  const readTo = [['Stripe', day(meta.stripe_to)], ['Commas', day(meta.commas_to)]];   // null: never read
  const paidTo = readTo.reduce((a, x) => (x[1] && x[1] > a ? x[1] : a), '') || null;
  return {
    today, clients: rows, leads, paid_by_month: paid, unplaced_by_month: unplaced, managers: order, groups: HUB_GROUPS,
    first_day: day(meta.first_day) || rows.reduce((a, r) => (r.start < a ? r.start : a), today),
    payments_from: day(meta.payments_from), payments_to: paidTo, payments_since: since,
    payments_behind: paidTo ? readTo.filter((x) => !x[1] || x[1] < paidTo) : [],
    videos_from: rows.reduce((a, r) => (r.videos.length && (!a || r.videos[0][0] < a) ? r.videos[0][0] : a), null),
  };
}

/** When each client in SyncView's own list started and left, exactly as the timeline draws it, by slug. For the Clients
    tab of Leads, so the two pages never say different days. A client the timeline leaves out is not in it. */
export function clientSpans(rows) {
  const out = new Map();
  for (const r of buildHub(rows).clients) if (r.slug) out.set(r.slug, { start: r.start, kind: r.start_added ? 'added' : r.start_known ? 'started' : 'around', end: r.end });
  return out;
}

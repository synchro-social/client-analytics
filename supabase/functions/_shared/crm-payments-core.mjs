// Payments from Stripe and Commas for the client timeline (docs/features/CRM_HUB.md).
// Pure: crm-leads fetches, this file turns the answers into rows of
// public.crm_hub_facts (kind 'payment'), and test/crm-payments.js runs the same code.
import { dayOf, houseDay } from './crm-hub-core.mjs';

const text = (v) => String(v == null ? '' : v).trim();
const list = (v) => (Array.isArray(v) ? v : []);
const email = (v) => text(v).toLowerCase();
const nameKey = (v) => text(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const cents = (v) => Math.round(Number(v) * 100) / 100;

/** A one dollar charge is somebody testing the checkout. */
export const TEST_AMOUNT = 2;
/** How old the payments may be before opening the page reads them again. */
export const PAYMENTS_STALE_MS = 6 * 3600 * 1000;

/** After a try that failed, or while one is running, wait this long before the next. */
export const PAYMENTS_RETRY_MS = 30 * 60 * 1000;

export function paymentsStale(meta, now) {
  const older = (v, ms) => { const at = Date.parse(text(v)); return !(at > 0) || now - at > ms; };
  return older(meta && meta.payments_synced_at, PAYMENTS_STALE_MS) && older(meta && meta.payments_tried_at, PAYMENTS_RETRY_MS);
}

/** The invoice a Stripe charge paid: same customer and amount, nearest in time (charges no longer name it). */
function invoiceOf(charge, invoices) {
  return list(invoices).filter((i) => i.customer && i.customer === charge.customer_id && i.amount_due === charge.amount)
    .sort((a, b) => Math.abs(a.created - charge.created) - Math.abs(b.created - charge.created))[0] || null;
}

/** Stripe charges (with the customer expanded) as payments. */
export function stripePayments(charges, invoices) {
  const out = [];
  for (const c of list(charges)) {
    if (!c || c.paid !== true || c.captured === false || c.status !== 'succeeded' || c.currency !== 'usd' || c.amount / 100 < TEST_AMOUNT) continue;
    const who = c.customer && typeof c.customer === 'object' ? c.customer : {}, bill = c.billing_details || {};
    const inv = invoiceOf({ customer_id: who.id || c.customer, amount: c.amount, created: c.created }, invoices);
    out.push({
      id: c.id, on: houseDay(c.created * 1000), amount: cents(c.amount / 100), refunded: cents((c.amount_refunded || 0) / 100), source: 'Stripe',
      email: email(who.email || bill.email), payer: text(who.name || bill.name),
      line: inv ? list(inv.lines && inv.lines.data).map((l) => text(l.description)).filter(Boolean).join(' | ') : '',
    });
  }
  return out;
}

/** Commas transactions as payments. */
export function commasPayments(transactions) {
  const out = [];
  for (const t of list(transactions)) {
    const on = dayOf(text(t && t.transaction_date)) || '', amount = Number(t && t.amount);
    if (!t || !t.id || !/^\d{4}-\d{2}-\d{2}$/.test(on) || !(amount >= TEST_AMOUNT)) continue;
    // Given back in full except the card fee, which was never ours: nothing is left.
    const fan = t.fan || {}, back = cents(list(t.refunds).reduce((a, r) => a + (Number(r.amount) || 0), 0)), all = back > 0 && amount - back <= (Number(t.fee_amount) || 0) + TEST_AMOUNT;
    out.push({
      id: String(t.id), on, amount: cents(amount), refunded: all ? cents(amount) : back, source: 'Commas',
      email: email(fan.email), payer: text(fan.name), line: text((t.service || t.product || {}).title),
    });
  }
  return out;
}

/** What was bought, in the words the page uses: meta.packages is [[words to look for, name], ...], first match wins. */
export function packageOf(line, packages) {
  const hit = list(packages).find((p) => p[0] && text(line).includes(p[0]));
  return hit ? text(hit[1]) : '';
}

/**
 * The rows to save: only new or changed ones. A payment belongs to whoever this payer paid for before, else to the
 * client their email is linked to in Leads, else to the client with the same name. Nobody found: it still counts in
 * the month, without a client, and is tried again on the next read. What a kept row says about client and package stays.
 */
export function paymentRows({ payments, facts, people, clients }) {
  const kept = new Map(), byEmail = new Map(), byName = new Map(), clash = new Set(), keyOfSlug = new Map();
  const learn = (map, k, client) => {
    if (!k || !client) return;
    if (map.has(k) && map.get(k) !== client) clash.add(k); else map.set(k, client);
  };
  const meta = (list(facts).find((f) => f.kind === 'meta' && f.key === 'hub') || {}).data || {};
  for (const f of list(facts)) if (f.kind === 'payment') { kept.set(f.key, f.data); learn(byEmail, email(f.data.email), f.data.client); }
  for (const f of list(facts)) if (f.kind === 'client' && !f.data.hide) { if (f.data.slug) keyOfSlug.set(f.data.slug, f.key); learn(byName, nameKey(f.data.name), f.key); }
  for (const c of list(clients)) if (c.slug && !keyOfSlug.has(c.slug)) { const k = byName.get(nameKey(c.display_name)) || c.slug; keyOfSlug.set(c.slug, k); learn(byName, nameKey(c.display_name), k); }
  for (const p of list(people)) if (p.client_slug && email(p.email) && !byEmail.has(email(p.email))) byEmail.set(email(p.email), keyOfSlug.get(p.client_slug) || p.client_slug);
  const of = (map, k) => (k && !clash.has(k) && map.get(k)) || null;

  const rows = new Map();
  for (const p of list(payments)) {
    const key = p.source.toLowerCase() + ':' + p.id, was = kept.get(key) || {};
    const data = {
      on: p.on, amount: p.amount, refunded: p.refunded, source: p.source, email: p.email,
      client: was.client || of(byEmail, p.email) || of(byName, nameKey(p.payer)), package: was.package || packageOf(p.line, meta.packages),
    };
    if (Object.keys(data).some((k) => data[k] !== (was[k] === undefined ? null : was[k]))) rows.set(key, { kind: 'payment', key, data: { ...was, ...data } });
  }
  return Array.from(rows.values());
}

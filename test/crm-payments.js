'use strict';
// Payments from Stripe and Commas for the client timeline (docs/features/CRM_HUB.md): which ones count, whose they are,
// what gets saved, and that the function only reads. Made-up people only. Offline.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
let passed = 0;
function ok(cond, msg) { assert.ok(cond, msg); passed++; }

(async () => {
  const p = await import(pathToFileURL(path.join(ROOT, 'supabase/functions/_shared/crm-payments-core.mjs')).href);
  const at = (d) => Date.parse(d + 'T12:00:00Z') / 1000;
  const charge = (id, more) => Object.assign({ id, paid: true, status: 'succeeded', currency: 'usd', amount: 249700, amount_refunded: 0, created: at('2026-06-01'), customer: { id: 'cus_1', email: 'One@example.invalid', name: 'Made Up One' }, billing_details: {} }, more);

  // ── reading Stripe and Commas ──
  const inv = (amount, d, words) => ({ customer: 'cus_1', amount_due: amount, created: at(d), lines: { data: [{ description: words }] } });
  const s = p.stripePayments([charge('ch_1'), charge('ch_2', { paid: false }), charge('ch_3', { status: 'failed' }), charge('ch_4', { amount: 100 }), charge('ch_5', { currency: 'gbp' }), charge('ch_7', { captured: false }), charge('ch_6', { customer: null, amount_refunded: 5050, billing_details: { email: 'Two@example.invalid', name: 'Two' } })],
    [inv(249700, '2026-05-01', 'Old words'), inv(249700, '2026-06-01', 'Big Plan (every 4 weeks)'), inv(100, '2026-06-01', 'Other')]);
  ok(s.map((x) => x.id).join() === 'ch_1,ch_6', 'only dollars that arrived count, and a one dollar test does not');
  ok(s[0].on === '2026-06-01' && s[0].amount === 2497 && s[0].email === 'one@example.invalid' && s[0].line === 'Big Plan (every 4 weeks)', 'the day, the amount, the payer, and the words of the nearest invoice');
  ok(s[1].refunded === 50.5 && s[1].email === 'two@example.invalid' && s[1].line === '', 'refunds are kept apart, and a charge without a customer uses its billing details');
  const c = p.commasPayments([{ id: 9, transaction_date: '2026-06-02T10:00:00.000000Z', amount: 1383.75, net_amount: 1349, refunds: [{ amount: 100 }, { amount: '20.5' }], fan: { email: 'One@example.invalid', name: 'One Ltd' }, service: { title: 'Small Plan' } }, { id: 10, amount: 5 }, { id: 11, amount: 1, transaction_date: '2026-06-02' }]);
  ok(c.length === 1 && c[0].id === '9' && c[0].amount === 1383.75 && c[0].refunded === 120.5 && c[0].line === 'Small Plan', 'Commas: what the client was charged, with every refund');

  ok(p.commasPayments([{ id: 13, transaction_date: '2026-06-01T04:53:00.000000Z', amount: 10 }])[0].on === '2026-05-31' && p.stripePayments([{ id: 'e', paid: true, status: 'succeeded', currency: 'usd', amount: 1000, created: Date.UTC(2026, 5, 1, 4) / 1000 }], [])[0].on === '2026-05-31', 'paid on the last evening of a month counts in that month');
  const full = p.commasPayments([{ id: 12, transaction_date: '2026-06-02', amount: 102.5, fee_amount: 2.5, refunds: [{ amount: 100 }], service: { title: 'x' } }]);
  ok(full[0].refunded === 102.5, 'the whole price given back leaves nothing, whatever the card fee was');

  // ── whose payment it is ──
  const facts = [
    { kind: 'meta', key: 'hub', data: { packages: [['Big Plan', 'The Big Plan']] } },
    { kind: 'client', key: 'a', data: { slug: 'a-live', name: 'Client A' } }, { kind: 'client', key: 'gone', data: { name: 'Zoë Gone' } },
    { kind: 'payment', key: 'stripe:ch_0', data: { on: '2026-05-01', amount: 10, refunded: 0, source: 'Stripe', email: 'one@example.invalid', client: 'a', package: 'By hand' } },
    { kind: 'payment', key: 'stripe:m1', data: { email: 'both@example.invalid', client: 'a' } }, { kind: 'payment', key: 'stripe:m2', data: { email: 'both@example.invalid', client: 'gone' } },
  ];
  const pay = (id, more) => Object.assign({ id, on: '2026-06-01', amount: 100, refunded: 0, source: 'Stripe', email: '', payer: '', line: '' }, more);
  const run = (payments) => p.paymentRows({ payments, facts, people: [{ email: 'Lead@example.invalid', client_slug: 'a-live' }, { email: 'new@example.invalid', client_slug: 'new' }], clients: [{ slug: 'a-live', display_name: 'Client A' }, { slug: 'new', display_name: 'New Client' }] });
  const whose = (more) => run([pay('x', more)])[0].data.client;
  ok(whose({ email: 'one@example.invalid', payer: 'New Client' }) === 'a', 'whoever this payer paid for before comes first');
  ok(whose({ email: 'lead@example.invalid' }) === 'a' && whose({ email: 'new@example.invalid' }) === 'new', 'then the client their email is linked to in Leads, by the key the timeline uses');
  ok(whose({ payer: 'zoe  gone' }) === 'gone' && whose({ payer: 'New Client' }) === 'new', 'then the client with the same name');
  ok(whose({ email: 'nobody@example.invalid', payer: 'Nobody' }) === null && whose({ email: 'both@example.invalid' }) === null, 'a stranger, or somebody who pays for two clients, is not guessed');

  // ── what gets saved ──
  const same = pay('ch_0', { on: '2026-05-01', amount: 10, email: 'one@example.invalid', line: 'Big Plan' });
  ok(run([same]).length === 0, 'nothing new, nothing saved, and a package set by hand stays');
  const back = run([Object.assign({}, same, { refunded: 10 })]);
  ok(back.length === 1 && back[0].key === 'stripe:ch_0' && back[0].data.refunded === 10 && back[0].data.package === 'By hand', 'a later refund updates the same row');
  ok(run([pay('n', { line: 'x Big Plan y' })])[0].data.package === 'The Big Plan' && run([pay('n', { line: 'One-off' })])[0].data.package === '', 'the package is a known one or empty');

  // ── when ──
  const now = Date.parse('2026-06-10T12:00:00Z');
  ok(p.paymentsStale(null, now) && p.paymentsStale({ payments_synced_at: '2026-06-10T05:00:00Z' }, now) && !p.paymentsStale({ payments_synced_at: '2026-06-10T08:00:00Z' }, now), 'read again once they are more than six hours old');
  ok(!p.paymentsStale({ payments_tried_at: '2026-06-10T11:45:00Z' }, now) && p.paymentsStale({ payments_tried_at: '2026-06-10T11:00:00Z' }, now), 'a read that failed is tried again after half an hour, not at every opening');
  ok(run([pay('twice'), pay('twice')]).length === 1, 'an answer that repeats a payment saves it once');

  // ── the function only reads from both ──
  const fn = fs.readFileSync(path.join(ROOT, 'supabase/functions/crm-leads/index.ts'), 'utf8');
  const part = fn.slice(fn.indexOf('async function payGet'), fn.indexOf('async function hubView'));
  ok(part.includes('api.stripe.com') && part.includes('fanbasis.com') && !/method\s*:|POST|body\s*:/.test(part), 'no request to Stripe or Commas can change anything');
  const view = fn.slice(fn.indexOf('async function hubView'), fn.indexOf('Deno.serve('));
  ok(view.includes('if (!hubAllowed(') && view.indexOf('hubAllowed(') < view.indexOf('readPayments('), 'only somebody who may see the page starts a read');
  console.log(`crm-payments: ${passed} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });

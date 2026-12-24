'use strict';
/*
 * sales_intake_form — pure form logic for the Kasper-gated Sales Intake tab.
 *
 * Run:  node test/sales-intake-form.js   (exit 0 = all good)
 *
 * BACKGROUND. Submitting the Sales Intake form kicks off the paperwork chain
 * (Supabase audit row → eSignatures agreement → ONE combined email with the
 * signing link + Stripe payment link). Getting the wrong Stripe link, a
 * zero-dollar invoice, or a blank termination clause into that chain means a
 * wrong contract in a client's inbox — so the link-selection, validation and
 * payload-shaping helpers are pure functions and asserted here against the
 * REAL shipping code (extracted by name, brace-balanced). Spec:
 * docs/features/SALES_INTAKE_DESIGN.md.
 */
const fs = require('fs');
const path = require('path');

const INDEX = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');

function grabFunc(name) {
  const at = INDEX.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('function not found: ' + name);
  let depth = 0;
  for (let j = INDEX.indexOf('{', at); j < INDEX.length; j++) {
    const c = INDEX[j];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return INDEX.slice(at, j + 1); }
  }
  throw new Error('unbalanced braces: ' + name);
}
function grabConst(name) {
  const m = INDEX.match(new RegExp('const ' + name + ' = [\\s\\S]*?;\\r?\\n'));
  if (!m) throw new Error('const not found: ' + name);
  return m[0];
}

const src = [
  `function _obEsc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }`,
  grabConst('SI_STRIPE_LINKS'),
  grabConst('SI_COMMAS_LINKS'),
  grabConst('SI_PAYMENT_LINKS'),
  grabConst('SI_PROCESSOR_LABELS'),
  grabConst('SI_PROCESSOR_DOMAINS'),
  grabConst('SI_PRICES'),
  grabConst('SI_REGULAR_TERMINATION'),
  grabConst('SI_FOUR_WEEK_COMMITMENT'),
  grabConst('SI_FOUR_WEEK_SCHEDULE'),
  grabConst('SI_FOUR_WEEK_TERMINATION'),
  grabConst('SI_BILLING_LABELS'),
  grabConst('SI_CADENCE_LABELS'),
  grabFunc('_siIsStandardBilling'),
  grabFunc('_siAllowsCustomAmount'),
  grabFunc('_siRequiresCadence'),
  grabFunc('_siResolveBillingCadence'),
  grabFunc('_siIsFourWeekRegular'),
  grabFunc('_siRegularTermination'),
  grabFunc('_siLinkChoiceForBilling'),
  grabFunc('_siAmountForBilling'),
  grabFunc('_siParseUsd'),
  grabFunc('_siPlainUsd'),
  grabFunc('_siFmtUsd'),
  grabFunc('_siContractDateWords'),
  grabFunc('_siDisplayFields'),
  grabFunc('_siResolvePaymentLink'),
  grabFunc('_siValidate'),
  grabFunc('_siBuildSubmission'),
  grabFunc('_siAgreementFingerprint'),
  grabFunc('_siBuildEmailHtml'),
].join('\n');
// eslint-disable-next-line no-new-func
const api = new Function(src + `
  return { SI_STRIPE_LINKS, SI_COMMAS_LINKS, SI_PAYMENT_LINKS, SI_PROCESSOR_LABELS,
    SI_PROCESSOR_DOMAINS,
    SI_PRICES, SI_REGULAR_TERMINATION, SI_FOUR_WEEK_COMMITMENT, SI_FOUR_WEEK_SCHEDULE, SI_FOUR_WEEK_TERMINATION, SI_BILLING_LABELS, SI_CADENCE_LABELS,
    _siIsStandardBilling, _siAllowsCustomAmount, _siRequiresCadence, _siResolveBillingCadence,
    _siLinkChoiceForBilling, _siAmountForBilling, _siParseUsd, _siPlainUsd, _siFmtUsd,
    _siContractDateWords, _siDisplayFields, _siResolvePaymentLink,
    _siValidate, _siBuildSubmission, _siAgreementFingerprint, _siBuildEmailHtml };
`)();

let pass = 0, fail = 0;
function ok(name, cond, got) {
  if (cond) { pass++; console.log('✓  ' + name); }
  else { fail++; console.log('✗  ' + name + '  (got ' + JSON.stringify(got) + ')'); }
}

// A fully valid serialized form (quarterly deal, regular clause, fixed link).
function valid(over) {
  return Object.assign({
    client_name: 'Jane Doe', closed_by: 'Kasper', instagram: '@janedoe',
    client_email: 'jane@example.com', client_phone: '+1 727 430 6456',
    contract_start_date: '2026-07-02',
    deliverables: '12 short-form videos per 4-week period',
    billing_type: 'quarterly', invoice_amount: '7991',
    billing_cadence: '',
    payment_processor: 'stripe',
    payment_link_choice: 'quarterly', payment_link_custom: '',
    termination_clause_type: 'regular', termination_clause_custom: '',
    referred_by: ''
  }, over || {});
}

// 1) Fixed Stripe links match the spec (docs/features/SALES_INTAKE_DESIGN.md, Kasper 2026-07-02).
ok('monthly Stripe link is the 4-week URL',
  api.SI_STRIPE_LINKS.monthly === 'https://buy.stripe.com/00waEW0TI6Sb2Y1cl0ao80g', api.SI_STRIPE_LINKS.monthly);
ok('quarterly Stripe link is the 12-week URL',
  api.SI_STRIPE_LINKS.quarterly === 'https://buy.stripe.com/28E00i6e2ekD569dp4ao80q', api.SI_STRIPE_LINKS.quarterly);
ok('prices are $2,997 / $7,991',
  api.SI_PRICES.monthly === 2997 && api.SI_PRICES.quarterly === 7991, api.SI_PRICES);
ok('regular termination clause is the verbatim quarterly wording',
  api.SI_REGULAR_TERMINATION.indexOf('full three (3) consecutive four-week terms') > -1
  && api.SI_REGULAR_TERMINATION.indexOf('may not be terminated during any active Quarterly Term') > -1,
  api.SI_REGULAR_TERMINATION.slice(0, 80));

// 2) Billing type → link choice / amount auto-fill.
ok('monthly billing auto-selects the monthly link', api._siLinkChoiceForBilling('monthly') === 'monthly');
ok('quarterly billing auto-selects the quarterly link', api._siLinkChoiceForBilling('quarterly') === 'quarterly');
ok('custom recurring billing forces the custom (pasted) link', api._siLinkChoiceForBilling('custom_recurring') === 'custom');
ok('one-time billing forces the custom (pasted) link', api._siLinkChoiceForBilling('one_time') === 'custom');
ok('unknown billing does not preselect a payment link', api._siLinkChoiceForBilling('') === '');
ok('monthly auto-fills 2997', api._siAmountForBilling('monthly') === '2997');
ok('quarterly auto-fills 7991', api._siAmountForBilling('quarterly') === '7991');
ok('custom recurring leaves the amount free', api._siAmountForBilling('custom_recurring') === '');
ok('one-time leaves the amount free', api._siAmountForBilling('one_time') === '');

// 3) Payment-link resolution.
ok('fixed choice resolves to the fixed Stripe URL',
  api._siResolvePaymentLink({ payment_processor: 'stripe', payment_link_choice: 'monthly' }) === api.SI_STRIPE_LINKS.monthly);
ok('fixed choice resolves to the fixed Commas URL',
  api._siResolvePaymentLink({ payment_processor: 'commas', payment_link_choice: 'monthly' }) === api.SI_COMMAS_LINKS.monthly);
ok('Commas quarterly resolves to the 12-week Commas product',
  api._siResolvePaymentLink({ payment_processor: 'commas', payment_link_choice: 'quarterly' }) === api.SI_COMMAS_LINKS.quarterly);
ok('the two Commas links are the price-matched products',
  api.SI_COMMAS_LINKS.monthly.endsWith('/EWLKl') && api.SI_COMMAS_LINKS.quarterly.endsWith('/jgQzB'),
  api.SI_COMMAS_LINKS);
ok('no processor picked resolves to nothing rather than defaulting to Stripe',
  api._siResolvePaymentLink({ payment_link_choice: 'monthly' }) === '');
ok('custom choice resolves to the pasted URL (trimmed)',
  api._siResolvePaymentLink({ payment_link_choice: 'custom', payment_link_custom: '  https://buy.stripe.com/abc  ' }) === 'https://buy.stripe.com/abc');

// 4) Validation.
ok('fully valid form passes', api._siValidate(valid()).length === 0, api._siValidate(valid()));
['client_name', 'closed_by', 'instagram', 'client_email', 'contract_start_date', 'deliverables', 'billing_type', 'termination_clause_type'].forEach(k => {
  const d = valid(); d[k] = '';
  ok('missing ' + k + ' is flagged', api._siValidate(d).indexOf(k) > -1, api._siValidate(d));
});
ok('bad email is flagged', api._siValidate(valid({ client_email: 'not-an-email' })).indexOf('client_email') > -1);
ok('zero amount is flagged', api._siValidate(valid({ invoice_amount: '0' })).indexOf('invoice_amount') > -1);
ok('blank amount is flagged', api._siValidate(valid({ invoice_amount: '' })).indexOf('invoice_amount') > -1);
ok('missing link choice is flagged', api._siValidate(valid({ payment_link_choice: '' })).indexOf('payment_link_choice') > -1);
ok('missing payment processor is flagged', api._siValidate(valid({ payment_processor: '' })).indexOf('payment_processor') > -1);
ok('a valid Commas quarterly deal passes',
  api._siValidate(valid({ payment_processor: 'commas' })).length === 0,
  api._siValidate(valid({ payment_processor: 'commas' })));
ok('Commas selected with a pasted Stripe link is rejected',
  api._siValidate(valid({ payment_processor: 'commas', billing_type: 'one_time', invoice_amount: '5000', payment_link_choice: 'custom', payment_link_custom: 'https://buy.stripe.com/xyz', termination_clause_type: 'custom', termination_clause_custom: 'x' })).indexOf('payment_link_custom') > -1);
ok('Stripe selected with a pasted Commas link is rejected',
  api._siValidate(valid({ payment_processor: 'stripe', billing_type: 'one_time', invoice_amount: '5000', payment_link_choice: 'custom', payment_link_custom: 'https://www.fanbasis.com/agency-checkout/hellofu5i/VnznX', termination_clause_type: 'custom', termination_clause_custom: 'x' })).indexOf('payment_link_custom') > -1);
ok('a pasted Commas link on a Commas one-time deal passes',
  api._siValidate(valid({ payment_processor: 'commas', billing_type: 'one_time', invoice_amount: '5000', payment_link_choice: 'custom', payment_link_custom: 'https://www.fanbasis.com/agency-checkout/hellofu5i/VnznX', termination_clause_type: 'custom', termination_clause_custom: 'x' })).length === 0);
ok('monthly amount cannot differ from the fixed Stripe product',
  api._siValidate(valid({ billing_type: 'monthly', invoice_amount: '5000', payment_link_choice: 'monthly' })).indexOf('invoice_amount') > -1);
ok('monthly billing cannot use the quarterly Stripe link',
  api._siValidate(valid({ billing_type: 'monthly', invoice_amount: '2997', payment_link_choice: 'quarterly' })).indexOf('payment_link_choice') > -1);
ok('custom link without a URL is flagged',
  api._siValidate(valid({ billing_type: 'one_time', invoice_amount: '5000', payment_link_choice: 'custom', payment_link_custom: '' })).indexOf('payment_link_custom') > -1);
ok('custom link that is not http(s) is flagged',
  api._siValidate(valid({ billing_type: 'one_time', invoice_amount: '5000', payment_link_choice: 'custom', payment_link_custom: 'stripe.com/abc' })).indexOf('payment_link_custom') > -1);
ok('custom recurring requires a cadence',
  api._siValidate(valid({ billing_type: 'custom_recurring', billing_cadence: '', invoice_amount: '4500', payment_link_choice: 'custom', payment_link_custom: 'https://buy.stripe.com/custom' })).indexOf('billing_cadence') > -1);
ok('custom recurring with cadence + custom link passes',
  api._siValidate(valid({ billing_type: 'custom_recurring', billing_cadence: 'four_week', invoice_amount: '4500', payment_link_choice: 'custom', payment_link_custom: 'https://buy.stripe.com/custom' })).length === 0);
ok('custom clause without text is flagged',
  api._siValidate(valid({ termination_clause_type: 'custom', termination_clause_custom: '' })).indexOf('termination_clause_custom') > -1);
ok('regular clause needs no textarea',
  api._siValidate(valid({ termination_clause_type: 'regular', termination_clause_custom: '' })).length === 0);
ok('one-time deal with pasted link + custom clause passes',
  api._siValidate(valid({ billing_type: 'one_time', invoice_amount: '5000', payment_link_choice: 'custom', payment_link_custom: 'https://buy.stripe.com/xyz', termination_clause_type: 'custom', termination_clause_custom: 'One-time: no renewal.' })).length === 0);

// 5) Submission payload shaping.
{
  const s = api._siBuildSubmission(valid({ client_email: ' Jane@Example.COM ' }));
  ok('email is trimmed + lowercased', s.client_email === 'jane@example.com', s.client_email);
  ok('amount is numeric', s.invoice_amount === 7991, s.invoice_amount);
  ok('quarterly cadence travels as twelve_week', s.billing_cadence === 'twelve_week', s.billing_cadence);
  ok('fixed link travels as the real URL', s.payment_link === api.SI_STRIPE_LINKS.quarterly, s.payment_link);
  ok('regular clause travels verbatim in the payload', s.termination_clause_text === api.SI_REGULAR_TERMINATION);
  ok('quarterly email billing line is exact', s.billing_line === 'billed every 12 weeks', s.billing_line);
  ok('source marks the sales-intake tab', s.source === 'syncview-sales-intake', s.source);
}
{
  const s = api._siBuildSubmission(valid({
    billing_type: 'one_time', invoice_amount: '5000',
    payment_link_choice: 'custom', payment_link_custom: 'https://buy.stripe.com/xyz',
    termination_clause_type: 'custom', termination_clause_custom: '  My custom clause.  '
  }));
  ok('custom link travels as pasted', s.payment_link === 'https://buy.stripe.com/xyz', s.payment_link);
  ok('custom clause travels trimmed', s.termination_clause_text === 'My custom clause.', s.termination_clause_text);
  ok('one-time billing wording travels', s.billing_schedule_words === 'The one-time project fee is due upon signing this Agreement.', s.billing_schedule_words);
}
{
  const s = api._siBuildSubmission(valid({
    billing_type: 'custom_recurring', billing_cadence: 'four_week', invoice_amount: '$4,500',
    payment_link_choice: 'custom', payment_link_custom: 'https://buy.stripe.com/custom'
  }));
  ok('custom recurring amount parses formatted currency', s.invoice_amount === 4500, s.invoice_amount);
  ok('custom recurring cadence travels', s.billing_cadence === 'four_week', s.billing_cadence);
  ok('custom recurring billing label includes cadence', s.billing_display_label === 'Custom recurring - Every 4 weeks', s.billing_display_label);
  ok('custom recurring billing line previews the actual cadence', s.billing_line === 'custom recurring, billed every 4 weeks', s.billing_line);
  ok('custom recurring contract period matches cadence', s.billing_period_words === 'per four (4) week period', s.billing_period_words);
}

// 5b) Agreement wording per deal type. Only four week deals with the Regular ending
// can stop after four weeks; every other deal keeps the wording it had.
{
  const OLD_COMMITMENT = 'This Agreement operates on a minimum commitment of three (3) consecutive four-week terms ("Quarterly Term"), billed in advance.';
  const custom = { termination_clause_type: 'custom', termination_clause_custom: 'Typed ending.' };
  const build = (over) => api._siBuildSubmission(valid(over));
  const locksIn = (s) => /Quarterly Term|three \(3\)/.test(s.commitment_words + s.billing_schedule_words + s.termination_clause_text);
  [{ billing_type: 'monthly' }, { billing_type: 'custom_recurring', billing_cadence: 'four_week' }].forEach(deal => {
    const s = build(deal);
    ok(deal.billing_type + ' four week deal, regular ending: no 12 week lock-in', !locksIn(s), s);
    ok(deal.billing_type + ' four week deal, regular ending: uses the four week texts',
      s.commitment_words === api.SI_FOUR_WEEK_COMMITMENT && s.billing_schedule_words === api.SI_FOUR_WEEK_SCHEDULE
      && s.termination_clause_text === api.SI_FOUR_WEEK_TERMINATION, s);
    const c = build(Object.assign({}, deal, custom));
    ok(deal.billing_type + ' four week deal, typed ending: wording unchanged',
      c.commitment_words === OLD_COMMITMENT && c.termination_clause_text === 'Typed ending.'
      && c.billing_schedule_words.indexOf('every four (4) weeks from the original start date') > -1, c);
  });
  [{ billing_type: 'quarterly' }, { billing_type: 'custom_recurring', billing_cadence: 'twelve_week' }].forEach(deal => {
    const s = build(deal);
    ok(deal.billing_type + ' twelve week deal: wording unchanged',
      s.commitment_words === OLD_COMMITMENT && s.termination_clause_text === api.SI_REGULAR_TERMINATION
      && s.billing_schedule_words.indexOf('every twelve (12) weeks from the original start date') > -1, s);
  });
  const once = build(Object.assign({ billing_type: 'one_time' }, custom));
  ok('one-time deal: wording unchanged',
    once.commitment_words === 'This is a one-time engagement with a fixed scope; no recurring commitment applies.'
    && once.termination_clause_text === 'Typed ending.', once);
}

// 6) Email preview link behavior.
{
  const s = api._siBuildSubmission(valid());
  const noAgreement = api._siBuildEmailHtml(s);
  ok('agreement button is disabled before a generated preview link exists',
    noAgreement.indexOf('si-email-btn sign disabled') > -1, noAgreement);
  ok('invoice button opens the actual Stripe link in a new tab',
    noAgreement.indexOf('href="' + api.SI_STRIPE_LINKS.quarterly + '" target="_blank" rel="noopener"') > -1, noAgreement);
  const withAgreement = api._siBuildEmailHtml(s, 'https://esignatures.com/sign/abc');
  ok('agreement button opens the generated sign link in a new tab',
    withAgreement.indexOf('href="https://esignatures.com/sign/abc" target="_blank" rel="noopener"') > -1, withAgreement);
}
{
  const s = api._siBuildSubmission(valid());
  const sameContractInputs = Object.assign({}, s, { created_at: '2099-01-01T00:00:00.000Z' });
  const differentContractInputs = Object.assign({}, s, { deliverables: 'Changed scope' });
  ok('agreement preview fingerprint ignores created_at noise',
    api._siAgreementFingerprint(s) === api._siAgreementFingerprint(sameContractInputs));
  ok('agreement preview fingerprint changes when contract content changes',
    api._siAgreementFingerprint(s) !== api._siAgreementFingerprint(differentContractInputs));
}

// ── commas.com is Commas too ─────────────────────────────────────────────
// The guard originally knew Commas only as fanbasis.com. On 2026-08-20 a real deal
// went out marked "stripe" carrying a commas.com link, because that domain matched
// neither branch and fell through. Both domains must be recognised.
{
  const customDeal = (over) => valid(Object.assign({
    billing_type: 'one_time', invoice_amount: '2250', payment_link_choice: 'custom',
    termination_clause_type: 'custom', termination_clause_custom: 'x'
  }, over));

  ok('commas.com link on a Stripe deal is rejected',
    api._siValidate(customDeal({ payment_processor: 'stripe',
      payment_link_custom: 'https://commas.com/checkout/MKKPBlMmoMTdZABz' })).indexOf('payment_link_custom') > -1);

  ok('commas.com link on a Commas deal is accepted',
    api._siValidate(customDeal({ payment_processor: 'commas',
      payment_link_custom: 'https://commas.com/checkout/MKKPBlMmoMTdZABz' })).length === 0);

  ok('both Commas domains are in the map',
    api.SI_PROCESSOR_DOMAINS.commas.indexOf('commas.com') > -1 &&
    api.SI_PROCESSOR_DOMAINS.commas.indexOf('fanbasis.com') > -1);

  // An unfamiliar domain must NOT be blocked - Kasper pastes links we have never
  // seen and refusing them would stop real closes.
  ok('an unrecognised payment domain is left alone',
    api._siValidate(customDeal({ payment_processor: 'commas',
      payment_link_custom: 'https://pay.example.com/xyz' })).length === 0);
}

// ── phone is the fallback identity for the payment webhook ───────────────
{
  ok('a missing phone is rejected',
    api._siValidate(valid({ client_phone: '' })).indexOf('client_phone') > -1);

  ok('a too-short phone is rejected',
    api._siValidate(valid({ client_phone: '555-1234' })).indexOf('client_phone') > -1);

  ok('a formatted 10-digit phone is accepted',
    api._siValidate(valid({ client_phone: '(727) 430-6456' })).length === 0);

  ok('the phone travels in the submission',
    api._siBuildSubmission(valid({ client_phone: ' +1 727 430 6456 ' })).client_phone === '+1 727 430 6456');
}

console.log(fail ? `\n${fail} failed, ${pass} passed ❌` : `\nAll ${pass} checks passed ✅`);
process.exit(fail ? 1 : 0);

'use strict';

// A new client's first month, walked in a test copy (24 Dec 2026): what the team could not open or see.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { extractFunction } = require('./helpers/extract-function.js');

const INDEX = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const fn = name => extractFunction(INDEX, name);
const object = name => {
  const found = INDEX.match(new RegExp('const ' + name + ' = \\{[^}]*\\};'));
  assert(found, 'missing object ' + name);
  return found[0].replace('const ', 'var ');
};
let checks = 0;
const ok = (value, message) => { assert(value, message); checks++; };

// 1. The onboarding page: a submitted form shows every answer, in words.
{
  const wrap = { innerHTML: '' };
  const box = {
    document: { getElementById: id => (id === 'obvStandaloneWrap' ? wrap : null) },
    _obvFmtDate: () => '', _obvThumb: () => '', _obvSubtitle: () => '', _svLoadingSkeletonHtml: () => 'skeleton',
    OBV_GENRE: {}, OBV_THUMB_FONT: {}, OBV_THUMB_TSTYLE: {}, OBV_TF: '',
    _obvSubs: null, _obvStandaloneSlug: '', _obvSelected: 'x', _obvMode: 'edge',
  };
  vm.createContext(box);
  vm.runInContext([object('OBV_BROLL'), object('OBV_STYLING'), object('OBV_FILM_AT'),
    ...['_obvFold', '_obvEsc', '_obvText', '_obvRow', '_obvLink', '_obvLinkify', '_obvList', '_obvDetail', '_obvRenderStandalone', '_obvSetMode'].map(fn)].join('\n'), box);
  const sub = { slug: 'novawintersnovawinters', first_name: 'Nova', last_name: 'Winters',
    answers: { broll: 'own', broll_link: 'https://example.com/footage', comms_people: 'Sam, sam@example.invalid', styling_help: 'no', film_location: 'other' } };
  const staff = box._obvDetail(sub, { contact: true });
  ok(staff.includes(box.OBV_BROLL.own), 'the B-roll choice shows, though the form keeps it as one word and not a list');
  ok(staff.includes('href="https://example.com/footage"'), 'the link to their own footage shows');
  ok(staff.includes('sam@example.invalid'), 'the people to keep in the loop show to the team');
  ok(/>No<\/div>/.test(staff) && /Other<\/div>/.test(staff), 'single choices read as words');
  ok(box._obvList(['own'], box.OBV_BROLL).includes(box.OBV_BROLL.own), 'an older form with a list still shows');

  box._obvSubs = [sub];
  box._obvStandaloneSlug = 'novawinters';
  box._obvRenderStandalone();
  ok(wrap.innerHTML.includes('Nova Winters'), 'the page finds a form whose name was typed in both fields, as its button does');
  ok(!wrap.innerHTML.includes('sam@example.invalid'), 'the page without contact details does not show the people either');
  box._obvStandaloneSlug = 'somebodyelse';
  box._obvRenderStandalone();
  ok(wrap.innerHTML.includes('No onboarding form'), 'another client still has no form');

  box._obvSetMode('edge');
  ok(box._obvSubs, 'the same list is kept when nothing changes');
  box._obvSetMode('full');
  ok(box._obvSubs === null, 'the list with logins and the one without are never shown as each other');
}

// 1b. A form a client started and never sent shows to the team: who, how far and when, never an answer.
const drafts = import('../supabase/functions/_shared/onboarding-drafts.mjs').then(({ onboardingDrafts }) => {
  const row = (id, email, more) => ({ id, kind: 'draft', funnel: 'standard', client_name: 'Lumen Lab', email, updated_at: '2026-12-21T10:00:00Z',
    payload: { first_name: 'Lumen', email, instagram: 'lumen / a-password', ideal_customer: 'Bakers', music: [], broll: 'own', phone: ' ', thumbnail_font: 'native' }, ...more });
  const list = onboardingDrafts([
    row('new', 'Lumen@example.invalid'), row('older', 'lumen@example.invalid'), row('arrived', 'other@example.invalid'),
    row('sent-from-phone', 'nova@example.invalid'), row('nobody', '', { client_name: '' }), row('lost', 'lost@example.invalid', { kind: 'submit-pending' }),
  ], [{ id: 'arrived', email: 'x@example.invalid' }, { id: 'n1', email: 'Nova@example.invalid' }]);
  ok(list.map(d => d.id).join() === 'new,lost', 'one line per client, and none for a form that arrived or has no name');
  ok(!JSON.stringify(list).includes('a-password') && !JSON.stringify(list).includes('Bakers'), 'no answer and no login leaves the server');
  ok(list[0].answered.join() === 'first_name,email,ideal_customer,broll', 'only the answered questions count, and a login is not named');
  ok(list[1].sent && !list[0].sent, 'a form that was sent and never arrived is told apart');

  const box = { _obReached: keys => (keys.includes('broll') ? 'Style' : ''), _obvFmtDate: () => 'Dec 21, 2026' };
  vm.createContext(box);
  vm.runInContext(['_obvFold', '_obvEsc', '_obvDrafts', '_obvCard'].map(fn).join('\n'), box);
  const [first, second] = box._obvDrafts({ drafts: list }).map(box._obvCard);
  ok(first.includes('4 questions answered, stopped at Style') && first.includes('Last opened Dec 21, 2026'), 'the card says how far they came and when');
  ok(!first.includes('<button') && !first.includes('_obvOpen'), 'there is nothing to open');
  ok(second.includes('Pressed Submit, but the form never arrived'), 'and it says so when a sent form was lost');
  ok(box._obvDrafts({}).length === 0, 'a server that does not send them yet changes nothing');
  for (const name of ['onboarding-list', 'onboarding-full']) {
    const source = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', name, 'index.ts'), 'utf8');
    ok(source.indexOf('readOnboardingDrafts(supabase)') > source.indexOf('if (!auth.ok)'), name + ' reads them only after the staff check');
  }
});

// 1c. The client's calendar link says when a sample waits, and leads to it.
const samples = (async () => {
  const asked = [], painted = [], recap = { hidden: false };
  const row = (status, video_status, graphic_status) => ({ status, video_status, graphic_status });
  let rows = [row('Client Approval', 'Client Approval', 'Approved'), row('In Progress', 'In Progress', 'Client Approval'),
    row('Approved', 'Client Approval', 'Approved'), row('Kasper Approval', 'Kasper Approval', 'Approved')];
  const box = { URLSearchParams, Date, encodeURIComponent, location: { pathname: '/', search: '?c=nova&t=key&v=calendar&tab=review' },
    R: { mode: 'client', root: {} }, _isClientLink: true, calState: { client: 'Nova' }, calClientSlug: n => String(n).toLowerCase(),
    CAL_SUPABASE_URL: 'https://db.invalid', CAL_SUPABASE_ANON_KEY: 'public', _svReadWithRetry: read => read(), _calNormStatus: s => s,
    fetch: async url => { asked.push(url); return { ok: !!rows, status: rows ? 200 : 500, json: async () => rows }; },
    _rsQ: () => recap, _rsStrip: () => painted.push('strip'), _rsRecap: () => painted.push('recap') };
  vm.createContext(box);
  vm.runInContext("var _rsSmp = { slug: '', n: 0, at: 0, busy: false }; var _rsSamplesHere = () => R.mode === 'client' && _rsSmp.slug === calClientSlug(calState.client) ? _rsSmp : null;\n"
    + ['_rsSamplesCount', '_rsSamplesWord', '_rsSamplesHref'].map(fn).join('\n') + '\n' + fn('_rsSamplesRead').replace(/^(async )?function/, 'async function'), box);
  await box._rsSamplesRead();
  ok(box._rsSamplesCount() === 2 && box._rsSamplesWord() === '2 samples', 'it counts what the Samples page would list for them');
  ok(painted.join() === 'strip,recap', 'the page then says so');
  ok(box._rsSamplesHref() === '/?c=nova&t=key&v=sample-reviews&sxr=1&tab=review', 'the button opens the Samples page of the same link');
  await box._rsSamplesRead();
  ok(asked.length === 1, 'drawing the page again does not ask again within the minute');
  box._rsSmp.at = 0; rows = null;
  await box._rsSamplesRead();
  ok(box._rsSamplesCount() === 2 && painted.length === 2, 'a failed read changes nothing');
  box.R.mode = 'smm'; box._rsSmp.at = 0;
  await box._rsSamplesRead();
  ok(asked.length === 2 && box._rsSamplesCount() === 0, "the team's own review page never asks");
})();

// 2. The full list, with logins, answers admins only: account managers and editors read the one without.
{
  const modes = INDEX.match(/tpl\.obvSetMode\([^;]*\);/g) || [];
  ok(modes.length === 2, 'the onboarding page and its count choose a list');
  ok(modes.every(m => m.includes("_syncviewStaffCan('clients-admin') ? 'full' : 'edge'")), 'only an admin asks for the list with logins');
}

// 3. Samples opened from a link, for a client this browser has not seen: the whole bar is drawn once the client is known.
{
  const drawn = [];
  const bell = { outerHTML: '' };
  const box = {
    sxrState: { client: null, posts: [], markPid: null }, svSharedClientNote() {}, _sxrResetSelection() {}, _sxrSavePrefs() {},
    _sxrRenderShell: () => drawn.push('shell'), _sxrRenderTabs: () => drawn.push('tabs'), _sxrSyncUrlCard() {}, loadSxrCards() {},
    _notifyClientBtnHtml: () => 'bell for ' + box.sxrState.client, document: { getElementById: () => bell },
  };
  vm.createContext(box);
  vm.runInContext(fn('onSxrClientChange'), box);
  box.onSxrClientChange('First');
  ok(drawn.join() === 'shell', 'the first client draws the whole bar, with Share, Select and Notify');
  box.onSxrClientChange('Second');
  ok(drawn.join() === 'shell,tabs', 'the next one changes only the tabs');
  ok(bell.outerHTML === 'bell for Second', 'and Notify names the client now showing');
}

// 4. A profile that holds the whole Instagram address opens it.
{
  const box = {};
  vm.createContext(box);
  vm.runInContext(fn('igUrl'), box);
  ok(box.igUrl('nova') === 'https://instagram.com/nova', 'a name becomes an address');
  ok(box.igUrl('https://www.instagram.com/nova/') === 'https://www.instagram.com/nova/', 'an address stays as it is');
}

Promise.all([drafts, samples]).then(() => console.log(`client first month: ${checks} checks passed`),
  e => { console.error(e); process.exit(1); });

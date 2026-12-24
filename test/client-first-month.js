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
    ...['_obvEsc', '_obvText', '_obvRow', '_obvLink', '_obvLinkify', '_obvList', '_obvDetail', '_obvRenderStandalone', '_obvSetMode'].map(fn)].join('\n'), box);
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

console.log(`client first month: ${checks} checks passed`);

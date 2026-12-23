'use strict';
/*
 * SyncLinear due picker, "Custom…" view: a typed date is the date that saves.
 *
 * The calendar view's box says "Type a date, e.g. Jul 20 2027", but Enter
 * there saved the highlighted day (the current due date, or today) and never
 * read the box. The page then toasted "Due date updated" for a date nobody
 * picked. The real _prodBuildDue is lifted out of the app and driven through a
 * small stand-in popover: open Custom, type, press Enter.
 */
const fs = require('fs');
const path = require('path');
const { extractFunction } = require('./helpers/extract-function.js');

let failures = 0;
function ok(cond, label) {
  if (cond) console.log('  ok  ' + label);
  else { console.log('FAIL  ' + label); failures++; }
}

const INDEX = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
const lift = name => extractFunction(INDEX, name);

function open(cur, today) {
  const env = { today, writes: [], toasts: [], handlers: {}, input: null, html: '' };
  const fakeEl = attr => ({
    getAttribute: () => attr,
    addEventListener: (type, fn) => { env.handlers[attr] = fn; },
  });
  const pop = {
    style: {},
    set innerHTML(v) { env.html = String(v); },
    get innerHTML() { return env.html; },
    getBoundingClientRect: () => ({ width: 240, height: 300 }),
    querySelectorAll: sel => (sel === '[data-prod-set]' && /data-prod-set="__custom__"/.test(env.html)
      ? [fakeEl('__custom__')] : []),
    querySelector: sel => {
      if (sel === '[data-prod-reads]') return env.reads = env.reads || { hidden: true, innerHTML: '' };
      if (sel !== '[data-prod-search]') return null;
      if (env.input && env.drawn === env.html) return env.input;
      env.drawn = env.html;
      env.input = { value: '', focus() {}, addEventListener: (type, fn) => { env['on' + type] = fn; } };
      return env.input;
    },
  };
  new Function('env', 'pop', 'cur', `
    const innerWidth = 1440, innerHeight = 900;
    const setTimeout = () => 0;
    const PROD_MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const PROD_MON_FULL = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    const PROD_WK = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    const _calEsc = s => String(s);
    const _calEscAttr = s => String(s);
    const _prodIcon = () => '';
    const _prodPolicyTodayISO = () => env.today || '2026-10-08';
    const _prodClearLayer = () => {};
    const _prodToast = text => env.toasts.push(String(text));
    const _prodRunPickerWrite = (kind, ids, value) => env.writes.push([kind, ids, value]);
    ${['_prodIsoParts', '_prodIsoFromParts', '_prodIsoFromDate', '_prodDateFromIso', '_prodToday', '_prodAddDays',
      '_prodFmtWk', '_prodParseDue', '_prodDueAway', '_prodDueIso', '_prodBuildDue'].map(lift).join('\n')}
    _prodBuildDue(pop, cur, ['d1'], { x: 10, y: 10 });
  `)(env, pop, cur);
  env.type = () => env.oninput();
  env.key = key => env.onkeydown({ key, stopPropagation() {}, preventDefault() {} });
  env.custom = () => env.handlers.__custom__({ stopPropagation() {} });
  return env;
}

// --- Custom view: the typed date is what saves ---------------------------------
{
  const env = open({ dueRaw: '2026-10-12', due: 'Oct 12' });
  env.custom();
  ok(/Type a date/.test(env.html), 'the Custom view asks for a typed date');
  env.input.value = 'Jul 20 2027';
  env.key('Enter');
  ok(env.writes.length === 1 && env.writes[0][0] === 'due' && env.writes[0][2] === '2027-07-20',
    'typing "Jul 20 2027" and pressing Enter saves 2027-07-20, not the highlighted day');
}

// --- Custom view: a date with no year is the coming one (OPEN_REPAIRS 898) ----
for (const [today, typed, saved] of [
  ['2026-12-22', 'jan 5', '2027-01-05'], ['2026-12-22', '5 jan', '2027-01-05'], ['2026-12-22', 'Dec 30', '2026-12-30'],
  ['2026-12-22', 'dec 20', '2026-12-20'], ['2026-10-08', 'nov 3', '2026-11-03'], ['2027-12-22', 'feb 29', '2028-02-29'],
  // 23 December 2026 is a Wednesday. The words the second tester typed (OPEN_REPAIRS 921).
  ['2026-12-23', '1/5', '2027-01-05'], ['2026-12-23', '12/30', '2026-12-30'], ['2026-12-23', 'friday', '2026-12-25'], ['2026-12-23', 'wed', '2026-12-30'],
  ['2026-12-23', 'next friday', '2027-01-01'], ['2026-12-23', 'next monday', '2026-12-28'], ['2026-12-27', 'next monday', '2026-12-28'], ['2026-12-23', 'in 3 days', '2026-12-26'], ['2026-12-23', 'in 2 weeks', '2027-01-06'],
]) {
  const env = open({ dueRaw: '2026-10-12', due: 'Oct 12' });
  env.today = today;
  env.custom();
  env.input.value = typed;
  env.key('Enter');
  ok(env.writes.length === 1 && env.writes[0][2] === saved, `"${typed}" typed on ${today} saves ${saved} (${env.writes[0] && env.writes[0][2]})`);
}

// --- Custom view: text that is not a date saves nothing and says so -----------
{
  const env = open({ dueRaw: '2026-10-12', due: 'Oct 12' });
  env.custom();
  env.input.value = 'not a date';
  env.key('Enter');
  ok(env.writes.length === 0, 'text that is not a date saves nothing');
  ok(env.toasts.length === 1, 'and the reader is told it was not understood');
}

// --- Custom view: an empty box still takes the highlighted day ----------------
{
  const env = open({ dueRaw: '2026-10-12', due: 'Oct 12' });
  env.custom();
  env.key('ArrowRight');
  env.key('Enter');
  ok(env.writes.length === 1 && env.writes[0][2] === '2026-10-13',
    'arrow keys then Enter with an empty box still saves the highlighted day');
}

// --- the first view says so too -----------------------------------------------
for (const typed of ['not a date', '13/5', '2/31']) {
  const env = open(null);
  env.input.value = typed;
  env.key('Enter');
  ok(env.writes.length === 0 && env.toasts.length === 1, `"${typed}" in the first view saves nothing and says so`);
}

// --- quick view is unchanged ---------------------------------------------------
{
  const env = open(null);
  env.input.value = '2027-02-09';
  env.key('Enter');
  ok(env.writes.length === 1 && env.writes[0][2] === '2027-02-09', 'the first view still saves a typed date');
}

// --- the words are read back, with the year, before Enter ------------------------
for (const [typed, says] of [['jan 5', 'Tue, 5 Jan 2027'], ['tomorrow', 'Wed, 23 Dec 2026'], ['dec 20', 'Sun, 20 Dec 2026']]) {
  const e = open({ dueRaw: '2026-12-23', due: 'Dec 23' }, '2026-12-22');
  e.input.value = typed;
  e.type();
  ok(!e.reads.hidden && e.reads.innerHTML.includes(says), `"${typed}" is read back as ${says} (${e.reads.innerHTML.replace(/<[^>]+>/g, ' ')})`);
  e.input.value = 'nonsense'; e.type();
  ok(e.reads.hidden, 'and words that are not a date say nothing');
}
{
  const e = open({ dueRaw: '2026-12-23', due: 'Dec 23' }, '2026-12-22');
  const at = w => e.html.indexOf(w);
  ok(at('>Today<') > 0 && at('>Today<') < at('>Tomorrow<') && at('Remove due date') > at('Custom'), 'Today comes first and Remove due date last');
}

if (failures) { console.log('\n' + failures + ' check(s) failed'); process.exit(1); }
console.log('\nprod-due-typed-date: all checks passed');

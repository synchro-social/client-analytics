'use strict';
/*
 * A renamed client keeps their address (OPEN_REPAIRS 850). The page's real names module, with made-up clients.
 *
 * Everything of a client's is saved under the id their name spelled on the day they were created. The page used to
 * spell that id from today's name, so a client renamed on purpose (a person who becomes a brand) opened an empty
 * calendar. Proves:
 *   1. today's name, any way of writing it, the former name and the id all lead to the stored id, and show today's name;
 *   2. one client never leads to another's id: same name twice, a name that spells or equals somebody else's id, a
 *      former name somebody else now has, checked by hand and over 3,000 made-up histories;
 *   3. a second rename and a rename back;
 *   4. the next page load knows it before any list arrives; a damaged saved copy, a list without ids and a client link
 *      change nothing;
 *   5. a small label shows a renamed client's whole name, and everybody else's first.
 */
const assert = require('assert');
const clientNames = require('./helpers/client-names');

let passed = 0;
const ok = (value, message) => { assert.ok(value, message); passed++; console.log('  ok  ' + message); };
const eq = (got, want, message) => { assert.strictEqual(JSON.stringify(got), JSON.stringify(want), message); passed++; console.log('  ok  ' + message); };
// The client list landing, as the page does it (040 _applyEssentialRows).
const land = (page, clients) => {
  page.wlLearnClientIds(Object.entries(clients).map(([client_slug, client_name]) => ({ client_slug, client_name })));
  page.wlMergeClientsFromSheet(Object.values(clients));
};
const addresses = (page, names) => names.map(name => page.wlNormalizeClient(name));

console.log('1. every name of a renamed client leads to their id');
{
  const page = clientNames({ seed: ['Ada Stone', 'Dr. Bea Field'] });
  eq(addresses(page, ['Ada Stone', 'bea field', 'Stone Studio']), ['adastone', 'beafield', 'stonestudio'], 'before any list, a name is what it spells');
  ok(!page.wlClientIdsKnown(), 'and the page says it does not know the ids yet');
  land(page, { adastone: 'Stone Studio', beafield: 'Dr. Bea Field' });
  eq(addresses(page, ['Stone Studio', ' Stone Studio ', 'STONE-STUDIO', 'Ada Stone', 'ada stone', 'adastone']), Array(6).fill('adastone'), 'today\'s name, other spellings, the former name and the id are one address');
  eq(['Stone Studio', 'stone studio', 'Ada Stone', 'adastone'].map(page.wlCanonicalClient), Array(4).fill('Stone Studio'), 'and all show today\'s name');
  eq(page.getClientRoster(), ['Dr. Bea Field', 'Stone Studio'], 'the client is in the list once, by today\'s name');
  ok(page.wlIsAllowedClient('Stone Studio') && page.wlIsAllowedClient('Ada Stone'), 'both names count as a client');
  eq([page.wlClientAtAddress('adastone'), page.wlClientAtAddress('stonestudio'), page.wlClientAtAddress('nobody')], ['Stone Studio', 'Stone Studio', null], 'the address by id, and the one spelled from the name, open the client; an unknown one opens nobody');
  eq([page.wlNormalizeClient('Stone Studio', true), page.wlNormalizeClient('Dr. Bea Field')], ['stonestudio', 'beafield'], 'the bare spelling is still there to ask for, and nobody else moved');
}
{
  const page = clientNames({ seed: ['Ada Stone'] });
  page.wlLearnClientIds([{ client_name: 'Stone Studio' }]);
  page.wlMergeClientsFromSheet(['Stone Studio']);
  ok(!page.wlClientIdsKnown() && page.wlNormalizeClient('Stone Studio') === 'stonestudio', 'a list saved before it carried ids teaches nothing');
  land(page, { adastone: 'Stone Studio' });
  eq(page.getClientRoster(), ['Stone Studio'], 'and the two entries it left become one when the ids arrive');
}
{
  const page = clientNames();
  page.wlLearnClientIds([{ client_slug: 'adastone', client_name: 'Stone Studio' }]);
  page.wlLearnClientIds([{ client_name: 'Ada Stone' }]);
  page.wlMergeClientsFromSheet(['Ada Stone']);
  eq([page.wlCanonicalClient('Stone Studio'), page.wlCanonicalClient('Ada Stone'), page.getClientRoster()], ['Stone Studio', 'Stone Studio', ['Stone Studio']], 'a list without ids that still has the former name does not bring it back');
}

console.log('2. one client never opens as another');
{
  const page = clientNames();
  land(page, { adastone: 'Stone Studio', stonestudio: 'Stone-Studio' });
  eq(addresses(page, ['Stone Studio', 'Stone-Studio', 'stonestudio', 'stone studio']), ['adastone', 'stonestudio', 'stonestudio', 'stonestudio'], 'a name that spells another client\'s id: each exact name is its own client, the spelling is whose id it is');
  eq([page.wlCanonicalClient('adastone'), page.wlCanonicalClient('stonestudio'), page.wlClientAtAddress('stonestudio')], ['Stone Studio', 'Stone-Studio', 'Stone-Studio'], 'and each id shows its own name');
}
{
  const page = clientNames({ seed: ['Ada Stone', 'Bea Field'] });
  land(page, { adastone: 'Twin Name', beafield: 'Twin Name' });
  eq([page.wlNormalizeClient('Twin Name'), page.wlClientAtAddress('twinname')], ['twinname', 'Twin Name'], 'two clients with the same name: it opens neither one\'s cards');
  eq(['adastone', 'beafield'].map(page.wlCanonicalClient), ['Ada Stone', 'Bea Field'], 'and each id still leads back to itself');
}
{
  const page = clientNames({ seed: ['Ada Stone', 'Bea Field'] });
  land(page, { adastone: 'beafield', beafield: 'Bea Field' });
  eq(page.wlNormalizeClient('beafield'), 'beafield', 'a name typed exactly like another client\'s id is that other client\'s id');
  eq(page.wlNormalizeClient(page.wlCanonicalClient('adastone')), 'adastone', 'and the first client\'s id never shows a name that opens the other');
}
{
  const page = clientNames({ seed: ['Ada Stone', 'Bea Field'] });
  land(page, { adastone: 'Stone Studio', beafield: 'Bea Field' });
  land(page, { adastone: 'Stone Studio', beafield: 'Ada Stone' });
  eq(addresses(page, ['Ada Stone', 'Bea Field', 'Stone Studio', 'adastone']), ['beafield', 'beafield', 'adastone', 'adastone'], 'a former name somebody else now has is that somebody\'s');
}

console.log('3. renamed again, and renamed back');
{
  const page = clientNames({ seed: ['Ada Stone'] });
  land(page, { adastone: 'Stone Studio' });
  land(page, { adastone: 'Quarry House' });
  eq(addresses(page, ['Quarry House', 'Stone Studio', 'Ada Stone']), Array(3).fill('adastone'), 'after a second rename all three names lead to the id');
  eq([page.getClientRoster(), page.wlCanonicalClient('Stone Studio')], [['Quarry House'], 'Quarry House'], 'and only the newest shows');
  land(page, { adastone: 'Ada Stone' });
  eq([page.getClientRoster(), page.wlCanonicalClient('Quarry House'), page.wlNormalizeClient('Quarry House')], [['Ada Stone'], 'Ada Stone', 'adastone'], 'renamed back: the first name shows, the others still lead there');
  land(page, { beafield: 'Bea Field' });
  eq(page.wlNormalizeClient('Stone Studio'), 'adastone', 'a client who left the list keeps what was known');
}

console.log('4. the next page load');
{
  const store = {};
  land(clientNames({ seed: ['Ada Stone'], store }), { adastone: 'Stone Studio', beafield: 'Bea Field' });
  const next = clientNames({ seed: ['Ada Stone'], store });
  eq([next.wlClientIdsKnown(), next.wlNormalizeClient('Stone Studio'), next.getClientRoster()], [true, 'adastone', ['Stone Studio']], 'knows the renamed client before any list arrives');
  ok(!JSON.stringify(store).includes('beafield'), 'only renamed clients are kept in the browser');
  const link = clientNames({ seed: ['Ada Stone'], store, search: '?c=Stone+Studio&t=fixture' });
  const kept = JSON.stringify(store);
  ok(!link.wlClientIdsKnown(), 'a client link does not read it');
  land(link, { beafield: 'Field Notes' });
  ok(link.wlNormalizeClient('Field Notes') === 'beafield' && JSON.stringify(store) === kept, 'learns its own client from the verified answer, and saves nothing');
  Object.keys(store).forEach(key => { store[key] = '{"broken'; });
  const damaged = clientNames({ seed: ['Ada Stone'], store });
  ok(!damaged.wlClientIdsKnown() && damaged.wlNormalizeClient('Stone Studio') === 'stonestudio', 'a damaged saved copy is ignored');
  land(damaged, { adastone: 'Stone Studio' });
  ok(clientNames({ store }).wlNormalizeClient('Stone Studio') === 'adastone', 'and replaced by the next list');
}

console.log('5. the name on a small label');
{
  const page = clientNames({ seed: ['Ada Stone'] });
  land(page, { adastone: 'Stone Street Studio', beafield: 'Bea Field', cyreed: 'Dr. Cy Reed', 'dot&eve': 'Dot & Eve' });
  eq(page.wlShortName('Stone Street Studio'), 'Stone Street Studio', 'a client renamed to a brand: the whole name');
  eq(['Bea Field', ' Bea  Field ', 'Dr. Cy Reed', 'Dot & Eve', 'Fay Holt'].map(page.wlShortName), ['Bea', 'Bea', 'Dr. Cy', 'Dot', 'Fay'], 'everybody else: the first name, with the title before it');
  eq(['', '  ', null, undefined, 'Dr.'].map(page.wlShortName), ['', '', '', '', 'Dr.'], 'nothing for no name');
}

console.log('6. three thousand made-up histories');
{
  // Few names and ids on purpose, so they collide all the time. A fixed sequence, so a failure repeats.
  let state = 20261222;
  const pick = list => { state = (state * 48271) % 2147483647; return list[state % list.length]; };
  const IDS = ['ada', 'bea', 'cy', 'dot'], NAMES = ['Ada', 'ada', 'A-da', 'Bea', 'Dr. Bea', 'bea', 'Cy', 'Dot', 'Eve', 'E ve', 'eve', 'Fay'];
  const spelled = name => clientNames().wlNormalizeClient(name, true);
  const SPELLED = new Map([...IDS, ...NAMES].map(name => [name, spelled(name)]));
  let seen = 0, followed = 0;
  for (let run = 0; run < 3000; run++) {
    const store = {}, seed = ['Ada', 'Bea'].filter(() => pick([true, false]));
    let page = clientNames({ seed, store });
    const had = new Map();   // name -> ids that ever had it
    const story = [JSON.stringify(seed)];
    for (let step = 0; step < 3; step++) {
      const clients = {};
      IDS.forEach(id => { if (pick([true, true, false])) clients[id] = pick(NAMES); });
      if (!Object.keys(clients).length) continue;
      story.push(JSON.stringify(clients));
      land(page, clients);
      Object.entries(clients).forEach(([id, name]) => had.set(name, (had.get(name) || new Set()).add(id)));
      const known = new Set([...seed.map(name => SPELLED.get(name)), ...Object.keys(clients)]);
      if (pick([true, false])) { page = clientNames({ seed, store }); story.push('reload'); }
      const at = story.join(' > ');
      const owners = name => Object.keys(clients).filter(id => clients[id] === name);
      for (const id of known) {
        assert.strictEqual(page.wlNormalizeClient(id), id, at + ': an id is always itself (' + id + ')');
        assert.strictEqual(page.wlNormalizeClient(page.wlCanonicalClient(id)), id, at + ': the name shown for ' + id + ' opens ' + id);
        const opened = page.wlClientAtAddress(id);
        if (opened) assert.strictEqual(page.wlNormalizeClient(opened), id, at + ': the address ' + id + ' opens its own client');
      }
      for (const name of NAMES) {
        const got = page.wlNormalizeClient(name), spells = SPELLED.get(name), mine = owners(name);
        if (known.has(name)) assert.strictEqual(got, name, at + ': ' + name + ' is an id, so it is that client');
        else if (mine.length === 1) assert.strictEqual(got, mine[0], at + ': ' + name + ' is one client\'s name today, so it is that client');
        else if (mine.length > 1) assert.strictEqual(got, spells, at + ': ' + name + ' is two clients\' name, so it is neither one\'s by name');
        else if (got !== spells) {
          assert.ok(!known.has(spells), at + ': ' + name + ' spells somebody\'s id and must stay there, not ' + got);
          assert.ok([...had].some(([other, ids]) => SPELLED.get(other) === spells && ids.has(got)), at + ': ' + name + ' leads to ' + got + ', who never had such a name');
          assert.ok(Object.entries(clients).every(([id, other]) => SPELLED.get(other) !== spells || id === got), at + ': ' + name + ' leads to ' + got + ' but another client\'s name today spells the same');
        }
        if (got !== spells) followed++;
        seen++;
      }
      const roster = page.getClientRoster();
      assert.strictEqual(new Set(roster.map(name => page.wlNormalizeClient(name))).size, roster.length, at + ': no client is listed twice');
    }
  }
  ok(seen > 50000 && followed > 5000, 'no name ever led to a client it does not belong to (' + seen + ' names checked, ' + followed + ' of them a renamed client\'s)');
}

console.log('\nrenamed-client-address: ' + passed + ' checks passed');

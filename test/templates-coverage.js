'use strict';
/*
 * templates-coverage.js — the dawn check's "every current client has a
 * Templates page" count (qa/dawn/templates-coverage.js). Offline, fixture names.
 */
const assert = require('assert');
const { coverage, hasThumbnailLink, clientNamesFromOverview, readCoverage } = require('../qa/dawn/templates-coverage.js');
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };

const overview = { ok: true, data: { client_profiles: ['Alpha Fixture', 'Beta Fixture, Two', ' Gamma "G" Fixture ', 'Delta Fixture', '', 'Test Fixture'].map(display_name => ({ display_name })) } };
const names = clientNamesFromOverview(overview);
ok(names.length === 5 && names[1] === 'Beta Fixture, Two' && names[2] === 'Gamma "G" Fixture', 'the database client list gives the names, blanks left out');
ok(clientNamesFromOverview({ ok: false, error: 'unauthorized' }).length === 0, 'a refused read reads as no clients');

const clients = [{ slug: 'testfixture', display_name: 'Test Fixture', kind: 'test' }, { slug: 'alphafixture', display_name: 'Alpha Fixture', kind: 'client' }];
const templates = [
  { client_slug: 'alphafixture', data: { thumbnails_canva_link: 'https://example.invalid/a' } },
  { client_slug: 'betafixturetwo', data: { thumbnails_canva_link: '  ' } },
  { client_slug: 'testfixture', data: {} },
];
const c = coverage({ clientNames: names, clients, templates });
ok(c.current === 4, 'the test client is left out of current clients');
ok(coverage({ clientNames: ['Alpha Fixture', 'Iota Fixture'], clients: clients.concat([{ slug: 'iotafixture', display_name: 'Iota Fixture', kind: 'internal' }]), templates }).current === 1, 'an internal account is left out too');
ok(c.noRow === 2, 'clients with no Templates row are counted');
ok(c.noLink === 1, 'a row with a blank thumbnail link is counted once, separately');
ok(JSON.stringify(coverage({ clientNames: ['Alpha Fixture'], clients, templates })) === JSON.stringify({ current: 1, noRow: 0, noLink: 0 }), 'a fully set-up client is not flagged');
ok(coverage({ clientNames: ['Alpha Fixture', 'alpha fixture'], clients, templates }).current === 1, 'the same client written twice counts once');
const titled = [{ slug: 'epsilonfixture', display_name: 'Dr. Epsilon Fixture', kind: 'client' }];
ok(JSON.stringify(coverage({ clientNames: ['Dr. Epsilon Fixture'], clients: titled, templates: [{ client_slug: 'epsilonfixture', data: { thumbnails_canva_link: 'https://example.invalid/x' } }] })) === JSON.stringify({ current: 1, noRow: 0, noLink: 0 }),
  'a row keyed by the client slug is found even when the display name differs');

// Codex review on #1836: a link the page shows is a link; a non-link is not.
ok(hasThumbnailLink({ thumbnails_canva_link: '', thumbnails_canva_link_list: JSON.stringify(['', 'https://example.invalid/b']) }), 'a blank first slot with a link after it counts as a link');
ok(!hasThumbnailLink({ thumbnails_canva_link: 'see the brief' }), 'a non-link string does not count');
ok(hasThumbnailLink({ thumbnails_canva_link: 'https://example.invalid/c' }), 'the single field alone still counts');
ok(!hasThumbnailLink({ thumbnails_canva_link_list: '["  "]', thumbnails_canva_link: '' }), 'an empty list does not count');

// Codex review on #1836: with no clients row, the fallback key is the writer's own
// rule (templates-save names rows with normalizeWriteClient).
(async () => {
  const { normalizeWriteClient } = await import('../supabase/functions/_shared/browser-write-auth-policy.mjs');
  const rows = [
    { client_slug: normalizeWriteClient('Dr. Zeta Fixture'), data: { thumbnails_canva_link: 'https://example.invalid/z' } },
    { client_slug: normalizeWriteClient('Eta and Theta'), data: { thumbnails_canva_link: 'https://example.invalid/e' } },
  ];
  const r = coverage({ clientNames: ['Dr. Zeta Fixture', 'Eta and Theta'], clients: [], templates: rows, normalize: normalizeWriteClient });
  ok(r.current === 2 && r.noRow === 0 && r.noLink === 0, 'rows the writer named are found for clients with no clients row');
  const src = require('fs').readFileSync(require('path').join(__dirname, '../qa/dawn/templates-coverage.js'), 'utf8');
  ok(/normalize: normalizeWriteClient/.test(src), 'the live read passes the writer normalizer');
  ok((src.match(/signal: sig\(\)/g) || []).length === 3, 'all three live reads carry a deadline');

  // The client list comes from the database, never from the old Google Sheet copy.
  const calls = [];
  const fake = (answers) => async (url, opts) => { calls.push({ url, opts }); const a = answers(url); return { ok: a !== null, json: async () => a }; };
  const live = await readCoverage({ supa: 'https://db.invalid', key: 'pub', staffKey: 'role-key-fixture',
    fetchImpl: fake(u => /analytics-read/.test(u) ? overview : /rest\/v1\/clients/.test(u) ? clients : templates) });
  ok(JSON.stringify(live) === JSON.stringify({ current: 4, noRow: 2, noLink: 1 }), 'the live read counts clients from the database list');
  const list = calls.find(c => /analytics-read/.test(c.url));
  ok(list.opts.headers['x-syncview-key'] === 'role-key-fixture' && JSON.parse(list.opts.body).scope === 'overview', 'the client list read carries the staff role key');
  ok(calls.every(c => c.url.startsWith('https://db.invalid/')), 'nothing is read from Google');
  for (const bad of [null, { ok: true, data: { client_profiles: [] } }]) {
    await assert.rejects(readCoverage({ supa: 'https://db.invalid', key: 'pub', staffKey: 'x', fetchImpl: fake(u => /analytics-read/.test(u) ? bad : []) }), 'an unread or empty list is not measured, never "all fine"');
    n++;
  }
  console.log(`templates-coverage: ${n} checks passed ✅`);
})().catch(e => { console.error(e); process.exit(1); });

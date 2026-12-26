'use strict';
/* A sample in the calendar, as the saving function (calendar-card-write/logic.mjs) reads it: the mark is a field of the card, a
   save that would give a sample a day or a posted status is refused in words, and every other save goes as before. */
const DAY = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);   // n days from today
const assert = require('node:assert/strict');
(async () => {
  const { ALLOWED, SCALAR_FIELDS, applyGuards } = await import('../supabase/functions/calendar-card-write/logic.mjs');
  assert.ok(ALLOWED.includes('sample') && SCALAR_FIELDS.includes('sample'), 'the mark is saved, and compared when two people save');
  const post = { id: 'c1', client: 'fixture', name: 'A card', updated_at: DAY(1) + 'T00:00:00.000Z', scheduled_date: '', sample: '' };
  const sample = { ...post, sample: '1' };
  const go = (incoming, existing) => applyGuards({ id: 'c1', ...incoming }, existing, [], false, Date.parse(DAY(2) + 'T00:00:00.000Z'));
  const refused = (incoming, existing, words) => { const r = go(incoming, existing); assert.equal(r._conflict, true, JSON.stringify(r)); assert.match(r.error, words); };
  const saved = (incoming, existing) => assert.ok(!go(incoming, existing)._conflict, JSON.stringify(incoming));
  refused({ scheduled_date: DAY(5) }, sample, /cannot have a day/);
  refused({ scheduled_date: DAY(5), sample: '1' }, post, /cannot have a day/);
  refused({ video_status: 'Posted' }, sample, /never scheduled or posted/);
  refused({ status: 'Scheduled' }, sample, /never scheduled or posted/);
  saved({ video_status: 'Approved', scheduled_date: '' }, sample);
  saved({ sample: '1', scheduled_date: '' }, { ...post, scheduled_date: DAY(4) });
  saved({ sample: '', scheduled_date: DAY(5) }, sample);
  saved({ scheduled_date: DAY(5), status: 'Posted' }, post);

  // The last word is the upload's own: a card that became a sample while the Post page was open is not sent.
  const { cardIsSample, SAMPLE_BODY } = await import('../supabase/functions/_shared/card-upload.mjs');
  const db = (rows, error) => ({ from: () => { const q = { select: () => q, eq: () => q, limit: async () => ({ data: rows, error }) }; return q; } });
  const ref = { card_id: 'c1', card_client: 'fixture' };
  assert.equal(await cardIsSample(db([sample]), ref), true);
  assert.equal(await cardIsSample(db([post]), ref), false);
  assert.equal(await cardIsSample(db([{ id: 'c1' }]), ref), false, 'before the column exists every card is a post');
  assert.equal(await cardIsSample(db([sample]), {}), false, 'a post made from no card is not asked about');
  await assert.rejects(cardIsSample(db(null, new Error('down')), ref), 'unknown is never taken for a post');
  const { handleTiktokUpload } = await import('../supabase/functions/tiktok-upload/handler.mjs');
  const { fakePostForMe, fakeQueueTable } = require('./helpers/tiktok-upload-fakes.js');
  const pfm = fakePostForMe({ accounts: { spc_fixtureTiktok01: 'tiktok' } });
  const store = fakeQueueTable({ profiles: [{ slug: 'fixture', display_name: 'Fixture Client A', postforme_account_id: 'spc_fixtureTiktok01' }] });
  let marked = true;
  store.cardIsSample = async r => marked && r.card_id === 'c1';
  const send = body => handleTiktokUpload({ body, role: 'smm', actor: 'QA Admin', pfm, store, readSheet: async () => null, now: () => Date.parse(DAY(2) + 'T00:00:00.000Z') });
  const create = { action: 'create', clientName: 'Fixture Client A', socialAccountId: 'spc_fixtureTiktok01', title: 'Hello', mediaUrl: 'https://data.postforme.dev/fixture/video-1', timezone: 'UTC', idempotencyKey: 'k1',
    options: JSON.stringify({ privacy_level: 'PUBLIC_TO_EVERYONE', card_id: 'c1', card_client: 'fixture' }) };
  const sent = () => pfm.calls.filter(c => c.method === 'POST' && c.path === '/social-posts').length;
  let r = await send(create);
  assert.deepEqual([r.status, r.body], [409, SAMPLE_BODY], JSON.stringify(r)); assert.equal(sent() + store.table.size, 0, 'nothing is sent and nothing is kept');
  marked = false; pfm.createError = 'temporary'; await send(create); pfm.createError = ''; marked = true;
  const before = sent();
  r = await send({ action: 'retry', id: 'k1' });
  assert.equal(r.body.code, 'card_is_sample'); assert.equal(sent(), before, 'and Retry on an older try does not send it either');
  marked = false; r = await send({ action: 'retry', id: 'k1' }); assert.equal(r.body.ok, true, JSON.stringify(r));
  console.log('calendar samples (saving function): all passed');
})().catch(error => { console.error(error); process.exit(1); });

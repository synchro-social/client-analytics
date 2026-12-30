#!/usr/bin/env node
// The Synchro connector's studio_action tool, action "review_notes" (videocards.mjs): per video card, the batch, number,
// title, brief, status, every note (card, SyncLinear, Frame.io with the time in
// the video), the latest edit link, the raw footage folder and a download link.
// Read only. Offline: the database reads and Frame.io are mocked; every name and
// link below is made up.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'supabase', 'functions', 'higgsfield-mcp');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');

const PLAN = { client_slug: 'testclient', client_name: 'Test Client' };
const NEW = { id: 'b2', name: 'Test Client · 12 Oct 2026', status: 'active', purpose: 'calendar', created_at: '2026-10-12T00:00:00Z', footage_folder_url: 'https://drive.google.com/drive/folders/FOLDER_NEW', filming_doc_url: 'https://docs.google.com/document/d/DOC_NEW/edit' };
const OLD = { id: 'b1', name: 'Test Client · 1 Sept 2026', status: 'done', purpose: 'calendar', created_at: '2026-09-01T00:00:00Z', footage_folder_url: 'https://drive.google.com/drive/folders/FOLDER_OLD', filming_doc_url: '' };

const item = (id, batch, title, extra = {}) => ({ id, batch_id: batch, kind: 'video', title, brief: '', status: 'tweak', status_at: null, file_url: null, card_id: null, updated_at: '2026-10-15T00:00:00Z', ...extra });
const ITEMS = [
  item('d7', 'b2', 'Video 7 — Morning routine', { brief: 'Script: say hello. Raw footage at 1:33.' }),
  item('d8', 'b2', 'Video 8'),
  item('d12old', 'b1', 'Video 12 — Old one'),
  item('d7old', 'b1', 'Video 7 — Older seven'),
  item('dx', 'b2', 'Video 9', { status: 'canceled' }),
];
const cardTweaks = JSON.stringify([
  { id: 'c1', body: 'Cut the first two seconds', role: 'client', author: 'Alex Example', is_tweak: true, done: false, round: 1, created_at: '2026-10-14T10:00:00Z', audience: 'client' },
  { id: 'c2', body: 'Old note', role: 'smm', author: 'Sam Sample', is_tweak: false, done: true, created_at: '2026-10-13T10:00:00Z' },
  { id: 'c3', body: 'deleted one', author: 'Sam Sample', deleted: true, created_at: '2026-10-13T11:00:00Z' },
]);
const CARDS = [
  { id: 'p7', name: 'Video 7 — Morning routine', status: 'In Progress', video_status: 'Tweaks Needed', asset_url: 'https://f.io/abcDEF12', video_tweaks: cardTweaks, tweaks: '', video_deliverable_id: 'd7', scheduled_date: '2026-10-20', updated_at: '' },
  { id: 'p8', name: 'Video 8', status: 'In Progress', video_status: 'For SMM Approval', asset_url: '', video_tweaks: '', tweaks: '', video_deliverable_id: 'd8', scheduled_date: '', updated_at: '' },
  { id: 'p30', name: 'Video 30', status: 'Archived', video_status: '', asset_url: '', video_tweaks: '', tweaks: '', video_deliverable_id: null, scheduled_date: '', updated_at: '' },
];
const COMMENTS = [
  // A SyncLinear copy of card note c1: shown once.
  { id: 'x1', native_comment_id: 'c1', deliverable_id: 'd7', author_name: 'Alex Example', role: 'client', body: 'Cut the first two seconds', is_tweak: true, round: 1, resolved_at: null, deleted_at: null, created_at: '2026-10-14T10:00:01Z' },
  { id: 'x2', native_comment_id: null, deliverable_id: 'd7', author_name: 'Robin Reviewer', role: 'admin', body: 'Music too loud at the end', is_tweak: true, round: 1, resolved_at: null, deleted_at: null, component: 'video', created_at: '2026-10-15T09:00:00Z' },
  { id: 'x3', native_comment_id: null, deliverable_id: 'd7', author_name: 'Robin Reviewer', role: 'admin', body: 'Caption note', is_tweak: true, component: 'caption', created_at: '2026-10-15T09:00:00Z' },
];
const FRAME = {
  ok: true,
  video: { url: 'https://assets.frame.io/hq.mp4', renditions: { original: 'https://assets.frame.io/orig.mov', high_quality: 'https://assets.frame.io/hq.mp4', efficient: 'https://assets.frame.io/small.mp4' }, expires_at: '2026-10-20T12:00:00.000Z', name: 'video7_v3.mov' },
  comments: [
    { id: 'f1', text: 'Zoom in here', author: 'Robin Reviewer', created_at: '2026-10-15T08:00:00Z', time_seconds: 75.4, done: false, replies: [{ text: 'On it', author: 'Eddie Editor', created_at: '2026-10-15T08:05:00Z' }] },
    { id: 'f2', text: 'Fixed already', author: '', created_at: '2026-10-14T08:00:00Z', time_seconds: null, done: true, replies: [] },
    { id: 'f3', text: '[Edit Bot] Done in v2', author: 'Team', created_at: '2026-10-16T08:00:00Z', time_seconds: 3, done: false, replies: [] },
    { id: 'f4', text: '[Edit Bot] What should I change?', author: 'Team', created_at: '2026-10-16T09:00:00Z', time_seconds: null, done: false, replies: [{ text: 'Lower the music', author: 'Robin Reviewer', created_at: '2026-10-16T09:05:00Z' }] },
  ],
  comments_error: '',
};

function deps(opts = {}) {
  const calls = { frameio: [], comments: [] };
  return {
    calls,
    findClient: async (q) => {
      if (/^test/i.test(q)) return { plan: PLAN };
      if (/^t$/i.test(q)) return { choices: ['Test Client', 'Two Client'] };
      return { choices: [] };
    },
    batches: async () => [OLD, NEW],
    deliverables: async () => ITEMS,
    cards: async () => CARDS,
    comments: async (ids) => { calls.comments.push(ids); return COMMENTS.filter((c) => ids.includes(c.deliverable_id)); },
    frameio: opts.noFrame ? undefined : async (link) => { calls.frameio.push(link); if (opts.frameFails) throw new Error('Frame.io is busy right now. Try again in a minute.'); return FRAME; },
  };
}
const parse = (text) => JSON.parse(text.slice(text.indexOf('\n') + 1));

(async () => {
  const v = await import(path.join(dir, 'videocards.mjs'));
  const who = await import(path.join(dir, 'who.mjs'));

  // Small helpers.
  assert.strictEqual(v.videoNumber('Video 7 — x'), 7);
  assert.strictEqual(v.videoNumber('Thumbnail 7'), null);
  assert.strictEqual(v.videoNumber('', 'video#12'), 12);
  assert.strictEqual(v.titleOf('Video 6 — Video 6 - Short 3'), 'Short 3');
  assert.strictEqual(v.titleOf('Video 8'), '');
  // SyncView's own number first, the team's own name behind it: both numbers count, and the title keeps the second.
  assert.strictEqual(v.videoNumber('Video 4 — Video 14, A study'), 4);
  assert.strictEqual(v.namedNumber('Video 4 — Video 14, A study'), 14);
  assert.strictEqual(v.titleOf('Video 4 — Video 14, A study'), 'Video 14, A study');
  assert.strictEqual(v.namedNumber('Video 10 — Video 11'), 11);
  assert.strictEqual(v.titleOf('Video 10 — Video 11'), 'Video 11');
  assert.strictEqual(v.namedNumber('Video 2 — 19 - Three lasers'), 19);
  assert.strictEqual(v.namedNumber('Video 6 — Video 6 - 5 things'), null, 'the same number twice is one number');
  assert.strictEqual(v.titleOf('Video 6 — Video 6 - 5 things'), '5 things');
  assert.strictEqual(v.titleOf('Video 5 — Video 5, The test'), 'The test');
  assert.strictEqual(v.namedNumber('Video 3 — 5 things to know'), null, 'a number in a sentence is not a video number');
  assert.strictEqual(v.namedNumber('Video 1 — Trailer'), null);
  assert.strictEqual(v.namedNumber('Video 7'), null);
  // A bot's Frame comment carries the name of the one shared login: the label says who wrote it. A person keeps their name.
  assert.strictEqual(v.frameAuthor('Pat Example', '[ALFRED] Raise the subtitle'), "ALFRED (a bot, posted through Pat Example's Frame.io login; Pat Example did not write this)");
  assert.ok(/^Edit Bot \(a bot/.test(v.frameAuthor('Pat Example', '[edit bot] Done in v2')));
  for (const t of ['Raise the subtitle', '[music] too loud', 'ALFRED said [ALFRED] was fine', '[ALFREDO] pasta shot', '']) assert.strictEqual(v.frameAuthor('Pat Example', t), 'Pat Example', t);
  assert.strictEqual(v.frameAuthor('', 'hi'), 'a guest');
  assert.strictEqual(v.clock(75.4), '1:15');
  assert.strictEqual(v.clock(3725), '1:02:05');
  assert.deepStrictEqual(v.parseVideos([12, 7, 8]), [7, 8, 12]);
  assert.deepStrictEqual(v.parseVideos('7, 8 and 12'), [7, 8, 12]);
  assert.deepStrictEqual(v.parseVideos('7-9'), [7, 8, 9]);
  assert.deepStrictEqual(v.parseVideos(undefined), []);
  assert.strictEqual(v.parseVideos('the funny ones'), null);
  assert.strictEqual(v.parseVideos([1.5]), null);

  // Ambiguous or unknown client: asks which, like every other client tool.
  let out = await v.videoCards(deps(), { client: 't', videos: [7] });
  assert.ok(out.startsWith('Which client? Options: Test Client, Two Client'), out);
  assert.strictEqual(who.outcomeOf('video_cards', out).ok, false, 'an ask is logged as not done');
  out = await v.videoCards(deps(), { client: 'Test', videos: 'the funny ones' });
  assert.ok(out.startsWith('Give videos'), out);

  // Video 7 is in two batches and no batch was asked for: it asks which, listing both, newest first.
  out = await v.videoCards(deps(), { client: 'Test Client', videos: [7, 8, 12] });
  assert.ok(out.startsWith('Which batch?'), out);
  assert.ok(out.includes('Video 7 is in more than one batch'), out);
  assert.ok(out.indexOf(NEW.name) < out.indexOf(OLD.name), 'newest batch listed first');
  assert.strictEqual(who.outcomeOf('video_cards', out).ok, false, 'an ask is logged as not done');
  // Numbers that are each in one batch only are not ambiguous: 8 from the newest, 12 from the older.
  out = await v.videoCards(deps(), { client: 'Test Client', videos: [8, 12] });
  let body = parse(out);
  assert.deepStrictEqual(body.videos.map((x) => [x.video, x.batch]), [[8, NEW.name], [12, OLD.name]]);
  assert.ok(body.notes.some((n) => n.includes('Video 12 is not in') && n.includes(OLD.name)), 'says 12 came from another batch');
  // A throwaway-looking newest batch while a newer real one exists: asks instead of picking it.
  {
    const THROW = { id: 'b0', name: 'Scratch test batch', status: 'active', purpose: 'calendar', created_at: '2026-08-01T00:00:00Z', footage_folder_url: '', filming_doc_url: '' };
    const REAL = { id: 'b3', name: 'Real Batch Nov', status: 'active', purpose: 'calendar', created_at: '2026-11-01T00:00:00Z', footage_folder_url: '', filming_doc_url: '' };
    const dd = deps();
    dd.batches = async () => [THROW, REAL];
    dd.deliverables = async () => [item('t1', 'b0', 'Video 5'), item('r2', 'b3', 'Video 6')];
    dd.cards = async () => [];
    out = await v.videoCards(dd, { client: 'Test Client', videos: [5] });
    assert.ok(out.startsWith('Which batch?') && out.includes('looks like a test batch') && out.includes(REAL.name) && out.includes(THROW.name), out);
    out = await v.videoCards(dd, { client: 'Test Client', videos: [5], batch: 'Scratch' });
    assert.ok(out.startsWith('Test Client: 1 video card'), out);
  }

  // One batch numbered by SyncView (9, 10) while the team's names run one ahead (Video 10, Video 11).
  {
    const dd = deps({ noFrame: true });
    dd.batches = async () => [NEW];
    dd.deliverables = async () => [item('s9', 'b2', 'Video 9 — Video 10'), item('s10', 'b2', 'Video 10 — Video 11')];
    dd.cards = async () => [];
    const ids = (text) => parse(text).videos.map((x) => [x.video, x.named_video, x.title]);
    out = await v.videoCards(dd, { client: 'Test', videos: [11] });
    assert.deepStrictEqual(ids(out), [[10, 11, 'Video 11']], 'found by the name the team uses');
    assert.ok(!/Not found|videos answer/.test(out), out);
    out = await v.videoCards(dd, { client: 'Test', videos: [10] });
    assert.deepStrictEqual(ids(out), [[10, 11, 'Video 11'], [9, 10, 'Video 10']], 'two videos answer to 10: both are shown');
    assert.ok(parse(out).notes.some((n) => /^2 videos answer to 10 in /.test(n) && n.includes('"Video 10 — Video 11" and "Video 9 — Video 10"') && /ask the person which one/.test(n)), out);
    out = await v.videoCards(dd, { client: 'Test', videos: [10, 11] });
    assert.strictEqual(parse(out).videos.length, 2, 'a video asked for by both its numbers is listed once');
    dd.deliverables = async () => [item('s1', 'b2', 'Video 1 — Video 14, Take 1'), item('s2', 'b2', 'Video 2 — Video 14, Take 2')];
    out = await v.videoCards(dd, { client: 'Test', videos: [14], batch: 'latest' });
    assert.deepStrictEqual(ids(out).map((x) => x[2]), ['Video 14, Take 1', 'Video 14, Take 2'], 'two videos with the same name number: both are shown');
    assert.ok(parse(out).notes.some((n) => /^2 videos answer to 14 in /.test(n)) && !/is also in/.test(out), out);
    dd.deliverables = async () => [item('s9', 'b2', 'Video 9 — Video 10'), item('s10', 'b2', 'Video 10 — Video 11')];
    out = await v.videoCards(dd, { client: 'Test', videos: [40] });
    assert.ok(out.includes('has videos 9, 10, 11.'), out);
  }

  // Video 7 with the batch given: no ask.
  let d = deps();
  out = await v.videoCards(d, { client: 'Test Client', videos: [7, 8], batch: 'latest' });
  assert.ok(out.startsWith('Test Client: 2 video cards from SyncView (read only).'), out);
  assert.strictEqual(who.outcomeOf('video_cards', out).ok, true);
  body = parse(out);
  assert.deepStrictEqual(body.videos.map((x) => [x.video, x.batch]), [[7, NEW.name], [8, NEW.name]]);
  assert.deepStrictEqual(d.calls.frameio, ['https://f.io/abcDEF12'], 'Frame.io asked only for the card that has a Frame.io link');

  const seven = body.videos[0];
  assert.strictEqual(seven.title, 'Morning routine');
  assert.strictEqual(seven.status, 'Tweaks Needed');
  assert.strictEqual(seven.work_item_status, 'tweak');
  assert.strictEqual(seven.brief, 'Script: say hello. Raw footage at 1:33.');
  assert.strictEqual(seven.latest_edit, 'https://f.io/abcDEF12');
  assert.strictEqual(seven.raw_footage, NEW.footage_folder_url);
  assert.strictEqual(seven.filming_doc, NEW.filming_doc_url);
  assert.strictEqual(seven.syncview_card, 'https://syncview.synchrosocial.com/#calendar/testclient/p7');
  assert.strictEqual(seven.synclinear, 'https://syncview.synchrosocial.com/?prod=1&d=d7#production');
  // Notes: card notes and SyncLinear notes merged, the copy shown once, deleted and caption notes left out, oldest first.
  assert.deepStrictEqual(seven.notes.map((n) => n.text), ['Old note', 'Cut the first two seconds', 'Music too loud at the end']);
  assert.deepStrictEqual(seven.notes.map((n) => n.from), ['SyncView card', 'SyncView card', 'SyncLinear']);
  assert.strictEqual(seven.notes[1].who, 'Alex Example');
  assert.strictEqual(seven.notes[1].when, '2026-10-14 10:00 UTC');
  assert.strictEqual(seven.notes[1].tweak, true);
  assert.strictEqual(seven.notes[1].for_client, true);
  // Frame.io: time in the video, replies, done flag.
  assert.strictEqual(seven.frameio_notes[0].time_in_video, '1:15');
  assert.strictEqual(seven.frameio_notes[0].replies[0].text, 'On it');
  assert.strictEqual(seven.frameio_notes[1].who, 'a guest');
  assert.strictEqual(seven.frameio_notes[1].done, true);
  // The edit bot's own Frame comments are not notes; a person's reply under one is.
  assert(!seven.frameio_notes.some((n) => n.text === '[Edit Bot] Done in v2'));
  assert(seven.frameio_notes[2].written_by_edit_bot && seven.frameio_notes[2].replies[0].text === 'Lower the music');
  // Open tweaks: 2 open change requests plus 2 open Frame.io notes (one is a reply to the edit bot's question).
  assert.strictEqual(seven.open_tweaks, 4);
  assert.deepStrictEqual(seven.download, { edit_video: 'https://assets.frame.io/orig.mov', edit_video_small: 'https://assets.frame.io/small.mp4', file_name: 'video7_v3.mov', link_expires: '2026-10-20T12:00:00.000Z' });
  assert.ok(/import_file/.test(body.how_to_download) && /client_filming_plan/.test(body.how_to_download));
  assert.ok(/SAVE AS YOU GO/.test(body.save_to_profile) && /studio_profile_save/.test(body.save_to_profile), "review_notes reminds SyncMate to save approved looks");
  // Video 8 has no edit link yet.
  assert.strictEqual(body.videos[1].latest_edit, null);
  assert.strictEqual(body.videos[1].download, null);

  // A batch asked for by its date: only that batch.
  out = await v.videoCards(deps(), { client: 'Test', videos: [7], batch: '1 Sept' });
  body = parse(out);
  assert.deepStrictEqual(body.videos.map((x) => [x.video, x.title]), [[7, 'Older seven']]);
  // A batch that matches nothing asks which, listing the batches newest first.
  out = await v.videoCards(deps(), { client: 'Test', batch: 'March' });
  assert.ok(out.startsWith('Which batch? "March" matches none.'), out);
  assert.ok(out.indexOf(NEW.name) < out.indexOf(OLD.name));
  assert.strictEqual(who.outcomeOf('video_cards', out).ok, false);
  // A number in a batch's date is a whole number: "2 Dec" used to match every December batch (the 2 in 12, 21, 2026).
  {
    const b = (id, name) => ({ id, name });
    const dec = [b('b12', 'C · 12 Dec 2026'), b('b9b', 'C · 9 Dec 2026'), b('b9a', 'C · 9 Dec 2026'), b('b2', 'C · 2 Dec 2026'), b('b1', 'C · 1 Dec 2026'), b('b7', 'C · 07 Nov 2026')];
    const one = (q) => { const p = v.pickBatches(dec, q); return p.list ? p.list.map((x) => x.id).join() : 'ask ' + p.ask.length + (p.none ? ' none' : ''); };
    assert.deepStrictEqual(['2 Dec', '1 Dec 2026', 'Dec 12th', '7 Nov', '9 Dec', '3 Dec', 'dec'].map(one), ['b2', 'b1', 'b12', 'b7', 'ask 2', 'ask 6 none', 'ask 5']);
    // Two batches with one name: the list shows the id that tells them apart, and the id works as the batch.
    assert.strictEqual(v.batchList(v.pickBatches(dec, '9 Dec').ask), '- C · 9 Dec 2026 (batch: b9b)\n- C · 9 Dec 2026 (batch: b9a)');
    assert.strictEqual(one('b9a'), 'b9a');
    assert.strictEqual(v.batchList([dec[0], dec[3]]), '- C · 12 Dec 2026\n- C · 2 Dec 2026', 'a name of its own needs no id');
  }
  // No videos: the whole newest batch, canceled ones left out, in number order.
  out = await v.videoCards(deps(), { client: 'Test' });
  assert.deepStrictEqual(parse(out).videos.map((x) => x.video), [7, 8]);
  // A number nobody has.
  out = await v.videoCards(deps(), { client: 'Test', videos: [40] });
  assert.ok(out.startsWith('Could not find video 40 for Test Client'), out);
  out = await v.videoCards(deps(), { client: 'Test', videos: [7, 40], batch: 'latest' });
  assert.ok(parse(out).notes.some((n) => n.startsWith('Not found: video 40')));

  // Frame.io failing, or switched off: the rest still answers.
  out = await v.videoCards(deps({ frameFails: true }), { client: 'Test', videos: [7], batch: 'latest' });
  body = parse(out);
  assert.strictEqual(body.videos[0].frameio_problem, 'Frame.io is busy right now. Try again in a minute.');
  assert.strictEqual(body.videos[0].notes.length, 3);
  d = deps();
  out = await v.videoCards(d, { client: 'Test', videos: [7], batch: 'latest', frameio: false });
  assert.strictEqual(d.calls.frameio.length, 0);
  assert.ok(parse(out).notes.some((n) => n.includes('frameio false')));
  out = await v.videoCards(deps({ noFrame: true }), { client: 'Test', videos: [7], batch: 'latest' });
  assert.deepStrictEqual(parse(out).videos[0].frameio_notes, []);

  // Too many videos asked for.
  out = await v.videoCards(deps(), { client: 'Test', videos: Array.from({ length: 31 }, (_, i) => i + 1) });
  assert.ok(out.startsWith('At most 30'), out);

  // Long notes are shortened with a named list, never cut silently (lessons rule 8).
  const huge = { ...CARDS[0], video_tweaks: JSON.stringify(Array.from({ length: 120 }, (_, i) => ({ id: 'h' + i, body: 'x'.repeat(900), author: 'A', is_tweak: true, created_at: '2026-10-14T10:00:00Z' }))) };
  const big = deps();
  big.cards = async () => [huge, CARDS[1]];
  out = await v.videoCards(big, { client: 'Test', videos: [7], batch: 'latest' });
  body = parse(out);
  assert.ok(out.length <= v.MAX_CHARS + 200, 'stays inside the answer limit');
  assert.ok(body.notes.some((n) => n.includes('[cut]') && n.includes('video 7')));

  // Review finding 1: a card is joined only when both links agree.
  {
    const dd = deps();
    // d7 names card p7; a stale card p7old also points back at d7 and comes first.
    const stale = { ...CARDS[0], id: 'p7old', video_status: 'Approved', asset_url: 'https://f.io/STALE999', video_tweaks: '' };
    dd.cards = async () => [stale, ...CARDS];
    dd.deliverables = async () => ITEMS.map((x) => (x.id === 'd7' ? { ...x, card_id: 'p7' } : x));
    let b = parse(await v.videoCards(dd, { client: 'Test', videos: [7], batch: 'latest' }));
    assert.strictEqual(b.videos[0].syncview_card.endsWith('/p7'), true, 'the card the work item names wins over a stale back link');
    assert.strictEqual(b.videos[0].latest_edit, 'https://f.io/abcDEF12');
    assert.strictEqual(b.videos.length, 1, 'the stale card is not shown on its own');
    // card_id names a card that points elsewhere: no card is joined, and it says so.
    dd.deliverables = async () => ITEMS.map((x) => (x.id === 'd7' ? { ...x, card_id: 'p8' } : x));
    b = parse(await v.videoCards(dd, { client: 'Test', videos: [7], batch: 'latest' }));
    assert.strictEqual(b.videos[0].syncview_card, null);
    assert.strictEqual(b.videos[0].latest_edit, null);
    assert.ok(/do not point at each other/.test(b.videos[0].card_problem));
    assert.strictEqual(b.videos[0].brief, 'Script: say hello. Raw footage at 1:33.', 'the work item itself still answers');
    // No card_id and two cards pointing back: none is picked (no reliance on row order).
    dd.deliverables = async () => ITEMS;
    b = parse(await v.videoCards(dd, { client: 'Test', videos: [7], batch: 'latest' }));
    assert.strictEqual(b.videos[0].syncview_card, null);
    assert.ok(/More than one Calendar card/.test(b.videos[0].card_problem));
  }

  // Review finding 2: legacy flags. A note in a *_tweaks column is a change
  // request even with is_tweak false or missing; resolved / resolved_at / "true" mean done.
  {
    const notes = v.cardNotes({ video_tweaks: JSON.stringify([
      { id: 'a', body: 'no flag', created_at: '2026-10-01T00:00:00Z' },
      { id: 'b', body: 'stale false', is_tweak: false, created_at: '2026-10-02T00:00:00Z' },
      { id: 'c', body: 'resolved flag', resolved: true, created_at: '2026-10-03T00:00:00Z' },
      { id: 'd', body: 'resolved at', resolved_at: '2026-10-04T00:00:00Z', created_at: '2026-10-03T00:00:00Z' },
      { id: 'e', body: 'string done', done: 'true', created_at: '2026-10-03T00:00:00Z' },
      { id: 'f', body: 'graphic note', component: 'graphic', created_at: '2026-10-03T00:00:00Z' },
    ]) });
    assert.deepStrictEqual(notes.map((n) => [n.id, n.tweak, n.done]), [['a', true, false], ['b', true, false], ['c', true, true], ['d', true, true], ['e', true, true]]);
    const dd = deps({ noFrame: true });
    dd.cards = async () => [{ ...CARDS[0], video_tweaks: JSON.stringify([{ id: 'a', body: 'no flag' }, { id: 'c', body: 'resolved', resolved: 1 }]) }, CARDS[1]];
    dd.comments = async () => [];
    const b = parse(await v.videoCards(dd, { client: 'Test', videos: [7], batch: 'latest' }));
    assert.strictEqual(b.videos[0].open_tweaks, 1);
  }

  // Review finding 3: plain text in the column is an older single note, not nothing.
  {
    const legacy = v.cardNotes({ video_tweaks: '', tweaks: 'Make the intro faster' });
    assert.strictEqual(legacy.length, 1);
    assert.strictEqual(legacy[0].text, 'Make the intro faster');
    assert.strictEqual(legacy[0].tweak, true);
    assert.strictEqual(legacy[0].done, false);
    assert.strictEqual(legacy[0].legacy_text, true);
    assert.strictEqual(legacy[0].who, v.LEGACY_AUTHOR);
    assert.strictEqual(v.cardNotes({ video_tweaks: '[not json' })[0].text, '[not json', 'unreadable JSON is kept as text too');
    assert.deepStrictEqual(v.cardNotes({ video_tweaks: '', tweaks: '' }), []);
  }

  // Review finding 4: every tombstone shape hides the note.
  {
    const notes = v.cardNotes({ video_tweaks: JSON.stringify([
      { id: 'a', body: 'gone 1', is_deleted: true },
      { id: 'b', body: 'gone 2', deleted_at: '2026-10-01T00:00:00Z' },
      { id: 'c', body: 'gone 3', deleted: 'yes' },
      { id: 'd', body: 'gone 4', hidden: 1 },
      { id: 'e', body: 'kept', deleted: false, is_deleted: 0 },
    ]) });
    assert.deepStrictEqual(notes.map((n) => n.id), ['e']);
  }
  // The rules above are the feedback reader's; fail loudly if that reader changes them.
  {
    const fb = fs.readFileSync(path.join(root, 'supabase', 'functions', 'production-comments', 'feedback.mjs'), 'utf8');
    assert.ok(fb.includes("const deleted = truthy(raw.deleted) || truthy(raw.is_deleted) || !!clean(raw.deleted_at);"), 'feedback.mjs tombstone rule unchanged');
    assert.ok(fb.includes("const resolved = truthy(raw.done) || truthy(raw.resolved) || !!clean(raw.resolved_at);"), 'feedback.mjs done rule unchanged');
    assert.ok(fb.includes("raw.is_tweak === true || /_tweaks$/.test(field) ? true"), 'feedback.mjs tweak rule unchanged');
    assert.ok(fb.includes("['true', '1', 'yes'].includes(clean(value).toLowerCase())"), 'feedback.mjs truthy rule unchanged');
  }

  // Review finding 5: a cut Frame.io list says so.
  {
    const dd = deps();
    dd.frameio = async () => ({ ...FRAME, comments_truncated: true });
    const b = parse(await v.videoCards(dd, { client: 'Test', videos: [7], batch: 'latest' }));
    assert.ok(/more than 3 Frame\.io notes; only the first 3 are listed/.test(b.videos[0].frameio_problem), b.videos[0].frameio_problem);
  }

  // studio_action: one tool, "review_notes" is its first action and answers what videoCards answers.
  const sa = await import(path.join(dir, 'studioaction.mjs'));
  assert.deepStrictEqual(sa.ACTION_NAMES, ['review_notes', 'hook_brief', 'watch_order', 'calendar_summary', 'calendar_read', 'client_slack', 'calendar_move', 'calendar_caption', 'calendar_placeholder', 'calendar_day_label', 'calendar_trial_only', 'change_history', 'work_items', 'card_edit', 'graphic_bot_queue', 'graphic_bot_claim', 'graphic_bot_finish', 'edit_bot_queue', 'edit_bot_claim', 'edit_bot_finish', 'edit_bot_ask', 'review_decide', 'pizarra_list', 'pizarra_get', 'pizarra_save', 'pizarra_upload_link', 'pizarra_upload', 'pizarra_image', 'graphic_kit', 'graphic_kit_save', 'graphic_kit_history', 'graphic_kit_undo', 'review_queue', 'plan_log', 'plan_log_report', 'save_gaps', 'guide_save', 'guide_history', 'tool_save', 'tool_history', 'tool_undo', 'tool_list', 'tool_get', 'trial_reels', 'request_trials', 'trial_requests', 'trial_runner', 'sound_bank', 'frame_comment', 'frame_upload_test', 'frame_plan', 'frame_upload', 'look_learned', 'frame_version', 'frame_finish', 'make_music', 'watch_video', 'vidiq', 'checkin_install', 'checkin', 'checkin_decline', 'checkin_report', 'vault_everything', 'vault_list', 'vault_save', 'vault_read', 'vault_upload_link', 'vault_download_link', 'vault_link_videos', 'vault_unlink_videos', 'vault_delete', 'vault_usage', 'storage_report']);
  const saDeps = { reviewNotes: () => deps() };
  const direct = await v.videoCards(deps(), { client: 'Test', videos: [7, 8], batch: 'latest' });
  assert.strictEqual(await sa.studioAction(saDeps, 'review_notes', { client: 'Test', videos: [7, 8], batch: 'latest' }), direct);
  assert.strictEqual(await sa.studioAction(saDeps, 'Review notes', JSON.stringify({ client: 'Test', videos: [7, 8], batch: 'latest' })), direct, 'loose action name and JSON-text args');
  let reply = await sa.studioAction(saDeps, 'make_coffee', {});
  assert.ok(reply.startsWith('Unknown studio action "make_coffee". Studio actions:\n- review_notes: '), reply);
  assert.ok(/args: client \(/.test(reply), 'lists the args in plain words');
  assert.strictEqual(who.outcomeOf('studio_action', reply).ok, false, 'an unknown action is logged as not done');
  reply = await sa.studioAction(saDeps, '', {});
  assert.ok(reply.startsWith('Give an action.'), reply);
  assert.strictEqual(who.outcomeOf('studio_action', reply).ok, false);
  assert.ok(sa.TOOL_DESCRIPTION.includes('review_notes') && /New studio features are added here as actions/.test(sa.TOOL_DESCRIPTION));
  assert.ok((await sa.studioAction(saDeps, 'constructor', {})).startsWith('Unknown studio action'), 'no prototype keys as actions');
  // The activity row names the action and finds the client inside args.
  const row = who.activityRow({ member: 'Pat', tool: 'studio_action', args: { action: 'Review notes', args: { client: 'Test Client' }, summary: 'tweaks for 7 and 8' }, ok: true });
  assert.strictEqual(row.tool, 'studio_action');
  assert.strictEqual(row.summary, '[review_notes] tweaks for 7 and 8');
  assert.strictEqual(row.client, 'Test Client');
  assert.strictEqual(who.activityRow({ member: 'Pat', tool: 'studio_action', args: {}, ok: false }).summary, '[no action]');
  assert.strictEqual(who.activityRow({ member: 'Pat', tool: 'client_brain', args: { summary: 'x' }, ok: true }).summary, 'x', 'other tools unchanged');

  // The database returns at most 1000 rows a request: every page is read, so a client with
  // thousands of cards still has its cards found (the bug: Video 1 to 4 of the test client).
  {
    const all = Array.from({ length: 2500 }, (_, i) => ({ id: 'c' + String(i).padStart(5, '0') }));
    let calls = 0;
    const ok = await v.readAllPages(async (from, to) => { calls++; return { data: all.slice(from, Math.min(to + 1, from + 1000)), error: null }; });
    assert.strictEqual(ok.data.length, 2500, 'all 2500 rows read');
    assert.strictEqual(calls, 3, 'three pages');
    calls = 0;
    const exact = await v.readAllPages(async (from, to) => { calls++; return { data: all.slice(from, to + 1).slice(0, from >= 2000 ? 0 : 1000).slice(0, 1000), error: null }; });
    assert.strictEqual(exact.data.length, 2000, 'a full last page is followed by an empty one');
    const bad = await v.readAllPages(async (from) => (from === 0 ? { data: all.slice(0, 1000), error: null } : { data: null, error: { message: 'boom' } }));
    assert.strictEqual(bad.data, null, 'an error on any page is an error');
    assert.strictEqual(bad.error.message, 'boom');
    const index2 = read('index.ts');
    assert.ok(!/\.limit\(5000\)/.test(index2.slice(index2.indexOf('function videoCardDeps()'), index2.indexOf('// One fp_settings value'))), 'no silent 1000 row cut in the review_notes reads');
  }

  // Wiring: studio_action is listed and routed, video_cards is not a tool, read only, and reuses the Frame.io lookup.
  const index = read('index.ts');
  assert.ok(/name: "studio_action"/.test(index), 'tool listed');
  assert.ok(!/name: "video_cards"/.test(index), 'no separate video_cards tool');
  assert.ok(/if \(name === "studio_action"\) return await withPendingSaveNote\(member, args, await withActionCard\(db\(\), args, await studioAction\(\{ hookBrief: hookBriefDeps, reviewNotes: videoCardDeps, calendar: calendarDeps, calendarRead: \(\) => calendarReadDeps\(member, isTeamLink\(member\), \(\) => frameAccessFor\(member, args\.who, passOf\)\), slackRead: \(\) => slackReadDeps\(member, args\.who\), calendarEdit: \(\) => calendarEditDeps\(member, isTeamLink\(member\), args\.who, \(\) => frameAccessFor\(member, args\.who, passOf\)\), calendarMarks: \(\) => calendarMarksDeps\(member, isTeamLink\(member\), args\.who, \(\) => frameAccessFor\(member, args\.who, passOf\)\), calendarTrial: \(\) => calendarTrialDeps\(member, isTeamLink\(member\), args\.who, \(\) => frameAccessFor\(member, args\.who, passOf\)\), watchOrder: watchOrderDeps, changes: \(\) => changeHistoryDeps\(\(\) => frameAccessFor\(member, args\.who, passOf\)\), cardEdit: \(\) => cardEditDeps\(member, args\.who, \(\) => frameAccessFor\(member, args\.who, passOf\)\), frameWrite: \(\) => frameWriteDeps\(member, isTeamLink\(member\), \(\) => frameAccessFor\(member, args\.who, passOf\)\), sounds: \(\) => soundDeps\(\), queue: \(\) => reviewQueueDeps\(member, isTeamLink\(member\), \(\) => frameAccessFor\(member, args\.who, passOf\)\), gaps: \(\) => saveGapsDeps\(member, isTeamLink\(member\)\), reviewDecide: \(\) => reviewDecideDeps\(member\), graphicBot: \(\) => graphicBotDeps\(\), editBot: editBotDeps, graphicKit: \(\) => graphicKitDeps\(\), pizarra: \(\) => pizarraDeps\(member, author\), tools: \(\) => sharedToolDeps\(author\), guides: \(\) => guideSaveDeps\(\), checkins: \(a: JsonMap\) => checkinDeps\(callerName\(member, args\.who, a\?\.name\), args\.summary\), trials: \(\) => trialDeps\(author, member, isTeamLink\(member\)\), trialRequests: \(\) => trialRequestDeps\(author\), watch: \(\) => watchDeps\(author\), vidiq: \(\) => vidiqDeps\(author\), music: \(\) => musicDeps\(author\), vault: \(\) => vaultDeps\(passOf, args\.who, member\), storage: \(\) => storageDeps\(\), looks: \(\) => lookDeps\(author\) \}, args\.action, args\.args\)\)\)/.test(index), 'tool routed');
  assert.ok(/from "\.\.\/frameio-view\/logic\.mjs"/.test(index), 'reuses the Watch here Frame.io lookup');
  const depsSrc = index.slice(index.indexOf('function videoCardDeps()'), index.indexOf('// One fp_settings value'));
  assert.ok(depsSrc.length > 100);
  assert.ok(!/\.(insert|update|upsert|delete|rpc)\(/.test(depsSrc), 'video_cards deps never write');
  for (const f of ['videocards.mjs', 'studioaction.mjs']) assert.ok(!/\b(insert|upsert)\(|\.delete\(/.test(read(f)), f + ' never writes');
  assert.ok(who.FAILURE_OPENINGS.includes('Which batch?'));

  // post_id finds one card whatever its batch name or number.
  out = await v.videoCards(deps(), { client: 'Test Client', post_id: 'p8', frameio: false });
  assert.ok(/Video 8/.test(out) && !/Video 7 /.test(out), 'post_id returns only that card');
  assert.ok(!/Which batch/.test(out), 'post_id never asks which batch');
  out = await v.videoCards(deps(), { client: 'Test Client', post_id: 'nope' });
  assert.ok(/No card with post_id nope/.test(out), 'an unknown post_id is said plainly');
  assert.ok(/post_id/.test(read('studioaction.mjs')), 'the action lists post_id');

  console.log('higgsfield-video-cards: ok');
})().catch((e) => { console.error(e); process.exit(1); });

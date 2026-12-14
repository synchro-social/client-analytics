#!/usr/bin/env node
// studio_action "review_decide" (reviewdecide.mjs): the review bot's saves. Offline: every write is mocked.
'use strict';
const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');
const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

(async () => {
  const { reviewDecide } = await import(pathToFileURL(path.join(dir, 'reviewdecide.mjs')).href);
  const { studioAction } = await import(pathToFileURL(path.join(dir, 'studioaction.mjs')).href);
  const make = (over = {}) => {
    const st = { status: 'alfred_review', kind: 'video', posts: [], reads: 0 };
    const deps = {
      allowed: async () => true,
      id: () => 'abcd1234', now: () => 1790000000000,
      item: async () => { st.reads++; return { id: 'd1', kind: st.kind, status: st.status, client_slug: 'x', card_id: 'c1' }; },
      post: async (b) => {
        st.posts.push(b);
        if (b.operation === 'status') st.status = b.status;
        return { status: 200, json: { ok: true, native_committed: true } };
      },
      ...over,
    };
    return { st, deps };
  };

  // not switched on: nothing read, nothing written
  let m = make({ allowed: async () => false });
  let r = await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'approve' });
  assert.strictEqual(r.saved, false); assert(/Not allowed/.test(r.error)); assert.strictEqual(m.st.posts.length, 0);

  // bad input
  m = make();
  assert(/deliverable_id/.test((await reviewDecide(m.deps, { decision: 'approve' })).error));
  assert(/decision must be/.test((await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'scrap' })).error));
  assert(/needs text/.test((await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'ask_change' })).error));
  assert(/longer than/.test((await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'comment', text: 'x'.repeat(2001) })).error));
  assert.strictEqual(m.st.posts.length, 0);

  // approve: one status write to kasper_approval, read back
  m = make();
  r = await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'approve' });
  assert.deepStrictEqual([r.saved, r.card_state], [true, 'kasper_approval']);
  assert.strictEqual(m.st.posts.length, 1);
  assert.deepStrictEqual([m.st.posts[0].operation, m.st.posts[0].entity, m.st.posts[0].surface, m.st.posts[0].status], ['status', 'deliverable', 'calendar', 'kasper_approval']);

  // every write names the status it expects, so a card moved meanwhile is refused by the server, not overwritten
  m = make();
  await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'ask_change', text: 'x' });
  assert(m.st.posts.every((p) => p.expected_status === 'alfred_review'));

  // the card moved on after our committed write: still saved
  m = make();
  const base2 = m.deps.post;
  m.deps.post = async (b) => { const r0 = await base2(b); if (b.operation === 'status') m.st.status = 'client_approval'; return r0; };
  r = await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'approve' });
  assert(r.saved && r.card_state === 'client_approval');

  // not at Alfred Review (someone moved it): refused, nothing written
  m = make(); m.st.status = 'kasper_approval';
  r = await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'approve' });
  assert(!r.saved && /not at Alfred Review/.test(r.error) && m.st.posts.length === 0);

  // a retry of an approve that landed, after the card moved on further, still reaches the server (it replays)
  m = make(); m.st.status = 'client_approval';
  r = await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'approve', request_id: 't' + (1790000000000 - 1000).toString(36) + '-abcd1234' });
  assert(m.st.posts.length === 1);

  // only video items
  m = make(); m.st.kind = 'description';
  assert(/Only video and thumbnail/.test((await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'approve' })).error));

  // ask_change: the tweak note first, then the status to tweak
  m = make();
  r = await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'ask_change', text: 'Cut the first 2 seconds', });
  assert(r.saved && r.card_state === 'tweak');
  const rid = r.request_id; assert(/^t[0-9a-z]+-abcd1234$/.test(rid));
  assert.deepStrictEqual(m.st.posts.map((p) => p.operation), ['comment', 'status']);
  assert.strictEqual(m.st.posts[0].comment.is_tweak, true);
  assert.strictEqual(m.st.posts[0].comment.audience, 'internal');
  assert(m.st.posts[0].comment.body.endsWith('Cut the first 2 seconds'));
  assert.strictEqual(m.st.posts[0].request_id, `mcp-review-${rid}-note`);
  assert.strictEqual(m.st.posts[1].request_id, `mcp-review-${rid}-status`);
  // both writes carry the SAME source time, derived from the id, so a retry is byte-identical
  assert.strictEqual(m.st.posts[0].source_edited_at, m.st.posts[1].source_edited_at);
  const firstPosts = JSON.stringify(m.st.posts);
  // retry after success with the same id: the video is already at tweak, the replay goes through and is identical
  m.st.posts.length = 0;
  const again = await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'ask_change', text: 'Cut the first 2 seconds', request_id: rid });
  assert(again.saved && again.request_id === rid);
  assert.strictEqual(JSON.stringify(m.st.posts), firstPosts);
  // a made-up id is refused, never swapped for a new one (that would post the note twice)
  for (const bad of ['r1', 'tzzzzzzzzzzzz-abcd', 't1-abcd1234', 'tzz-abcd1234']) {
    const e = await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'ask_change', text: 'x', request_id: bad });
    assert(!e.saved && /request_id must be/.test(e.error), bad);
  }
  // a time in the future is refused too
  assert(/request_id must be/.test((await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'comment', text: 'x', request_id: 't' + (1790000000000 + 3600000).toString(36) + '-abcd1234' })).error));

  // comment: a note only, no status write, is_tweak false
  m = make();
  r = await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'comment', text: 'Looks fine to me' });
  assert(r.saved && m.st.posts.length === 1 && m.st.posts[0].comment.is_tweak === false);

  // the note fails: nothing moved, says so
  m = make({ post: async () => ({ status: 503, json: { ok: false, error: 'authority_unavailable' } }) });
  r = await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'ask_change', text: 'x' });
  assert(!r.saved && r.failed_step === 'note' && /authority_unavailable/.test(r.error) && /same request_id/.test(r.retry) && r.request_id);

  // the note lands, the status does not: the answer says the note was saved
  m = make();
  const ok = m.deps.post;
  m.deps.post = async (b) => b.operation === 'status' ? { status: 500, json: { ok: false, error: 'boom' } } : ok(b);
  r = await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'ask_change', text: 'x' });
  assert(!r.saved && r.failed_step === 'status' && /note was saved/.test(r.card_state));

  // answered OK but not committed: not saved
  m = make({ post: async () => ({ status: 200, json: { ok: true } }) });
  r = await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'comment', text: 'hi' });
  assert(!r.saved && r.failed_step === 'note');

  // a write that throws (network) is a clean failure
  m = make({ post: async () => { throw new Error('fetch failed'); } });
  r = await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'approve' });
  assert(!r.saved && r.failed_step === 'status' && /fetch failed/.test(r.error));

  // answered OK but the read back disagrees: not reported as saved
  m = make({ post: async () => ({ status: 200, json: { ok: true, native_committed: true } }) });
  r = await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'approve' });
  assert(!r.saved && r.failed_step === 'read_back');


  // ---- the card path: captions, titles, parts with no work item ---------------------------------------------------
  const cardMake = (over = {}, cardOver = {}) => {
    const st = { card: { id: 'c1', client: 'x', status: 'In Progress', name: 'A title', video_status: 'Client Approval', graphic_status: 'Client Approval', caption_status: 'Alfred Review', title_status: '', caption: 'Hello', caption_alt: '', asset_url: 'v', thumbnail_url: 't', caption_tweaks: '', client_caption_approved_at: '', kasper_approved_at: '', updated_at: '2026-12-09T10:00:00Z', video_deliverable_id: '', graphic_deliverable_id: '', ...cardOver }, writes: [] };
    const base = make(over);
    base.deps.card = async () => st.card;
    base.deps.writeCard = async (b) => { st.writes.push(b); Object.assign(st.card, b.post); return { status: 200, json: { ok: true } }; };
    return { st, deps: base.deps, wi: base.st };
  };
  let c = cardMake();
  r = await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'approve' });
  assert(r.saved && r.card_state === 'Kasper Approval' && r.part === 'caption');
  assert.strictEqual(c.st.writes.length, 1);
  assert.strictEqual(c.st.writes[0].comments_base_at, '2026-12-09T10:00:00Z');
  assert.strictEqual(c.st.writes[0].post.caption_status, 'Kasper Approval');
  assert.strictEqual(c.st.writes[0].post.status, 'Kasper Approval');   // overall: lowest of Client Approval, Client Approval, Kasper Approval
  assert.deepStrictEqual(Object.keys(c.st.writes[0].post).sort(), ['caption_status', 'id', 'status']);
  // the work-item path is untouched by a card-only part
  assert.strictEqual(c.wi.posts.length, 0);

  // ask_change: a tweak in caption_tweaks with a round, status Tweaks Needed, overall Tweaks Needed, stale client stamp cleared
  c = cardMake({}, { client_caption_approved_at: '2026-12-01T00:00:00Z' });
  r = await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'ask_change', text: 'Shorten it' });
  assert(r.saved && r.card_state === 'Tweaks Needed');
  const w = c.st.writes[0].post;
  assert.strictEqual(w.status, 'Tweaks Needed'); assert.strictEqual(w.client_caption_approved_at, '');
  const list = JSON.parse(w.caption_tweaks);
  assert.strictEqual(list.length, 1); assert.strictEqual(list[0].is_tweak, true); assert.strictEqual(list[0].round, 1);
  assert.strictEqual(list[0].audience, 'internal'); assert(list[0].body.endsWith('Shorten it'));
  assert.strictEqual(list[0].created_at, list[0].updated_at);
  // existing notes are kept and the round counts on
  c = cardMake({}, { caption_tweaks: JSON.stringify([{ id: 'old', is_tweak: true, body: 'earlier', created_at: 'a', updated_at: 'a' }]) });
  await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'ask_change', text: 'Again' });
  const l2 = JSON.parse(c.st.writes[0].post.caption_tweaks);
  assert.deepStrictEqual([l2.length, l2[0].id, l2[1].round], [2, 'old', 2]);

  // comment: a note only, no status fields
  c = cardMake();
  r = await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'comment', text: 'Nice' });
  assert(r.saved && !('caption_status' in c.st.writes[0].post) && !('status' in c.st.writes[0].post));
  assert.strictEqual(JSON.parse(c.st.writes[0].post.caption_tweaks)[0].is_tweak, false);

  // title never feeds the overall status
  c = cardMake({}, { title_status: 'Alfred Review' });
  r = await reviewDecide(c.deps, { card_id: 'c1', part: 'title', decision: 'approve' });
  assert(r.saved && !('status' in c.st.writes[0].post) && c.st.writes[0].post.title_status === 'Kasper Approval');

  // refusals: not at Alfred Review, archived, nothing to review, bad part, unknown card
  c = cardMake({}, { caption_status: 'Kasper Approval' });
  assert(/not at Alfred Review/.test((await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'approve' })).error) && c.st.writes.length === 0);
  c = cardMake({}, { status: 'Archived' });
  assert(/archived/.test((await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'approve' })).error));
  c = cardMake({}, { caption: '', caption_alt: '' });
  assert(/nothing to review/.test((await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'approve' })).error));
  assert(/part must be/.test((await reviewDecide(c.deps, { card_id: 'c1', part: 'music', decision: 'approve' })).error));
  c = cardMake(); c.deps.card = async () => null;
  assert(/No calendar card/.test((await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'approve' })).error));

  // a part with a work item goes the work-item way (production-write), never the card writer
  c = cardMake({}, { video_status: 'Alfred Review', video_deliverable_id: 'd1' });
  r = await reviewDecide(c.deps, { card_id: 'c1', part: 'video', decision: 'approve' });
  assert(r.saved && c.st.writes.length === 0 && c.wi.posts.length === 1 && c.wi.posts[0].entity === 'deliverable');
  // a thumbnail work item writes component graphic
  c = cardMake({}, { graphic_deliverable_id: 'd1' }); c.wi.kind = 'thumbnail';
  await reviewDecide(c.deps, { card_id: 'c1', part: 'thumbnail', decision: 'comment', text: 'ok' });
  assert.strictEqual(c.wi.posts[0].comment.component, 'graphic');

  // the card writer refuses (conflict): not saved, says so, retry hint
  c = cardMake(); c.deps.writeCard = async () => ({ status: 200, json: { ok: false, conflict: true, error: 'Not saved: someone else updated this card' } });
  r = await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'approve' });
  assert(!r.saved && r.failed_step === 'card' && /someone else/.test(r.error) && r.request_id);

  // retry of a comment/ask_change with the same id does not add the note twice
  c = cardMake();
  r = await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'ask_change', text: 'Shorten it' });
  const rid2 = r.request_id;
  const again2 = await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'ask_change', text: 'Shorten it', request_id: rid2 });
  assert(again2.saved && JSON.parse(c.st.card.caption_tweaks).length === 1);

  // a retry after the card moved on past the target is refused, never overwritten
  c = cardMake();
  r = await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'approve' });
  c.st.card.caption_status = 'Client Approval'; c.st.writes.length = 0;
  const lost = await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'approve', request_id: r.request_id });
  assert(!lost.saved && /Your earlier try may have saved/.test(lost.error) && c.st.writes.length === 0);
  // a retry of an approve that already landed writes nothing and says saved
  c = cardMake();
  r = await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'approve' });
  c.st.writes.length = 0;
  const same = await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'approve', request_id: r.request_id });
  assert(same.saved && c.st.writes.length === 0);
  // a retry of an ask_change whose status landed but whose note did not: sends the note only
  c = cardMake({}, { caption_status: 'Tweaks Needed' });
  const rid3 = 't' + (1790000000000 - 1000).toString(36) + '-abcd1234';
  r = await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'ask_change', text: 'Shorten it', request_id: rid3 });
  assert(r.saved && !('caption_status' in c.st.writes[0].post) && JSON.parse(c.st.writes[0].post.caption_tweaks).length === 1);
  // a comment retry still works after the card moved on (a comment never changes the status; its id dedups)
  c = cardMake();
  r = await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'comment', text: 'Nice' });
  c.st.card.caption_status = 'Client Approval';
  const cr = await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'comment', text: 'Nice', request_id: r.request_id });
  assert(cr.saved && JSON.parse(c.st.card.caption_tweaks).length === 1);
  // ask_change cancels an earlier approved-after-tweaks flag
  c = cardMake({}, { kasper_approved_after_tweaks: 'caption' });
  await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'ask_change', text: 'x' });
  assert.strictEqual(c.st.writes[0].post.kasper_approved_after_tweaks, '');
  // the note must be on the card after the write, or it is not reported as saved
  c = cardMake(); c.deps.writeCard = async () => ({ status: 200, json: { ok: true } });
  r = await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'comment', text: 'hi' });
  assert(!r.saved && r.failed_step === 'read_back');

  // wrote OK but the card still reads Alfred Review: not reported as saved
  c = cardMake(); c.deps.writeCard = async () => ({ status: 200, json: { ok: true } });
  r = await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'approve' });
  assert(!r.saved && r.failed_step === 'read_back');

  // ---- stage "kasper": parts waiting at Kasper Approval (a second switch, never the team link) ---------------------
  // not switched on for Kasper Approval (no allowedKasper, or it says no): nothing read, nothing written, Alfred stage unchanged
  m = make(); m.st.status = 'kasper_approval';
  r = await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'approve', stage: 'kasper' });
  assert(!r.saved && /Kasper Approval/.test(r.error) && m.st.posts.length === 0 && m.st.reads === 0);
  m = make({ allowedKasper: async () => false }); m.st.status = 'kasper_approval';
  r = await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'approve', stage: 'kasper' });
  assert(!r.saved && m.st.posts.length === 0);
  // the base switch still comes first
  m = make({ allowed: async () => false, allowedKasper: async () => true }); m.st.status = 'kasper_approval';
  assert(/Not allowed/.test((await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'approve', stage: 'kasper' })).error) && m.st.posts.length === 0);
  // an unknown stage is refused
  m = make({ allowedKasper: async () => true });
  assert(/stage must be/.test((await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'approve', stage: 'client' })).error));
  // with the default stage a part at Kasper Approval is still refused, as before
  m = make({ allowedKasper: async () => true }); m.st.status = 'kasper_approval';
  assert(/not at Alfred Review/.test((await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'approve' })).error) && m.st.posts.length === 0);
  // and a part at Alfred Review is refused by the Kasper stage
  m = make({ allowedKasper: async () => true });
  assert(/not at Kasper Approval/.test((await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'approve', stage: 'kasper' })).error) && m.st.posts.length === 0);

  // work item approve: kasper_approval -> client_approval, expected status named, read back, sign-off stamped on the card
  const kmake = (cardOver = {}) => {
    const k = cardMake({ allowedKasper: async () => true }, { video_status: 'Kasper Approval', ...cardOver });
    k.wi.status = 'kasper_approval';
    return k;
  };
  c = kmake();
  r = await reviewDecide(c.deps, { deliverable_id: 'd1', decision: 'approve', stage: 'kasper' });
  assert(r.saved && r.card_state === 'client_approval' && r.kasper_signoff === 'stamped');
  assert.deepStrictEqual([c.wi.posts[0].status, c.wi.posts[0].expected_status], ['client_approval', 'kasper_approval']);
  assert.deepStrictEqual(Object.keys(c.st.writes[0].post).sort(), ['id', 'kasper_approved_at']);
  // an existing sign-off date is kept
  c = kmake({ kasper_approved_at: '2026-12-01T00:00:00Z' });
  r = await reviewDecide(c.deps, { deliverable_id: 'd1', decision: 'approve', stage: 'kasper' });
  assert(r.saved && r.kasper_signoff === 'already stamped' && c.st.writes.length === 0);
  // a sign-off that cannot be written is reported, the approval stands
  c = kmake(); c.deps.writeCard = async () => ({ status: 200, json: { ok: false, conflict: true, error: 'changed' } });
  r = await reviewDecide(c.deps, { deliverable_id: 'd1', decision: 'approve', stage: 'kasper' });
  assert(r.saved && /^not stamped/.test(r.kasper_signoff));
  // ask_change: note first, then tweak; no sign-off stamp
  c = kmake();
  r = await reviewDecide(c.deps, { deliverable_id: 'd1', decision: 'ask_change', text: 'Fix the ending', stage: 'kasper' });
  assert(r.saved && r.card_state === 'tweak' && !('kasper_signoff' in r) && c.st.writes.length === 0);
  assert.deepStrictEqual(c.wi.posts.map((p) => p.operation), ['comment', 'status']);
  assert(c.wi.posts.every((p) => p.expected_status === 'kasper_approval'));
  assert(c.wi.posts[0].comment.body.startsWith('[Review bot] ') && c.wi.posts[0].comment.is_tweak === true);
  // comment: a note only, card stays at Kasper Approval
  c = kmake();
  r = await reviewDecide(c.deps, { deliverable_id: 'd1', decision: 'comment', text: 'Question', stage: 'kasper' });
  assert(r.saved && r.card_state === 'kasper_approval' && c.wi.posts.length === 1 && c.wi.posts[0].comment.is_tweak === false);
  // the card did not move: read_back fails
  c = kmake(); c.deps.post = async () => ({ status: 200, json: { ok: true, native_committed: true } });
  r = await reviewDecide(c.deps, { deliverable_id: 'd1', decision: 'approve', stage: 'kasper' });
  assert(!r.saved && r.failed_step === 'read_back');

  // card path (caption): Kasper Approval -> Client Approval with the sign-off date, overall status rolled up
  const kcard = (cardOver = {}) => cardMake({ allowedKasper: async () => true }, { caption_status: 'Kasper Approval', ...cardOver });
  c = kcard();
  r = await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'approve', stage: 'kasper' });
  assert(r.saved && r.card_state === 'Client Approval');
  assert.strictEqual(c.st.writes[0].post.caption_status, 'Client Approval');
  assert.strictEqual(c.st.writes[0].post.status, 'Client Approval');
  assert(c.st.writes[0].post.kasper_approved_at && /^2026|^20/.test(c.st.writes[0].post.kasper_approved_at));
  // an existing sign-off date is not overwritten
  c = kcard({ kasper_approved_at: '2026-12-01T00:00:00Z' });
  await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'approve', stage: 'kasper' });
  assert(!('kasper_approved_at' in c.st.writes[0].post));
  // ask_change: Tweaks Needed with a round, the sign-off cleared as the page does
  c = kcard({ kasper_approved_at: '2026-12-01T00:00:00Z', video_status: 'Tweaks Needed', graphic_status: 'Tweaks Needed' });
  r = await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'ask_change', text: 'Shorter', stage: 'kasper' });
  assert(r.saved && r.card_state === 'Tweaks Needed' && c.st.writes[0].post.kasper_approved_at === '');
  assert.strictEqual(JSON.parse(c.st.writes[0].post.caption_tweaks)[0].round, 1);
  // refusals: the part is at Alfred Review, and the team-link style "not allowed" never reaches the card
  c = cardMake({ allowedKasper: async () => true });
  assert(/not at Kasper Approval/.test((await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'approve', stage: 'kasper' })).error) && c.st.writes.length === 0);
  c = cardMake();
  assert(/not switched on for decisions at Kasper Approval/.test((await reviewDecide(c.deps, { card_id: 'c1', part: 'caption', decision: 'approve', stage: 'kasper' })).error) && c.st.writes.length === 0);
  // a linked part keeps its stage when it is sent the work-item way
  c = kmake({ video_deliverable_id: 'd1' });
  r = await reviewDecide(c.deps, { card_id: 'c1', part: 'video', decision: 'approve', stage: 'kasper' });
  assert(r.saved && c.wi.posts[0].status === 'client_approval');

  // studio_action passes the stage through
  m = make({ allowedKasper: async () => true }); m.st.status = 'kasper_approval';
  assert(/"saved": true/.test(await studioAction({ reviewDecide: () => m.deps }, 'review_decide', { deliverable_id: 'd1', decision: 'approve', stage: 'kasper' })));

  // reachable through studio_action
  m = make();
  const out = await studioAction({ reviewDecide: () => m.deps }, 'review_decide', { deliverable_id: 'd1', decision: 'approve' });
  assert(/"saved": true/.test(out));
  console.log('higgsfield-review-decide: ok');
})().catch((e) => { console.error(e); process.exit(1); });

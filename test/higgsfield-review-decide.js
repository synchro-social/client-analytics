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
  m = make(); m.st.kind = 'thumbnail';
  assert(/Only video/.test((await reviewDecide(m.deps, { deliverable_id: 'd1', decision: 'approve' })).error));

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

  // reachable through studio_action
  m = make();
  const out = await studioAction({ reviewDecide: () => m.deps }, 'review_decide', { deliverable_id: 'd1', decision: 'approve' });
  assert(/"saved": true/.test(out));
  console.log('higgsfield-review-decide: ok');
})().catch((e) => { console.error(e); process.exit(1); });

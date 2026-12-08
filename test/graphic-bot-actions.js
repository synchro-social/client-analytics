'use strict';
/* The graphics bot's studio actions (supabase/functions/higgsfield-mcp/graphicbot.mjs). Offline, fictional data. */
const path = require('path');
let passed = 0; const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
(async () => {
  const G = await import(path.join(__dirname, '..', 'supabase/functions/higgsfield-mcp/graphicbot.mjs'));
  const S = await import(path.join(__dirname, '..', 'supabase/functions/higgsfield-mcp/studioaction.mjs'));
  const BOT = G.GRAPHIC_BOT_ID;
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  function world(over) {
    const items = { d1: { id: 'd1', kind: 'thumbnail', assignee_id: BOT, card_id: 'p1', client_slug: 'fixtureco', title: 'Thumb 1', brief: 'Bold', status: 'todo' },
      d2: { id: 'd2', kind: 'video', assignee_id: BOT, card_id: 'p2', client_slug: 'fixtureco', title: 'V', status: 'todo' },
      d3: { id: 'd3', kind: 'thumbnail', assignee_id: 'someone', card_id: 'p3', client_slug: 'fixtureco', title: 'T3', status: 'todo' }, ...(over || {}) };
    const cards = { p1: { graphic_status: 'In Progress', thumbnail_url: '' } }; const stored = {};
    const deps = {
      item: async (id) => items[id] || null, openItems: async () => Object.values(items), card: async (id) => cards[id] || null, clientName: async (s) => 'Fixture ' + s,
      setItem: async (id, from, patch) => { const d = items[id]; if (!d || !from.includes(d.status) || d.assignee_id !== BOT) return null; Object.assign(d, patch); return d; },
      setCard: async (id, patch) => { Object.assign(cards[id], patch); }, fromBase64: (b) => png, fetchImage: async () => ({ bytes: png }),
      nextNumber: async () => 1, upload: async (p, b) => { stored[p] = b; }, sign: async (p) => 'https://signed.example/' + p };
    return { items, cards, stored, deps };
  }
  let w = world();
  const q = await G.graphicBotQueue(w.deps);
  ok(q.count === 1 && q.cards[0].deliverable_id === 'd1', 'queue lists only thumbnails assigned to the bot');
  ok((await G.graphicBotClaim(w.deps, { deliverable_id: 'd2' })).ok === false && (await G.graphicBotClaim(w.deps, { deliverable_id: 'd3' })).ok === false, 'a video or someone else\'s card is refused');
  ok((await G.graphicBotClaim(w.deps, {})).ok === false, 'no id is refused');
  const c1 = await G.graphicBotClaim(w.deps, { deliverable_id: 'd1' });
  ok(c1.ok && c1.claimed && w.items.d1.status === 'in_progress', 'claim sets in_progress');
  const c2 = await G.graphicBotClaim(w.deps, { deliverable_id: 'd1' });
  ok(c2.ok === false && c2.already_claimed === true, 'a second claim answers already_claimed');
  w.items.d1.status = 'todo';
  ok((await G.graphicBotFinish(w.deps, { deliverable_id: 'd1', image_url: 'https://x.example/a.png' })).ok === false, 'finish before claim is refused');
  w.items.d1.status = 'in_progress';
  ok((await G.graphicBotFinish(w.deps, { deliverable_id: 'd1' })).ok === false, 'finish without a picture is refused');
  const bad = world(); bad.deps.fetchImage = async () => ({ bytes: Uint8Array.from([1, 2, 3, 4]) }); bad.items.d1.status = 'in_progress';
  ok((await G.graphicBotFinish(bad.deps, { deliverable_id: 'd1', image_url: 'https://x.example/a.png' })).ok === false, 'a non PNG is refused');
  ok((await G.graphicBotFinish(w.deps, { deliverable_id: 'd1', image_url: 'http://x.example/a.png' })).ok === false, 'a non https link is refused');
  const f = await G.graphicBotFinish(w.deps, { deliverable_id: 'd1', image_url: 'https://x.example/a.png', note: 'Done, bold title' });
  ok(f.ok && f.stored_at === 'fixtureco/thumbnails/p1/1.png' && w.stored['fixtureco/thumbnails/p1/1.png'], 'finish stores the PNG under <client>/thumbnails/<card>/<n>.png');
  ok(w.items.d1.status === 'rocio_approval' && w.cards.p1.graphic_status === 'Rocio Approval' && w.cards.p1.thumbnail_url === 'https://signed.example/fixtureco/thumbnails/p1/1.png', 'finish moves to Rocio Approval and sets the link');
  ok((await G.graphicBotFinish(w.deps, { deliverable_id: 'd1', png_base64: 'AAAA' })).ok === false, 'finishing again is refused');
  const names = S.ACTION_NAMES;
  ok(['graphic_bot_queue', 'graphic_bot_claim', 'graphic_bot_finish'].every((n) => names.includes(n)), 'the three actions are registered');
  console.log('\ngraphic-bot-actions: ' + passed + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

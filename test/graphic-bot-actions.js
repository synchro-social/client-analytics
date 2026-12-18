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
  const ROOT = G.BOT_DRIVE_ROOT;
  function world(over) {
    const o = over || {};
    const items = { d1: { id: 'd1', kind: 'thumbnail', assignee_id: BOT, card_id: 'p1', client_slug: 'fixtureco', title: 'Thumb 1', brief: 'Bold', status: 'todo', status_at: '2026-12-08T10:00:00Z' },
      d2: { id: 'd2', kind: 'video', assignee_id: BOT, card_id: 'p2', client_slug: 'fixtureco', title: 'V', status: 'todo' },
      d3: { id: 'd3', kind: 'thumbnail', assignee_id: 'someone', card_id: 'p3', client_slug: 'fixtureco', title: 'T3', status: 'todo' }, ...(o.items || {}) };
    const cards = { p1: { id: 'p1', name: 'Thumb 1', graphic_status: 'In Progress', thumbnail_url: '', thumbnail_folder_id: 'OLDTEAMFOLDER123' } };
    const tree = o.tree || { FILEID123456: { name: 'Thumb 1 - Thumbnail.png', mimeType: 'image/png', parents: ['BATCHFOLDER12345'] }, BATCHFOLDER12345: { parents: ['CLIENTFOLDER12345'] }, CLIENTFOLDER12345: { parents: [ROOT] }, [ROOT]: { parents: [] } };
    const calls = { backup: [] };
    const deps = {
      item: async (id) => items[id] || null, openItems: async () => Object.values(items), card: async (id) => cards[id] || null, clientName: async (s) => 'Fixture ' + s,
      setItem: async (id, from, patch, seen) => { const d = items[id]; if (!d || !from.includes(d.status) || d.assignee_id !== BOT) return null; if (seen && d.status_at !== seen) return null; Object.assign(d, patch); return d; },
      setCard: async (id, patch) => { Object.assign(cards[id], patch); },
      driveFile: async (id) => { if (o.unreadable) throw new Error('no access'); if (!tree[id]) throw new Error('not found'); return tree[id]; },
      backup: async (slug, cardId, url) => { calls.backup.push(url); return 'fixtureco/thumbnails/p1/1.png'; } };
    return { items, cards, calls, deps };
  }
  const link = 'https://drive.google.com/file/d/FILEID123456/view?usp=drive_link';
  let w = world();
  const q = await G.graphicBotQueue(w.deps);
  ok(q.count === 1 && q.cards[0].deliverable_id === 'd1', 'queue lists only thumbnails assigned to the bot');
  ok((await G.graphicBotClaim(w.deps, { deliverable_id: 'd2' })).ok === false && (await G.graphicBotClaim(w.deps, { deliverable_id: 'd3' })).ok === false, 'a video or someone else\'s card is refused');
  ok((await G.graphicBotClaim(w.deps, {})).ok === false, 'no id is refused');
  const c1 = await G.graphicBotClaim(w.deps, { deliverable_id: 'd1' });
  ok(c1.ok && c1.claimed && c1.retaken_stale_claim === false && w.items.d1.status === 'in_progress', 'claim sets in_progress');
  ok(c1.drive_root_folder_id === ROOT && !('drive_folder' in c1) && w.cards.p1.thumbnail_folder_id === 'OLDTEAMFOLDER123', 'claim names the bot\'s own Drive root and never looks up or changes a client folder');
  ok(c1.suggested_file_name === 'Thumb 1 - Thumbnail.png', 'and a suggested file name');
  w.items.d1.status_at = new Date().toISOString();
  const c2 = await G.graphicBotClaim(w.deps, { deliverable_id: 'd1' });
  ok(c2.ok === false && c2.already_claimed === true, 'a fresh claim is not taken back: already_claimed');
  w.items.d1.status_at = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
  const c3 = await G.graphicBotClaim(w.deps, { deliverable_id: 'd1' });
  ok(c3.ok && c3.claimed && c3.retaken_stale_claim === true && Date.now() - new Date(w.items.d1.status_at).getTime() < 60000, 'a claim over an hour old is taken back and its clock restarts');
  const c4 = await G.graphicBotClaim(w.deps, { deliverable_id: 'd1' });
  ok(c4.ok === false && c4.already_claimed === true, 'and the retaken card is protected again');
  // texts
  const text = await S.studioAction({ graphicBot: () => w.deps }, 'graphic_bot_queue', {});
  ok(typeof text === 'string' && JSON.parse(text).count === 1, 'the action answers JSON text, never [object Object]');
  const text2 = await S.studioAction({ graphicBot: () => world().deps }, 'graphic_bot_claim', { deliverable_id: 'd1' });
  ok(typeof text2 === 'string' && JSON.parse(text2).claimed === true, 'claim answers JSON text too');
  // finish
  const w2 = world(); w2.items.d1.status = 'todo';
  ok((await G.graphicBotFinish(w2.deps, { deliverable_id: 'd1', drive_file_url: link })).ok === false, 'finish before claim is refused');
  w2.items.d1.status = 'in_progress';
  ok((await G.graphicBotFinish(w2.deps, { deliverable_id: 'd1' })).ok === false, 'finish without a Drive link is refused');
  ok((await G.graphicBotFinish(w2.deps, { deliverable_id: 'd1', drive_file_url: 'https://example.com/a.png' })).ok === false, 'a non Drive link is refused');
  const linkOnly = world({ tree: { FILEID123456: { name: 'x.png', mimeType: 'image/png', parents: [] } } }); linkOnly.items.d1.status = 'in_progress';
  const lo = await G.graphicBotFinish(linkOnly.deps, { deliverable_id: 'd1', drive_file_url: link });
  ok(lo.ok === true && lo.checked_under_bot_root === false, 'a link-only reader (no parents shown) is accepted as unverified');
  const outside = world({ tree: { FILEID123456: { name: 'x.png', mimeType: 'image/png', parents: ['SOMEOTHERFOLDER1'] }, SOMEOTHERFOLDER1: { parents: [] } } }); outside.items.d1.status = 'in_progress';
  ok((await G.graphicBotFinish(outside.deps, { deliverable_id: 'd1', drive_file_url: link })).ok === false, 'a file outside the Graphics Bot folder is refused');
  const notpic = world({ tree: { FILEID123456: { name: 'x.pdf', mimeType: 'application/pdf', parents: [ROOT] } } }); notpic.items.d1.status = 'in_progress';
  ok((await G.graphicBotFinish(notpic.deps, { deliverable_id: 'd1', drive_file_url: link })).ok === false, 'a file that is not a picture is refused');
  const f = await G.graphicBotFinish(w2.deps, { deliverable_id: 'd1', drive_file_url: 'https://drive.google.com/file/d/FILEID123456/view?usp=sharing', drive_folder: 'BATCHFOLDER12345', image_url: 'https://x.example/a.png', note: 'Done, bold title' });
  ok(f.ok && f.finished && f.checked_under_bot_root === true && f.thumbnail_url === link && f.backup_copy, 'finish accepts a file two folders under the root, with a backup copy');
  ok(w2.items.d1.status === 'rocio_approval' && w2.items.d1.file_url === link && w2.cards.p1.graphic_status === 'Rocio Approval' && w2.cards.p1.thumbnail_url === link && w2.cards.p1.thumbnail_file_id === 'FILEID123456', 'the card points at Drive and moves to Rocio Approval');
  ok(w2.cards.p1.thumbnail_folder_id === 'OLDTEAMFOLDER123', 'the card\'s old thumbnail folder is left alone, and was never required');
  ok((await G.graphicBotFinish(w2.deps, { deliverable_id: 'd1', drive_file_url: link })).ok === false, 'finishing again is refused');
  const unread = world({ unreadable: true }); unread.items.d1.status = 'in_progress';
  const fu = await G.graphicBotFinish(unread.deps, { deliverable_id: 'd1', drive_file_id: 'FILEID123456', drive_folder: 'BATCHFOLDER12345' });
  ok(fu.ok && fu.checked_under_bot_root === false, 'our Google login cannot read the bot\'s folders: the link is accepted and the answer says it was not checked');
  ok(G.driveFileId('https://drive.google.com/open?id=ABC_def-123') === 'ABC_def-123' && G.driveFileId('https://evil.example/?id=ABC') === '', 'link parsing');
  // tweak notes: the designer's note may live only in the comments
  const tw = world({ items: { d4: { id: 'd4', kind: 'thumbnail', assignee_id: BOT, card_id: 'p4', client_slug: 'fixtureco', title: 'Thumb 4', status: 'tweak', status_at: '2026-12-08T10:00:00Z' } } });
  tw.cards.p4 = { id: 'p4', name: 'Thumb 4', graphic_tweaks: '' };
  tw.deps.tweakNotes = async (id) => id === 'd4' ? [{ body: 'Make the title bigger' }, { body: '[Review bot] Brighter background' }] : [];
  const tq = await G.graphicBotQueue(tw.deps);
  ok(tq.cards.find((c) => c.deliverable_id === 'd4').tweaks === 'Make the title bigger\n\nBrighter background', 'queue shows comment-only tweak notes, without the bot tag');
  const tc = await G.graphicBotClaim(tw.deps, { deliverable_id: 'd4' });
  ok(tc.ok && tc.card.tweaks === 'Make the title bigger\n\nBrighter background' && tw.items.d4.status === 'in_progress', 'claim returns the comment-only tweak note');
  tw.cards.p4.graphic_tweaks = 'Make the title bigger'; tw.items.d4.status = 'tweak';
  const tc2 = await G.graphicBotClaim(tw.deps, { deliverable_id: 'd4' });
  ok(tc2.card.tweaks === 'Make the title bigger\n\nBrighter background', 'a note already on the card is not repeated');
  tw.items.d4.status = 'tweak'; tw.deps.tweakNotes = async () => { throw new Error('boom'); }; tw.cards.p4.graphic_tweaks = 'Card note';
  const tc3 = await G.graphicBotClaim(tw.deps, { deliverable_id: 'd4' });
  ok(tc3.ok && tc3.card.tweaks === 'Card note', 'unreadable comments never block the claim');
  const plain = await G.graphicBotClaim(world().deps, { deliverable_id: 'd1' });
  ok(plain.card.tweaks === null, 'a card with no notes answers tweaks null');
  const raw = JSON.stringify([{ body: 'Use other screenshot', done: false, is_tweak: true }, { body: 'Old note', done: true }, { body: '[Review bot] Brighter', done: false }]);
  ok(G.cardTweakText(raw) === 'Use other screenshot\n\nBrighter', 'a JSON list of notes on the card reads as plain words, done notes skipped');
  ok(G.cardTweakText('Plain words') === 'Plain words' && G.cardTweakText('[not json') === '[not json' && G.cardTweakText('') === '', 'plain text and broken JSON pass through');
  const jw = world({ items: { d5: { id: 'd5', kind: 'thumbnail', assignee_id: BOT, card_id: 'p5', client_slug: 'fixtureco', title: 'T5', status: 'tweak' } } });
  jw.cards.p5 = { id: 'p5', name: 'T5', graphic_tweaks: raw }; jw.deps.tweakNotes = async () => [{ body: 'Use other screenshot' }];
  ok((await G.graphicBotClaim(jw.deps, { deliverable_id: 'd5' })).card.tweaks === 'Use other screenshot\n\nBrighter', 'claim shows JSON card notes as words and does not repeat the same comment');
  const names = S.ACTION_NAMES;
  ok(['graphic_bot_queue', 'graphic_bot_claim', 'graphic_bot_finish'].every((n) => names.includes(n)), 'the three actions are registered');
  console.log('\ngraphic-bot-actions: ' + passed + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

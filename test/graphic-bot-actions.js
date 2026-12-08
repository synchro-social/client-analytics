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
      d3: { id: 'd3', kind: 'thumbnail', assignee_id: 'someone', card_id: 'p3', client_slug: 'fixtureco', title: 'T3', status: 'todo' }, ...(over && over.items || {}) };
    const cards = { p1: { id: 'p1', name: 'Thumb 1', graphic_status: 'In Progress', thumbnail_url: '', thumbnail_folder_id: (over && over.folder) || '' } };
    const calls = { made: [], backup: [] };
    const deps = {
      item: async (id) => items[id] || null, openItems: async () => Object.values(items), card: async (id) => cards[id] || null, clientName: async (s) => 'Fixture ' + s,
      setItem: async (id, from, patch) => { const d = items[id]; if (!d || !from.includes(d.status) || d.assignee_id !== BOT) return null; Object.assign(d, patch); return d; },
      setCard: async (id, patch) => { Object.assign(cards[id], patch); },
      clientFolder: async () => (over && over.clientFolder) || '', driveParent: async () => (over && over.parent === undefined ? 'PARENTFOLDER1' : (over && over.parent) || ''),
      driveFolder: async (parent, name) => { calls.made.push({ parent, name }); return (over && over.makeFails) ? '' : 'MADEFOLDER12345'; },
      driveFile: async (id) => (over && over.file) || { id, name: 'Thumb 1 - Thumbnail.png', mimeType: 'image/png', parents: [cards.p1.thumbnail_folder_id] },
      backup: async (slug, cardId, url) => { calls.backup.push(url); return 'fixtureco/thumbnails/p1/1.png'; } };
    return { items, cards, calls, deps };
  }
  let w = world({ folder: 'OWNFOLDER123456' });
  const q = await G.graphicBotQueue(w.deps);
  ok(q.count === 1 && q.cards[0].deliverable_id === 'd1', 'queue lists only thumbnails assigned to the bot');
  ok((await G.graphicBotClaim(w.deps, { deliverable_id: 'd2' })).ok === false && (await G.graphicBotClaim(w.deps, { deliverable_id: 'd3' })).ok === false, 'a video or someone else\'s card is refused');
  ok((await G.graphicBotClaim(w.deps, {})).ok === false, 'no id is refused');
  const c1 = await G.graphicBotClaim(w.deps, { deliverable_id: 'd1' });
  ok(c1.ok && c1.claimed && w.items.d1.status === 'in_progress', 'claim sets in_progress');
  ok(c1.drive_folder && c1.drive_folder.id === 'OWNFOLDER123456' && c1.folder_source === 'card' && /drive\.google\.com\/drive\/folders\/OWNFOLDER123456/.test(c1.drive_folder.url), 'claim returns the card\'s own Drive folder');
  ok(c1.suggested_file_name === 'Thumb 1 - Thumbnail.png', 'and a suggested file name');
  const c2 = await G.graphicBotClaim(w.deps, { deliverable_id: 'd1' });
  ok(c2.ok === false && c2.already_claimed === true, 'a second claim answers already_claimed');
  // folder fallbacks
  const wc = world({ clientFolder: 'CLIENTFOLDER12345' });
  const cc = await G.graphicBotClaim(wc.deps, { deliverable_id: 'd1' });
  ok(cc.drive_folder.id === 'CLIENTFOLDER12345' && cc.folder_source === 'client' && wc.cards.p1.thumbnail_folder_id === 'CLIENTFOLDER12345', 'no own folder: the client\'s other cards\' folder is used and saved on the card');
  const wm = world({});
  const cm = await G.graphicBotClaim(wm.deps, { deliverable_id: 'd1' });
  ok(cm.drive_folder.id === 'MADEFOLDER12345' && cm.folder_source === 'made' && wm.calls.made[0].parent === 'PARENTFOLDER1' && /Thumbnails$/.test(wm.calls.made[0].name) && wm.cards.p1.thumbnail_folder_id === 'MADEFOLDER12345', 'no folder anywhere: one is made next to the team\'s folders and saved on the card');
  const wn = world({ parent: '' });
  const cn = await G.graphicBotClaim(wn.deps, { deliverable_id: 'd1' });
  ok(cn.ok && cn.drive_folder === null && /Make or pick a folder/.test(cn.folder_note), 'no place to make one: the claim still stands and the bot is told');
  // finish
  w.items.d1.status = 'todo';
  ok((await G.graphicBotFinish(w.deps, { deliverable_id: 'd1', drive_file_url: 'https://drive.google.com/file/d/FILEID123456/view' })).ok === false, 'finish before claim is refused');
  w.items.d1.status = 'in_progress';
  ok((await G.graphicBotFinish(w.deps, { deliverable_id: 'd1' })).ok === false, 'finish without a Drive link is refused');
  ok((await G.graphicBotFinish(w.deps, { deliverable_id: 'd1', drive_file_url: 'https://example.com/a.png' })).ok === false, 'a non Drive link is refused');
  const wrong = world({ folder: 'OWNFOLDER123456', file: { id: 'F', name: 'x.png', mimeType: 'image/png', parents: ['SOMEOTHERFOLDER1'] } }); wrong.items.d1.status = 'in_progress';
  ok((await G.graphicBotFinish(wrong.deps, { deliverable_id: 'd1', drive_file_url: 'https://drive.google.com/file/d/FILEID123456/view' })).ok === false, 'a file outside the card\'s folder is refused');
  const notpic = world({ folder: 'OWNFOLDER123456', file: { id: 'F', name: 'x.pdf', mimeType: 'application/pdf', parents: ['OWNFOLDER123456'] } }); notpic.items.d1.status = 'in_progress';
  ok((await G.graphicBotFinish(notpic.deps, { deliverable_id: 'd1', drive_file_url: 'https://drive.google.com/file/d/FILEID123456/view' })).ok === false, 'a file that is not a picture is refused');
  const f = await G.graphicBotFinish(w.deps, { deliverable_id: 'd1', drive_file_url: 'https://drive.google.com/file/d/FILEID123456/view?usp=sharing', image_url: 'https://x.example/a.png', note: 'Done, bold title' });
  const link = 'https://drive.google.com/file/d/FILEID123456/view?usp=drive_link';
  ok(f.ok && f.finished && f.checked_in_drive === true && f.thumbnail_url === link && f.backup_copy, 'finish accepts the Drive file, checked in the folder, with a backup copy');
  ok(w.items.d1.status === 'rocio_approval' && w.items.d1.file_url === link && w.cards.p1.graphic_status === 'Rocio Approval' && w.cards.p1.thumbnail_url === link && w.cards.p1.thumbnail_file_id === 'FILEID123456', 'the card points at Drive and moves to Rocio Approval');
  ok((await G.graphicBotFinish(w.deps, { deliverable_id: 'd1', drive_file_url: link })).ok === false, 'finishing again is refused');
  const unread = world({ folder: 'OWNFOLDER123456' }); unread.items.d1.status = 'in_progress'; unread.deps.driveFile = async () => { throw new Error('no access'); };
  const fu = await G.graphicBotFinish(unread.deps, { deliverable_id: 'd1', drive_file_id: 'FILEID123456' });
  ok(fu.ok && fu.checked_in_drive === false, 'Drive cannot be read: the link is accepted and the answer says it was not checked');
  ok(G.driveFileId('https://drive.google.com/open?id=ABC_def-123') === 'ABC_def-123' && G.driveFileId('https://evil.example/?id=ABC') === '', 'link parsing');
  const names = S.ACTION_NAMES;
  ok(['graphic_bot_queue', 'graphic_bot_claim', 'graphic_bot_finish'].every((n) => names.includes(n)), 'the three actions are registered');
  console.log('\ngraphic-bot-actions: ' + passed + ' passed, ' + failures.length + ' failed');
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

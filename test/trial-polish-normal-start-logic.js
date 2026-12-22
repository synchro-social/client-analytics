'use strict';
/*
 * Trial card polish, item 2 (Sidney, 17 Nov 2026: "it behaves exactly the same as a normal card, it's just like four
 * cards inside of one"), the rules. Option (a), decided 17 Nov:
 *   - the card's own version (the first live one, Version A) starts exactly where the card's own status pills stand;
 *   - every later version starts at In Progress on each of its parts, as a new card does, and stays there until a person
 *     moves it (a new link or cut does not move it; a reviewer's answer or a status pick does);
 *   - In Progress is a place of its own in the part menu, not a synonym of For SMM Approval;
 *   - a thumbnail or caption a version takes from Version A still reads Version A's word (16.4);
 *   - trial-reels writes these starting parts on every insert path (the switch's Version A, version_add,
 *     versions_import), only on a v2 card or one of a client on trial_versions_v2.
 * Fictional values only.
 */
const fs = require('fs');
const path = require('path');

const failures = [];
let passed = 0;
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }

(async () => {
  const V = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'v2.mjs'));
  ok(typeof V.startParts === 'function', 'v2.mjs exports startParts');
  if (typeof V.startParts === 'function') {
    const cur = { video: 'https://f.io/fixture-a', thumbnail: 'https://example.invalid/t.jpg', caption: 'Words|' };
    const words = (v, vs) => V.PARTS.map((p) => V.partWord(v, p, vs || [v], { cardLetter: 'A', current: { [v.letter]: cur, A: cur } })).join(' / ');
    const row = (letter, parts, extra) => Object.assign({ id: 'id-' + letter, letter, status: 'waiting', frame_url: 'https://f.io/fixture-' + letter.toLowerCase(), thumbnail_url: null, caption: null, cta: null, parts }, extra || {});
    for (const [vs, gs, cs] of [['In Progress', 'In Progress', 'In Progress'], ['For SMM Approval', 'Kasper Approval', 'Client Approval'], ['Approved', 'Tweaks Needed', 'Approved']]) {
      const a = row('A', V.startParts({ first: true, card: { video_status: vs, graphic_status: gs, caption_status: cs }, current: cur }));
      ok(words(a) === [vs, gs, cs].join(' / '), `Version A starts at the card's own statuses (${vs} / ${gs} / ${cs} -> ${words(a)})`);
    }
    const a = row('A', V.startParts({ first: true, card: { video_status: 'Approved', graphic_status: 'Approved', caption_status: 'Approved' }, current: cur }));
    const b = row('B', V.startParts({ first: false, card: { video_status: 'Approved' }, current: cur }));
    ok(V.ownPartWord(b, 'video') === 'In Progress', `a later version's video starts In Progress, link or not (${V.ownPartWord(b, 'video')})`);
    ok(words(b, [a, b]) === 'In Progress / Approved / Approved', `its thumbnail and caption, taken from Version A, read A's words (${words(b, [a, b])})`);
    const bOwn = row('B', b.parts, { thumbnail_url: 'https://example.invalid/b.jpg', caption: 'B words' });
    ok(words(bOwn, [a, bOwn]) === 'In Progress / In Progress / In Progress', `with its own thumbnail and caption, every part starts In Progress (${words(bOwn, [a, bOwn])})`);
    // Moving it on, and back.
    const card = { thumbnail_url: cur.thumbnail, caption: 'Words', cta: null };
    let r = V.statusPatchV2([a, bOwn], { letter: 'B', status: 'For SMM Approval', part: 'video', card, cardLetter: 'A', mainLink: cur.video }, '2026-11-17T10:00:00Z');
    const b2 = Object.assign({}, bOwn, r.patch || {});
    ok(V.ownPartWord(b2, 'video') === 'For SMM Approval', `a person moves the video on to For SMM Approval (${V.ownPartWord(b2, 'video')})`);
    r = V.statusPatchV2([a, b2], { letter: 'B', status: 'In Progress', part: 'video', card, cardLetter: 'A', mainLink: cur.video }, '2026-11-17T10:01:00Z');
    const b3 = Object.assign({}, b2, r.patch || {});
    ok(V.ownPartWord(b3, 'video') === 'In Progress', `and back to In Progress, which holds with a link (${V.ownPartWord(b3, 'video')})`);
    const restarted = V.restartPart(V.explicitParts(b3), 'video');
    ok(restarted.video.held === true, 'a new link or cut keeps a part held at In Progress (restartPart)');
    const ans = V.answerParts(b3, { stage: 'smm', kind: 'approve', parts: ['video'], now: '2026-11-17T10:02:00Z', current: { video: 'https://f.io/fixture-b' } });
    ok(ans.parts && ans.parts.video.held === false && V.ownPartWord(Object.assign({}, b3, { parts: ans.parts }), 'video') === 'Kasper Approval', 'a reviewer\'s approve moves a held part on');
    ok(V.emptyPart().held === false && V.ownPartWord(row('C', { video: V.emptyPart(), thumbnail: V.emptyPart(), caption: V.emptyPart() }), 'video') === 'For SMM Approval', 'a part with no hold reads as before (existing rows unchanged)');
  }
  const src = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'index.ts'), 'utf8');
  ok(/insertVersion\(supabase, client, card, postId, "A", first, who, now, say, \{ parts: startPartsFor\(v2, true, card, first, alfred\)/.test(src), 'the switch\'s Version A starts at the card\'s statuses');
  ok(/const parts = startPartsFor\(v2 \|\| [^;]*, r\.link, on\.alfred\);[\s\S]{0,400}?insertVersion\([^;]*\{ parts/.test(src), 'version_add writes the starting parts');
  ok(/const parts = startPartsFor\(v2 \|\| [^;]*, x\.link, on!\.alfred\);[\s\S]{0,300}?\.\.\.\(parts/.test(src), 'versions_import writes the starting parts');
  ok(/graphic_status,caption_status/.test(src), 'the card read carries its graphic and caption statuses');
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'index', '189-trial-reels-card.js.part'), 'utf8');
  ok(/const want = status === 'For SMM Approval' && part === 'video' && !v\.frame_url \? 'In Progress' : status;/.test(page), 'the card\'s part menu sends In Progress as chosen');
  console.log(`\ntrial-polish-normal-start-logic: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

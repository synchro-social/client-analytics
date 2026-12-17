'use strict';
/*
 * Trial version card, step 1a-bis (plan docs/plans/2026-11-trial-version-card/plan.md): the v2 rules as pure functions
 * (supabase/functions/trial-reels/v2.mjs), in Node, fully offline. Nothing reads them yet; these tests pin the rules
 * before step 1b wires them in. Every case named in the plan's step 1a-bis row is here, marked "(plan)".
 */
const path = require('node:path');
let passed = 0;
const failures = [];
function ok(c, m) { if (!c) { failures.push(m); console.error('FAIL  ' + m); } else { passed++; console.log('  ok  ' + m); } }
function eq(a, b, m) { ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : ` (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`)); }

(async () => {
  const V = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'v2.mjs'));
  const NOW = '2026-11-09T10:00:00.000Z';
  const T0 = '2026-11-08T10:00:00.000Z';
  const v = (letter, over) => Object.assign({ id: 'id-' + letter, letter, status: 'waiting', frame_url: 'https://f.io/fixture-' + letter.toLowerCase(), revision: 0, parts: null }, over || {});
  const part = (over) => Object.assign(V.emptyPart(), over || {});
  const allParts = (over) => ({ video: part(over), thumbnail: part(over), caption: part(over) });
  const approved = (over) => allParts(Object.assign({ smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0 }, over || {}));
  // B and C carry their own thumbnail and caption unless a test says otherwise.
  const ownFields = { thumbnail_url: 'https://e.example/t.jpg', caption: 'Own words.' };
  const words = (x, vs, o) => V.PARTS.map((p) => V.partWord(x, p, vs, o));

  // ---- part words ----
  eq(words(v('A'), [v('A')]), ['For SMM Approval', 'For SMM Approval', 'For SMM Approval'], 'parts null: every part follows the version (no OK: For SMM Approval)');
  eq(words(v('A', { frame_url: null }), [v('A')]), ['In Progress', 'In Progress', 'In Progress'], 'parts null, no link: In Progress');
  eq(words(v('A', { status: 'change asked' }), []), ['Tweaks Needed', 'Tweaks Needed', 'Tweaks Needed'], 'parts null, change asked: Tweaks Needed on every part');
  eq(words(v('A', { status: 'approved' }), []), ['Approved', 'Approved', 'Approved'], 'parts null, approved: Approved');
  eq(words(v('A', { smm_ok_at: T0, kasper_ok_at: T0 }), []), ['Client Approval', 'Client Approval', 'Client Approval'], 'parts null, SMM and Kasper OK: Client Approval');
  const mixed = v('B', Object.assign({}, ownFields, { parts: { video: part({ smm_ok_at: T0 }), thumbnail: part({ change: { by: 'client', note: 'x', at: T0 } }), caption: part({ smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0 }) } }));
  eq(words(mixed, [v('A'), mixed]), ['Kasper Approval', 'Tweaks Needed', 'Approved'], 'parts: each part has its own word');
  eq(V.ownPartWord(v('B', { frame_url: null, parts: approved() }), 'video'), 'In Progress', 'parts: a video part with no link reads In Progress');
  eq(V.ownPartWord(v('B', { parts: allParts({ smm_ok_at: T0, kasper_skipped: true }) }), 'video'), 'Client Approval', 'kasper_skipped: the part goes from the SMM straight to the client');
  eq(V.ownPartWord(v('B', { parts: allParts({ smm_ok_at: T0, kasper_ok_at: T0, client_needed: false }) }), 'video'), 'Approved', 'client_needed false (a team-only send-back): approved without the client');
  // 21.3: an approval remembers what was approved
  const withValue = v('B', { parts: { video: part({ smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0, approved_value: V.valueKey('video', 'https://f.io/fixture-b') }), thumbnail: part(), caption: part({ smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0, approved_value: V.valueKey('caption', 'Own words.|CTA') }) } });
  eq(V.ownPartWord(withValue, 'video', 'https://f.io/fixture-b'), 'Approved', '21.3: the approved video link unchanged reads Approved');
  eq(V.ownPartWord(withValue, 'video', 'https://f.io/fixture-b2'), 'For SMM Approval', '21.3: a different link than the one approved reads For SMM Approval');
  eq(V.ownPartWord(withValue, 'caption', 'Own words.|CTA'), 'Approved', '21.3: the approved caption unchanged reads Approved');
  eq(V.ownPartWord(withValue, 'caption', 'Own words, edited.|CTA'), 'For SMM Approval', '21.3: a caption edited through the card reads For SMM Approval');
  ok(V.valueKey('caption', 'x') === V.valueKey('caption', 'x') && V.valueKey('caption', 'x') !== V.valueKey('caption', 'y') && V.valueKey('thumbnail', 'x') !== V.valueKey('caption', 'x'), 'valueKey: stable, and differs by value and by part');

  // ---- inheritance and approval (16.4) ----
  const A = v('A', { parts: approved() });
  const Binh = v('B', { parts: approved({ smm_ok_at: null, kasper_ok_at: null, client_ok_at: null }) });
  eq(V.partWord(Binh, 'thumbnail', [A, Binh]), 'Approved', '16.4: B with no thumbnail of its own follows A\'s approval (A approved)');
  eq(V.partWord(Binh, 'video', [A, Binh]), 'For SMM Approval', '16.4: the video part is never inherited');
  const Aopen = v('A', { parts: approved({ client_ok_at: null }) });
  eq(V.partWord(Binh, 'caption', [Aopen, Binh]), 'Client Approval', '16.4: an inherited caption reads A\'s part, not B\'s own stamps');
  ok(!V.inherits(v('A'), 'caption') && V.inherits(v('C'), 'caption') && !V.inherits(v('C', { caption: 'x' }), 'caption'), 'inherits: never A, C with no caption yes, C with its own no');
  ok(!V.inherits(v('B'), 'caption', 'B'), 'inherits: the card\'s version owns its fields (they live on the card)');

  // ---- counted, gate ----
  const ok3 = () => [v('A', { parts: approved() }), v('B', Object.assign({ parts: approved() }, ownFields)), v('C', Object.assign({ parts: approved() }, ownFields))];
  eq(V.gate(ok3()), { ok: true }, 'gate: every live version approved by its parts, three counted: open');
  let g = ok3(); g[2] = Object.assign(g[2], { parts: approved({ client_ok_at: null }) });
  eq(V.gate(g), { ok: false, reason: 'not_approved', letter: 'C', part: 'video', borrowed_from: null }, 'gate: C not approved names C and its first part');
  g = ok3(); g[2].status = 'dropped';
  eq(V.gate(g), { ok: true }, 'gate: a dropped version does not count against it');
  g = ok3(); g[1].status = 'dropped'; g[2].status = 'dropped';
  eq(V.gate(g), { ok: false, reason: 'needs_two' }, 'gate: one counted version left is not a trial');
  g = ok3(); g[2].client_pass_at = T0;
  eq(V.gate(g), { ok: false, reason: 'passed', letter: 'C' }, 'gate: a version the client passed on blocks until dropped or asked again (H1)');
  g = ok3(); g[1] = v('B', { parts: approved() }); g[0] = v('A', { parts: approved({ client_ok_at: null }) });
  ok(V.gate(g).letter === 'A', 'gate: A unapproved blocks first, in letter order');
  g = ok3(); g[0] = v('A', { parts: { video: part({ smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0 }), thumbnail: part({ smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0 }), caption: part() } }); g[0].letter = 'A';
  g[1] = v('B', { parts: approved(), thumbnail_url: 'https://e.example/t.jpg' });
  const gb = V.gate(g);
  ok(gb.letter === 'A' && gb.part === 'caption', 'gate: A\'s unapproved caption blocks (A first)');
  g[0].parts.caption = part({ smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: T0 });
  g[0].parts.caption.approved_value = V.valueKey('caption', 'old');
  const gb2 = V.gate(g, { current: { A: { caption: 'new' } } });
  ok(gb2.letter === 'A' && gb2.part === 'caption', 'gate: A\'s caption edited after approval blocks again (21.3)');
  g[0].parts.caption.approved_value = null;
  g[1].parts.caption = part();
  ok(V.gate(g).ok, 'gate: B\'s inherited caption follows A\'s approval, not its own empty record (16.4)');
  ok(V.approvedByParts(g[1], g) && !V.approvedByParts(v('B', { parts: allParts() }), g), 'approvedByParts: reads inherited parts through A');
  ok(V.counted(v('A')) && !V.counted(v('A', { status: 'dropped' })) && !V.counted(v('A', { client_pass_at: T0 })), 'counted: live and not passed');

  // ---- routeStatusFor: the placement value ----
  const rv = (vs, c) => V.routeStatusFor(vs, Object.assign({ component: 'video' }, c || {}));
  eq(rv([v('A', { parts: approved() }), v('B', { parts: allParts({ smm_ok_at: T0 }) })]), 'Kasper Approval', 'route: the least-advanced counted version sets it');
  eq(rv([v('A', { parts: approved() }), v('B', { parts: allParts({ change: { by: 'smm', note: 'x', at: T0 } }) }), v('C', { frame_url: null })]), 'Tweaks Needed', 'route: Tweaks Needed on any counted version wins (even over In Progress)');
  eq(rv(ok3()), 'Approved', 'route: all approved gives Approved');
  eq(rv([v('A', { parts: approved() }), v('B', { status: 'dropped' })]), 'Approved', 'route: a dropped version is not counted');
  eq(rv([v('A', { parts: approved() }), v('B', { client_pass_at: T0 })]), 'Approved', 'route: a version the client passed on is not counted');
  eq(rv(ok3(), { scheduled_at: T0 }), 'Scheduled', 'route: once scheduled, Scheduled until the winner');
  eq(rv([v('A', { parts: approved() }), v('B', { parts: allParts({ change: { by: 'smm', note: 'x', at: T0 } }) })], { scheduled_at: T0 }), 'Scheduled', 'route: a send-back after Schedule does not move the card (Scheduled stays)');
  eq(rv([v('A', { status: 'on trial', parts: approved() }), v('B', { status: 'on trial', parts: approved() })]), 'Scheduled', 'route: a version on trial gives Scheduled');
  eq(rv(ok3(), { winner_letter: 'B' }), 'Posted', 'route: the winner gives Posted');
  eq(rv([v('A', { status: 'dropped' })]), null, 'route: no counted version, no opinion');
  const gr = [v('A', { parts: approved() }), v('B', { parts: { video: part(), thumbnail: part({ change: { by: 'client', note: 'x', at: T0 } }), caption: part() }, thumbnail_url: 'https://e.example/t.jpg' })];
  eq(V.routeStatusFor(gr, { component: 'graphic' }), 'Tweaks Needed', 'route: the graphic component reads the thumbnail parts');
  eq(V.routeStatusFor(gr, { component: 'caption' }), 'Approved', 'route: B\'s inherited caption follows A for the caption component');
  // (plan) a v2 card reading Posted with every version reset routes For SMM Approval and no version is ready for the client
  const reset = [v('A', { parts: allParts() }), v('B', { parts: allParts() })];
  eq(rv(reset, { cardStatus: 'Posted' }), 'For SMM Approval', '(plan) a v2 card reading Posted, every version reset: route For SMM Approval (the card status is not read)');
  ok(reset.every((x) => V.PARTS.every((p) => !V.clientMayAnswer(x, p, reset))), '(plan) ... and no version is ready for the client');

  // ---- decideRules (2.2, Q-P) and the conversion ----
  const lnk = 'https://f.io/fixture-a';
  eq(V.decideRules([v('A'), v('B')], { cardStatus: 'Posted', mainLink: lnk, now: NOW }).rules, 'v1', 'decide: a Posted card stays v1');
  eq(V.decideRules([v('A'), v('B')], { cardStatus: 'Scheduled', mainLink: lnk, now: NOW }).rules, 'v1', 'decide: a Scheduled card stays v1');
  eq(V.decideRules([v('A', { status: 'on trial' }), v('B')], { cardStatus: 'Approved', mainLink: lnk, now: NOW }).rules, 'v1', 'decide: a card with a version on trial stays v1');
  let d = V.decideRules([v('A'), v('B', { smm_ok_at: T0 })], { cardStatus: 'In Progress', mainLink: lnk, now: NOW });
  eq([d.rules, d.card_letter, d.parts], ['v2', 'A', {}], 'decide: an In Progress card is v2, card_letter A, nothing converted (parts stay null)');
  d = V.decideRules([v('A'), v('B')], { cardStatus: 'In Progress', mainLink: 'https://f.io/fixture-b', now: NOW });
  eq(d.card_letter, 'B', 'decide: card_letter is mainLetter at that moment, never a blind A (the old Drop moved the link to B)');
  // (plan) a card at Kasper Approval sent on whole, decided v2: every version stays in Kasper's queue
  let vs = [v('A'), v('B')];
  d = V.decideRules(vs, { cardStatus: 'Kasper Approval', mainLink: lnk, now: NOW });
  vs = vs.map((x) => Object.assign({}, x, { parts: d.parts[x.id] || null }));
  ok(d.rules === 'v2' && vs.every((x) => words(x, vs).every((w) => w === 'Kasper Approval')), '(plan) Kasper Approval card sent on whole, decided v2: every version waits for Kasper');
  ok(vs.every((x) => /carried/.test(x.parts.video.smm_ok_by)), 'decide: the carried SMM stamp is written as the system');
  // (plan) an Approved card sent on whole stays with the client
  vs = [v('A'), v('B')];
  d = V.decideRules(vs, { cardStatus: 'Approved', mainLink: lnk, now: NOW });
  vs = vs.map((x) => Object.assign({}, x, { parts: d.parts[x.id] }));
  ok(vs.every((x) => words(x, vs).every((w) => w === 'Client Approval')), '(plan) an Approved card sent on whole, decided v2: every version stays with the client');
  // (plan) a Client Approval card with one SMM OK and no Kasper OK keeps that version at the client
  vs = [v('A', { smm_ok_at: T0 }), v('B')];
  d = V.decideRules(vs, { cardStatus: 'Client Approval', mainLink: lnk, now: NOW });
  vs = vs.map((x) => Object.assign({}, x, { parts: d.parts[x.id] }));
  eq([V.partWord(vs[0], 'video', vs), V.partWord(vs[1], 'video', vs)], ['Client Approval', 'For SMM Approval'], '(plan) Client Approval card, A has the SMM\'s OK and no Kasper OK: A stays at the client, B with the SMM');
  // an approved version without Kasper on the route keeps Approved through the conversion
  vs = [v('A', { status: 'approved', smm_ok_at: T0, client_ok_at: T0 }), v('B')];
  d = V.decideRules(vs, { cardStatus: 'Client Approval', mainLink: lnk, now: NOW });
  vs = vs.map((x) => Object.assign({}, x, { parts: d.parts[x.id] }));
  eq(V.partWord(vs[0], 'caption', vs), 'Approved', 'decide: an approved version converts to Approved parts');
  ok(!('id-C' in d.parts) && d.parts['id-A'] && d.parts['id-B'], 'decide: only the card\'s live versions are written');
  vs = [v('A', { smm_ok_at: T0, kasper_ok_at: T0 }), v('B', { status: 'dropped' })];
  d = V.decideRules(vs, { cardStatus: 'Client Approval', mainLink: lnk, now: NOW });
  eq(d.parts, {}, 'decide: a card with a version through Kasper keeps him on the route and converts nothing');
  // (plan) a v2 card moved to Client Approval in Production leaves every unreviewed version unanswerable by the client
  vs = [v('A', { parts: allParts() }), v('B', { parts: allParts({ smm_ok_at: T0 }) })];
  ok(vs.every((x) => V.PARTS.every((p) => !V.clientMayAnswer(x, p, vs, { cardStatus: 'Client Approval' }))), '(plan) moved to Client Approval in Production: no unreviewed version is answerable by the client');

  // ---- answerParts ----
  // (plan) a v2 card with no Kasper OK on any version: the SMM's Approve to Kasper on C leaves C at Kasper, not ready for the client
  vs = [v('A', { parts: allParts() }), v('B', { parts: allParts() }), v('C', Object.assign({ parts: allParts() }, ownFields))];
  const CUR = { video: 'https://f.io/fixture-c', thumbnail: 'https://e.example/t.jpg', caption: 'Own words.|' };
  let a = V.answerParts(vs[2], { stage: 'smm', kind: 'approve', now: NOW, current: CUR });
  vs[2] = Object.assign({}, vs[2], { parts: a.parts });
  ok(words(vs[2], vs).every((w) => w === 'Kasper Approval') && !V.clientMayAnswer(vs[2], 'video', vs), '(plan) the SMM\'s Approve to Kasper on C: C waits for Kasper, not ready for the client');
  // (plan) the SMM's Approve to client on C sets kasper_skipped on C only
  vs = [v('A', { parts: allParts() }), v('B', Object.assign({ parts: allParts() }, ownFields)), v('C', Object.assign({ parts: allParts() }, ownFields))];
  a = V.answerParts(vs[2], { stage: 'smm', kind: 'approve', toClient: true, now: NOW, current: CUR });
  vs[2] = Object.assign({}, vs[2], { parts: a.parts });
  ok(V.PARTS.every((p) => vs[2].parts[p].kasper_skipped) && V.PARTS.every((p) => !V.partRecord(vs[1], p).kasper_skipped && !V.partRecord(vs[0], p).kasper_skipped), '(plan) the SMM\'s Approve to client on C sets kasper_skipped on C only');
  ok(V.clientMayAnswer(vs[2], 'caption', vs) && words(vs[2], vs).every((w) => w === 'Client Approval'), '... and C is with the client');
  a = V.answerParts(vs[2], { stage: 'smm', kind: 'approve', now: NOW, current: CUR });
  ok(V.PARTS.every((p) => a.parts[p].kasper_skipped === false), 'round 10 M3: the SMM\'s Approve to Kasper clears kasper_skipped');
  a = V.answerParts(vs[2], { stage: 'client', kind: 'change', parts: ['thumbnail'], note: 'Brighter please', now: NOW });
  const C2 = Object.assign({}, vs[2], { parts: a.parts });
  eq(words(C2, vs), ['Client Approval', 'Tweaks Needed', 'Client Approval'], 'a change on the thumbnail moves only that part');
  ok(a.parts.thumbnail.rev === 1 && a.parts.video.rev === 0, 'a change bumps only that part\'s rev');
  eq(V.answerParts(C2, { stage: 'client', kind: 'approve', parts: ['thumbnail'], now: NOW, current: CUR }), { error: 'change_open' }, 'approve on a part with a change open is refused');
  eq(V.answerParts(vs[0], { stage: 'kasper', kind: 'approve', now: NOW, current: CUR }), { error: 'stage_order' }, 'Kasper cannot answer a part still with the SMM');
  eq(V.answerParts(vs[0], { stage: 'client', kind: 'change', note: '', now: NOW }), { error: 'note_required' }, 'a change needs a note');
  eq(V.answerParts(v('A', { status: 'dropped' }), { stage: 'smm', kind: 'approve', now: NOW, current: CUR }), { error: 'version_dropped' }, 'a dropped version takes no answer');

  // 21.3 through answerParts (Codex on #2633): approving stores what was approved; an edit afterwards reads For SMM Approval
  let C3 = v('C', Object.assign({ parts: allParts() }, ownFields));
  const VALS = { video: 'https://f.io/fixture-c', thumbnail: 'https://e.example/t.jpg', caption: 'Own words.|' };
  eq(V.answerParts(C3, { stage: 'smm', kind: 'approve', now: NOW }), { error: 'value_required' }, '21.3: an approve without the value it approves is refused');
  for (const stage of ['smm', 'kasper', 'client']) C3 = Object.assign({}, C3, { parts: V.answerParts(C3, { stage, kind: 'approve', now: NOW, current: VALS }).parts });
  eq(V.PARTS.map((p) => V.ownPartWord(C3, p, VALS[p])), ['Approved', 'Approved', 'Approved'], '21.3: approved through SMM, Kasper and the client, unchanged: Approved');
  eq(V.ownPartWord(C3, 'video', 'https://f.io/fixture-c2'), 'For SMM Approval', '21.3: the link changed after the approval: For SMM Approval');
  eq(V.ownPartWord(C3, 'caption', 'Own words.|Comment GUIDE'), 'For SMM Approval', '21.3: a call to action added after the approval reopens the caption part');
  let C4 = v('C', Object.assign({ parts: allParts() }, ownFields));
  C4 = Object.assign({}, C4, { parts: V.answerParts(C4, { stage: 'smm', kind: 'approve', now: NOW, current: VALS }).parts });
  eq(V.answerParts(C4, { stage: 'kasper', kind: 'approve', now: NOW, current: Object.assign({}, VALS, { video: 'https://f.io/fixture-c2' }) }), { error: 'value_changed' }, '21.3: Kasper cannot approve a value the SMM never saw');
  eq(V.ownPartWord(C4, 'video', 'https://f.io/fixture-c2'), 'For SMM Approval', '21.3: a link changed after the SMM\'s approve waits on the SMM, never on Kasper (Codex on #2636)');
  eq(V.ownPartWord(C4, 'video', VALS.video), 'Kasper Approval', '... and the unchanged link waits on Kasper');
  const re = V.answerParts(C4, { stage: 'smm', kind: 'approve', now: NOW, current: Object.assign({}, VALS, { video: 'https://f.io/fixture-c2' }) }).parts;
  ok(re.video.approved_value === V.valueKey('video', 'https://f.io/fixture-c2') && re.video.smm_ok_at === NOW && !re.video.kasper_ok_at, '21.3: the SMM approving the new value anchors it and the part starts again');
  // the call to action rides with the caption (Codex on #2633)
  const Bcta = v('B', { parts: allParts(), cta: 'Own CTA' });
  const Aok = v('A', { parts: approved() });
  ok(V.inherits(Bcta, 'caption') === false && V.partWord(Bcta, 'caption', [Aok, Bcta]) === 'For SMM Approval', 'a version with its own call to action owns its caption part (not borrowed from A)');
  ok(!V.gate([Aok, Object.assign({}, Bcta, { parts: Object.assign(approved(), { caption: V.emptyPart() }) })]).ok, '... so the gate waits for its review');

  // ---- effective fields (3.3, Q-U) ----
  const card = { thumbnail_url: 'https://e.example/card.jpg', caption: 'Card words', cta: 'Card CTA' };
  const vA = v('A', { thumbnail_url: 'https://e.example/a.jpg', caption: 'A words', cta: 'A CTA' });
  const vB = v('B', { caption: 'B words' });
  const vC = v('C');
  const vers = [vA, vB, vC];
  eq(V.effectiveFields(vB, { rules: 'v1', card, versions: vers }), { thumbnail_url: 'https://e.example/card.jpg', caption: 'B words', cta: 'Card CTA' }, 'v1: coalesce(version, card), today\'s reading');
  eq(V.effectiveFields(vB, { card, versions: vers }), { thumbnail_url: 'https://e.example/card.jpg', caption: 'B words', cta: 'Card CTA' }, 'rules null reads as v1 (21.5)');
  eq(V.effectiveFields(vC, { rules: 'v2', cardLetter: 'A', card, versions: vers }), { thumbnail_url: 'https://e.example/card.jpg', caption: 'Card words', cta: 'Card CTA' }, 'v2, A on the card: an empty field reads A\'s value from the card');
  eq(V.effectiveFields(vC, { rules: 'v2', cardLetter: 'B', card, versions: vers }), { thumbnail_url: 'https://e.example/a.jpg', caption: 'A words', cta: 'A CTA' }, 'v2, B on the card: an empty field reads A\'s row, never the card (Q-U)');
  eq(V.effectiveFields(vB, { rules: 'v2', cardLetter: 'B', card, versions: vers }), card, 'v2: the card\'s version reads the card');
  eq(V.effectiveFields(vC, { rules: 'v2', cardLetter: 'B', card, versions: vers, settled: false }), { thumbnail_url: 'https://e.example/card.jpg', caption: 'Card words', cta: 'Card CTA' }, 'v2 before the one-time settle: inherited fields read the card\'s columns as A\'s');
  eq(V.effectiveField(v('C', { caption: '   ' }), 'caption', { rules: 'v2', cardLetter: 'A', card }), 'Card words', 'a blank field counts as empty');

  // ---- readShapeV2 (step 1b): the v2 read answer, from the parts, never the card's status ----
  const L = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'));
  const RV = [v('A', { parts: approved() }), v('B', Object.assign({ parts: allParts({ smm_ok_at: T0 }) }, ownFields)),
    v('C', Object.assign({ parts: { video: part({ change: { by: 'client', note: 'x', at: T0 } }), thumbnail: part(approved().thumbnail), caption: part(approved().caption) } }, ownFields)),
    v('D', { status: 'dropped' })];
  const baseS = L.readShape(RV, { client: false, mainLink: RV[0].frame_url, cardStatus: null, card: {} });
  const S2 = V.readShapeV2(baseS, RV, { client: false, cardLetter: 'A' });
  const row = (l) => S2.versions.find((x) => x.letter === l);
  ok(S2.rules === 'v2' && S2.card_letter === 'A' && S2.card_behind === false, 'readShapeV2: says v2, names the card\'s version, and never asks the page to push the card (card_behind false)');
  eq(row('B').parts, { video: 'Kasper Approval', thumbnail: 'Kasper Approval', caption: 'Kasper Approval' }, 'readShapeV2: each version carries its part words');
  eq(row('B').waits, { smm: false, kasper: true, client: false }, 'readShapeV2: B waits on Kasper');
  eq([row('C').place, row('C').parts.video, row('C').waits.smm], ['new_cut', 'Tweaks Needed', false], 'readShapeV2: C\'s video change: place new_cut, nobody\'s queue until the new cut');
  eq([row('D').parts.video, row('D').waits.smm], ['dropped', false], 'readShapeV2: a dropped version waits on nobody');
  eq(S2.stages_done, { smm: true, kasper: false, client: true }, 'readShapeV2: stages_done read from the parts');
  ok(S2.card_approvable === false, 'readShapeV2: not approvable while B and C are open');
  const SC = V.readShapeV2(L.readShape(RV, { client: true, mainLink: RV[0].frame_url, cardStatus: null, card: {} }), RV, { client: true, cardLetter: 'A' });
  ok(SC.versions.every((x) => !('smm_ok_at' in x) && !('place' in x)) && SC.versions.find((x) => x.letter === 'B').ready === false, 'readShapeV2 (client): no team stamps, no place; B is not ready for the client');
  const RVc = [v('A', { parts: approved({ client_ok_at: null }) }), v('B', Object.assign({ parts: allParts() }, ownFields))];
  const SCc = V.readShapeV2(L.readShape(RVc, { client: true, mainLink: RVc[0].frame_url, cardStatus: null, card: {} }), RVc, { client: true, cardLetter: 'A' });
  ok(SCc.versions.find((x) => x.letter === 'A').ready === true && SCc.versions.find((x) => x.letter === 'B').ready === false, 'readShapeV2 (client): A through the team is ready for the client, B is not');
  // the same versions on a card whose status says Client Approval: nothing changes on v2
  const RVk = [v('A', { parts: allParts() })];
  const Sk = V.readShapeV2(L.readShape(RVk, { client: true, mainLink: RVk[0].frame_url, cardStatus: null, card: {} }), RVk, { client: true, cardLetter: 'A' });
  ok(Sk.versions[0].ready === false, 'readShapeV2: a card moved to Client Approval elsewhere makes no unreviewed version ready (the status is not read)');

  // ---- readShapeV2's effective fields (step 3: the readers; plan 16.4, review H1, M9) ----
  // The card's version is B, so the card carries B's fields; A keeps its own on its row. C owns nothing: it inherits
  // Version A's value, read from A's row, never the card's (which are B's).
  const cardB = { thumbnail_url: 'https://e.example/b-on-card.jpg', caption: 'B words on the card', cta: 'B link in bio' };
  const RVe = [v('A', { thumbnail_url: 'https://e.example/a-own.jpg', caption: 'A own words', cta: 'A own call' }), v('B'), v('C'), v('D', { caption: 'D own words' })];
  const Se = V.readShapeV2(L.readShape(RVe, { client: false, mainLink: RVe[1].frame_url, cardStatus: null, card: cardB }), RVe, { client: false, cardLetter: 'B', card: cardB });
  const eff = (l) => (Se.versions.find((x) => x.letter === l) || {}).effective;
  eq(eff('C'), { thumbnail_url: 'https://e.example/a-own.jpg', caption: 'A own words', cta: 'A own call' }, 'readShapeV2 (step 3): with B on the card, C inherits Version A\'s row, never the card\'s (B\'s) fields');
  eq(eff('B'), { thumbnail_url: 'https://e.example/b-on-card.jpg', caption: 'B words on the card', cta: 'B link in bio' }, 'readShapeV2 (step 3): the card\'s version reads the card');
  eq(eff('A'), { thumbnail_url: 'https://e.example/a-own.jpg', caption: 'A own words', cta: 'A own call' }, 'readShapeV2 (step 3): A, off the card, reads its own row');
  eq(eff('D'), { thumbnail_url: 'https://e.example/a-own.jpg', caption: 'D own words', cta: 'A own call' }, 'readShapeV2 (step 3): a version\'s own field wins, the rest follow A');
  // Step 3: the staff read carries each version's own call to action beside its own thumbnail and caption (null when it
  // has none); the client link carries only the effective one.
  eq(['A', 'C'].map((l) => (Se.versions.find((x) => x.letter === l) || {}).cta), ['A own call', null], 'readShapeV2 (step 3): a staff read carries each version\'s own call to action, null when it has none');
  const SeC = V.readShapeV2(L.readShape(RVe, { client: true, mainLink: RVe[1].frame_url, cardStatus: null, card: cardB }), RVe, { client: true, cardLetter: 'B', card: cardB });
  ok(SeC.versions.every((x) => !('cta' in x)), 'readShapeV2 (step 3, client link): no own call to action on a client read, only the effective one');
  eq((SeC.versions.find((x) => x.letter === 'C') || {}).effective, { thumbnail_url: 'https://e.example/a-own.jpg', caption: 'A own words', cta: 'A own call' }, 'readShapeV2 (step 3, client link): the same inheritance');
  // With A on the card, every version that owns nothing reads the card (A's), as today.
  const SeA = V.readShapeV2(L.readShape(RVe, { client: false, mainLink: RVe[0].frame_url, cardStatus: null, card: cardB }), RVe, { client: false, cardLetter: 'A', card: cardB });
  eq((SeA.versions.find((x) => x.letter === 'C') || {}).effective, { thumbnail_url: 'https://e.example/b-on-card.jpg', caption: 'B words on the card', cta: 'B link in bio' }, 'readShapeV2 (step 3): with A on the card, an inherited field is the card\'s');

  // ---- answerPatchesV2 (step 2): answers write parts ----
  const card2 = { thumbnail_url: 'https://e.example/card.jpg', caption: 'Card words', cta: null };
  const AP = (vs, o) => V.answerPatchesV2(vs, Object.assign({ card: card2, cardLetter: 'A', mainLink: 'https://f.io/card-link' }, o), NOW);
  const apply = (vs, r) => vs.map((x) => { const p = (r.patches || []).find((c) => c.id === x.id); return p ? Object.assign({}, x, p.patch) : x; });
  let W = [v('A'), v('B', { caption: 'B own words' }), v('C')];
  let r2 = AP(W, { stage: 'smm', kind: 'approve', letter: 'B' });
  ok(r2.patches.length === 1 && r2.patches[0].patch.status === 'waiting' && r2.patches[0].patch.parts.video.smm_ok_at === NOW && r2.patches[0].patch.parts.caption.smm_ok_at === NOW
    && !r2.patches[0].patch.parts.thumbnail.smm_ok_at, 'v2 answer: the SMM approving B stamps its own video and caption, never its inherited thumbnail');
  W = apply(W, r2);
  eq(V.PARTS.map((p) => V.partWord(W[1], p, W, { cardLetter: 'A' })), ['Kasper Approval', 'For SMM Approval', 'Kasper Approval'], '... B\'s own parts go to Kasper; its thumbnail follows A (still with the SMM)');
  eq(AP(W, { stage: 'smm', kind: 'approve', letter: 'B', part: 'thumbnail' }), { error: 'part_inherited' }, 'v2 answer: an inherited part cannot be approved on B (it follows Version A)');
  eq(AP(W, { stage: 'client', kind: 'approve', letter: 'B' }), { error: 'nothing_waiting' }, 'v2 answer: the client cannot answer B while it is with Kasper');
  {
    // 17 Dec: B's video link changed after the SMM's OK. The read says it waits on the SMM again; the SMM's Approve must land.
    const Wc = W.map((x) => (x.letter === 'B' ? Object.assign({}, x, { frame_url: 'https://f.io/fixture-b-new' }) : x));
    const rd = V.ownPartWord(Wc[1], 'video', V.currentValues(Wc[1], Wc, { card: card2, cardLetter: 'A', mainLink: 'https://f.io/card-link' }).video);
    eq(rd, 'For SMM Approval', 'v2 answer (17 Dec): a changed link reads as waiting on the SMM');
    const rc = AP(Wc, { stage: 'smm', kind: 'approve', letter: 'B' });
    ok(!rc.error && rc.patches.length === 1 && rc.patches[0].patch.parts.video.approved_value === V.valueKey('video', 'https://f.io/fixture-b-new'), 'v2 answer (17 Dec): the SMM approves the changed link, never nothing_waiting');
    const ra = AP(Wc, { stage: 'smm', kind: 'approve_all' });
    ok(!ra.error && ra.patches.some((c) => c.letter === 'B'), 'v2 answer (17 Dec): Approve all takes the changed version too');
  }
  W = apply(W, AP(W, { stage: 'kasper', kind: 'approve', letter: 'B' }));
  W = apply(W, AP(W, { stage: 'smm', kind: 'approve', letter: 'A' }));
  W = apply(W, AP(W, { stage: 'kasper', kind: 'approve', letter: 'A' }));
  W = apply(W, AP(W, { stage: 'client', kind: 'approve', letter: 'A' }));
  W = apply(W, AP(W, { stage: 'client', kind: 'approve', letter: 'B' }));
  ok(W[0].status === 'approved' && W[1].status === 'approved', 'v2 answer: through SMM, Kasper and the client, A and B read approved (B\'s thumbnail follows A\'s)');
  ok(W[0].parts.video.approved_value === V.valueKey('video', 'https://f.io/card-link'), 'v2 answer: the card\'s version anchors the card\'s own link (the server\'s value, not the page\'s)');
  ok(W[0].parts.caption.approved_value === V.valueKey('caption', 'Card words|'), 'v2 answer: A\'s caption anchors the card\'s caption with its call to action');
  ok(V.gate([W[0], W[1], Object.assign({}, W[2], { status: 'dropped' })]).ok, 'v2 answer: with C dropped, the gate opens');
  const ch = AP(W, { stage: 'client', kind: 'change', letter: 'B', part: 'caption', note: 'Shorter' });
  eq([ch.patches[0].patch.status, ch.patches[0].patch.parts.caption.change.by, ch.patches[0].patch.parts.video.client_ok_at], ['change asked', 'client', NOW], 'v2 answer: a change on B\'s caption moves only that part; B reads change asked');
  eq(AP(W, { stage: 'client', kind: 'change', letter: 'B', part: 'thumbnail', note: 'x' }), { error: 'part_inherited' }, 'v2 answer: no change on a borrowed part ("Give Version B its own" first, 3.6)');
  let W2 = [v('A'), v('B', { caption: 'x' }), v('C', { caption: 'y' })];
  const all = AP(W2, { stage: 'smm', kind: 'approve_all' });
  ok(all.patches.length === 3 && all.patches.every((c) => c.patch.parts.video.smm_ok_at === NOW), 'v2 answer: approve_all approves every version waiting on the SMM');
  W2 = apply(W2, all);
  W2 = W2.map((x) => apply([x], AP(W2, { stage: 'kasper', kind: 'approve', letter: x.letter }))[0]);
  eq(AP(W2, { stage: 'client', kind: 'pass', letter: 'C' }).patches[0].patch, { client_pass_at: NOW }, 'v2 answer: the client\'s Not this one on a version at the client');
  eq(AP([v('A'), v('B')], { stage: 'client', kind: 'pass', letter: 'B' }), { error: 'stage_order' }, 'v2 answer: no Not this one on a version still with the team');
  eq(AP([v('A', { frame_url: null })], { stage: 'smm', kind: 'approve', letter: 'A' }), { error: 'version_has_no_link' }, 'v2 answer: nothing to approve without a link');
  eq(AP([v('A', { status: 'dropped' })], { stage: 'smm', kind: 'approve', letter: 'A' }), { error: 'version_dropped' }, 'v2 answer: a dropped version takes no answer');
  const tc = AP([v('A'), v('B', { caption: 'x' })], { stage: 'smm', kind: 'approve', letter: 'B', toClient: true });
  ok(V.PARTS.filter((p) => p !== 'thumbnail').every((p) => tc.patches[0].patch.parts[p].kasper_skipped), 'v2 answer: Approve to client sets kasper_skipped on the parts it approves');
  ok(V.statusFromParts(v('B', { status: 'on trial', parts: allParts() }), []) === 'on trial', 'statusFromParts: a lifecycle word stays (16.1)');

  // ---- step 2 writes on parts ----
  const okB = v('B', { caption: 'B words', thumbnail_url: 'https://e.example/b.jpg', parts: approved({ approved_value: null }) });
  const okA = v('A', { parts: approved() });
  let f2 = V.fieldsPatchV2([okA, okB], { letter: 'B', caption: 'B new words', cardLetter: 'A' });
  eq([f2.restarted, f2.patch.status, V.ownPartWord(Object.assign({}, okB, f2.patch), 'caption'), V.ownPartWord(Object.assign({}, okB, f2.patch), 'video')],
    [['caption'], 'waiting', 'For SMM Approval', 'Approved'], 'fieldsPatchV2: a caption edit restarts only B\'s caption part (8, only the part that changed)');
  f2 = V.fieldsPatchV2([okA, okB], { letter: 'B', cta: 'Comment GUIDE', cardLetter: 'A' });
  eq(f2.restarted, ['caption'], 'fieldsPatchV2: a call to action restarts the caption part (21.3)');
  f2 = V.fieldsPatchV2([okA, okB], { letter: 'B', thumbnail_url: 'https://e.example/b2.jpg', cardLetter: 'A' });
  eq([f2.restarted, f2.patch.parts.thumbnail.rev], [['thumbnail'], 1], 'fieldsPatchV2: a thumbnail restarts the thumbnail part and bumps its rev');
  const onTrial = Object.assign({}, okB, { status: 'on trial' });
  f2 = V.fieldsPatchV2([okA, onTrial], { letter: 'B', caption: 'Typo fixed', cardLetter: 'A' });
  ok(f2.patch.status === 'on trial' && V.ownPartWord(Object.assign({}, onTrial, f2.patch), 'caption') === 'For SMM Approval', 'fieldsPatchV2: an On-trial version stays On trial; only its caption goes back to the SMM (16.1)');
  eq(V.fieldsPatchV2([okA, okB], { letter: 'A', caption: 'x', cardLetter: 'A' }), { error: 'version_is_card' }, 'fieldsPatchV2: the card\'s version keeps its fields on the card');
  eq(V.fieldsPatchV2([okA, okB], { letter: 'B', caption: 'B words', cardLetter: 'A' }), { patch: null }, 'fieldsPatchV2: the same words write nothing');
  let l2 = V.linkPatchV2([okA, okB], 'B', 'https://f.io/fixture-b2', { cardLetter: 'A' });
  ok(l2.restarted && V.ownPartWord(Object.assign({}, okB, l2.patch), 'video') === 'For SMM Approval' && V.ownPartWord(Object.assign({}, okB, l2.patch), 'caption') === 'Approved', 'linkPatchV2: a replaced link restarts only the video part');
  l2 = V.linkPatchV2([okA, v('C', { frame_url: null, parts: approved() })], 'C', 'https://f.io/fixture-c', { cardLetter: 'A' });
  ok(!l2.restarted, 'linkPatchV2: a first paste keeps what the part had');
  eq(V.linkPatchV2([okA, okB], 'B', 'https://f.io/fixture-a', {}), { error: 'link_used_by_another_version' }, 'linkPatchV2: one link, one version');
  const chB = v('B', { thumbnail_url: 'https://e.example/b.jpg', parts: { video: part(approved().video), thumbnail: part({ change: { by: 'client', note: 'x', at: T0 } }), caption: part(approved().caption) } });
  let n2 = V.newCutPatchV2([okA, chB], 'B', 'thumbnail', { cardLetter: 'A' });
  ok(V.ownPartWord(Object.assign({}, chB, n2.patch), 'thumbnail') === 'For SMM Approval' && n2.patch.status === 'waiting' && !('revision' in n2.patch), 'newCutPatchV2: New thumbnail ready restarts the thumbnail part only');
  eq(V.newCutPatchV2([okA, chB], 'B', 'video', {}), { error: 'version_not_change_asked' }, 'newCutPatchV2: no new cut on a part with no change asked');
  const card3 = { thumbnail_url: 'https://e.example/card.jpg', caption: 'Card words', cta: null };
  let s2 = V.statusPatchV2([okA, v('B', { caption: 'x', thumbnail_url: 'https://e.example/t.jpg' })], { letter: 'B', status: 'Approved', card: card3, cardLetter: 'A', mainLink: 'https://f.io/card' }, NOW);
  ok(s2.patch.status === 'approved' && s2.patch.parts.caption.approved_value === V.valueKey('caption', 'x|'), 'statusPatchV2: Approved stamps every own part and anchors what is there now');
  s2 = V.statusPatchV2([okA, v('B', { caption: 'x' })], { letter: 'B', status: 'Approved', part: 'thumbnail', card: card3, cardLetter: 'A' }, NOW);
  eq(s2, { error: 'part_inherited' }, 'statusPatchV2: no status on a borrowed part');
  s2 = V.statusPatchV2([okA, okB], { letter: 'B', status: 'Tweaks Needed', part: 'video', card: card3, cardLetter: 'A' }, NOW);
  ok(s2.patch.status === 'change asked' && s2.patch.parts.video.change && !s2.patch.parts.caption.change, 'statusPatchV2: Tweaks Needed on the video only');
  s2 = V.statusPatchV2([okA, Object.assign({}, okB, { client_pass_at: T0 })], { letter: 'B', status: 'Client Approval', card: card3, cardLetter: 'A' }, NOW);
  ok(s2.patch.client_pass_at === null, 'statusPatchV2: Client Approval clears the client\'s pass ("ask again", 21.8)');
  const rs = V.restorePatchV2([okA, Object.assign({}, okB, { status: 'dropped' })], 'B', { cardLetter: 'A' });
  ok(rs.patch.status === 'waiting' && V.PARTS.every((p) => V.ownPartWord(Object.assign({}, okB, rs.patch), p) === 'For SMM Approval'), 'restorePatchV2: Bring back restarts every part');

  // reads compare approved values with what is there now (21.3; Codex on #2638)
  {
    const cardR = { thumbnail_url: 'https://e.example/card.jpg', caption: 'Card words', cta: null };
    let R2 = [v('A'), v('B')];
    const APr = (vs, o) => V.answerPatchesV2(vs, Object.assign({ card: cardR, cardLetter: 'A', mainLink: 'https://f.io/card-link' }, o), NOW);
    for (const stage of ['smm', 'kasper', 'client']) for (const L2 of ['A', 'B']) R2 = apply(R2, APr(R2, { stage, kind: 'approve', letter: L2 }));
    const shapeOf = (c) => V.readShapeV2(L.readShape(R2, { client: false, mainLink: 'https://f.io/card-link', cardStatus: null, card: c }), R2, { client: false, cardLetter: 'A', card: c, mainLink: 'https://f.io/card-link' });
    let S3 = shapeOf(cardR);
    ok(S3.versions.every((x) => x.parts.caption === 'Approved' && !x.waits.smm), 'read: approved and unchanged, nothing waits');
    S3 = shapeOf(Object.assign({}, cardR, { caption: 'Card words, edited on the card' }));
    const a3 = S3.versions.find((x) => x.letter === 'A'), b3 = S3.versions.find((x) => x.letter === 'B');
    ok(a3.parts.caption === 'For SMM Approval' && a3.waits.smm && a3.parts.video === 'Approved', 'read: the card\'s caption edited after approval: A\'s caption waits on the SMM again, its video stays approved');
    ok(b3.parts.caption === 'For SMM Approval' && !b3.waits.smm, 'read: B, which inherits the caption, follows A (its own queue entry is A\'s)');
    S3 = shapeOf(cardR);
    const S4 = V.readShapeV2(L.readShape(R2, { client: false, mainLink: 'https://f.io/card-link-2', cardStatus: null, card: cardR }), R2, { client: false, cardLetter: 'A', card: cardR, mainLink: 'https://f.io/card-link-2' });
    ok(S4.versions.find((x) => x.letter === 'A').waits.smm, 'read: a new link attached in Production on the card\'s version reopens its video');
  }

  // imports and the card-link heal restart only the video part on v2 (Codex on #2638)
  {
    const L3 = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'));
    const IV = [v('A', { parts: approved() }), v('B', { caption: 'x', thumbnail_url: 'https://e.example/t.jpg', status: 'approved', parts: approved() })];
    const plan = L3.importPlan(IV, [{ letter: 'B', link: 'https://f.io/fixture-b-new' }], IV[0].frame_url);
    const u2 = V.linkUpdatesV2(IV, plan.updates, 'A');
    const nb = Object.assign({}, IV[1], u2.updates[0].patch);
    ok(V.ownPartWord(nb, 'video') === 'For SMM Approval' && V.ownPartWord(nb, 'caption') === 'Approved' && nb.status === 'waiting' && u2.updates[0].restarted,
      'import on v2: B\'s replaced link restarts its video part only; it waits on the SMM again');
    const heal = L3.healMainPatch(IV, 'https://f.io/fixture-a-from-production');
    const h2 = V.linkUpdatesV2(IV, [heal], 'A');
    ok(V.ownPartWord(Object.assign({}, IV[0], h2.updates[0].patch), 'video') === 'For SMM Approval', 'heal on v2: a new link from Production on the card\'s version restarts its video part');
  }

  ok(V.V2_LETTERS.join('') === 'ABCDE', 'adding stops at E on v2 (Q17)');

  // Kasper's history from the ledger (plan step 1b, round 16 H1): what a v2 row carries
  {
    const atKasper = v('B', { parts: allParts({ smm_ok_at: T0 }) });
    const toClient = { id: 'id-B', letter: 'B', patch: { parts: allParts({ smm_ok_at: T0, kasper_skipped: true }) } };
    eq(V.ledgerPayloadV2(atKasper, toClient, { part: null, role: 'smm' }), { part: null, kasper_skipped: true, parts_skipped: ['video', 'thumbnail', 'caption'], to_word: 'Client Approval' },
      'ledger: the SMM sends B to the client past Kasper: a skip of every part, by the SMM, to Client Approval');
    const picked = { id: 'id-B', letter: 'B', patch: { parts: Object.assign(allParts({ smm_ok_at: T0 }), { video: part({ smm_ok_at: T0, kasper_ok_at: NOW }) }) } };
    eq(V.ledgerPayloadV2(atKasper, picked, { part: 'video', role: 'admin' }), { part: 'video', kasper_skipped: true, parts_skipped: ['video'], to_word: 'Client Approval' },
      'ledger: a status pick that stamps Kasper\'s OK on the video for him is a skip of the video (plan: B moved to Client Approval by the SMM)');
    eq(V.ledgerPayloadV2(atKasper, picked, { part: 'video', role: 'kasper' }), { part: 'video' }, 'ledger: Kasper\'s own approve is his decision, never a skip');
    // The answer path itself (Codex on #2649): the SMM's Approve to the client stores the version as "waiting"; the row
    // still says where the parts went.
    const AV = [v('A', { parts: allParts() }), v('B', Object.assign({}, ownFields, { parts: allParts() }))];
    const ans = V.answerPatchesV2(AV, { stage: 'smm', kind: 'approve', letter: 'B', toClient: true, needsClient: true, card: {}, cardLetter: 'A', mainLink: AV[0].frame_url }, NOW);
    const pay = V.ledgerPayloadV2(AV[1], ans.patches[0], { part: null, role: 'smm' });
    ok(ans.patches[0].patch.status === 'waiting' && pay.kasper_skipped === true && pay.to_word === 'Client Approval',
      'ledger: the SMM\'s Approve to the client: the version is stored "waiting", the row says Client Approval (' + JSON.stringify(pay) + ')');
    const already = v('B', { parts: allParts({ smm_ok_at: T0, kasper_ok_at: T0 }) });
    eq(V.ledgerPayloadV2(already, { id: 'id-B', letter: 'B', patch: { parts: allParts({ smm_ok_at: T0, kasper_ok_at: T0, client_ok_at: NOW }) } }, { part: null, role: 'client' }), { part: null },
      'ledger: a part already past Kasper (his own OK) is not a new skip when the client answers');
    eq(V.ledgerPayloadV2(atKasper, { id: 'id-B', letter: 'B', patch: { status: 'waiting' } }, { part: 'caption', role: 'smm' }), { part: 'caption' }, 'ledger: a row with no parts only names its part');
  }

  // S1 and Q1 (plan step 1b): on a Scheduled or Posted v2 card the client leaves notes only; an Approve only on a send-back
  {
    const atClient = allParts({ smm_ok_at: T0, kasper_ok_at: T0 });
    const SV = [v('A', { parts: approved() }), v('B', { parts: atClient }), v('C', Object.assign({}, ownFields, { parts: Object.assign(approved(), { caption: part({ smm_ok_at: T0, kasper_ok_at: T0 }) }) }))];
    const R = (o) => V.scheduledClientRefusal(SV, Object.assign({ cardLetter: 'A' }, o));
    eq(R({ kind: 'change', letter: 'B' }), 'card_scheduled', 'scheduled: a client change is refused, even on a version sent back');
    eq(R({ kind: 'pass', letter: 'B' }), 'card_scheduled', 'scheduled: "Not this one" is refused');
    eq(R({ kind: 'approve', letter: 'A' }), 'card_scheduled', 'scheduled: an Approve on a version nothing sent back is refused');
    eq(R({ kind: 'approve', letter: 'B' }), null, 'scheduled: an Approve on a version sent back to the client goes on (Q1)');
    eq(R({ kind: 'approve', letter: 'C', part: 'caption' }), null, 'scheduled: an Approve on the part sent back goes on');
    eq(R({ kind: 'approve', letter: 'C', part: 'video' }), 'card_scheduled', 'scheduled: an Approve on a part of it nothing sent back is refused');
    eq(R({ kind: 'approve', letter: 'C' }), null, 'scheduled: the version\'s Approve with no part named goes on when one of its parts waits on the client');
    eq(R({ kind: 'approve', letter: 'Z' }), 'card_scheduled', 'scheduled: an unknown letter is refused');
  }

  // expected_revision (16.6, round 9 M3): a number is the version's revision; {part, rev} one part's rev, v2 only
  {
    const RV = v('C', { revision: 2, parts: { video: part({ rev: 1 }), thumbnail: part(), caption: part({ rev: 3 }) } });
    eq(V.revisionCheck(RV, undefined, { v2: true }), null, 'revision: left out, nothing is checked (pages from before)');
    eq(V.revisionCheck(RV, 2, { v2: false }), null, 'revision: the version\'s revision, unchanged: go on (v1)');
    eq(V.revisionCheck(RV, '2', { v2: true }), null, 'revision: as text too');
    eq(V.revisionCheck(RV, 1, { v2: false }), 'conflict', 'revision: a new cut since: conflict');
    eq(V.revisionCheck(RV, { part: 'caption', rev: 3 }, { v2: true }), null, 'revision: the caption\'s rev, unchanged: go on');
    eq(V.revisionCheck(RV, { part: 'caption', rev: 2 }, { v2: true }), 'conflict', 'revision: a held caption change on C cannot reopen a caption restarted since (plan)');
    eq(V.revisionCheck(RV, { part: 'thumbnail', rev: 0 }, { v2: true }), null, 'revision: a fix on another part does not move this part (plan: no version_moved from a fix elsewhere)');
    eq(V.revisionCheck(v('B'), { part: 'video', rev: 0 }, { v2: true }), null, 'revision: a part with no record has rev 0 (round 10 L6)');
    eq(V.revisionCheck(RV, { part: 'caption', rev: 3 }, { v2: false }), 'expected_revision_invalid', 'revision: {part, rev} on a v1 card is refused, never guessed');
    eq(V.revisionCheck(RV, { part: 'cta', rev: 0 }, { v2: true }), 'expected_revision_invalid', 'revision: an unknown part is refused');
    eq(V.revisionCheck(RV, { part: 'caption', rev: -1 }, { v2: true }), 'expected_revision_invalid', 'revision: a negative rev is refused');
    eq(V.revisionCheck(RV, 'two', { v2: true }), 'expected_revision_invalid', 'revision: a word is refused');
    eq(V.revisionCheck(RV, [2], { v2: true }), 'expected_revision_invalid', 'revision: a list is refused');
    const L4 = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'));
    const RVS = [v('A'), RV];
    const SR = V.readShapeV2(L4.readShape(RVS, { client: false, mainLink: RVS[0].frame_url, cardStatus: null, card: {} }), RVS, { client: false, cardLetter: 'A', card: {}, mainLink: RVS[0].frame_url });
    eq(SR.versions.find((x) => x.letter === 'C').revs, { video: 1, thumbnail: 0, caption: 3 }, 'read: each part\'s rev, for the page to send back');
    eq(SR.versions.find((x) => x.letter === 'A').revs, { video: 0, thumbnail: 0, caption: 0 }, 'read: a version with no parts reads rev 0 on each');
    const restarted = V.restartPart(RV.parts, 'caption');
    eq(V.revisionCheck(Object.assign({}, RV, { parts: restarted }), { part: 'caption', rev: 3 }, { v2: true }), 'conflict', 'revision: a restart raises the part\'s rev, so a write made before it is a conflict');
  }

  // Step 4 (3.4, Q-N, 16.6): the morning rule, Start trial, Schedule and Unschedule, Kasper's member ids.
  {
    const at = (iso) => Date.parse(iso);
    const base = { scheduledAt: '2026-11-10T10:00:00Z', scheduledDate: '2026-11-14', cardStatus: 'Scheduled' };
    // 14 Nov 2026 is EST (UTC-5): 06:00 ET is 11:00 UTC.
    eq(V.morningDue({ ...base, nowMs: at('2026-11-14T10:59:00Z') }), false, 'morning (Q-N): 05:59 US Eastern on the date: not yet');
    eq(V.morningDue({ ...base, nowMs: at('2026-11-14T11:00:00Z') }), true, 'morning (Q-N): 06:00 US Eastern on the date: starts');
    eq(V.morningDue({ ...base, nowMs: at('2026-11-16T03:00:00Z') }), true, 'morning (L8): any hour once the date has passed ("on or before", never "equals")');
    eq(V.morningDue({ ...base, nowMs: at('2026-11-13T23:00:00Z') }), false, 'morning: the day before: no');
    eq(V.morningDue({ ...base, scheduledDate: '2026-07-14', nowMs: at('2026-07-14T10:00:00Z') }), true, 'morning: daylight saving (EDT, UTC-4): 06:00 ET is 10:00 UTC');
    eq(V.morningDue({ ...base, scheduledAt: null, nowMs: at('2026-11-16T12:00:00Z') }), false, 'morning: not scheduled from the strip: no');
    eq(V.morningDue({ ...base, cardStatus: 'In Progress', nowMs: at('2026-11-16T12:00:00Z') }), false, 'morning (2.2 item 4): video moved off Scheduled: no');
    eq(V.morningDue({ ...base, scheduledDate: '14/11/2026', nowMs: at('2026-11-16T12:00:00Z') }), false, 'morning: an unreadable date: no');
    eq(V.isScheduled({ scheduled_at: 'x' }, { video_status: 'Approved' }), true, 'scheduled (#2648): scheduled_at alone');
    eq(V.isScheduled({}, { video_status: 'Posted' }), true, 'scheduled: the card Posted');
    eq(V.isScheduled(null, { video_status: 'Client Approval' }), false, 'scheduled: neither');

    const okP = () => ({ smm_ok_at: 't', kasper_ok_at: 't', client_ok_at: 't', rev: 0 });
    const allOk = { video: okP(), thumbnail: okP(), caption: okP() };
    const SA = [v('A', { parts: allOk }), v('B', { parts: allOk }), v('C', { status: 'dropped' })];
    const st = V.trialStartPatchesV2(SA, { now: 'N', cardLetter: 'A' });
    eq(st.patches.map((c) => c.letter + ':' + c.patch.status + ':' + c.patch.trial_ends_at), ['A:on trial:null', 'B:on trial:null'], 'start: every counted version On trial, no 24 h end; a dropped one stays dropped');
    eq(V.trialStartPatchesV2([v('A', { parts: allOk, status: 'on trial' }), v('B', { parts: allOk })], { now: 'N', cardLetter: 'A' }).patches, [], 'start: already on trial: nothing (never started twice)');
    const one = V.trialStartPatchesV2([v('A', { parts: allOk }), v('B', { status: 'dropped' })], { now: 'N', cardLetter: 'A' });
    eq([one.error, one.gate.reason], ['needs_two', 'needs_two'], 'start: one counted version is refused (a trial of one is a plain post)');
    const unap = V.trialStartPatchesV2([v('A', { parts: allOk }), v('B', { caption: 'B own words', parts: { video: okP(), thumbnail: okP(), caption: part({}) } })], { now: 'N', cardLetter: 'A' });
    eq([unap.error, unap.gate.letter, unap.gate.part], ['not_all_approved', 'B', 'caption'], 'start: an unapproved version is refused, named with its part');
    const pass = V.trialStartPatchesV2([v('A', { parts: allOk }), v('B', { parts: allOk }), v('C', { parts: allOk, client_pass_at: 't' })], { now: 'N', cardLetter: 'A' });
    eq([pass.error, pass.gate.reason, pass.gate.letter], ['not_all_approved', 'passed', 'C'], 'start (H1): a version the client passed on blocks until dropped or asked again');
    eq(V.trialStartPatchesV2([v('A', { parts: allOk, status: 'winner' }), v('B', { parts: allOk })], { now: 'N' }).error, 'winner_picked', 'start: refused after a winner');
    eq(V.trialStartPatchesV2(SA, { now: 'N', closed: true }).error, 'trial_closed', 'start: refused on a trial ended without a winner');

    const sch = (o) => V.scheduleCheckV2(SA, Object.assign({ schedule: true, sw: {}, card: { video_status: 'Approved' }, cardLetter: 'A', now: 'N' }, o));
    eq(sch({}).patch, { scheduled_at: 'N' }, 'schedule: the gate passes: scheduled_at is written');
    eq(sch({ sw: { scheduled_at: 'old' } }).patch, {}, 'schedule: already scheduled: nothing to write');
    eq(sch({ card: { video_status: 'Posted' } }).error, 'card_posted', 'schedule (Q-W): refused on a Posted card');
    eq(sch({ sw: { trial_closed_at: 't' } }).error, 'trial_closed', 'schedule: refused on a closed trial');
    eq(V.scheduleCheckV2([v('A', { parts: allOk }), v('B')], { schedule: true, sw: {}, card: {}, cardLetter: 'A', now: 'N' }).error, 'not_all_approved', 'schedule: held on the server by the gate');
    eq(sch({ schedule: false, sw: { scheduled_at: 'old' } }).patch, { scheduled_at: null }, 'unschedule: clears scheduled_at');
    eq(V.scheduleCheckV2([v('A', { parts: allOk, status: 'on trial' }), v('B', { parts: allOk, status: 'on trial' })], { schedule: false, sw: { scheduled_at: 'x' }, card: {}, now: 'N' }).error, 'trial_running', 'unschedule: refused once the trial runs');

    eq(V.kasperMemberIds({ member_ids: ['0000AAAA-0000-4000-8000-000000000001', 'Kasper', 7] }), ['0000aaaa-0000-4000-8000-000000000001'], 'Kasper: member ids only, never a name');
    eq(V.kasperMemberIds(null), [], 'Kasper: no flag, no ids (no admin is refused)');
    // 16.1 (step 4 part 2): an On-trial version an edit restarted waits on the SMM again; its part words are read under
    // the lifecycle word; the client may approve its part once it reaches them.
    {
      const LT = await import(path.join(__dirname, '..', 'supabase', 'functions', 'trial-reels', 'logic.mjs'));
      const OT = [v('A', { status: 'on trial', parts: allOk }), v('B', { status: 'on trial', caption: 'B own', parts: { video: okP(), thumbnail: okP(), caption: part({}) } })];
      const RS = V.readShapeV2(LT.readShape(OT, { client: false, mainLink: OT[0].frame_url, cardStatus: null, card: {} }), OT, { client: false, cardLetter: 'A', card: {}, mainLink: OT[0].frame_url });
      const B = RS.versions.find((x) => x.letter === 'B');
      eq([B.parts.caption, B.part_words.caption, B.waits.smm], ['on trial', 'For SMM Approval', true], 'on trial (16.1): the restarted caption waits on the SMM; part_words carries its word under the lifecycle');
      const atClient = [OT[0], v('B', { status: 'on trial', caption: 'B own', parts: { video: okP(), thumbnail: okP(), caption: part({ smm_ok_at: 't', kasper_ok_at: 't' }) } })];
      eq(V.clientMayAnswer(atClient[1], 'caption', atClient, { cardLetter: 'A' }), true, 'on trial (Q1): the client may approve the On-trial version\'s part that reached them');
      eq(V.clientMayAnswer(v('C', { status: 'lost', parts: allOk }), 'caption', atClient, { cardLetter: 'A' }), false, 'a Not chosen version: never');
    }
    eq(V.KASPER_ACTIONS.slice().sort(), ['schedule', 'trial_clear', 'trial_start', 'unschedule', 'winner_undo'], 'Kasper: Clear, Schedule, Unschedule and Start (and Clear\'s action name)');
  }

  // Step 5 (16.3, 3.4 point 5, 16.7): the swap's server rules.
  {
    const okP = () => ({ smm_ok_at: 't', kasper_ok_at: 't', client_ok_at: 't', rev: 0 });
    const allOk = { video: okP(), thumbnail: okP(), caption: okP() };
    const OT = [v('A', { status: 'on trial', parts: allOk }), v('B', { status: 'on trial', caption: 'B own', parts: allOk }), v('C', { status: 'dropped' })];
    const b = (o) => V.swapBeginCheck(OT, Object.assign({ card_letter: 'A' }, o.sw || {}), Object.assign({ direction: 'pick', letter: 'B', attemptId: 'att-00000001', by: 'x', now: 'N', cardLetter: 'A' }, o));
    eq([b({}).record.state, b({}).record.target, b({}).record.before.card_letter], ['pending', 'B', 'A'], 'swap: a pick starts pending, with the outgoing card version');
    eq(b({ letter: 'C' }).error, 'version_not_on_trial', 'swap: the pick refuses a version not On trial');
    eq(b({ attemptId: 'x' }).error, 'attempt_invalid', 'swap: an attempt id must be 8 to 64 safe characters');
    eq(b({ sw: { swap_record: { state: 'pending' } } }).error, 'swap_in_progress', 'swap: never over a pending marker');
    eq(b({ sw: { winner_letter: 'A' } }).error, 'winner_picked', 'swap: no second pick');
    eq(V.swapBeginCheck([v('A', { status: 'on trial', parts: allOk }), v('B', { status: 'on trial', caption: 'B', parts: { video: okP(), thumbnail: okP(), caption: part({}) } })], { card_letter: 'A' },
      { direction: 'pick', letter: 'B', attemptId: 'att-00000001', now: 'N', cardLetter: 'A' }).error, 'not_all_approved', 'swap: the pick refuses a version whose parts are not all approved (an edit during the trial)');
    eq(b({ direction: 'clear', sw: { winner_letter: 'B', swap_record: { state: 'done', direction: 'pick', before: { card_letter: 'A' } } } }).record.target, 'A', 'swap: Clear starts from a done pick and returns to the card\'s earlier version');
    eq(b({ direction: 'clear', sw: { winner_letter: 'B', swap_record: { state: 'done', direction: 'drop' } } }).error, 'clear_needs_pick', 'swap: a drop record is never cleared');
    eq(V.fileCardFieldsPatch(OT, 'A', { thumbnail_url: 'https://e/a.jpg', caption: 'Card', cta: null }), { thumbnail_url: 'https://e/a.jpg', caption: 'Card' }, 'swap: the outgoing card version\'s fields are filed where they differ');
    eq(V.winnerPatchesV2(OT, 'B').map((c) => c.letter + ':' + c.patch.status), ['A:lost', 'B:winner'], 'pick: the winner and Not chosen; a dropped version stays');
    const cl = V.clearPatchesV2([v('A', { status: 'lost', parts: allOk }), v('B', { status: 'winner', parts: allOk }), v('C', { status: 'dropped' })]);
    eq(cl.map((c) => c.letter + ':' + c.patch.status + ':' + c.patch.parts.video.rev), ['A:waiting:1', 'B:waiting:1'], 'Clear: every trial version back in review, each part restarted');
    eq(V.endTrialPatchesV2(OT).patches.map((c) => c.patch.status), ['no clear winner', 'no clear winner'], 'End without a winner: On trial versions become no clear winner');
    eq(V.endTrialPatchesV2([v('A')]).error, 'trial_not_running', 'End: refused when nothing is on trial');
    ok(V.swapStalled({ state: 'pending', progress_at: '2026-11-16T10:00:00Z' }, Date.parse('2026-11-16T10:02:01Z')) && !V.swapStalled({ state: 'pending', progress_at: '2026-11-16T10:00:00Z' }, Date.parse('2026-11-16T10:01:00Z')),
      'swap: "did not finish" only after about two minutes without progress');
  }

  // ---- step 8 (16.2): a staff send-back after Scheduled: "team only" unless the client's OK is asked for again ----
  {
    const C = v('C', Object.assign({ parts: approved() }, ownFields));
    const back = (needsClient) => V.answerPatchesV2([v('A', { parts: approved() }), C], { stage: 'smm', kind: 'change', letter: 'C', note: 'Shorter', part: 'video', needsClient, cardLetter: 'A' }, NOW).patches[0].patch;
    const off = back(false), on = back(true);
    eq([off.parts.video.change.needs_client, on.parts.video.change.needs_client], [false, true], 'step 8: the send-back stores the sender\'s choice on the part\'s change');
    // The new cut restarts the part: team only ends at Approved after the team; with the box ticked, at the client.
    const cut = (parts) => V.restartPart(parts, 'video').video;
    const route = (pv) => { const x = Object.assign({}, C, { parts: Object.assign({}, approved(), { video: Object.assign(pv, { smm_ok_at: T0, kasper_ok_at: T0 }) }) }); return V.partWord(x, 'video', [x]); };
    eq([cut(off.parts).client_needed, route(cut(off.parts))], [false, 'Approved'], 'step 8: team only: after the SMM and Kasper the part is Approved, never waiting on the client');
    eq([cut(on.parts).client_needed, route(cut(on.parts))], [true, 'Client Approval'], 'step 8: "Needs the client\'s OK again": the route ends at the client');
    eq(V.restartPart({ video: part({ client_needed: false }) }, 'video').video.client_needed, false, 'step 8: a restart with no change record keeps the part\'s own choice');
    eq(V.restartPart({ video: part() }, 'video').video.client_needed, true, 'step 8: by default a part still ends at the client (before Scheduled)');
    // The card's status menu, Tweaks Needed on a Scheduled card.
    eq(V.statusPatchV2([v('A', { parts: approved() }), C], { letter: 'C', status: 'Tweaks Needed', part: 'video', cardLetter: 'A', needsClient: false }, NOW).patch.parts.video.change.needs_client, false,
      'step 8: the status menu\'s Tweaks Needed carries the same choice');
    // The client read: "Your team is updating Version C" while C is with the team and will come to the client.
    const withTeam = Object.assign({}, C, { status: 'waiting', parts: Object.assign({}, approved(), { video: part({ smm_ok_at: T0 }) }) });
    const vs = [v('A', { parts: approved() }), withTeam];
    const base = L.readShape(vs, { client: true, mainLink: vs[0].frame_url, cardStatus: null, card: {} });
    const sh = V.readShapeV2(base, vs, { client: true, cardLetter: 'A', card: {} });
    const rowC = sh.versions.find((x) => x.letter === 'C');
    ok(rowC && rowC.updating === true && rowC.ready === false, 'step 8: the client read marks C "updating" while it is with the team and will come to the client');
    const teamOnly = Object.assign({}, withTeam, { parts: Object.assign({}, approved(), { video: part({ smm_ok_at: T0, client_needed: false }) }) });
    const vs2 = [v('A', { parts: approved() }), teamOnly];
    const sh2 = V.readShapeV2(L.readShape(vs2, { client: true, mainLink: vs2[0].frame_url, cardStatus: null, card: {} }), vs2, { client: true, cardLetter: 'A', card: {} });
    ok(sh2.versions.find((x) => x.letter === 'C').updating === false, 'step 8: a team-only fix is not shown to the client as coming to them');
  }

  // ---- step 8 (3.6): deleting a change comment reopens that part ----
  {
    const B = v('B', Object.assign({ parts: approved({ client_ok_at: null }) }, ownFields));
    const asked = V.answerPatchesV2([v('A', { parts: approved() }), B], { stage: 'client', kind: 'change', letter: 'B', note: 'Shorter hook', part: 'video', cardLetter: 'A' }, NOW).patches[0].patch;
    const Bc = Object.assign({}, B, asked);
    eq(V.partWord(Bc, 'video', [Bc]), 'Tweaks Needed', 'step 8: the client\'s change puts B\'s video at Tweaks Needed');
    const w = V.withdrawPatchV2([v('A', { parts: approved() }), Bc], { letter: 'B', part: 'video', note: 'Shorter hook', by: 'client', cardLetter: 'A' });
    const Bw = Object.assign({}, Bc, w.patch);
    eq([w.patch.parts.video.change, V.partWord(Bw, 'video', [Bw])], [null, 'Client Approval'], 'step 8: deleting that comment reopens the part where it was (waiting on the client again)');
    eq(V.withdrawPatchV2([Bc], { letter: 'B', part: 'video', note: 'An older note', by: 'client', cardLetter: 'A' }).error, 'change_moved', 'step 8: an older comment never withdraws a newer change');
    const staffAsked = Object.assign({}, B, V.answerPatchesV2([B], { stage: 'smm', kind: 'change', letter: 'B', note: 'Team note', part: 'caption', cardLetter: 'A' }, NOW).patches[0].patch);
    eq(V.withdrawPatchV2([staffAsked], { letter: 'B', part: 'caption', by: 'client', cardLetter: 'A' }).error, 'not_yours', 'step 8: a client cannot withdraw the team\'s change');
    eq(V.withdrawPatchV2([B], { letter: 'B', part: 'video', by: 'staff', cardLetter: 'A' }).error, 'no_change', 'step 8: nothing to withdraw when no change is open');
  }

  // ---- the urgent ping to Kasper on a v2 trial card (OPEN_REPAIRS 738) ----
  {
    const atKasper = () => allParts({ smm_ok_at: T0 });
    const A = v('A', { parts: atKasper() });
    const B = v('B', Object.assign({}, ownFields, { parts: allParts({ held: true }) }));
    const o = { cardLetter: 'A' };
    eq(V.kasperWaiting([A, B], o).map((w) => w.key), ['A.video.0', 'A.thumbnail.0', 'A.caption.0'], 'ping: what waits on Kasper is each own part at Kasper Approval, keyed by letter, part and rev');
    eq(V.kasperWaiting([v('A', { parts: approved() }), v('B', { parts: atKasper() })], o).map((w) => w.key), ['B.video.0'], 'ping: a part that follows Version A is never counted on the version that borrows it');
    eq(V.kasperWaiting([v('A', { parts: approved() }), v('B', Object.assign({}, ownFields, { status: 'dropped', parts: atKasper() }))], o), [], 'ping: a dropped version does not wait on him');
    eq(V.kasperWaiting([v('A', { parts: approved() }), v('B', Object.assign({}, ownFields, { client_pass_at: T0, parts: atKasper() }))], o), [], 'ping: nor one the client passed on');
    eq(V.kasperWaiting([v('A', { status: 'lost', parts: atKasper() }), v('B', Object.assign({}, ownFields, { status: 'winner', parts: atKasper() }))], o), [], 'ping: nor a version that won or lost');
    eq(V.kasperWaiting([v('A', { status: 'on trial', parts: atKasper() })], o).length, 3, 'ping: a version on trial that an edit sent back to him does');
    eq(V.kasperPingMark([v('A', { parts: approved() }), B], { by: 'SyncView', now: NOW, cardLetter: 'A' }).error, 'not_waiting_on_kasper', 'ping: refused when nothing waits on him');
    const made = V.kasperPingMark([A, B], { by: 'SyncView', now: NOW, cardLetter: 'A' });
    eq([made.mark.at, made.mark.by, made.mark.keys.length, made.letters], [NOW, 'SyncView', 3, ['A']], 'ping: the marker says when, from where, what waited and for which versions');
    eq(V.kasperPingRead(null, [A, B], o), { waits: ['A'], parts: ['video', 'thumbnail', 'caption'], live: false, at: null, by: null }, 'ping: no marker: the read says who waits and that no ping is live');
    eq(V.kasperPingRead(made.mark, [A, B], o), { waits: ['A'], parts: ['video', 'thumbnail', 'caption'], live: true, at: NOW, by: 'SyncView' }, 'ping: live while what it was sent for still waits');
    const oneLeft = v('A', { parts: { video: part({ smm_ok_at: T0 }), thumbnail: part({ smm_ok_at: T0, kasper_ok_at: T0 }), caption: part({ smm_ok_at: T0, kasper_ok_at: T0 }) } });
    eq([V.kasperPingRead(made.mark, [oneLeft, B], o).live, V.kasperPingRead(made.mark, [oneLeft, B], o).parts], [true, ['video']], 'ping: still live while one of those parts waits');
    const answered = v('A', { parts: allParts({ smm_ok_at: T0, kasper_ok_at: T0 }) });
    const Blater = v('B', Object.assign({}, ownFields, { parts: atKasper() }));
    eq(V.kasperPingRead(made.mark, [answered, Blater], o), { waits: ['B'], parts: ['video', 'thumbnail', 'caption'], live: false, at: null, by: null }, 'ping: spent once he has answered it; a version that reaches him later is a new ask');
    const asked = Object.assign({}, A, { parts: V.answerParts(A, { stage: 'kasper', kind: 'change', parts: ['video'], note: 'Tighter', now: NOW }).parts });
    const back = Object.assign({}, asked, { parts: Object.assign({}, asked.parts, { video: Object.assign({}, asked.parts.video, { change: null }) }) });
    eq([V.ownPartWord(back, 'video'), V.kasperPingRead({ at: NOW, by: null, keys: ['A.video.0'] }, [back, B], o).live], ['Kasper Approval', false], 'ping: a part he sent back that returns to him is a new round (its rev moved)');
    eq(V.kasperPingRead({ keys: ['A.video.0'] }, [A, B], o).live, false, 'ping: a marker with no time is no marker');
    eq(V.kasperPingRead([], [A, B], o).live, false, 'ping: nor is a malformed one');
  }

  // ---- clients do not review trials (8 Dec 2026) ----
  {
    const atClient = () => allParts({ smm_ok_at: T0, kasper_ok_at: T0 });
    const A = v('A', Object.assign({}, ownFields, { parts: atClient() }));
    const B = v('B', Object.assign({}, ownFields, { parts: atClient() }));
    eq(V.PARTS.map((p) => V.ownPartWord(B, p)), ['Client Approval', 'Client Approval', 'Client Approval'], 'client step: by default a version waits on the client');
    const [A2, B2] = V.skipClientStep([A, B], 'A');
    eq(V.PARTS.map((p) => V.ownPartWord(B2, p)), ['Approved', 'Approved', 'Approved'], 'client step: off, a non-card version reads Approved once the team approved it');
    eq(V.PARTS.map((p) => V.ownPartWord(A2, p)), ['Client Approval', 'Client Approval', 'Client Approval'], 'client step: the card version keeps its route');
    const early = v('C', Object.assign({}, ownFields, { parts: allParts({ smm_ok_at: T0 }) }));
    eq(V.PARTS.map((p) => V.ownPartWord(V.skipClientStep([early], 'A')[0], p)), ['Kasper Approval', 'Kasper Approval', 'Kasper Approval'], 'client step: the team steps before it stay');
    eq(V.skipClientStep([v('D', { parts: null })], 'A')[0].parts, null, 'client step: a version with no parts is left as it is');
  }

  console.log(`\ntrial-v2-logic: ${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

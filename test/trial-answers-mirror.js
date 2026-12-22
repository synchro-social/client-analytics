'use strict';
/*
 * An answer on a trial version shows at the press, before the server has it: the review page works out by itself how the card reads
 * after it (src/index/194-review-trial-answers.js.part, _trvaLay and _trvaRead). This holds that drawing against the
 * server's own rules (supabase/functions/trial-reels: answerPatchesV2, statusPatchV2, readShapeV2), on many made-up cards:
 *   - after an approval, an approval of all, a change, a drop or an Undo, the page draws what the server then reads;
 *   - a part that moved on the server meanwhile is left as it is, and nothing is drawn that was not asked;
 *   - the page asks for an answer exactly when the server would take one.
 * Offline, Node, no browser. The cards are random but the same on every run (a fixed seed).
 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const ROOT = path.resolve(__dirname, '..');

const PARTS = ['video', 'thumbnail', 'caption'];
const NOW = '2026-12-21T12:00:00.000Z', BEFORE = '2026-12-20T09:00:00.000Z';

let seed = 20261221;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const one = list => list[Math.floor(rnd() * list.length)];
const chance = p => rnd() < p;

// The page's file as it is, with what it imports handed in. Nothing is sent: the server's half is worked out below.
function loadPage() {
  const code = fs.readFileSync(path.join(ROOT, 'src/index/194-review-trial-answers.js.part'), 'utf8')
    .replace(/^import .*$/gm, '').replace(/^export \{([^}]*)\};\s*$/m, 'return {$1};');
  const box = new Map();
  const storage = { get length() { return box.size; }, key: i => [...box.keys()][i] ?? null, getItem: k => (box.has(k) ? box.get(k) : null), setItem: (k, v) => { box.set(k, String(v)); }, removeItem: k => { box.delete(k); } };
  const asleep = () => 0;
  const page = new Function('localStorage', 'navigator', 'setInterval', 'setTimeout', 'clearTimeout', 'clearInterval',
    'showToast', '_writeUiFailureSentence', '_writeUiFreeRebuildableStorage', '_writeUiPrincipalKey', '_writeUiRecordFailure', 'svTrialCall', 'svTrialErrorText', code)(
    storage, { onLine: true }, asleep, asleep, asleep, asleep, () => {}, () => '', () => 0, () => 'staff:fixture', () => {}, () => new Promise(() => {}), () => '');
  return Object.assign(page, { sent: () => [...box.values()].map(v => JSON.parse(v)), clear: () => box.clear() });
}

(async () => {
  const V2 = await import(path.join(ROOT, 'supabase/functions/trial-reels/v2.mjs'));
  const L = await import(path.join(ROOT, 'supabase/functions/trial-reels/logic.mjs'));
  /* A thumbnail or caption the versions share once Version A is dropped: the server's half of that rule (v2.mjs followed) ships
     apart from the page's. Until it is there, no card with a dropped Version A is made up here; from then on they are. */
  const sharedWithoutA = typeof V2.followed === 'function';

  // One part of a version at a random place on its route. `current`: what the part shows now, which an approval names.
  function part(p, current) {
    const r = V2.emptyPart(), word = one(['In Progress', 'For SMM Approval', 'Kasper Approval', 'Kasper Approval', 'Kasper Approval', 'Client Approval', 'Approved', 'Tweaks Needed']);
    const key = V2.valueKey(p, current);
    r.rev = Math.floor(rnd() * 3);
    if (word === 'In Progress') r.held = true;
    if (['Kasper Approval', 'Client Approval', 'Approved'].includes(word)) Object.assign(r, { smm_ok_at: BEFORE, approved_value: key });
    if (['Client Approval', 'Approved'].includes(word)) r.kasper_ok_at = BEFORE;
    if (word === 'Approved') r.client_ok_at = BEFORE;
    if (word === 'Tweaks Needed') r.change = { by: one(['smm', 'kasper', 'client']), note: 'Fixture words', at: BEFORE, needs_client: chance(0.5) };
    return r;
  }
  function world() {
    const letters = V2.V2_LETTERS.slice(0, 1 + Math.ceil(rnd() * 4)), cardLetter = chance(0.75) ? 'A' : one(letters);
    const card = { thumbnail_url: 'https://e.example/card.jpg', caption: 'The words on the card', cta: chance(0.3) ? 'Save this' : '' };
    const sw = { card_letter: cardLetter, trial_only: chance(0.3) };
    const rows = letters.map(letter => {
      const own = letter !== cardLetter;
      const v = { id: 'id-' + letter, letter, status: 'waiting', revision: 1, updated_at: BEFORE, frame_url: 'https://f.io/fixture-' + letter, smm_ok_at: null, kasper_ok_at: null, client_ok_at: null,
        client_pass_at: null, change_by: null, change_note: null, change_at: null, change_part: null,
        thumbnail_url: own && (letter === 'A' || chance(0.4)) ? 'https://e.example/' + letter + '.jpg' : null, caption: own && (letter === 'A' || chance(0.4)) ? 'Words of ' + letter : null, cta: own && chance(0.15) ? 'Follow for ' + letter : null, parts: {} };
      if (chance(0.12) && letter !== cardLetter && (letter !== 'A' || sharedWithoutA)) v.status = 'dropped';
      return v;
    });
    if (chance(0.15)) rows.filter(v => v.status !== 'dropped').forEach(v => { v.status = 'on trial'; });
    const link = 'https://f.io/fixture-' + cardLetter;
    rows.forEach(v => { v.parts = Object.fromEntries(PARTS.map(p => [p, V2.emptyPart()])); });
    rows.forEach(v => {
      const now = V2.currentValues(v, rows, { card, cardLetter, mainLink: link });
      v.parts = Object.fromEntries(PARTS.map(p => [p, part(p, now[p])]));
    });
    // The stored status is the one that follows from the parts, as every server write leaves it.
    const w = { rows, card, sw, link }, read = seen(w);
    rows.forEach((v, i) => { if (v.status === 'waiting') v.status = V2.statusFromParts(read[i], read, { cardLetter }); });
    return w;
  }
  // The staff read, as trial-reels answers it (index.ts versionsSeen, wholeCard): clients are asked about the card's own version only.
  function seen(w) { return V2.skipClientStep(V2.skipAlfredStep(w.rows), w.sw.trial_only ? '' : w.sw.card_letter); }
  function read(w) {
    const rows = seen(w);
    const base = L.readShape(rows, { client: false, mainLink: w.link, cardStatus: 'Kasper Approval', card: w.card });
    return Object.assign({ enabled: true, winner_letter: null }, V2.readShapeV2(base, rows, { client: false, cardLetter: w.sw.card_letter, card: w.card, mainLink: w.link }), { trial_only: w.sw.trial_only });
  }
  /* What the page reads from a version and from the card. The stored word of a version that only follows another one's part
     (waiting, approved) moves on its next own write, so it is held against the page's for the versions that were `written`. */
  const row = (v, written) => ({ letter: v.letter, status: written.includes(v.letter) || ['dropped', 'on trial'].includes(v.status) ? v.status : '', parts: v.parts, part_words: v.part_words, waits: v.waits, place: v.place, card_status: v.card_status, revs: v.revs });
  const shown = (c, written) => ({ versions: c.versions.map(v => row(v, written || [])), card_approvable: c.card_approvable, stages_done: c.stages_done });
  const write = (w, patches) => Object.assign({}, w, { rows: w.rows.map(v => { const p = patches.find(x => x.id === v.id); return p ? Object.assign({}, v, p.patch) : v; }) });
  const answer = (w, o) => V2.answerPatchesV2(seen(w), Object.assign({ card: w.card, cardLetter: w.sw.card_letter, mainLink: w.link }, o), NOW);

  const count = { approve: 0, approve_all: 0, change: 0, drop: 0, undo: 0, refused: 0, moved: 0 };
  for (let n = 0; n < 6000; n++) {
    const w = world(), card = read(w), page = loadPage();
    const stage = one(['smm', 'kasper']), kind = one(['approve', 'approve', 'approve_all', 'change', 'drop']);
    const letter = one(w.rows).letter, p = chance(0.4) ? one(PARTS) : '';
    const what = { kind, letter: kind === 'approve_all' ? '' : letter, part: kind === 'change' ? p || 'video' : kind === 'approve' ? p : '', note: kind === 'change' ? 'A stronger start' : '' };
    const say = () => 'card ' + n + ' ' + JSON.stringify({ stage, what, letter: w.sw.card_letter, trial_only: w.sw.trial_only, rows: w.rows.map(v => [v.letter, v.status, PARTS.map(x => V2.ownPartWord(v, x)).join('/')].join(' ')) });
    const version = card.versions.find(v => v.letter === letter);
    // Only what the page offers: no answer on a dropped version, no change on a part that shows another version's.
    if (kind !== 'approve_all' && version.status === 'dropped') continue;
    if (kind === 'change' && V2.inherits(w.rows.find(v => v.letter === letter), what.part, w.sw.card_letter)) continue;
    if (kind === 'drop' && (letter === w.sw.card_letter || version.status === 'on trial' || (letter === 'A' && !sharedWithoutA) || w.rows.filter(v => v.status !== 'dropped').length < 2)) continue;

    // A version with only a caption, or only a call to action, of its own takes the other one from the version it follows. Once
    // A is dropped that is another text, which the SMM sees first: only the server can tell, so the page's guess may differ.
    if (kind === 'drop' && letter === 'A' && w.rows.some(v => !['A', w.sw.card_letter].includes(v.letter) && !v.cta !== !v.caption)) continue;

    const job = page.svTrialAnswer('fixture', 'p1', stage, card, what);
    const drawn = page.svTrialAnswersOver('fixture', 'p1', card);
    let next;
    if (kind === 'drop') {
      next = write(w, [{ id: 'id-' + letter, patch: { status: 'dropped' } }]);
      // A dropped version keeps its own reading; what the others show and wait for is what counts.
      const live = c => shown(Object.assign({}, c, { versions: c.versions.filter(v => v.letter !== letter) }));
      assert.deepStrictEqual(live(drawn), live(read(next)), 'drop: ' + say());
      assert(!Object.values(drawn.versions.find(v => v.letter === letter).waits).some(Boolean), 'a dropped version waits on nobody: ' + say());
      count.drop++;
      continue;
    }
    const body = job && job.steps[0].body;
    const server = answer(w, { stage, kind, letter: what.letter, part: what.part || null, note: what.note, expected: body ? body.expected : undefined });
    if (!job) {
      assert(server.error || !server.patches.length, 'the page offers nothing, the server would take it: ' + say());
      assert.strictEqual(drawn, card, 'nothing is drawn');
      count.refused++;
      continue;
    }
    assert(!server.error, 'the server refuses what the page sends (' + server.error + '): ' + say());
    next = write(w, server.patches);
    const written = server.patches.map(x => x.letter);
    assert.deepStrictEqual(shown(drawn, written), shown(read(next), written), kind + ': ' + say());
    // What was sent names every part it writes, with the rev that was on screen.
    for (const patch of server.patches) {
      const was = seen(w).find(v => v.id === patch.id);
      const as = v => PARTS.map(x => JSON.stringify(V2.partRecord(v, x))), before = as(was), after = as(Object.assign({}, was, patch.patch));
      PARTS.forEach((x, i) => { if (before[i] !== after[i]) assert.strictEqual(body.expected[was.letter][x], V2.partRecord(was, x).rev, 'names ' + x + ': ' + say()); });
    }
    count[kind]++;

    // Undo, once the approval is in: every part it moved waits on the same reviewer again.
    if (/^approve/.test(kind) && stage === 'kasper' && server.patches.length) {
      page.clear();
      const landed = read(next), fresh = loadPage();
      job.sentAt = 1;
      const undo = fresh.svTrialAnswerUndo(job), back = fresh.svTrialAnswersOver('fixture', 'p1', landed);
      let undone = next;
      for (const step of undo.steps) {
        assert.strictEqual(step.body.action, 'version_status_set');
        const r = V2.statusPatchV2(seen(undone), { letter: step.body.letter, status: step.body.status, part: step.body.part, card: w.card, cardLetter: w.sw.card_letter, mainLink: w.link }, NOW);
        assert(!r.error, 'the server refuses the Undo (' + r.error + '): ' + say());
        undone = write(undone, [{ id: 'id-' + step.body.letter, patch: r.patch }]);
      }
      assert.deepStrictEqual(shown(back, written), shown(read(undone), written), 'undo: ' + say());
      count.undo++;
    }

    // A part replaced while the answer was on its way is left as the server reads it.
    if (kind === 'approve') {
      const moved = JSON.parse(JSON.stringify(w)), v = moved.rows.find(x => x.letter === letter);
      const parts = Object.keys(job.expected[letter]);
      parts.forEach(x => { v.parts[x] = Object.assign(V2.emptyPart(), { rev: v.parts[x].rev + 1 }); });
      const now = read(moved);
      assert.deepStrictEqual(shown(page.svTrialAnswersOver('fixture', 'p1', now)), shown(now), 'a part that moved is not drawn as answered: ' + say());
      count.moved++;
    }
  }
  for (const [k, n] of Object.entries(count)) assert(n > 150, 'enough cards of each kind: ' + k + ' ' + n);
  console.log('trial answers, the page against the server: ' + Object.entries(count).map(([k, n]) => k + ' ' + n).join(', ') + (sharedWithoutA ? '' : ' (a dropped Version A: not on the server yet)'));
  console.log('trial-answers-mirror: all checks passed');
  process.exit(0);
})().catch(e => { console.error(e && e.message ? e.message.slice(0, 3000) : e); process.exit(1); });

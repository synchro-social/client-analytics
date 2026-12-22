'use strict';
// client_brain's reply shape (brainview.mjs): the whole brain in full by
// default when it fits, else only the longest facts cut to their first paragraph; one
// fact in full on request; named left-outs instead of a bare "[cut here]";
// side files (call-notes, editor-spec, history) only by topic.
// Fictional client and text only; nothing touches the network.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

(async () => {
  const view = await import(path.join(ROOT, 'supabase/functions/higgsfield-mcp/brainview.mjs'));
  const { parseBrainFacts } = await import(path.join(ROOT, 'supabase/functions/brain/parse.mjs'));
  const { brainView, BRAIN_MAX_CHARS, firstParagraph } = view;

  const fact = (file, slug, heading, body, status = 'written') =>
    `## ${heading}\n<!-- brain\nid:      client.fixture.${file}.${slug}\nowner:   test\nstatus:  ${status}\nsource:  test\nupdated: 2026-10-17\n-->\n\n${body}\n`;
  const voice = '# Fixture: voice\n\n' +
    fact('voice', 'caption-style', 'Caption style', 'Short lines, no emojis.\n\nEarlier notes: in March 2026 longer captions were tried and dropped.') +
    fact('voice', 'tone', 'Tone', 'Warm and plain.') +
    fact('voice', 'empty', 'Not yet', '', 'not-written');
  const editing = '# Fixture: editing\n\n' +
    fact('editing', 'subtitle-spec', 'Subtitles', 'Two words at a time:\n\n- white\n- bold\n\nOlder: yellow subtitles until 2026-05.') +
    fact('editing', 'music', 'Music', 'Soft piano only.') +
    fact('editing', 'music-dated', 'Music (call, 2026-10-13)', 'No drums on hooks.');
  const relationship = '# Fixture: relationship\n\n' +
    fact('relationship', 'history', 'History', 'Signed in 2025 after a referral.');
  const brief = '# Brief\n\n## Look\n- Calm, natural light. <!-- fact: client.fixture.editing.subtitle-spec -->\n\n## Voice\n- Plain words.\n';
  const facts = [...parseBrainFacts(voice, 'voice'), ...parseBrainFacts(editing, 'editing'), ...parseBrainFacts(relationship, 'relationship')].filter((f) => f.status === 'written' && f.body);

  // 1a. Default, under the budget: the whole brain, every fact in full, nothing marked "more" or left out.
  const out = brainView({ name: 'Fixture Client', brief, facts });
  assert.ok(out.length <= BRAIN_MAX_CHARS, 'the fixture fits the budget');
  assert.ok(out.startsWith('Fixture Client, from the Synchro Brain: the brief and every written fact, in full.'), 'opens with the client name and says it is the whole brain');
  assert.ok(out.includes('## Look\n- Calm, natural light.'), 'the brief, Look section included, is sent in full');
  assert.ok(!out.includes('<!--'), 'no comment markup leaks');
  assert.ok(out.includes('### Caption style (voice; fact id: client.fixture.voice.caption-style)\nShort lines, no emojis.\n\nEarlier notes: in March 2026 longer captions were tried and dropped.'), 'Caption style is whole');
  assert.ok(out.includes('Older: yellow subtitles until 2026-05.'), 'Subtitles is whole, later paragraphs included');
  for (const f of facts) assert.ok(out.includes(`fact id: ${f.id})\n${f.body}`), `${f.id} is sent in full`);
  assert.ok(!out.includes('; more)'), 'nothing is marked "more" when the whole brain is sent');
  assert.ok(!out.includes('Not yet'), 'not-written facts are not sent');
  assert.ok(!out.includes('[cut here]') && !out.includes('Left out for length'), 'nothing left out when it fits');

  // 1b. Default, over the budget: the longest facts are cut to their first paragraph, one by one, until the rest fits in full.
  const filler = [];
  for (let i = 0; i < 30; i++) filler.push({ file: 'audience', heading: `Filler ${i}`, id: `client.fixture.audience.filler-${i}`, body: `Filler ${i} opener.\n\n` + 'detail '.repeat(400).trim(), sure: '' });
  const over = brainView({ name: 'Fixture Client', brief, facts: [...facts, ...filler] });
  assert.ok(over.length <= BRAIN_MAX_CHARS, `the shortened shape stays within the budget (${over.length})`);
  assert.ok(over.startsWith('Fixture Client, from the Synchro Brain. The whole brain is too long for one answer'), 'says why it is shortened');
  assert.ok(over.includes('## Look\n- Calm, natural light.'), 'the brief is still in full');
  for (const f of facts) assert.ok(over.includes(`fact id: ${f.id})\n${f.body}`), `${f.id} is short, so it stays in full`);
  assert.ok(over.includes('### Tone (voice; fact id: client.fixture.voice.tone)\nWarm and plain.'), 'a one-paragraph fact is whole, no "more"');
  assert.strictEqual(firstParagraph(facts.find((f) => /subtitle/.test(f.id)).body).text, 'Two words at a time:\n\n- white\n- bold', 'a paragraph ending in ":" brings its list along');
  const cut = filler.filter((f) => over.includes(`fact id: ${f.id}; more)`)).length;
  assert.ok(cut > 0 && cut < filler.length, `only as many as needed are shortened (${cut} of ${filler.length})`);
  assert.ok(over.length > BRAIN_MAX_CHARS - 3000, 'the room is used: one more fact in full would not have fitted');
  assert.ok(!over.includes('Left out for length'), 'nothing is left out');
  // One character too long shortens one fact, the longest, and nothing else.
  const edge = (n) => brainView({ name: 'F', brief, facts: [...facts, { file: 'editing', heading: 'Long', id: 'client.fixture.editing.long', body: 'Opener.\n\n' + 'y'.repeat(20000), sure: '' }, { file: 'editing', heading: 'Edge', id: 'client.fixture.editing.edge', body: 'Edge opener.\n\n' + 'x'.repeat(n), sure: '' }] });
  let n = 30000;
  while (!/too long for one answer/.test(edge(n))) n += 1;
  assert.strictEqual((edge(n).match(/; more\)/g) || []).length, 1, 'one fact shortened at the edge');
  assert.ok(edge(n).includes('client.fixture.editing.edge; more)') && edge(n).includes('y'.repeat(20000)), 'the longest one, the others stay whole');
  assert.ok(/call client_brain again with topic/.test(over), 'the shortened shape says how to ask for more');

  // 2. One fact in full, by id, id ending, heading or file name.
  const full = brainView({ name: 'Fixture Client', brief, facts, topic: 'client.fixture.voice.caption-style' });
  assert.ok(full.includes('Short lines, no emojis.\n\nEarlier notes: in March 2026 longer captions were tried and dropped.'), 'by id: the whole fact');
  assert.ok(!full.includes('Warm and plain.'), 'by id: only that fact');
  assert.ok(brainView({ name: 'F', brief, facts, topic: 'editing.subtitle-spec' }).includes('yellow subtitles until 2026-05'), 'by id ending, e.g. editing.subtitle-spec');
  assert.ok(brainView({ name: 'F', brief, facts, topic: 'Caption style' }).includes('Earlier notes: in March 2026'), 'by heading: Caption style');
  const music = brainView({ name: 'F', brief, facts, topic: 'music' });
  assert.ok(music.includes('Soft piano only.') && music.includes('No drums on hooks.') && !music.includes('Warm and plain.'), 'heading words gather every matching fact');
  const look = brainView({ name: 'F', brief, facts, topic: 'Look' });
  assert.ok(look.includes('## Look\n- Calm, natural light.'), "the brief's Look section is reachable by name");
  const file = brainView({ name: 'F', brief, facts, topic: 'editing.md' });
  assert.ok(file.includes('yellow subtitles') && file.includes('No drums on hooks.') && !file.includes('Warm and plain.'), 'a file name gives that file in full');
  // Topic "History" is the relationship History fact (history.md itself is never read).
  const hist = brainView({ name: 'F', brief, facts, topic: 'History' });
  assert.ok(hist.includes('### History (relationship; fact id: client.fixture.relationship.history)\nSigned in 2025 after a referral.'), 'topic "History" returns the relationship History fact');
  // Heading words match the heading and the fact's own name, never the client part of the id.
  assert.ok(/no fact matches "fixture"/.test(brainView({ name: 'F', brief, facts, topic: 'fixture' })), 'the client folder name matches no fact');
  const sub = brainView({ name: 'F', brief, facts, topic: 'subtitle spec' });
  assert.ok(sub.includes('Two words at a time') && !sub.includes('Warm and plain.'), "a fact's own name in its id still matches");
  const musicFolder = facts.map((f) => ({ ...f, id: f.id.replace('client.fixture.', 'client.music.') }));
  const mf = brainView({ name: 'F', brief, facts: musicFolder, topic: 'music' });
  assert.ok(mf.includes('Soft piano only.') && mf.includes('No drums on hooks.') && !mf.includes('Warm and plain.') && !mf.includes('Short lines'), 'a folder named like a topic does not pull in every fact');
  const miss = brainView({ name: 'F', brief, facts, topic: 'zebra' });
  assert.ok(/no fact matches "zebra"/.test(miss) && miss.includes('client.fixture.voice.tone'), 'a miss lists the facts to choose from');

  // 3. Too long: whole facts are left out, each named by file and id, with how to ask; never "[cut here]".
  const big = [];
  for (let i = 0; i < 80; i++) big.push({ file: i < 40 ? 'editing' : 'audience', heading: `Topic ${i}`, id: `client.fixture.x.t${i}`, body: 'word '.repeat(300).trim() + '\n\nmore of the same', sure: '' });
  const long = brainView({ name: 'F', brief, facts: big });
  assert.ok(long.length <= BRAIN_MAX_CHARS, `stays within the budget (${long.length})`);
  assert.ok(!long.includes('[cut here]'), 'no bare cut marker');
  const tail = long.split('# Left out for length')[1];
  assert.ok(tail, 'names what was left out');
  assert.ok(/topic set to its fact id/.test(tail), 'says how to ask for a left-out fact');
  assert.ok(/audience\.md \(\d+\): [^\n]*client\.fixture\.x\.t79/.test(tail), 'names the file, count and fact ids');
  assert.ok(long.includes('fact id: client.fixture.x.t0; more)\n' + 'word '.repeat(300).trim()) && !long.includes('word\n\nmore'), 'sent facts show their first paragraph only');
  for (const f of big) assert.ok(long.includes(`fact id: ${f.id}`) || tail.includes(f.id), `${f.id} is either sent or named`);
  // Even a thousand left-out facts keep the reply within budget: the list falls back to per-file counts.
  const many = [];
  for (let i = 0; i < 1000; i++) many.push({ file: 'editing', heading: `Topic ${i}`, id: `client.fixture.editing.a-rather-long-fact-id-number-${i}`, body: 'word '.repeat(300).trim(), sure: '' });
  for (const topic of ['', 'topic']) {
    const o = brainView({ name: 'F', brief, facts: many, topic });
    assert.ok(o.length <= BRAIN_MAX_CHARS, `a thousand facts (topic "${topic}") stay within budget (${o.length})`);
    assert.ok(/editing\.md: \d+ facts \(too many to list; ask with the file name/.test(o), 'an over-long left-out list becomes per-file counts');
  }
  const huge = brainView({ name: 'F', brief, facts: [{ file: 'voice', heading: 'Huge', id: 'client.fixture.voice.huge', body: 'x '.repeat(40000) }], topic: 'huge' });
  assert.ok(huge.length <= BRAIN_MAX_CHARS && /the rest of client\.fixture\.voice\.huge was not sent/.test(huge), 'a single fact too long for one answer says so by id');
  assert.strictEqual(firstParagraph('a'.repeat(5000)).more, true, 'a giant first paragraph is shortened and marked');

  // 3b. focus.md: in the head, before the brief, always whole (even when the rest is shortened), and searchable by topic.
  const focusMd = '# Fixture: focus\n\n' + fact('focus', 'current', 'Current focus', 'Sleep series this month.\n\nDetail: three videos, then a recap.');
  const focus = parseBrainFacts(focusMd, 'focus').filter((f) => f.status === 'written' && f.body);
  const fOut = brainView({ name: 'F', brief, focus, facts });
  assert.ok(fOut.indexOf('# Current focus') > 0 && fOut.indexOf('# Current focus') < fOut.indexOf('# Brief'), 'focus comes before the brief');
  assert.ok(fOut.includes('Sleep series this month.\n\nDetail: three videos, then a recap.'), 'focus is whole when the brain fits');
  const fOver = brainView({ name: 'F', brief, focus, facts: [...facts, ...filler] });
  assert.ok(fOver.length <= BRAIN_MAX_CHARS && /too long for one answer/.test(fOver), 'with the brain over budget the shortened shape is used');
  assert.ok(fOver.indexOf('# Current focus') < fOver.indexOf('# Brief') && fOver.includes('Detail: three videos, then a recap.') && !fOver.includes('; more)\nSleep'), 'focus stays whole and first, never shortened');
  const fLong = brainView({ name: 'F', brief, focus, facts: big });
  assert.ok(fLong.includes('Detail: three videos, then a recap.') && !fLong.split('# Left out for length')[1].includes('focus.current'), 'focus is never left out, even when facts are');
  assert.ok(!brainView({ name: 'F', brief, facts }).includes('# Current focus'), 'no focus.md, no focus section');
  assert.ok(brainView({ name: 'F', brief, focus, facts, topic: 'focus' }).includes('Detail: three videos') && brainView({ name: 'F', brief, focus, facts, topic: 'focus' }).includes('every written fact in focus.md'), 'topic "focus" gives focus.md in full');
  assert.ok(brainView({ name: 'F', brief, focus, facts, topic: 'client.fixture.focus.current' }).includes('Detail: three videos'), 'a focus fact by id');
  assert.ok(/no written brief or facts/.test(brainView({ name: 'F', brief: '', facts: [] })) && !/no written brief or facts/.test(brainView({ name: 'F', brief: '', focus, facts: [] })), 'focus alone counts as a written brain');

  // 4. history.md is read only on the topic "history", or with the other side files when a topic is nowhere else; the overview read list is fixed.
  const info = read('supabase/functions/higgsfield-mcp/clientinfo.ts');
  const code = (s) => s.replace(/\/\/.*$/gm, '');
  const brainPart = code(info.slice(info.indexOf('export async function clientBrain'), info.indexOf('export async function brainChange')));
  assert.ok(/Promise\.all\(\[read\("brief"\), read\("audience"\), read\("focus"\), read\("dreams"\), \.\.\.BRAIN_FILES\.map\(read\)\]\)/.test(brainPart), 'client_brain reads brief, audience, focus, dreams and the fixed list only');
  assert.ok(/parts = \{ name: p\.client_name, brief, focus: focusFacts, facts, topic, dreams, pending: await pendingRead \}/.test(brainPart), 'focus facts are passed to brainView on their own');
  assert.ok(!/BRAIN_FILES = \[[^\]]*history/i.test(code(info)) && (code(info).match(/history/gi) || []).length === 1, 'clientinfo.ts names history only in the side-topic guard');
  assert.ok(!/history/i.test(code(read('supabase/functions/higgsfield-mcp/brainview.mjs')).replace(/"history"[^\n]*\n/g, '').replace(/call\[- \]notes\|editor\[- \]spec\|history/, '')), 'brainview.mjs names history only as a side file');
  assert.ok(!/contents\/clients\/\$\{where\.folder\}\/\$\{file\}/.test(brainPart.replace(/read = async \(file: string\) => \{[\s\S]*?\};/, '')), 'no other file read in client_brain');

  // Dreams: sent under their own not-facts heading, and on the topic "dreams".
  const dreamsMd = "# X: dreamt by the brain\n\n*Dreamt by the brain: our read.*\n\n## Goal\n- She wants calm. [client.fixture.voice.caption-style] Hunch.\n";
  const withDreams = brainView({ name: 'Fixture Client', brief, facts, dreams: dreamsMd });
  assert.ok(/# Dreamt by the brain \(our read of this client, not facts/.test(withDreams) && /### Goal/.test(withDreams), 'dreams come under their own heading');
  assert.ok(withDreams.indexOf('# Dreamt by the brain') < withDreams.indexOf('# Facts'), 'dreams sit before the facts, so they always fit');
  assert.ok(/She wants calm/.test(brainView({ name: 'Fixture Client', brief, facts, dreams: dreamsMd, topic: 'dreams' })), 'topic dreams returns them');
  assert.ok(/dreamt nothing/.test(brainView({ name: 'Fixture Client', brief, facts, topic: 'dreams' })), 'no dreams file says so');
  assert.ok(!/Dreamt by the brain/.test(brainView({ name: 'Fixture Client', brief, facts })), 'no dreams, no dreams heading');

  // 5. A topic no heading holds: the paragraphs of the facts that do, each with its fact id.
  const deep = [...facts, { file: 'identity', heading: 'Travel', id: 'client.fixture.identity.travel', body: 'Lives by the sea.\n\nTaught in Kyoto, Japan for a year.\n\nBack home since May.', sure: '' }];
  const jp = brainView({ name: 'F', brief, facts: deep, topic: 'japan' });
  assert.ok(/no heading matches/.test(jp) && jp.includes('### Travel (identity; fact id: client.fixture.identity.travel)\nTaught in Kyoto, Japan for a year.'), 'the paragraph and its fact id');
  assert.ok(!jp.includes('Lives by the sea') && !jp.includes('Back home') && !view.foundNothing(jp, 'F', 'japan'), 'only that paragraph, and it counts as found');
  assert.ok(brainView({ name: 'F', brief, facts: deep, topic: 'japan year' }).includes('Taught in Kyoto'), 'words apart in one paragraph match too');
  assert.ok(view.foundNothing(brainView({ name: 'F', brief, facts: deep, topic: 'apan' }), 'F', 'apan'), 'never the middle of a word');
  assert.ok(view.foundNothing(miss, 'F', 'zebra') && !view.foundNothing(out, 'Fixture Client', ''), 'a miss is known as one; the overview never is');
  const old = brainView({ name: 'F', brief, facts, topic: 'japan', side: [{ file: 'call-notes', heading: 'Call', id: 'client.fixture.call-notes.c', body: 'She loved Japan.' }] });
  assert.ok(/older notes and side files/.test(old) && old.includes('She loved Japan.'), 'then the side files, and it says so');
  const crowd = Array.from({ length: 60 }, (_, i) => ({ file: 'voice', heading: `C${i}`, id: `client.fixture.voice.c${i}`, body: 'japan ' + 'word '.repeat(280), sure: '' }));
  const crowded = brainView({ name: 'F', brief, facts: crowd, topic: 'japan' });
  assert.ok(crowded.length < view.TEXT_HITS_MAX_CHARS + 500 && /\(\d+ more paragraphs hold these words/.test(crowded), 'bounded, and says how many are left');

  const buried = brainView({ name: 'F', brief, facts: [{ file: 'voice', heading: 'Long line', id: 'client.fixture.voice.l', body: 'filler words '.repeat(300) + 'she taught in Japan once ' + 'and more '.repeat(300), sure: '' }], topic: 'japan' });
  assert.ok(buried.includes('taught in Japan once') && buried.length < 2000, 'a long line is cut around the words asked for');
  const apart = brainView({ name: 'F', brief, facts: [{ file: 'voice', heading: 'Long line', id: 'client.fixture.voice.l', body: 'filler words '.repeat(300) + 'Kyoto was a year in Japan ' + 'and more '.repeat(300), sure: '' }], topic: 'kyoto japan' });
  assert.ok(apart.includes('Kyoto was a year in Japan'), 'also when the words stand apart');

  // 6. Saves nobody filed yet.
  const saved = (text, o = {}) => `# SyncView change for fixture\n\n- received: ${o.date || '2026-12-18'}T10:00:00.000Z\n- client slug: fixture\n- brain folder: ${o.folder || 'fixture'}\n- fact id: ${o.fact || '(none)'}\n- fact heading: x\n- sent by (as typed): Robin (team) via Claude connector\n- SyncView role: Claude connector\n\n## What they sent, word for word\n\n${text}\n`;
  const { parsePendingSave } = view;
  assert.deepStrictEqual(parsePendingSave(saved('Wants slower cuts.', { fact: 'client.fixture.editing.music' }), 'fixture'), { at: '2026-12-18T10:00:00.000Z', date: '2026-12-18', from: 'Robin (team)', factId: 'client.fixture.editing.music', text: 'Wants slower cuts.', withheld: false });
  assert.strictEqual(parsePendingSave(saved('Wants slower cuts.', { folder: 'fixture-two' }), 'fixture'), null, "another client's save is never shown");
  assert.strictEqual(parsePendingSave(saved('VIDEO PROFILE\nWrite this JSON'), 'fixture'), null, 'a video profile has its own reader');
  const saves = [saved('Older save.', { date: '2026-12-16' }), saved('Wants slower cuts.', { fact: 'client.fixture.editing.music' }), saved('She pays $900 now.'), saved('password: hunter2')].map((x) => parsePendingSave(x, 'fixture'));
  const w = brainView({ name: 'F', brief, facts, pending: { saves } });
  assert.ok(w.includes('- The team added this on 2026-12-18, not filed yet (Robin (team); about client.fixture.editing.music): Wants slower cuts.'), 'shown with its date and who');
  assert.ok(!w.includes('900') && !w.includes('hunter2') && (w.match(/not shown, because it mentions money or a password/g) || []).length === 2, 'money and passwords are never shown');
  for (const t of ['the password is Abc123', 'pw: Abc123', 'passcode 4432', 'log in with joe@example.com and Abc123', 'contraseña: abc123', 'contrasen\u0303a abc123', 'la clave es abc', 'PIN 4432', 'her login: joe', 'credentials are in the doc', 'the token abc', 'the key is Abc123',
    'their retainer went up', '4k a month', 'she owes us', 'paid 3000', 'pays late', 'the fee', 'our rate', 'budget is tight', '3000 per month', '4K a month', 'she makes 12K', 'around 4k', 'charges 4K', '$900']) {
    const p = parsePendingSave(saved(t), 'fixture');
    assert.ok(p.withheld && p.text === '' && !view.pendingBlock({ saves: [p] }).includes(t), `held back: ${t}`);
  }
  for (const t of ['Wants slower cuts.', 'Keyword CTA on hold until Friday.', 'Pinned comment stays; key words in burgundy.', 'She is passionate about Paris.', '20 videos, Mon/Wed/Fri at 10.', 'Both cameras 4K portrait.', 'Use the 4k raw clip, 3 a week.']) assert.strictEqual(parsePendingSave(saved(t), 'fixture').withheld, false, `shown: ${t}`);
  assert.ok(w.indexOf('slower cuts') < w.indexOf('Older save') && w.indexOf('not filed yet') < w.indexOf('# Facts'), 'newest first, before the facts');
  const sameDay = ['2026-12-18T08:00:00.000Z', '2026-12-18T21:00:00.000Z', '2026-12-18T12:00:00.000Z'].map((at) => ({ at, date: at.slice(0, 10), from: '', factId: '', text: at }));
  assert.ok(/T21[\s\S]*T12[\s\S]*T08/.test(view.pendingBlock({ saves: sameDay })), 'same day saves go by their time, not their file name');
  const aboutMusic = brainView({ name: 'F', brief, facts, topic: 'music', pending: { saves } });
  assert.ok(aboutMusic.includes('slower cuts') && !aboutMusic.includes('Older save'), 'a topic brings the saves about its facts, no others');
  assert.ok(brainView({ name: 'F', brief, facts, topic: 'slower', pending: { saves } }).includes('the team saved something about it'), 'a save alone can answer a topic');
  assert.ok(brainView({ name: 'F', brief: '', facts: [], pending: { saves } }).includes('Older save.'), 'an empty brain still shows them');
  assert.ok(/Could not check for new saves/.test(brainView({ name: 'F', brief, facts, pending: { failed: true } })), 'a failed read says so');
  const lots = view.pendingBlock({ saves: Array.from({ length: 30 }, () => ({ date: '2026-12-18', from: 'R', factId: '', text: 'z '.repeat(900) })) });
  assert.ok(lots.length < view.PENDING_MAX_CHARS + 100 && /And \d+ older saves not shown for length/.test(lots), 'bounded, and counts the rest');

  // The tool tells Claude how to ask for more, and passes the topic through.
  const idx = read('supabase/functions/higgsfield-mcp/index.ts');
  const def = idx.slice(idx.indexOf('name: "client_brain"'), idx.indexOf('name: "brain_change"'));
  assert.ok(/When you need more on a topic/.test(def) && /topic: \{ type: "string"/.test(def), 'description and schema offer topic');
  assert.ok(/clientBrain\(db\(\), String\(args\.client \|\| ""\), String\(args\.topic \|\| ""\)(, askerFor\(member, args\.who, args\.summary\))?\)/.test(idx), 'topic is passed to clientBrain');

  // Side files (call-notes, editor-spec, history): own answer by topic, outside the cut, named in the overview only when pointed at.
  const { sideTopic, sidePointers, sideFileNote, sideFileView, SIDE_FILES } = view;
  assert.deepStrictEqual(Object.keys(SIDE_FILES), ['call-notes', 'editor-spec', 'history'], 'three side files');
  assert.deepStrictEqual(sideTopic('call-notes'), { file: 'call-notes', filter: '' });
  assert.deepStrictEqual(sideTopic(' Call Notes.md '), { file: 'call-notes', filter: '' }, 'spelling variants');
  assert.deepStrictEqual(sideTopic('editor spec'), { file: 'editor-spec', filter: '' });
  assert.deepStrictEqual(sideTopic('history: approval flow'), { file: 'history', filter: 'approval flow' }, 'a heading word after a colon');
  for (const t of ['', 'voice', 'call-notes-extra', 'my history', 'editing', 'dreams']) assert.strictEqual(sideTopic(t), null, `"${t}" is not a side file`);
  assert.deepStrictEqual(sidePointers('Full call notes: `call-notes.md`, "Approval flow". Exact values: editor-spec.md'), ['call-notes', 'editor-spec'], 'pointers found');
  assert.deepStrictEqual(sidePointers('Nothing here, only call notes in words and my-call-notes.mdx'), [], 'no pointer, no mention');
  assert.strictEqual(sideFileNote([]), '', 'no note without a side file');
  assert.ok(/call-notes\.md \(full call notes; topic "call-notes"\)/.test(sideFileNote(['call-notes'])), 'note names file and topic');
  const notes = '# Fixture: call notes\n\n' +
    fact('call-notes', 'approval-flow', 'Approval flow', 'Point one.\n\nPoint two, in full.') +
    fact('call-notes', 'pricing-review', 'Pricing review', 'Detail about pricing.') +
    fact('call-notes', 'draft', 'Draft', '', 'not-written');
  const nf = parseBrainFacts(notes, 'call-notes').filter((f) => f.status === 'written' && f.body);
  const sv = sideFileView({ name: 'Fixture Client', file: 'call-notes', facts: nf });
  assert.ok(sv.startsWith('Fixture Client, call-notes.md from the Synchro Brain') && sv.includes('Point two, in full.') && sv.includes('Detail about pricing.'), 'every written fact in full');
  assert.ok(!sv.includes('Draft') && !sv.includes('<!--'), 'unwritten facts and markup stay out');
  const one = sideFileView({ name: 'Fixture Client', file: 'call-notes', facts: nf, filter: 'pricing' });
  assert.ok(one.includes('Detail about pricing.') && !one.includes('Point two'), 'a heading word picks one fact');
  assert.ok(sideFileView({ name: 'Fixture Client', file: 'call-notes', facts: nf, filter: 'point two' }).includes('Point two, in full.'), 'words inside a fact are found too');
  assert.ok(/no fact in call-notes\.md matches "zzz"/.test(sideFileView({ name: 'Fixture Client', file: 'call-notes', facts: nf, filter: 'zzz' })), 'a miss lists the headings');
  assert.ok(/no written facts yet/.test(sideFileView({ name: 'Fixture Client', file: 'history', facts: [], text: '' })), 'empty file says so');
  assert.ok(/raw prose/.test(sideFileView({ name: 'Fixture Client', file: 'history', facts: [], text: 'raw prose, no fact blocks' })), 'a file without fact blocks is sent as written');
  // Not counted in the cut: a side file as big as the whole budget is its own answer, and what does not fit is named.
  const bigSide = []; for (let i = 0; i < 30; i++) bigSide.push({ file: 'call-notes', heading: `Call ${i}`, id: `client.fixture.call-notes.call-${i}`, body: 'notes '.repeat(800).trim(), sure: '' });
  const bigOut = sideFileView({ name: 'Fixture Client', file: 'call-notes', facts: bigSide });
  assert.ok(bigOut.length <= BRAIN_MAX_CHARS && /# Left out for length/.test(bigOut) && /topic "call-notes: "/.test(bigOut), 'an oversized side file is bounded and names what was left out');
  // The overview never carries side-file facts.
  const mainOnly = brainView({ name: 'Fixture Client', brief, facts });
  assert.ok(!mainOnly.includes('Point two') && !mainOnly.includes('Side files for this client'), 'the overview has no side-file text of its own');
  // Wiring: clientinfo reads the file only on its topic, and lists the folder only when a pointer exists.
  const ci = read('supabase/functions/higgsfield-mcp/clientinfo.ts');
  assert.ok(/sideTopic\(topic\)/.test(ci) && /sideFileView\(/.test(ci) && /sidePointers\(/.test(ci) && /sideFileNote\(/.test(ci), 'clientinfo uses the side file helpers');
  assert.ok(!/BRAIN_FILES = \[[^\]]*(call-notes|editor-spec|history)/.test(ci), 'side files are not in the overview file list');
  assert.ok(/call-notes/.test(def2()) , 'the tool description names the side topics');
  function def2() { const i = read('supabase/functions/higgsfield-mcp/index.ts'); return i.slice(i.indexOf('name: "client_brain"'), i.indexOf('name: "brain_change"')); }
  // index.ts must not import any name twice (the 2026-12-10 boot error), and the new names must not clash.
  const imports = [...read('supabase/functions/higgsfield-mcp/index.ts').matchAll(/^import\s*\{([^}]*)\}/gm)].flatMap((m) => m[1].split(',').map((x) => x.trim().split(/\s+as\s+/).pop()).filter(Boolean));
  assert.strictEqual(new Set(imports).size, imports.length, 'no duplicate import names in index.ts');

  console.log('higgsfield-client-brain: whole brain when it fits, else the longest facts shortened, one fact in full, topics found in the text, saves not filed yet, named left-outs, side files by topic, history.md only on topic history ✅');
})().catch((e) => { console.error(e); process.exit(1); });

#!/usr/bin/env node
// The Synchro connector's studio_profile and studio_profile_save: a client's
// video look as one JSON in the Synchro Brain (clients/<folder>/video-profile.json),
// saved through the same shared change path brain_change uses. Offline: GitHub
// is faked, and only the test client sidneylaruel appears.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'supabase', 'functions', 'higgsfield-mcp');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');

(async () => {
  const p = await import(path.join(dir, 'profile.mjs'));
  const { recordChange, MAX_CHANGE_CHARS } = await import(path.join(root, 'supabase', 'functions', 'brain', 'change.mjs'));
  const who = await import(path.join(dir, 'who.mjs'));

  const full = {
    colours: { accent: '#d4a373', bg: '#111111', paper: '#faf7f2', grey: '#8a8a8a' },
    fonts: { main: 'Cardo', accent: 'Nord', subtitles: 'Cardo' },
    subtitles: { style: 'white, no box, word by word', position: 'between face and mic' },
    hook_style: 'black text in a white box above the head',
    music: 'soft instrumental, never over the voice',
    avoid: ['stock music', 'heavy zooms'],
    preferred_style: 'calm and clean',
    handle: '@sidneylaruel',
    platform: ['instagram', 'tiktok'],
    cta_style: 'spoken, last 3 seconds',
    camera: 'one camera, chest up',
    notes: 'test client fixture',
    lut: 'warm-01', // an unknown field: kept
  };

  // Shape checks: a full profile passes; wrong types, money and secrets are refused.
  assert.deepStrictEqual(p.profileProblems(full), []);
  assert.deepStrictEqual(p.profileProblems({ notes: 'only this' }), [], 'a partial profile is fine');
  assert.deepStrictEqual(p.profileProblems({ hook_style: { font: 'Cardo', size: 64, colour: '#fff', box: false, y: 420, seconds: 2.5, case: 'upper' } }), [], 'hook_style may be an object');
  assert.ok(p.profileProblems({ hook_style: ['a'] }).length === 1 && p.profileProblems({ hook_style: { font: ['x'] } }).length === 1, 'hook_style must be text or an object of single values');
  assert.deepStrictEqual(p.mergeProfile({ hook_style: 'old words' }, { hook_style: { font: 'Cardo' } }).hook_style, { font: 'Cardo' }, 'an object replaces the old sentence');
  assert.ok(p.profileProblems('x')[0].startsWith('The profile must be a JSON object'));
  assert.ok(p.profileProblems([]).length);
  assert.ok(p.profileProblems({ colours: '#fff' }).some((x) => x.startsWith('colours must be an object')));
  assert.ok(p.profileProblems({ fonts: { main: { nested: 1 } } }).some((x) => x.includes('fonts.main must be text')));
  assert.ok(p.profileProblems({ music: 3 }).some((x) => x.startsWith('music must be text')));
  assert.ok(p.profileProblems({ avoid: [1] }).some((x) => x.startsWith('avoid must be a list of text')));
  assert.ok(p.profileProblems({ notes: 'retainer is $500' }).some((x) => x.includes('mentions money')));
  assert.ok(p.profileProblems({ notes: 'api key: abc' }).some((x) => x.includes('password or key')));
  assert.ok(p.profileProblems({ notes: 'x'.repeat(1501) }).some((x) => x.includes('longer than 1500')));
  assert.ok(p.profileProblems({ 'bad/key': 'x' }).some((x) => x.includes('not a usable field name')));
  assert.ok(p.profileProblems({ a: { b: { c: { d: { e: 'deep' } } } } }).some((x) => x.includes('nested too deep')));
  assert.deepStrictEqual(p.profileProblems({ music: null }), [], 'null is how a field is removed');
  // The refusal is read as a failure by the activity log.
  assert.strictEqual(who.outcomeOf('studio_profile_save', 'Fix these before saving:\n- x').ok, false);

  // Merge: objects key by key, lists and text replace, null removes, unknown fields kept,
  // and the connector's own stamps cannot be set by the caller.
  const merged = p.mergeProfile(full, { colours: { accent: '#ff0000' }, avoid: 'jump cuts', music: null, extra: { a: 1 }, updated_by: 'forged' });
  assert.deepStrictEqual(merged.colours, { accent: '#ff0000', bg: '#111111', paper: '#faf7f2', grey: '#8a8a8a' });
  assert.deepStrictEqual(merged.avoid, ['jump cuts']);
  assert.ok(!('music' in merged));
  assert.strictEqual(merged.lut, 'warm-01');
  assert.deepStrictEqual(merged.extra, { a: 1 });
  assert.ok(!('updated_by' in merged));
  // A hook look is saved whole: the new object replaces the old one, other objects still merge key by key.
  assert.deepStrictEqual(p.mergeProfile({ hook_look: { font: 'A', y: 900, shadow: 'x' } }, { hook_look: { font: 'B', size: 62 } }).hook_look, { font: 'B', size: 62 }, 'a hook look replaces, never mixes');
  assert.deepStrictEqual(p.mergeProfile({ hook_style: { font: 'A', y: 900 } }, { hook_style: { font: 'B' } }).hook_style, { font: 'B' }, 'hook_style replaces too');
  assert.deepStrictEqual(p.mergeProfile({ hook_look_white_box: { box: true, size: 5 } }, { hook_look_white_box: { size: 6 } }).hook_look_white_box, { size: 6 }, 'a named hook look replaces');
  assert.deepStrictEqual(p.mergeProfile({ colours: { a: 1, b: 2 } }, { colours: { a: 3 } }).colours, { a: 3, b: 2 }, 'other objects still merge key by key');
  assert.deepStrictEqual(p.mergeProfile(undefined, { notes: 'n' }), { notes: 'n' });

  // Stamp: schema first, known fields in order, unknown after, then who and when.
  const stamped = p.stampProfile(merged, 'sidneylaruel', '2026-10-16T12:00:00.000Z');
  const keys = Object.keys(stamped);
  assert.strictEqual(keys[0], 'schema');
  assert.strictEqual(stamped.schema, 1);
  assert.deepStrictEqual(keys.slice(-2), ['updated_by', 'updated_at']);
  assert.ok(keys.indexOf('colours') < keys.indexOf('lut'));
  assert.strictEqual(stamped.updated_by, 'sidneylaruel');
  assert.ok(p.profileJson(stamped).endsWith('}\n'));

  // The filed change: the marker, the exact target file, the whole JSON, nothing about the Look.
  const text = p.profileChangeText('sidneylaruel', stamped);
  assert.ok(text.startsWith('VIDEO PROFILE\n'));
  assert.ok(text.includes('clients/sidneylaruel/video-profile.json'));
  assert.ok(text.includes('do not change any .md file, the brief or the Look facts'));
  const body = /```json\n([\s\S]*?)\n```/.exec(text)[1];
  assert.deepStrictEqual(JSON.parse(body), stamped, 'the JSON in the change is exactly the profile');
  assert.strictEqual(p.profileFactId('sidneylaruel'), 'client.sidneylaruel.video-profile');

  // Filed through the SAME shared module as brain_change, so it lands in
  // inputs/syncview-changes/ with who sent it, and the brain workflow processes it.
  const calls = [];
  const gh = async (route, init) => { calls.push({ route, init }); return { ok: true, status: 201 }; };
  const out = await recordChange({
    slug: 'sidneylaruel', text, factId: p.profileFactId('sidneylaruel'), heading: 'Video profile',
    from: 'sidneylaruel via Claude connector', role: 'Claude connector', folders: ['sidneylaruel'], gh, branch: 'main',
  });
  assert.strictEqual(out.ok, true);
  assert.ok(/^inputs\/syncview-changes\/\d{4}-\d{2}-\d{2}-sidneylaruel-[0-9a-f]{8}\.md$/.test(out.path));
  const md = Buffer.from(JSON.parse(calls[0].init.body).content, 'base64').toString('utf8');
  for (const line of ['- fact id: client.sidneylaruel.video-profile', '- fact heading: Video profile',
    '- sent by (as typed): sidneylaruel via Claude connector', '## What they sent, word for word', 'VIDEO PROFILE']) {
    assert.ok(md.includes(line), `change file has: ${line}`);
  }
  // The largest profile the connector allows still fits the brain's change limit.
  const biggest = { notes: 'x'.repeat(p.PROFILE_MAX_CHARS - 20) };
  assert.ok(p.profileJson(biggest).length <= p.PROFILE_MAX_CHARS);
  assert.ok(p.profileChangeText('a-forty-character-client-folder-name-xx', biggest).length <= MAX_CHANGE_CHARS);

  // Replies.
  const shown = p.profileReply('Test Client', p.profileJson(stamped));
  assert.ok(shown.includes(p.SAVE_REMINDER) && /without asking/.test(p.SAVE_REMINDER), "a profile read reminds SyncMate to save as it goes");
  assert.strictEqual(p.withSavedLook("brain", ""), "brain", "no saved look leaves client_brain unchanged");
  assert.ok(p.withSavedLook("brain", shown).startsWith("brain\n\n---\nSAVED VIDEO LOOK") && p.withSavedLook("brain", shown).includes("#ff0000"), "client_brain carries the saved look");
  assert.ok(/NO SAVED VIDEO LOOK YET/.test(p.NO_LOOK_NOTE) && /without asking/.test(p.NO_LOOK_NOTE), "a client with no saved look is told to save a first draft");
  assert.ok(p.NO_LOOK_NOTE.includes(p.STUDIO_POINTER) && p.withSavedLook("brain", shown).includes(p.STUDIO_POINTER) && /video-studio/.test(p.STUDIO_POINTER), "look notes point editing jobs to the studio");
  assert.ok(shown.startsWith('Test Client, video profile from the Synchro Brain') && shown.includes('"accent": "#ff0000"'));
  const broken = p.profileReply('Test Client', '{oops');
  assert.ok(broken.startsWith('Could not read'));
  const draft = p.draftReply('Test Client', ['Subtitles: white, no box.'], [{ heading: 'Subtitle spec', spec: 'font=Cardo; main=#ffffff' }]);
  assert.ok(draft.startsWith('Test Client has no video profile yet.'));
  assert.ok(draft.includes("From the brief's Look section:\n- Subtitles: white, no box."));
  assert.ok(draft.includes('- Subtitle spec: font=Cardo; main=#ffffff'));
  assert.ok(draft.includes('- colours:') && draft.includes('studio_profile_save without asking') && draft.includes(p.ASK_ONLY_ODD));
  assert.strictEqual(who.outcomeOf('studio_profile', draft).ok, true, 'no profile yet is an answer, not a failure');
  assert.ok(p.draftReply('Test Client', [], []).includes('no Look notes'));

  // Wiring in the connector.
  const idx = read('index.ts');
  const ci = read('studioprofile.ts');
  assert.ok(/name: "studio_profile",/.test(idx) && /name: "studio_profile_save",/.test(idx));
  assert.ok(/if \(name === "studio_profile"\) return await withClientCard\(db\(\), [^\n]*await studioProfile\(db\(\), String\(args\.client \|\| ""\)\)\);/.test(idx));
  assert.ok(/if \(name === "studio_profile_save"\) return await studioProfileSave\(db\(\), String\(args\.client \|\| ""\), args\.profile, args\.replace === true, author\);/.test(idx),
    'the save is signed with the same author brain_change uses');
  // Reads the one profile file; saves only through recordChange; never writes a client file directly.
  assert.ok(/contents\/clients\/\$\{folder\}\/\$\{file\}\?ref=/.test(ci) && /file: string = PROFILE_FILE/.test(ci));
  const saveFn = ci.slice(ci.indexOf('export async function studioProfileSave'));
  assert.ok(/await recordChange\(\{/.test(saveFn), 'saved through the shared change path');
  assert.ok(!/method: "PUT"/.test(ci), 'studioprofile.ts never PUTs a brain file itself');
  assert.ok(/text: profileChangeText\(where\.folder, main\)/.test(saveFn));
  assert.ok(/if \(!where\.folder\) return `Could not save:/.test(saveFn), 'no unmatched profile files');
  // Two saves seconds apart: the second starts from the first, not the old file.
  const filed = (at, profile, folder = 'demo') => ({ text: `# SyncView change for ${folder}\n\n- received: ${at}\n- brain folder: ${folder}\n\nVIDEO PROFILE\n\n\`\`\`json\n${JSON.stringify(profile)}\n\`\`\`\n` });
  const first = { fonts: { main: 'Roc Grotesk Bold' }, notes: 'a' };
  const older = { fonts: { main: 'Inter' } };
  assert.deepStrictEqual(p.pickPendingProfile([filed('2026-10-28T19:48:07.000Z', first)], '2026-10-28T19:40:00.000Z', 'demo'), first, 'a save filed after the file was written is the base');
  assert.strictEqual(p.pickPendingProfile([filed('2026-10-28T19:48:07.000Z', first, 'demo-west')], '2026-10-28T19:40:00.000Z', 'demo'), null, 'another client whose folder only contains this one is ignored');
  assert.strictEqual(p.pickPendingProfile([filed('2026-10-28T19:48:07.000Z', first)], '2026-10-28T19:50:00.000Z'), null, 'a save the file already holds is not pending');
  assert.deepStrictEqual(p.pickPendingProfile([filed('2026-10-28T19:30:00.000Z', older), filed('2026-10-28T19:48:07.000Z', first)], '2026-10-28T19:00:00.000Z'), first, 'the newest pending save wins');
  // A busy day: file names hold the day and a random ending, so the newest save can sort first. Every file of the day is read.
  {
    const busy = Array.from({ length: 40 }, (_, i) => `2026-10-28-demo-${(i + 1).toString(16).padStart(8, '0')}.md`);
    const names = p.pendingChangeNames(['2026-10-27-demo-ffffffff.md', ...busy], '2026-10-28T19:00:00.000Z');
    assert.deepStrictEqual(names, busy, 'all of that day, nothing from before');
    const at = (n) => (n === busy[0] ? filed('2026-10-28T19:48:07.000Z', first) : filed('2026-10-28T19:30:00.000Z', older));
    assert.deepStrictEqual(p.pickPendingProfile(names.map(at), '2026-10-28T19:00:00.000Z', 'demo'), first, 'the newest save wins even when its name sorts first');
    assert.strictEqual(p.pendingChangeNames(busy, '').length, 40, 'no profile file yet: all of them');
    assert.ok(/pendingChangeNames\(listed, since\)/.test(ci) && !/slice\(-10\)|-40 : -10/.test(ci), 'studioprofile.ts reads them all');
  }
  assert.strictEqual(p.pickPendingProfile([{ text: 'not a profile' }, { text: 'VIDEO PROFILE\n- received: 2026-10-28T19:48:07.000Z\n```json\nnope\n```' }], ''), null, 'unreadable changes are ignored');
  assert.deepStrictEqual(p.mergeProfile(p.pickPendingProfile([filed('2026-10-28T19:48:07.000Z', first)], ''), { notes: 'b' }).fonts, { main: 'Roc Grotesk Bold' }, 'the second save keeps the first save fonts');
  assert.ok(/if \(!c\.ok\) return null;/.test(ci) && /await changeFileNames\(folder, ref\)/.test(ci) && /exactly this client[\s\S]{0,140}\?\.\[1\] === folder/.test(fs.readFileSync(path.join(__dirname, '../supabase/functions/higgsfield-mcp/clientinfo.ts'), 'utf8')), 'an unreadable history or a look-alike folder never selects a pending save');
  assert.ok(/const pending = await readPendingProfile\(where\.folder\);\s*if \(pending\) current = pending;/.test(ci), 'the save looks for pending saves');
  assert.ok(/async function readLiveProfile[\s\S]*?readPendingProfile\(folder\)[\s\S]*?profileJson\(pending\)/.test(ci), 'readers apply a pending save');
  assert.strictEqual((ci.match(/await readLiveProfile\(where\.folder\)/g) || []).length, 3, 'studio_profile, the saved look in client_brain and the learned looks all read through it');

  // The checklist names what is missing or cannot be confirmed.
  assert.deepStrictEqual(p.profileChecklist(full), [], 'a complete profile has nothing to check');
  const list = p.profileChecklist({ fonts: {}, music: 'ElevenLabs music_v2 soft guitar', colours: { look: 'approved709.cube' } });
  assert.ok(list.some((x) => x.includes('fonts.main')) && list.some((x) => x.includes('subtitles.style')) && list.some((x) => x.includes('handle')));
  assert.ok(list.some((x) => x.includes('approved709.cube') && x.includes('studio zip')), 'a named kit file is flagged');
  assert.ok(list.some((x) => x.includes('no music route')), 'a music tool the connector lacks is flagged');
  assert.ok(/profileChecklist\(main\)/.test(ci) && /not ready to use as a complete profile/.test(ci), 'the reply carries the checklist');


  // ---- Older-notes overflow -------------------------------------------------
  const cap = 2500; // a small cap keeps the fixtures small; the real one is PROFILE_MAX_CHARS
  const look = { colours: { accent: '#112233' }, hook_style: 'big white words, top third', music: 'soft piano, low', avoid: ['stock music'] };
  const mk = (n, extra = {}) => {
    const lessons = [];
    for (let i = 0; i < n; i++) lessons.push(`2026-0${1 + (i % 9)}-1${i % 10} lesson ${i}: ${'detail '.repeat(20)}`.trim());
    return p.stampProfile({ ...look, lessons, ...extra }, 'tester', '2026-11-29T00:00:00.000Z');
  };
  const big = mk(40);
  assert.ok(p.profileJson(big).length > cap, 'fixture is over the cap');
  const r1 = p.splitProfileForCap(big, null, { max: cap });
  assert.strictEqual(r1.ok, true);
  assert.ok(p.profileJson(r1.main).length <= cap, 'main is under the cap');
  assert.ok(r1.moved > 0 && r1.older && r1.older.entries.length === r1.moved);
  // look fields are never touched
  for (const k of Object.keys(look)) assert.deepStrictEqual(r1.main[k], look[k], `${k} stays`);
  // nothing lost: kept + moved is exactly the original lessons
  const kept = r1.main.lessons || [];
  const movedNotes = r1.older.entries.map((e) => e.note);
  assert.deepStrictEqual([...movedNotes, ...kept].slice().sort(), big.lessons.slice().sort(), 'every note is in one of the two files');
  // oldest first by the notes own dates: every moved date <= every kept date
  const dOf = (t) => /^(\d{4}-\d{2}-\d{2})/.exec(t)[1];
  assert.ok(Math.max(...movedNotes.map(dOf).map((d) => Date.parse(d))) <= Math.min(...kept.map(dOf).map((d) => Date.parse(d))), 'oldest moved first');
  assert.deepStrictEqual(movedNotes.map(dOf), movedNotes.map(dOf).slice().sort(), 'older file is oldest first');
  assert.ok(r1.main.older_notes.file === p.OLDER_FILE && r1.main.older_notes.count === r1.moved, 'the profile points at the older file');
  assert.ok(/oldest notes?/.test(r1.line) && r1.line.includes(p.OLDER_FILE) && !r1.line.includes('\n'), 'one plain line');
  // idempotent
  const r2 = p.splitProfileForCap(r1.main, r1.older, { max: cap });
  assert.strictEqual(r2.moved, 0); assert.strictEqual(r2.older, null);
  assert.deepStrictEqual(r2.main, r1.main, 'running it again changes nothing');
  // a profile already under the cap is returned as it is
  const small = mk(2);
  const r3 = p.splitProfileForCap(small, null, { max: cap });
  assert.deepStrictEqual(r3.main, small); assert.strictEqual(r3.older, null); assert.strictEqual(r3.line, '');
  // moved notes are appended to an existing older file without duplicates, oldest first
  const r4 = p.splitProfileForCap(mk(60), r1.older, { max: cap });
  assert.strictEqual(r4.ok, true);
  assert.ok(r4.older.entries.length >= r1.older.entries.length);
  assert.ok(r1.older.entries.every((e) => r4.older.entries.some((x) => x.note === e.note)), 'earlier older notes are kept');
  assert.strictEqual(new Set(r4.older.entries.map((e) => e.field + e.note)).size, r4.older.entries.length, 'no duplicate entries');
  assert.ok(p.profileJson(r4.main).length <= cap && r4.main.older_notes.count === r4.older.entries.length);
  // text notes are split by line, undated notes keep insertion order, mixed fields order by date
  const txt = p.stampProfile({ ...look, notes: Array.from({ length: 30 }, (_, i) => `note ${i} ${'x'.repeat(100)}`).join('\n') }, 't', 'now');
  const r5 = p.splitProfileForCap(txt, null, { max: cap });
  assert.ok(r5.ok && r5.older.entries[0].note.startsWith('note 0 ') && r5.older.entries[1].note.startsWith('note 1 '), 'undated notes move in insertion order');
  assert.ok(p.profileJson(r5.main).length <= cap && typeof r5.main.notes === 'string' && r5.main.notes.split('\n')[0] === `note ${r5.moved} ${'x'.repeat(100)}`);
  const mixed = p.stampProfile({ ...look, lessons: ['2026-03-01 new ' + 'y'.repeat(900), '2026-01-01 old ' + 'y'.repeat(900)], notes: '2026-02-01 mid ' + 'y'.repeat(900) }, 't', 'now');
  const r6 = p.splitProfileForCap(mixed, null, { max: 2000 });
  assert.ok(r6.ok && r6.older.entries[0].note.startsWith('2026-01-01 old'), 'the oldest date moves first across fields');
  // a profile that cannot fit even with every note moved is refused with a clear message, nothing changed
  const heavy = p.stampProfile({ hook_style: 'h'.repeat(1400), music: 'm'.repeat(1400), preferred_style: 'p'.repeat(1400), lessons: ['2026-01-01 a'] }, 't', 'now');
  const r7 = p.splitProfileForCap(heavy, null, { max: 3000 });
  assert.strictEqual(r7.ok, false);
  assert.ok(/even with every note and every extra rule moved/.test(r7.message) && /nothing was changed/.test(r7.message));
  // a full older file is refused too
  const r8 = p.splitProfileForCap(mk(60), r1.older, { max: cap, olderMax: 500 });
  assert.strictEqual(r8.ok, false); assert.ok(/older-notes file/.test(r8.message));
  // input is not mutated
  const frozen = JSON.parse(JSON.stringify(big)); p.splitProfileForCap(big, null, { max: cap }); assert.deepStrictEqual(big, frozen);
  // ---- Extra rule fields overflow (profiles with many invented fields and no notes) ----
  const rule = (name, n) => [name, `${name} rule: ${'detail '.repeat(n)}`.trim()];
  const rich = p.stampProfile({ ...look, ...Object.fromEntries([rule('zz_small', 5), rule('aa_big', 90), rule('mm_mid', 50)]), timing_rules: 'FUNDAMENTAL: ' + 'q'.repeat(300) }, 'tester', '2026-12-01T00:00:00.000Z');
  assert.ok(p.profileJson(rich).length > 1500);
  const q1 = p.splitProfileForCap(rich, null, { max: 1500 });
  assert.strictEqual(q1.ok, true);
  assert.ok(p.profileJson(q1.main).length <= 1500, 'main fits after moving extra rules');
  assert.ok(!('aa_big' in q1.main) && 'zz_small' in q1.main, 'the biggest extra moves first, the small one stays');
  assert.ok('timing_rules' in q1.main, 'a FUNDAMENTAL rule never moves');
  for (const k of Object.keys(look)) assert.deepStrictEqual(q1.main[k], look[k], `${k} stays`);
  const bigEntry = q1.older.entries.find((e) => e.field === 'aa_big');
  assert.ok(bigEntry && bigEntry.rule === true && bigEntry.note === rich.aa_big, 'the whole rule text is in the older file');
  assert.ok(q1.main.older_notes.rules.aa_big.length <= 80, 'the profile lists the moved rule by name with a short summary');
  assert.ok(/extra rule/.test(q1.line) && q1.line.includes('aa_big') && !q1.line.includes('\n'));
  const q2 = p.splitProfileForCap(q1.main, q1.older, { max: 1500 });
  assert.strictEqual(q2.moved, 0); assert.strictEqual(q2.older, null); assert.deepStrictEqual(q2.main, q1.main, 'idempotent with moved rules');
  // a save changing a moved rule: hydrate, merge, split. The new text wins and the old one is archived.
  const hydrated = p.hydrateMovedRules(q1.main, q1.older);
  assert.strictEqual(hydrated.aa_big, rich.aa_big); assert.ok(!('rules' in hydrated.older_notes));
  const edited = p.stampProfile(p.mergeProfile(hydrated, { aa_big: 'one short merged rule' }), 't', 'now');
  const q3 = p.splitProfileForCap(edited, q1.older, { max: 1500 });
  assert.strictEqual(q3.ok, true); assert.strictEqual(q3.main.aa_big, 'one short merged rule');
  assert.ok(q3.older.entries.some((e) => e.field === 'aa_big' && e.archived === true && e.note === rich.aa_big), 'old text kept as an archived version');
  assert.ok(!(q3.main.older_notes && q3.main.older_notes.rules && q3.main.older_notes.rules.aa_big) || q3.main.older_notes.rules.aa_big === 'one short merged rule'.slice(0, 80));
  // removing a moved rule (null) archives it and does not bring it back
  const gone = p.stampProfile(p.mergeProfile(p.hydrateMovedRules(q1.main, q1.older), { aa_big: null }), 't', 'now');
  const q4 = p.splitProfileForCap(gone, q1.older, { max: 1500 });
  assert.ok(!('aa_big' in q4.main) && q4.older.entries.some((e) => e.field === 'aa_big' && e.archived === true));
  // when the profile shrinks enough, moved rules need not be moved again; the entry is dropped from the live list
  const shrunk = p.stampProfile(p.mergeProfile(p.hydrateMovedRules(q1.main, q1.older), { aa_big: 'tiny', mm_mid: 'tiny' }), 't', 'now');
  const q5 = p.splitProfileForCap(shrunk, q1.older, { max: 1500 });
  assert.ok(q5.main.aa_big === 'tiny' && p.profileJson(q5.main).length <= 1500);
  // old versions kept only for the record are dropped when the older file is full; live rules never are
  const archivedFull = { ...q1.older, entries: [...q1.older.entries, ...Array.from({ length: 20 }, (_, i) => ({ field: 'old' + i, date: null, note: 'x'.repeat(200), archived: true }))] };
  const q6 = p.splitProfileForCap(rich, archivedFull, { max: 1500, olderMax: 3000 });
  assert.strictEqual(q6.ok, true); assert.ok(p.profileJson(q6.older).length <= 3000);
  assert.ok(q6.older.entries.some((e) => e.rule === true && e.field === 'aa_big'), 'a live moved rule stays');
  assert.ok(/kept only for the record were dropped/.test(q6.line));
  // the real size: a 47-extra-field profile near the real cap fits, in two files that both fit the brain limit
  const many = { ...look, notes: 'short' };
  for (let i = 0; i < 47; i++) many['extra_' + String(i).padStart(2, '0')] = 'r'.repeat(330 + (i % 5) * 10);
  const real2 = p.splitProfileForCap(p.stampProfile(many, 't', 'now'), null);
  assert.ok(real2.ok && p.profileJson(real2.main).length <= p.PROFILE_MAX_CHARS && p.profileJson(real2.older).length <= p.OLDER_MAX_CHARS);
  assert.ok(p.profileChangeText('demo', real2.older, p.OLDER_FILE).length <= MAX_CHANGE_CHARS && p.profileChangeText('demo', real2.main).length <= MAX_CHANGE_CHARS);
  // the profile read tells a session which rules were moved out and how to read them
  const line = p.olderNotesLine('Test Client', q1.main);
  assert.ok(line.includes('RULES MOVED OUT') && line.includes('aa_big') && line.includes('Test Client older notes'));
  // a new field that repeats a topic gets a hint; a new topic or a stamp does not
  assert.ok(/"music_latest" is new but "music" already exists/.test(p.similarFieldHint({ music: 'a' }, { music_latest: 'b' })));
  assert.strictEqual(p.similarFieldHint({ music: 'a' }, { music: 'b', zoom: 'c' }), '');
  assert.ok(p.SAVE_REMINDER.includes('BEFORE ADDING A NEW FIELD'));
  // an amount of money gets a plain, specific refusal; a money word keeps the old one
  const dollars = p.profileProblems({ notes: 'tip: $5 for the prop' });
  assert.ok(dollars.some((x) => /amount of money/.test(x) && /leave the number out/.test(x)));
  assert.ok(p.profileProblems({ notes: 'ask about the retainer' }).some((x) => /mentions money/.test(x)));
  assert.ok(/hydrateMovedRules\(current, olderDoc\)/.test(ci), 'the save puts moved rules back before merging');

  // the pointer is connector-owned: a caller cannot set it, and a merge keeps the stamp fields out
  assert.deepStrictEqual(p.profileProblems({ older_notes: 'x' }), []);
  // the older file has room well past one ordinary brain change, and a read can show every moved rule in full
  const many30 = p.stampProfile({ ...look, ...Object.fromEntries(Array.from({ length: 30 }, (_, i) => rule(`r${i}`, 150))) }, 't', 'now');
  const r9 = p.splitProfileForCap(many30, null);
  assert.ok(r9.ok && p.profileJson(r9.older).length > MAX_CHANGE_CHARS);
  assert.ok(p.profileChangeText('demo', r9.older, p.OLDER_FILE).length <= p.OLDER_CHANGE_MAX_CHARS);
  const block = p.movedRulesBlock(r9.older);
  assert.ok(r9.older.entries.every((e) => block.includes(e.note)) && p.movedRulesBlock(null) === '');
  assert.ok(!('older_notes' in p.stampProfile({ notes: 'a', older_notes: { count: 9 } }, 't', 'now')));
  // the real cap holds for a real size
  const real = p.splitProfileForCap(mk(140, { notes: 'z'.repeat(1400) }), null);
  assert.ok(real.ok && p.profileJson(real.main).length <= p.PROFILE_MAX_CHARS && p.profileJson(real.older).length <= p.PROFILE_MAX_CHARS);
  assert.ok(p.profileChangeText('demo', real.older, p.OLDER_FILE).length <= MAX_CHANGE_CHARS && p.profileChangeText('demo', real.main).length <= MAX_CHANGE_CHARS, 'both filed changes fit the brain limit');
  // the older file is filed apart from the profile, and pending reads keep them apart
  const olderText = p.profileChangeText('demo', r1.older, p.OLDER_FILE);
  assert.ok(olderText.startsWith(p.PROFILE_MARKER) && olderText.includes(`/demo/${p.OLDER_FILE} (replacing`));
  const filedText = (at, text) => ({ text: `# SyncView change for demo\n\n- received: ${at}\n- brain folder: demo\n\n${text}\n` });
  const mainText = p.profileChangeText('demo', r1.main);
  const both = [filedText('2026-11-29T10:00:00.000Z', olderText), filedText('2026-11-29T10:00:05.000Z', mainText)];
  assert.deepStrictEqual(p.pickPendingProfile(both, '', 'demo'), r1.main, 'the profile read ignores the older-notes change');
  assert.deepStrictEqual(p.pickPendingProfile(both, '', 'demo', p.OLDER_FILE), r1.older, 'the older read ignores the profile change');
  assert.strictEqual(p.pickPendingProfile([both[1]], '', 'demo', p.OLDER_FILE), null);
  // reading: the profile says older notes exist; "<client> older notes" asks for the file
  const shownMain = p.profileReply('Test Client', p.profileJson(r1.main));
  assert.ok(shownMain.includes('OLDER NOTES:') && shownMain.includes('Test Client older notes') && shownMain.includes(p.SAVE_REMINDER));
  assert.ok(!p.profileReply('Test Client', p.profileJson(small)).includes('OLDER NOTES'));
  assert.deepStrictEqual(p.parseOlderRequest('Test Client older notes'), { client: 'Test Client', older: true });
  assert.deepStrictEqual(p.parseOlderRequest('Test Client (older notes)'), { client: 'Test Client', older: true });
  assert.deepStrictEqual(p.parseOlderRequest('Test Client'), { client: 'Test Client', older: false });
  assert.deepStrictEqual(p.parseOlderRequest('older notes'), { client: 'older notes', older: false });
  assert.ok(p.olderReply('Test Client', p.profileJson(r1.older)).includes('nothing was deleted'));
  assert.ok(p.olderReply('Test Client', '{oops').startsWith('Could not read'));
  // wiring: no new argument, no new tool, the older file goes through the same save path, read back, filed first
  assert.ok(!/older/i.test(idx.slice(idx.indexOf('name: "studio_profile",'), idx.indexOf('name: "pipeline_pass"'))), 'tool definitions did not change');
  assert.ok(/splitProfileForCap\(stamped, olderDoc\)/.test(saveFn) && !/Shorten the notes\.`;\s*const result/.test(saveFn), 'an oversize save is split, not refused');
  const olderAt = saveFn.indexOf('profileChangeText(where.folder, split.older, OLDER_FILE)');
  assert.ok(olderAt > 0 && olderAt < saveFn.indexOf('profileChangeText(where.folder, main)'), 'the older file is filed before the profile');
  assert.ok(/Could not confirm the save/.test(saveFn) && /olderBack/.test(saveFn), 'the read-back covers the older file too');
  const viewFn0 = ci.slice(ci.indexOf('export async function studioProfile('), ci.indexOf('export async function studioProfileSave'));
  assert.ok(/asked\.older/.test(viewFn0) && /parseOlderRequest\(clientArg\)/.test(viewFn0));

  // The draft reads brief.md and editing.md only (never money.md).
  const viewFn = ci.slice(ci.indexOf('export async function studioProfile('), ci.indexOf('export async function studioProfileSave'));
  assert.ok(/read\("brief"\), read\("editing"\)/.test(viewFn));
  assert.ok(!/money/.test(viewFn));
  // Existing tools are still offered.
  for (const t of ['client_brain', 'brain_change', 'recipes', 'guide', 'create', 'studio_latest', 'team_usage']) assert.ok(idx.includes(`name: "${t}"`), `${t} is still offered`);

  console.log('higgsfield-studio-profile: permissive schema, merge, money and key refusal, filed through the brain change path, draft from the Look ✅');
})().catch((e) => { console.error(e); process.exit(1); });

// The brain's review rules (2026-12-24): kept on every save and never moved out to the older file.
(async () => {
  const a = require('assert');
  const m = await import(require('path').join(__dirname, '../supabase/functions/higgsfield-mcp/profile.mjs'));
  const file = { review_rules: [{ id: 'a', rule: 'x'.repeat(200) }], review_rules_undone: ['b'] };
  a.deepStrictEqual(m.keepRules({ music: 'soft', review_rules: [] }, file), { music: 'soft', ...file });
  a.deepStrictEqual(m.keepRules({ music: 'soft', review_rules: [1] }, {}), { music: 'soft' });
  const r = m.splitProfileForCap({ music: 'soft', extra: 'y'.repeat(900), ...file }, null, { max: 600 });
  a.ok(r.ok, 'rules never block a save');
  a.deepStrictEqual(r.main.review_rules, file.review_rules);
  a.ok(!('extra' in r.main));
})().catch((e) => { console.error(e); process.exit(1); });

#!/usr/bin/env node
// Client memory, ask 4: the recap reminder (recap.mjs). Client work today with no recap saved under context/sessions/ after
// it makes the next reply about that client open with RECAP STILL MISSING. Offline, fictional data.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

(async () => {
  const rc = await import(path.join(dir, 'recap.mjs'));
  const who = await import(path.join(dir, 'who.mjs'));
  const row = (tool, args, ok = true) => who.activityRow({ member: 'Pat', tool, args, ok });
  const sa = (action, inner, summary) => row('studio_action', { action, args: inner, summary });
  const C = 'Fixture Co';

  // A recap save is marked, whatever else is in the summary; any other save is not.
  const recap = sa('vault_save', { client: 'fixture-co', area: 'context', name: 'sessions/2026-12-11-pat-test.md', text: 'x' }, 'saved the recap');
  assert.strictEqual(recap.summary, '[vault_save] saved the recap (recap)');
  assert.ok(rc.isRecapRow(recap));
  const long = sa('vault_save', { client: 'fixture-co', area: 'context', name: 'sessions/a.md' }, 'x'.repeat(300));
  assert.ok(long.summary.length <= 200 && long.summary.endsWith('(recap)') && rc.isRecapRow(long), 'the mark survives the 200 character cap');
  for (const inner of [{ area: 'context', name: 'notes.md' }, { area: 'smm', name: 'sessions/a.md' }, { area: 'context', name: 'activity/activity-log-2026-12.md' }, { area: 'context', name: 'my-sessions/a.md' }]) {
    const r = sa('vault_save', { client: 'fixture-co', ...inner }, 'saved');
    assert.ok(!r.summary.endsWith('(recap)') && !rc.isRecapRow(r), 'not a recap: ' + JSON.stringify(inner));
  }
  // The caller cannot fake the mark in a different action or with a failed save.
  assert.ok(!rc.isRecapRow(sa('vault_read', { client: 'x', area: 'context', name: 'sessions/a.md' }, 'read (recap)')), 'only vault_save counts');
  assert.ok(!rc.isRecapRow(row('studio_action', { action: 'vault_save', args: { client: 'x', area: 'context', name: 'sessions/a.md' } }, false)), 'a refused recap is not a recap');

  // What counts as work.
  const work = [
    row('brain_change', { client: C }), row('studio_profile_save', { client: C }),
    sa('review_notes', { client: C }, 'tweaks'), sa('graphic_kit_save', { client_slug: 'fixture-co' }, 's'), sa('pizarra_save', { client_slug: 'fixture-co' }, 's'),
    sa('tool_save', { client: C }, 's'), sa('frame_upload', { client: C }, 's'), sa('frame_finish', { client: C }, 's'), sa('frame_plan', { client: C }, 's'),
    sa('vault_save', { client: C, area: 'context', name: 'notes.md' }, 's'),
  ];
  for (const w of work) assert.ok(rc.isWorkRow(w), 'work: ' + w.tool + ' ' + w.summary);
  for (const n of [row('client_brain', { client: C }), row('feedback_notes', { client: C }), sa('vault_read', { client: C }, 's'), sa('graphic_kit', { client: C }, 's'), sa('tool_list', {}, 's'), recap, row('brain_change', { client: C }, false)]) {
    assert.ok(!rc.isWorkRow(n), 'not work: ' + n.tool + ' ' + n.summary);
  }
  assert.strictEqual(work[3].client, 'fixture-co', 'a kit save by slug is attributed to that client');

  // The reminder: exact text, only while work has no recap after it, per client.
  const text = (c) => `RECAP STILL MISSING for ${c}: before anything else, save a short recap with vault_save (area context, sessions/YYYY-MM-DD-<who>-<topic>.md: what was asked, done, decided, open, and ## Lasting facts, each line ending with who said it: (client), (Kasper), (account manager) or (other)), then tell the person in one line.\n\n`;
  assert.strictEqual(rc.pendingRecapNote([work[0]], C), text(C));
  assert.strictEqual(rc.pendingRecapNote([], C), '');
  assert.strictEqual(rc.pendingRecapNote([row('client_brain', { client: C })], C), '', 'reading is not work');
  assert.strictEqual(rc.pendingRecapNote([work[0], recap], C), '', 'a recap after the work clears it');
  assert.strictEqual(rc.pendingRecapNote([recap, work[0]], C), text(C), 'work after the recap brings it back');
  assert.strictEqual(rc.pendingRecapNote([work[0], recap, work[2]], C), text(C), 'new work after a recap needs a new recap');
  assert.strictEqual(rc.pendingRecapNote([work[0]], 'Other Client'), '', 'another client is not nagged');
  assert.strictEqual(rc.pendingRecapNote([row('brain_change', { client: 'Other Client' }), recap], C), '', 'a recap for a different client clears nothing');
  assert.strictEqual(rc.pendingRecapNote([row('brain_change', { client: 'Other Client' }), row('studio_action', { action: 'vault_save', args: { client: 'other-client', area: 'context', name: 'sessions/a.md' } })], 'Other Client'), '', 'recap by slug matches the name spelled out');
  // A refused recap does not clear it.
  const refused = row('studio_action', { action: 'vault_save', args: { client: C, area: 'context', name: 'sessions/a.md' } }, false);
  assert.strictEqual(rc.pendingRecapNote([work[0], refused], C), text(C));
  assert.strictEqual(rc.pendingRecapNote([{ tool: 'brain_change', ok: true, client: C }], undefined), '');
  assert.strictEqual(rc.pendingRecapNote(null, C), '');

  // The reminder paragraph never hides a refusal from the activity log.
  assert.strictEqual(who.outcomeOf('studio_action', text(C) + 'Refused: nope').ok, false);
  assert.strictEqual(who.outcomeOf('studio_action', text(C) + 'All fine').ok, true);

  // Wiring in index.ts: after the answer, JSON replies are left alone, quiet on any failure, no new tool, nothing new imported twice.
  const src = fs.readFileSync(path.join(dir, 'index.ts'), 'utf8');
  assert.ok(/import \{ pendingRecapNote \} from "\.\/recap\.mjs";/.test(src));
  assert.ok(/const recap = \/\^\\s\*\[\\\[\{\]\/\.test\(text\) \? "" : await recapReminder\(name, rawArgs, member\);/.test(src), 'JSON replies are never prefixed');
  const fn = src.slice(src.indexOf('async function recapReminder'));
  assert.ok(/ilike\("who", person\)/.test(fn.slice(0, 1200)) && /catch \(_e\) \{\n    return "";/.test(fn.slice(0, 1500)), 'team link rows are the named person\'s; failures are quiet');
  assert.ok(!/name: "recap/.test(src), 'no new tool');
  const seen = new Map();
  for (const m of src.matchAll(/^import\s+(?:type\s+)?\{([^}]*)\}\s+from/gm)) for (const part of m[1].split(',')) { const n = part.trim().split(/\s+as\s+/).pop().trim(); if (n) seen.set(n, (seen.get(n) || 0) + 1); }
  assert.deepStrictEqual([...seen].filter(([, c]) => c > 1).map(([n]) => n), [], 'index.ts imports a name twice (the connector would not boot)');

  // Lasting facts in a saved recap are repeated back to be saved; nothing lasting, another file or a failed save: quiet.
  const recapArgs = (text, extra = {}) => ({ action: 'vault_save', args: { client: 'fixture-co', area: 'context', name: 'sessions/2026-12-11-pat-test.md', text, ...extra } });
  const facts = '# Recap\n\nDone: a thing.\n\n## Lasting facts\n- No faces of the audience on screen.\n- None new.\n2. Captions stay white.\n\n## Open\n- not a fact\n';
  assert.deepStrictEqual(rc.lastingFacts(facts), ['No faces of the audience on screen.', 'Captions stay white.']);
  const note = rc.lastingFactsNote('studio_action', recapArgs(facts), true);
  assert.ok(note.startsWith('SAVE THESE NOW') && note.includes('> Captions stay white.') && note.includes('do not overwrite it') && note.includes('one video only') && !note.includes('not a fact'), note);
  for (const quiet of [recapArgs('## Lasting facts\n- None new.'), recapArgs('no section'), recapArgs(facts, { name: 'notes.md' }), recapArgs(facts, { area: 'smm' }), recapArgs(facts, { client: '' }), { action: 'vault_read', args: recapArgs(facts).args }]) {
    assert.strictEqual(rc.lastingFactsNote('studio_action', quiet, true), '', JSON.stringify(quiet));
  }
  assert.strictEqual(rc.lastingFactsNote('studio_action', recapArgs(facts), false), '', 'a failed save asks nothing');
  assert.ok(note.includes('end each line under Lasting facts with who said it'), 'a line with no speaker is asked for one');
  const named = rc.lastingFactsNote('studio_action', recapArgs('## Lasting facts\n- Captions stay white (client).\n- No stock shots. (account manager, 29 Dec)'), true);
  assert.ok(named.startsWith('SAVE THESE NOW') && !named.includes('who said it'), 'every line names a speaker: nothing more asked');
  assert.ok(fs.readFileSync(path.join(dir, 'index.ts'), 'utf8').includes('lastingFactsNote(name, { action: actionName(rawArgs?.action), args: actionArgs(rawArgs?.args) }, replyOk(text))'), 'index.ts adds the note, from the same tidied arguments the action runs with');
  const longNamed = `## Lasting facts\n- ${'Keep the captions above the chin. '.repeat(12)}(client).`;
  const longNote = rc.lastingFactsNote('studio_action', recapArgs(longNamed), true);
  assert.ok(longNote.startsWith('SAVE THESE NOW') && !longNote.includes('who said it'), 'a long line that names its speaker is not asked again');
  assert.ok(longNote.split('\n')[1].length <= 302, 'the repeated line is still cut short');
  for (const empty of ['None.', 'None new about Fixture.', 'Nothing new', 'N/A', 'No new facts today.', 'None (one video only)']) assert.deepStrictEqual(rc.lastingFacts(`## Lasting facts\n- ${empty}`), [], empty);
  for (const rule of ['Nothing may cover the logo.', 'None of the audience faces are shown.', 'No new music without asking.']) assert.deepStrictEqual(rc.lastingFacts(`## Lasting facts\n- ${rule}`), [rule], rule);

  // frame_finish is told a folder's own name: a month or date is not logged as the client.
  for (const folder of ['16 December', 'November', '11. November 2026', '29 Dec', 'Video 4']) assert.strictEqual(sa('frame_finish', { client: folder }, 's').client, null, folder);
  assert.strictEqual(sa('frame_finish', { client: 'Fixture Co' }, 's').client, 'Fixture Co');

  console.log('higgsfield-recap-reminder: ok');
})().catch((e) => { console.error(e); process.exit(1); });

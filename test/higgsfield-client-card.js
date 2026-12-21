'use strict';
// The client card and hook brief (briefcard.mjs): short, built from the brain's
// written facts only, never invents, and says nothing when there is nothing.
// Fictional client; no network.
const assert = require('assert');
const path = require('path');
const ROOT = path.join(__dirname, '..');

(async () => {
  const { briefCard, hookBriefText, hookRules, CARD_PART_MAX, lookLine, putCard } = await import(path.join(ROOT, 'supabase/functions/higgsfield-mcp/briefcard.mjs'));
  const { CARD_ACTIONS, STUDIO_ACTIONS } = await import(path.join(ROOT, 'supabase/functions/higgsfield-mcp/studioaction.mjs'));
  const f = (heading, body, status = 'written') => ({ file: 'x', heading, body, status });

  const card = briefCard({
    name: 'Fixture Client',
    focus: [f('Now', 'Launching the spring course.\n\nSecond paragraph stays out.')],
    voice: [f('Tone', 'Warm and plain. Never use slang.')],
    audience: [f('Who', 'Busy nurses.'), f('Draft', '', 'not-written')],
    brief: '## Rules\n- Do not mention competitors\n- Likes tea\n',
  });
  assert(card.startsWith('CLIENT CARD for Fixture Client'));
  assert(card.includes('Launching the spring course.') && !card.includes('Second paragraph'));
  assert(card.includes('## Avoid') && card.includes('Never use slang') && card.includes('Do not mention competitors'));
  assert(!card.includes('Likes tea') && !card.includes('Draft'));

  // Pointers to older notes and markdown marks take no room on the card.
  const tidy = briefCard({ name: 'T', voice: [f('Old', 'Earlier notes on this, word for word: `history.md`.'), f('Tone', '**Now:** Say it **plainly**, never loud.')] });
  assert(!/Earlier notes|\*/.test(tidy) && tidy.includes('Tone: Say it plainly, never loud.') && tidy.includes('- Say it plainly, never loud.'));

  const long = briefCard({ name: 'L', focus: [f('A', 'word '.repeat(2000))] });
  assert(long.length < CARD_PART_MAX + 400, 'card parts are cut');
  assert.strictEqual(briefCard({ name: 'Empty', focus: [f('A', '', 'not-written')] }), '');

  const craft = '# Craft\n\n## Other\nx\n\n## What makes a hook, measured\n<!-- brain\nid: a\n-->\nFirst five words test.\n\n## Later\ny';
  assert.strictEqual(hookRules(craft), 'First five words test.');
  const hb = hookBriefText({ name: 'Fixture Client', focus: [f('Now', 'Spring course')], audience: [f('Who', 'Nurses')], voice: [f('Tone', 'Warm')], editing: [f('Hook notes', 'Hook on the first word'), f('Music', 'Piano')], look: 'hook_style: big', craft, video: 'sleep tips' });
  assert(hb.includes('sleep tips') && hb.includes('Spring course') && hb.includes('Nurses') && hb.includes('Hook on the first word') && hb.includes('hook_style: big') && hb.includes('First five words test.'));
  assert(!hb.includes('Piano'));
  assert(hookBriefText({ name: 'N' }).includes('nothing written'));

  assert(STUDIO_ACTIONS.hook_brief && !CARD_ACTIONS.includes('hook_brief'));
  assert.strictEqual(await STUDIO_ACTIONS.hook_brief.run({ hookBrief: async (a) => 'got ' + a.client }, { client: 'X' }), 'got X');

  // The card goes in front of text, inside a JSON answer as a field, and never on a failed one.
  assert.strictEqual(putCard('Card list', 'CARD'), 'CARD\n\n---\n\nCard list');
  assert.deepStrictEqual(JSON.parse(putCard('{"videos":[1]}', 'CARD')), { client_card: 'CARD', videos: [1] });
  assert.strictEqual(putCard('{"ok":false}', 'CARD'), '{"ok":false}');
  assert.strictEqual(putCard('Could not find video 9.', 'CARD', false), 'Could not find video 9.');
  assert.strictEqual(putCard('Card list', ''), 'Card list');

  // The saved look is announced, not guessed.
  assert.strictEqual(lookLine('X', '', true), '', 'a look that could not be read says nothing');
  assert(/none saved yet/.test(lookLine('X', 'NO SAVED VIDEO LOOK YET', false)));
  assert(/last saved 2026-12-10\)\. Call studio_profile for X/.test(lookLine('X', '{\n  "updated_at": "2026-12-10T01:02:03Z"\n}', true)));

  // A brain write that loses a race is sent again; any other refusal is not.
  const { recordChange } = await import(path.join(ROOT, 'supabase/functions/brain/change.mjs'));
  const write = async (statuses) => {
    let n = 0;
    const gh = async () => { const status = statuses[n++]; return { ok: status < 300, status }; };
    try { return { r: await recordChange({ slug: 'fixture', text: 'x', from: 'a', role: 'b', folders: ['fixture'], gh, branch: 'main' }), n }; } catch (e) { return { e: e.message, n }; }
  };
  const again = await write([409, 201]);
  assert(again.r.ok && again.n === 2);
  assert.deepStrictEqual(await write([403, 201]), { e: 'brain_write_403', n: 1 });
  console.log('higgsfield-client-card ok');
})().catch((e) => { console.error(e); process.exit(1); });

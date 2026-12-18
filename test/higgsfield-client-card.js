'use strict';
// The client card and hook brief (briefcard.mjs): short, built from the brain's
// written facts only, never invents, and says nothing when there is nothing.
// Fictional client; no network.
const assert = require('assert');
const path = require('path');
const ROOT = path.join(__dirname, '..');

(async () => {
  const { briefCard, hookBriefText, hookRules, CARD_PART_MAX } = await import(path.join(ROOT, 'supabase/functions/higgsfield-mcp/briefcard.mjs'));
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
  console.log('higgsfield-client-card ok');
})().catch((e) => { console.error(e); process.exit(1); });

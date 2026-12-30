#!/usr/bin/env node
// Client memory, ask 2: on the shared team link every call that changes something about a client needs "who"
// (reads stay free), and a call with no summary gets a fixed-words one built from safe arguments only. Offline.
'use strict';

const assert = require('assert');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

(async () => {
  const who = await import(path.join(dir, 'who.mjs'));
  const sa = await import(path.join(dir, 'studioaction.mjs'));
  const REFUSE = who.WHO_REQUIRED_REPLY;
  const refusal = (member, tool, w, args) => who.whoRefusal(member, tool, w, args);

  // Top-level tools that change a client: refused without who on the team link, free with it, free on personal links.
  for (const tool of ['brain_change', 'studio_profile_save', 'feedback_note']) {
    assert.strictEqual(refusal('Team', tool, undefined, {}), REFUSE, tool);
    assert.strictEqual(refusal('Team', tool, 'Pat', {}), '', tool + ' with a name');
    assert.strictEqual(refusal('Pat', tool, undefined, {}), '', tool + ' on a personal link');
  }
  for (const tool of ['feedback_notes', 'client_brain', 'studio_profile', 'client_record']) assert.strictEqual(refusal('Team', tool, undefined, {}), '', tool + ' is a read');

  // Every studio_action action is sorted: anything that saves, uploads or writes needs a name, reads do not.
  const READS = new Set(['review_notes', 'hook_brief', 'watch_order', 'calendar_summary', 'calendar_read', 'client_slack', 'work_items', 'graphic_bot_queue', 'graphic_bot_claim', 'graphic_bot_finish', 'edit_bot_queue', 'edit_bot_claim', 'edit_bot_finish', 'graphic_kit', 'graphic_kit_history',
    'review_queue', 'change_history', 'save_gaps', 'plan_log_report', 'guide_history', 'tool_history', 'tool_list', 'tool_get', 'trial_reels', 'request_trials', 'trial_requests', 'trial_runner', 'sound_bank', 'frame_plan',
    'make_music', 'watch_video', 'vidiq', 'checkin_install', 'checkin', 'checkin_decline', 'checkin_report',
    'vault_everything', 'vault_list', 'vault_read', 'vault_download_link', 'vault_usage', 'storage_report']);
  for (const a of sa.ACTION_NAMES) {
    const writes = /_save$/.test(a) || /_upload/.test(a) || /_undo$/.test(a) || /^(vault_(delete|link_videos|unlink_videos)|review_decide|plan_log|edit_bot_ask|calendar_(move|caption|placeholder|day_label|trial_only)|card_edit|look_learned|frame_(comment|version|finish))$/.test(a);
    const expected = who.WHO_REQUIRED_ACTIONS.has(a);
    if (writes) assert.ok(expected, `${a} changes something and must need who (add it to WHO_REQUIRED_ACTIONS)`);
    else if (!/^pizarra_/.test(a)) assert.ok(READS.has(a), `${a} is new: classify it as a read in this test, or add it to WHO_REQUIRED_ACTIONS`);
    assert.strictEqual(refusal('Team', 'studio_action', undefined, { action: a }), expected ? REFUSE : '', a);
    assert.strictEqual(refusal('Team', 'studio_action', 'Pat', { action: a }), '', a + ' with a name');
    assert.strictEqual(refusal('Pat', 'studio_action', undefined, { action: a }), '', a + ' on a personal link');
  }
  // Spelling the action another way does not slip past.
  assert.strictEqual(refusal('Team', 'studio_action', '', { action: 'Vault-Save' }), REFUSE);
  assert.strictEqual(refusal('Team', 'studio_action', '', { action: ' frame upload ' }), REFUSE);

  // trial_reels: log and update change rows, guide and list only read. args may be text.
  for (const step of ['log', 'update', 'LOG']) {
    assert.strictEqual(refusal('Team', 'studio_action', '', { action: 'trial_reels', args: { step } }), REFUSE, 'step ' + step);
    assert.strictEqual(refusal('Team', 'studio_action', '', { action: 'trial_reels', args: JSON.stringify({ step }) }), REFUSE, 'step as text ' + step);
    assert.strictEqual(refusal('Team', 'studio_action', 'Pat', { action: 'trial_reels', args: { step } }), '');
  }
  for (const step of ['guide', 'list', undefined]) assert.strictEqual(refusal('Team', 'studio_action', '', { action: 'trial_reels', args: step ? { step } : {} }), '', 'step ' + step);

  // The refusal counts as a failure in the activity log.
  assert.strictEqual(who.outcomeOf('studio_action', REFUSE).ok, false);

  // Fallback summary: fixed words, safe arguments only.
  const row = (tool, args) => who.activityRow({ member: 'Pat', tool, args, ok: true });
  assert.strictEqual(row('brain_change', { client: 'Fixture Co', topic: 'free text that must not appear' }).summary, 'used brain_change for Fixture Co');
  assert.strictEqual(row('studio_action', { action: 'vault_save', args: { client: 'Fixture Co', name: 'sessions/2026-12-11-pat-test.md', text: 'secret body' } }).summary, '[vault_save] for Fixture Co file 2026-12-11-pat-test.md');
  assert.strictEqual(row('studio_action', { action: 'review_decide', args: { client: 'Fixture Co', videos: ['Video 7', '8'], note: 'free text' } }).summary, '[review_decide] for Fixture Co videos 7, 8');
  assert.strictEqual(row('studio_action', { action: 'review_notes', args: { client: 'Fixture Co', video: '13' } }).summary, '[review_notes] for Fixture Co video 13');
  // Frame uploads keep their own detail and add the rest.
  assert.ok(/^\[frame_upload\] 2 file\(s\), go, for Fixture Co/.test(row('studio_action', { action: 'frame_upload', args: { client: 'Fixture Co', files: [1, 2], go: true } }).summary));
  // A summary the caller gave is kept as it is.
  assert.strictEqual(row('brain_change', { client: 'Fixture Co', summary: 'their words' }).summary, 'their words');
  // Never links, money, free text or paths.
  for (const bad of ['https://example.test/x.mp4', 'http://a.b', '$500', '5000 dollars', 'a?b=c', 'user@example.test', '..:x', '100%']) {
    const s = row('studio_action', { action: 'vault_save', args: { client: 'Fixture Co', name: bad, file: bad, text: bad, note: bad } }).summary;
    assert.strictEqual(s, '[vault_save] for Fixture Co', 'unsafe value left out: ' + bad + ' -> ' + s);
  }
  assert.ok(!/free text|secret|https|\$/.test(row('feedback_note', { client: 'Fixture Co', body: 'free text https://x.test $50', title: 'secret' }).summary));
  assert.strictEqual(row('studio_action', {}).summary, '[no action]');
  assert.strictEqual(row('x', ['a']).summary, null, 'non-object args stay empty');
  assert.ok(row('studio_action', { action: 'vault_save', args: { client: 'c', videos: Array.from({ length: 40 }, (_, i) => String(i + 1)) } }).summary.length <= 200, 'capped at 200 characters');

  console.log('higgsfield-team-who-client-changes: ok');
})().catch((e) => { console.error(e); process.exit(1); });

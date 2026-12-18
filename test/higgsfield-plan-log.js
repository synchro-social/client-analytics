#!/usr/bin/env node
// plan_log / plan_log_report (planlog.mjs): who made each Higgsfield plan video. Offline, fictional data.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

(async () => {
  const pl = await import(path.join(dir, 'planlog.mjs'));
  const who = await import(path.join(dir, 'who.mjs'));
  const sa = await import(path.join(dir, 'studioaction.mjs'));

  // The two actions exist; nothing new at the tool level.
  assert.ok(sa.ACTION_NAMES.includes('plan_log') && sa.ACTION_NAMES.includes('plan_log_report'));

  // Refusals open with a failure opening, so the log marks them not done.
  for (const bad of [{}, { model: 'Kling 3.0 Turbo' }, { client: 'Fixture Co' }, { model: 'M', client: 'C', credits: -1 }, { model: 'M', client: 'C', credits: 'lots' }]) {
    const r = await sa.studioAction({}, 'plan_log', bad);
    assert.strictEqual(who.outcomeOf('studio_action', r).ok, false, JSON.stringify(bad));
  }
  const good = await sa.studioAction({}, 'plan_log', { model: 'Kling 3.0 Turbo', client: 'Fixture Co', credits: 12 });
  assert.ok(/^Logged:/.test(good)); assert.strictEqual(who.outcomeOf('studio_action', good).ok, true);

  // The log row: fixed words, who on the team link, member on a personal link, commas can not break it.
  const call = (member, w, inner) => who.activityRow({ member, tool: 'studio_action', args: { action: 'plan_log', who: w, summary: 'ignored free text', args: inner }, ok: true });
  const r1 = call('Team', 'Pat', { model: 'Seedance 2.0', client: 'Fixture Co', credits: '40.5', job_id: 'abc123', made: 'reel 4, b-roll' });
  assert.strictEqual(r1.summary, '[plan_log] Seedance 2.0, Fixture Co, 40.5 credits, job abc123, made reel 4 b-roll');
  assert.strictEqual(r1.who, 'Pat'); assert.strictEqual(r1.client, 'Fixture Co');
  const r2 = call('Sam', undefined, { model: 'Kling 3.0 Turbo', client: 'Other Co' });
  assert.strictEqual(r2.summary, '[plan_log] Kling 3.0 Turbo, Other Co, credits n/a'); assert.strictEqual(r2.who, null);
  const r3 = call('Sam', undefined, { model: 'A, B', client: 'C, D', credits: 1 });
  assert.strictEqual(r3.summary, '[plan_log] A B, C D, 1 credits');
  assert.ok(call('Sam', undefined, { model: 'M' }).summary.startsWith('[plan_log] '), 'an invalid call still logs, as a failure');

  // Team link: plan_log needs a name, the report does not.
  assert.ok(who.whoRefusal('Team', 'studio_action', undefined, { action: 'plan_log' }));
  assert.strictEqual(who.whoRefusal('Team', 'studio_action', 'Pat', { action: 'plan_log' }), '');
  assert.strictEqual(who.whoRefusal('Team', 'studio_action', undefined, { action: 'plan_log_report' }), '');

  // The report groups by model and by person, counts only calls that went through.
  const rows = [r1, r2, call('Sam', undefined, { model: 'Kling 3.0 Turbo', client: 'Fixture Co', credits: 6 }),
    { ...call('Sam', undefined, { model: 'Seedance 2.0', client: 'Fixture Co', credits: 99 }), ok: false },
    { tool: 'studio_action', ok: true, member_name: 'Sam', summary: '[save_gaps] x' }].map((r) => ({ tool: 'studio_action', ok: true, member_name: r.member_name || 'Sam', ...r }));
  const rep = pl.planLogReport(rows, 24);
  assert.strictEqual(rep.videos_logged, 3); assert.strictEqual(rep.credits_logged, 46.5); assert.strictEqual(rep.logged_without_credits, 1);
  assert.deepStrictEqual(rep.by_model.map((m) => [m.model, m.videos, m.credits]), [['Seedance 2.0', 1, 40.5], ['Kling 3.0 Turbo', 2, 6]]);
  assert.deepStrictEqual(rep.by_person.map((p) => [p.person, p.videos]), [['Pat', 1], ['Sam', 2]].sort((a, b) => 0) && [['Pat', 1], ['Sam', 2]]);
  assert.deepStrictEqual(rep.by_person[1].models, ['Kling 3.0 Turbo (2)']);

  // The report gate and the read.
  let asked;
  const out = JSON.parse(await sa.studioAction({ gaps: () => ({ allowed: async () => true, planLogRows: async (s) => { asked = s; return rows; } }) }, 'plan_log_report', { hours: 5000 }));
  assert.strictEqual(out.ok, true); assert.strictEqual(out.hours, 1080); assert.ok(asked);
  const no = JSON.parse(await sa.studioAction({ gaps: () => ({ allowed: async () => false, planLogRows: async () => { throw new Error('read'); } }) }, 'plan_log_report', {}));
  assert.strictEqual(no.ok, false);

  // Wiring: index.ts reads only plan_log rows.
  const idx = fs.readFileSync(path.join(dir, 'index.ts'), 'utf8');
  assert.ok(/planLogRows:/.test(idx) && /like\("summary", "\[plan_log\]%"\)/.test(idx));
  console.log('higgsfield-plan-log: ok');
})().catch((e) => { console.error(e); process.exit(1); });

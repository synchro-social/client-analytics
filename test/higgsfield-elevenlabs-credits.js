'use strict';
/* ElevenLabs is a prepaid credit plan: it never counts toward the dollar cap, and is shown in credits. */
const assert = require('assert');
const path = require('path');
const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');
(async () => {
  const c = await import(path.join(dir, 'credits.mjs'));
  assert.strictEqual(c.creditsFor(0), 0);
  assert.strictEqual(c.creditsFor(0.3), 1000);
  assert.ok(c.creditsText(3200).includes('3,200 ElevenLabs credits') && !c.creditsText(3200).includes('$'));
  // The count is what ElevenLabs reports, never a fixed 300,000 or our own sum.
  const plan = c.parseSubscription({ character_count: 79883, character_limit: 274503, tier: 'creator' });
  assert.deepStrictEqual(plan, { used: 79883, limit: 274503, remaining: 194620, tier: 'creator' });
  const line = c.creditsLine(plan, 295251);
  assert.ok(line.includes('194,620 left of 274,503') && line.includes('79,883 used') && !line.includes('300,000') && !line.includes('295,251'));
  assert.ok(!/Warning|low/i.test(line), 'no scare when plenty is left');
  assert.strictEqual(c.parseSubscription({}), null);
  assert.strictEqual(c.parseSubscription({ character_limit: 0, character_count: 0 }), null);
  // Unknown count: say so, never warn, never block.
  const unknown = c.creditsLine(null, 6400);
  assert.ok(/unknown/i.test(unknown) && /Do not hold work back/.test(unknown) && !unknown.includes('of 300,000'));
  // Live fetch: right URL and key header; failures give null.
  let seen;
  const ok = await c.fetchPlanCredits(async (u, i) => { seen = [u, i.headers['xi-api-key']]; return { ok: true, json: async () => ({ character_count: 10, character_limit: 100 }) }; }, 'k');
  assert.deepStrictEqual(seen, [c.SUBSCRIPTION_URL, 'k']);
  assert.strictEqual(ok.remaining, 90);
  assert.strictEqual(await c.fetchPlanCredits(async () => ({ ok: false, status: 401 }), 'k'), null);
  assert.strictEqual(await c.fetchPlanCredits(async () => { throw new Error('net'); }, 'k'), null);
  assert.strictEqual(await c.fetchPlanCredits(async () => ({ ok: true, json: async () => ({}) }), ''), null);
  // A job is refused only when the real remaining count is below its cost (Sidney's case: 194,620 left, job about 6,400).
  assert.strictEqual(c.notEnoughCredits(plan, 6400), null);
  assert.strictEqual(c.notEnoughCredits(null, 6400), null);
  assert.ok(c.notEnoughCredits({ ...plan, remaining: 4750 }, 6400).includes('4,750'));
  assert.strictEqual(c.creditsOfRow({ params: { est_credits: 12 } }), 12);
  assert.strictEqual(c.creditsOfRow({}), 0);
  // Wiring: the three tools reserve at zero dollars.
  const fs = require('fs');
  for (const f of ['transcribe.mjs', 'isolate.mjs', 'music.mjs']) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.ok(/cost: 0/.test(src), f + ' reserves 0 dollars');
    assert.ok(src.includes('est_credits'), f + ' records credits');
  }
  const idx = fs.readFileSync(path.join(dir, 'index.ts'), 'utf8');
  assert.ok(idx.includes('elevenCreditsLine') && idx.includes('fetchPlanCredits') && !idx.includes('SYNCMATE_MONTHLY_CREDITS'), 'live credits line wired');
  assert.strictEqual((idx.match(/planCredits: \(\) =>/g) || []).length, 2, 'both ElevenLabs job paths get the live count');
  for (const f of ['transcribe.mjs', 'isolate.mjs', 'music.mjs']) assert.ok(fs.readFileSync(path.join(dir, f), 'utf8').includes('notEnoughCredits('), f + ' refuses only when the live count is below the cost');
  console.log('higgsfield-elevenlabs-credits ✅');
})().catch((e) => { console.error(e); process.exit(1); });

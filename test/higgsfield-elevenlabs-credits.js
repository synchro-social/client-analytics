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
  assert.strictEqual(c.monthlyCredits(undefined), 300000);
  assert.strictEqual(c.monthlyCredits('500000'), 500000);
  assert.ok(!c.creditsLine(100000, 300000).includes('Warning'));
  assert.ok(c.creditsLine(240000, 300000).includes('Warning'), 'warns at 80 percent');
  assert.ok(c.creditsLine(240000, 300000).includes('240,000 of 300,000'));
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
  assert.ok(idx.includes('elevenCreditsLine') && idx.includes('SYNCMATE_MONTHLY_CREDITS'), 'monthly credits line wired');
  console.log('higgsfield-elevenlabs-credits ✅');
})().catch((e) => { console.error(e); process.exit(1); });

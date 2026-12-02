'use strict';
/*
 * REGRESSION GUARD (2026-12-02): Higgsfield models sent to SyncMate's create
 * hit the unfunded pay per use API and failed with "credit balance too low"
 * after a dollar price card. Since the 2026-11-29 decision they are made on the
 * team plan; price_check, create, recipe_plan and run_recipe must refuse every
 * non-direct model before any estimate or submit, and say so without dollars.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const DIR = path.join(__dirname, '..', 'supabase/functions/higgsfield-mcp');
const src = fs.readFileSync(path.join(DIR, 'index.ts'), 'utf8');

(async () => {
  const { planRouteAnswer, PLAN_ROUTE_TEXT } = await import(path.join(DIR, 'planroute.mjs'));
  assert.ok(!/\$|dollar price|USD/.test(PLAN_ROUTE_TEXT.replace('Do not talk about dollars', '')), 'no price in the answer');
  assert.ok(/Higgsfield custom connector/.test(PLAN_ROUTE_TEXT), 'points to the plan connector');
  assert.ok(/Nothing was made/.test(planRouteAnswer('create', 'xai/grok-imagine-image-2.0')), 'create says nothing was made');

  const pc = src.indexOf('if (name === "price_check" || name === "create") {\n    const id = needModel();');
  assert.ok(pc > 0, 'price_check/create branch found');
  const guard = src.indexOf('if (!isDirect(id)) return planRouteAnswer(name, id);', pc);
  const est = src.indexOf('await estimate(id, inputs)', pc);
  assert.ok(guard > 0 && guard < est, 'non-direct models are refused before any estimate');

  const rp = src.indexOf('if (name === "recipe_plan" || name === "run_recipe") {');
  const rg = src.indexOf('if (!isDirect(model)) return planRouteAnswer(name, model);', rp);
  const rest = src.indexOf('await estimate(model, sample)', rp);
  assert.ok(rg > 0 && rg < rest, 'recipes refuse non-direct models before any estimate');

  assert.ok(!/prefer GPT Image \(openai\/gpt-image/.test(src), 'the old "prefer GPT Image via create" line is gone');
  console.log('higgsfield-plan-route: Higgsfield models go to the plan, never the old dollar route ✅');
})().catch((e) => { console.error(e); process.exit(1); });

'use strict';
/* synclinear-second-pass-browser.js -- four small faults on a task's page in SyncLinear (big test, 26 Dec 2026). Fully
 * mocked: nothing reaches a live backend.
 *
 *   A Files: a row with a "Permission denied" tag keeps its link in line with the rows above and below
 *   B a comment that was only marked done is not called "(edited)"; one whose words were changed is
 *   C a hover on a time says the day and hour, never the stored stamp
 *   D labels: typing marks the first match and Enter ticks it, the arrows move the mark, Enter on an untouched list does nothing
 */
const { createEnv, sleep, iso } = require('./lost-work-lib');

const CORS = { 'access-control-allow-origin': '*' };
let failures = 0;
const ok = (c, m) => { if (c) console.log('  ok  ' + m); else { failures++; console.error('FAIL  ' + m); } };
const LABELS = ['Delayed', 'On Calendar', 'Posted'].map((name, i) => ({ id: 'l' + i, name, description: '', color: '#888888' }));

(async () => {
  const S = await createEnv({ context: { viewport: { width: 1366, height: 768 } } });
  const saved = [];
  const base = { deliverable_id: 'del_vid_1', round: null, audience: 'internal', author_name: 'Fixture', is_tweak: false };
  const at = Date.now() - 3 * 36e5, later = iso(at + 6e5);
  S.comments.push(
    { ...base, id: 'c1', body: 'Only marked done', created_at: iso(at), updated_at: later, source_updated_at: later, resolved_at: later, resolved_by_name: 'Fixture', edited_at: null },
    { ...base, id: 'c2', body: 'Words changed', created_at: iso(at), updated_at: later, source_updated_at: later, edited_at: later },
  );
  await S.ctx.route('**/functions/v1/production-write', r => {
    if (r.request().method() === 'OPTIONS') return r.fallback();
    const b = JSON.parse(r.request().postData() || '{}');
    const json = body => r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
    const picked = saved.length ? saved[saved.length - 1] : [];
    const state = { ok: true, complete: true, authority: 'syncview', catalog: LABELS, selected_label_ids: picked, selected_labels: LABELS.filter(l => picked.includes(l.id)) };
    if (b.action === 'asset_access_read') {
      const slot = (name, url, state) => ({ slot: name, state, url, checked_at: '2026-12-26T21:36:11.625Z' });
      return json({ ok: true, complete: true, id: b.id, client_slug: b.client_slug, team: 'video', assets: [slot('filming_plan', 'https://docs.google.com/document/d/fixture/edit', 'available'),
        slot('raw_footage', 'https://www.dropbox.com/fixture', 'permission_denied'), slot('delivery_folder', null, 'missing'), slot('deliverable_file', 'https://f.io/Fixture', 'available')] });
    }
    if (b.action === 'labels_read') return json(state);
    if (b.operation === 'labels') { saved.push(b.label_ids || []); return json({ ...state, native_committed: true, selected_label_ids: b.label_ids, selected_labels: LABELS.filter(l => b.label_ids.includes(l.id)) }); }
    return r.fallback();
  });
  const page = await S.newPage();
  await S.openProduction(page);
  await page.evaluate(() => _prodOpenDeliverable('del_vid_1'));
  await page.waitForSelector('[data-prod-asset-slot="raw_footage"] .prod-asset-state[data-state="permission_denied"]', { timeout: 8000 });
  await page.waitForSelector('[data-prod-comment-id="c2"]', { timeout: 8000 });

  console.log('A files stay in line');
  const lefts = await page.$$eval('.prod-asset-row .prod-asset-value', els => els.map(e => Math.round(e.getBoundingClientRect().left)));
  ok(lefts.length === 4 && new Set(lefts).size === 1, 'the four links start at the same place (' + lefts.join(', ') + ')');

  console.log('B edited');
  const text = id => page.locator('[data-prod-comment-id="' + id + '"] .prod-comment-meta').innerText();
  ok(!/edited/.test(await text('c1')), 'marking a comment done does not call it edited');
  ok(/edited/.test(await text('c2')), 'a comment whose words were changed says so');

  console.log('C hovers');
  const tips = await page.$$eval('.prod-comment [data-prod-tip], .prod-asset-row [data-prod-tip]', els => els.map(e => e.getAttribute('data-prod-tip')));
  ok(tips.length > 4 && !tips.some(t => /\d{4}-\d\d-\d\dT/.test(t)), 'no stored stamp in a hover');
  ok(tips.some(t => /^\d{1,2} [A-Z][a-z]{2,3} \d{4}, \d\d:\d\d$/.test(t)), 'the day and the hour instead');

  console.log('D labels by keyboard');
  const open = async () => { await page.locator('.prod-props [aria-label="Labels"], [aria-label="Labels"]').first().click(); await page.waitForSelector('[data-prod-label-option]'); await sleep(80); };
  await open();
  await page.keyboard.press('Enter');
  await sleep(150);
  ok(saved.length === 0, 'Enter on a list just opened changes nothing');
  await page.keyboard.type('del');
  ok(await page.locator('[data-prod-label-option].sel').innerText() === 'Delayed', 'typing marks the first match');
  await page.keyboard.press('Enter');
  await sleep(400);
  ok(JSON.stringify(saved) === '[["l0"]]', 'Enter ticks it (' + JSON.stringify(saved) + ')');
  await page.keyboard.press('Escape');
  await open();
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  ok(await page.locator('[data-prod-label-option].sel').innerText() === 'On Calendar', 'the arrows move the mark');

  await S.close();
  console.log(failures ? failures + ' failed' : 'synclinear-second-pass: all passed');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

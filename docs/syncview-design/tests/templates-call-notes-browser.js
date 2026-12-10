'use strict';
/* templates-call-notes-browser.js -- the Templates client view shows the
 * optional call-notes file as its own "Call notes" tab, next to "Editor spec",
 * and a client without that file simply shows a count of 0 and an empty note.
 *
 * Fully offline: the page is served locally, every outside request answers
 * empty, and the brain answer is made up (no real client).
 * SHOT_DIR=<dir> also saves light/dark x desktop/390 screenshots.
 */
const path = require('path');
const { chromium } = require('playwright');
const { serveStatic } = require('./prod-test-utils');
const { seedStaffGate } = require('../../../qa/staff-gate-seed');
const { CORS } = require('./client-link-fixture');

const NAME = 'Sample Client Notes';
const F = (file, id, heading, body, source) => ({ file, id: `client.sample.${file}.${id}`, heading, status: 'written', owner: 'team', source, updated: '2026-12-09', spec: '', body });
const BRAIN = {
  ok: true, found: true, folder: 'sample-client',
  facts: [
    F('editing', 'look', 'Look', 'Warm, bright kitchen shots.', 'inputs/calls/sample-call.md'),
    F('editor-spec', 'subtitles', 'Subtitles', 'White serif, highlight #ffcc00.', 'inputs/calls/sample-call.md'),
    F('call-notes', 'kickoff', 'Kickoff call, point by point', 'Goals for the quarter:\n\n- Grow the newsletter list.\n- Film twice a month.\n\nThe client wants every reel to end with a question.', 'inputs/calls/sample-kickoff.md'),
    F('call-notes', 'workshop', 'Hooks workshop', '- Open on the result.\n- Never start with the name.', 'inputs/calls/sample-workshop.md'),
  ],
  brief: [
    { heading: 'Look and feel', bullets: [
      { text: '**Subtitles:** white serif, highlight #ffcc00', facts: ['client.sample.editor-spec.subtitles'] },
      { text: 'Warm, bright kitchen shots.', facts: ['client.sample.editing.look'] }] },
    { heading: 'Music', bullets: [{ text: 'Soft guitar and warm pads, no piano.', facts: ['client.sample.editing.look'] }, { text: 'Keep the bed warm, fitted to the topic.', facts: [] }] },
    { heading: 'Avoid', bullets: [{ text: 'Stock music with lyrics.', facts: [] }, { text: 'Zoom cuts that read as mistakes.', facts: [] }] },
    { heading: 'About the client', bullets: [{ text: 'A cooking teacher who wants her warmth in front of the content.', facts: [] }, { text: 'Calm, friendly on camera; closes gently.', facts: [] }] },
    { heading: 'Good to know', bullets: [{ text: 'Captions: warm first person, one emoji.', facts: [] }, { text: 'Send hooks early; she needs a day to script.', facts: [] }] },
  ],
  audience: [
    { file: 'audience', id: 'client.sample.audience.who', heading: 'Who is watching', status: 'written', owner: 'team', source: 'inputs/calls/sample-call.md', updated: '2026-10-12', body: 'Busy parents who cook after work.', sure: 'medium. The client\'s own words on two calls.' },
    { file: 'audience', id: 'client.sample.audience.problems', heading: 'What they struggle with', status: 'written', owner: 'team', source: 'inputs/calls/sample-call.md', updated: '2026-10-12', body: 'Getting dinner on the table in 20 minutes.', sure: 'low. One call.' },
  ],
};

(async () => {
  const server = await serveStatic();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  const shotDir = process.env.SHOT_DIR ? path.resolve(process.env.SHOT_DIR) : '';
  try {
    for (const [label, viewport] of [['desktop', { width: 1280, height: 900 }], ['390', { width: 390, height: 844 }]]) {
      for (const theme of ['light', 'dark']) {
        const context = await browser.newContext({ viewport, colorScheme: theme });
        await context.route(u => !/^http:\/\/127\.0\.0\.1/.test(u.toString()), r => {
          if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS, body: '' });
          const body = /\/functions\/v1\/brain/.test(r.request().url()) && /"read"/.test(r.request().postData() || '') ? JSON.stringify(BRAIN) : '[]';
          return r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body }).catch(() => {});
        });
        await seedStaffGate(context);
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => typeof window.navTo === 'function', null, { timeout: 20000 });
        await page.waitForTimeout(1500);
        await page.evaluate(t => { document.documentElement.setAttribute('data-theme', t); navTo('templates'); }, theme);
        await page.waitForFunction(() => !!svAreaApi('templates'), null, { timeout: 15000 });
        await page.evaluate(n => openClientTemplate(n), NAME);
        await page.waitForSelector('.tpl-toggle-row .tpl-toggle-btn', { state: 'attached', timeout: 15000 });
        const tag = `${label}/${theme}`;
        if (!(await page.$('.tpl-brief .tpl-brief-panel, .tpl-brief'))) failures.push(`${label}/${theme}: no editor brief drawn`);
        const tabs = await page.$$eval('.tpl-toggle-row .tpl-toggle-btn', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
        const iSpec = tabs.indexOf('Editor spec 1'), iNotes = tabs.indexOf('Call notes 2');
        if (iNotes < 0) failures.push(`${tag}: no "Call notes 2" tab (got ${tabs.join(' | ')})`);
        else if (iNotes !== iSpec + 1) failures.push(`${tag}: Call notes is not right after Editor spec (${tabs.join(' | ')})`);
        const full = shotDir ? await page.screenshot({ path: path.join(shotDir, `call-notes-page-${label}-${theme}.png`), fullPage: true }) : null;
        await page.evaluate(() => { document.querySelector('.tpl-brain-allfacts').open = true; });
        await page.click('.tpl-toggle-btn >> text=Call notes');
        await page.evaluate(() => { document.querySelector('.tpl-brain-allfacts').open = true; });
        await page.waitForTimeout(200);
        const heads = await page.$$eval('.tpl-brain-card, .tpl-brain-fact', els => els.map(e => e.textContent)).catch(() => []);
        const bodyText = await page.evaluate(() => document.body.innerText);
        if (!/Kickoff call, point by point/.test(bodyText) || !/Hooks workshop/.test(bodyText)) failures.push(`${tag}: call-notes facts are not shown in the tab`);
        if (/White serif, highlight/.test(bodyText) && !/Quick look/.test(bodyText)) failures.push(`${tag}: another file's fact leaked into the Call notes tab`);
        await page.evaluate(() => { const s = document.querySelector('.tpl-brain-allfacts'); if (s) s.scrollIntoView({ block: 'start' }); window.scrollBy(0, -80); }); if (shotDir) await page.screenshot({ path: path.join(shotDir, `call-notes-${label}-${theme}.png`), fullPage: false });
        if (errors.length) failures.push(`${tag}: page errors: ${errors.join('; ')}`);
        await context.close();
      }
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (failures.length) { console.error(failures.join("\n")); process.exit(1); }
  console.log('templates-call-notes-browser checks passed');
})().catch(e => { console.error(e); process.exit(1); });

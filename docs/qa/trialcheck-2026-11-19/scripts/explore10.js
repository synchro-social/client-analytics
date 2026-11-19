'use strict';
const B = require('./boards');
const log = (...a) => console.log(...a);
const T = (s) => s.replace(/Conversation \|.*$/, '').slice(0, 900);
const only = process.env.ONLY || 'smm,kasper,client';
(async () => {
  await B.init();
  if (only.includes('smm')) {
    const t = await B.board({ mode: 'smm', cardStatus: 'For SMM Approval', versions: [{ letter: 'A', parts: B.all() }, { letter: 'B', parts: B.all(), own: true }, { letter: 'C', parts: B.all() }] });
    await B.shot(t.page, '70-smm-board-A-' + B.tag);
    await B.click(t, '[data-trv-go="B"]'); log('SMM B video:', T(await B.text(t))); await B.shot(t.page, '71-smm-B-video-' + B.tag);
    await B.click(t, '[data-step="graphic"]'); log('SMM B thumb:', T(await B.text(t))); log(await B.buttons(t)); await B.shot(t.page, '72-smm-B-thumb-' + B.tag);
    await B.click(t, '[data-step="caption"]'); log('SMM B caption:', T(await B.text(t))); await B.shot(t.page, '73-smm-B-caption-' + B.tag);
    await B.click(t, '[data-trv-go="C"]'); log('SMM C caption (inherits A):', T(await B.text(t))); log(await B.buttons(t)); await B.shot(t.page, '74-smm-C-caption-' + B.tag);
    await B.click(t, '[data-step="video"]'); await B.click(t, '[data-trv-go="A"]');
    let n = t.M.calls.length;
    await B.click(t, '[data-ok="video"]'); await B.sleep(1200);
    log('SMM approve A video ->', B.calls(t, n), '|', T(await B.text(t))); await B.shot(t.page, '75-smm-A-approved-' + B.tag);
    log(await B.buttons(t));
    // ask for a change on what is on screen now
    n = t.M.calls.length;
    await B.click(t, '[data-chg]'); log('ASK open:', T(await B.text(t))); log(await B.buttons(t)); await B.shot(t.page, '76-smm-ask-open-' + B.tag);
    await t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; const ta = r.getElementById('ta'); ta.value = 'Trim the end, fixture'; ta.dispatchEvent(new Event('input', { bubbles: true })); });
    await B.click(t, '#sendBtn'); await B.sleep(1500);
    log('SMM change ->', B.calls(t, n), '|', T(await B.text(t))); await B.shot(t.page, '77-smm-change-sent-' + B.tag);
    n = t.M.calls.length;
    if (await B.click(t, '[data-trv-all]')) { await B.sleep(600); log('APPROVE ALL ask:', T(await B.text(t))); await B.shot(t.page, '78-smm-approve-all-ask-' + B.tag); log(await B.buttons(t)); }
    log('versions:', t.M.versions.map((v) => v.letter + ':' + v.status + ':' + ['video', 'thumbnail', 'caption'].map((p) => (v.parts[p].smm_ok_at ? 'S' : '-') + (v.parts[p].change_note ? '!' : '')).join('')).join(' '));
    log('wide', await B.wide(t), 'errors', t.errors, t.errors2);
    await t.ctx.close();
  }
  if (only.includes('kasper')) {
    const t = await B.board({ mode: 'kasper', cardStatus: 'Kasper Approval', versions: [{ letter: 'A', parts: B.all('smm') }, { letter: 'B', parts: B.all('smm'), own: true }, { letter: 'C', parts: B.all() }] });
    log('KASPER:', T(await B.text(t))); log(await B.buttons(t)); await B.shot(t.page, '80-kasper-board-' + B.tag);
    let n = t.M.calls.length;
    await B.click(t, '[data-ok="video"]'); await B.sleep(1200);
    log('KASPER approve ->', B.calls(t, n), '|', T(await B.text(t))); await B.shot(t.page, '81-kasper-approved-' + B.tag);
    n = t.M.calls.length;
    await B.click(t, '[data-trv-all]'); await B.sleep(800); log('KASPER approve all:', B.calls(t, n), '|', T(await B.text(t))); await B.shot(t.page, '82-kasper-approve-all-' + B.tag); log(await B.buttons(t));
    log('wide', await B.wide(t), 'errors', t.errors, t.errors2);
    await t.ctx.close();
  }
  if (only.includes('client')) {
    const t = await B.board({ mode: 'client', cardStatus: 'Client Approval', versions: [{ letter: 'A', parts: B.all('smm', 'kasper') }, { letter: 'B', parts: B.all('smm', 'kasper'), own: true }, { letter: 'C', parts: B.all('smm') }] });
    log('CLIENT:', T(await B.text(t))); log(await B.buttons(t)); await B.shot(t.page, '90-client-board-' + B.tag);
    await B.click(t, '[data-trv-go="B"]'); log('CLIENT B:', T(await B.text(t))); await B.shot(t.page, '91-client-B-' + B.tag);
    let n = t.M.calls.length;
    await B.click(t, '[data-ok="video"]'); await B.sleep(1200);
    log('CLIENT approve ->', B.calls(t, n), '|', T(await B.text(t))); await B.shot(t.page, '92-client-approved-' + B.tag); log(await B.buttons(t));
    n = t.M.calls.length;
    await B.click(t, '[data-chg]'); await B.sleep(500); log('CLIENT ask open:', T(await B.text(t))); log(await B.buttons(t)); await B.shot(t.page, '93-client-ask-open-' + B.tag);
    await t.page.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; const ta = r.getElementById('ta'); if (ta) { ta.value = 'Please make the hook bigger, fixture'; ta.dispatchEvent(new Event('input', { bubbles: true })); } });
    await B.click(t, '#sendBtn'); await B.sleep(1500);
    log('CLIENT change ->', B.calls(t, n), '|', T(await B.text(t))); await B.shot(t.page, '94-client-change-sent-' + B.tag); log(await B.buttons(t));
    log('versions:', t.M.versions.map((v) => v.letter + ':' + v.status + ':' + ['video', 'thumbnail', 'caption'].map((p) => (v.parts[p].client_ok_at ? 'C' : '-') + (v.parts[p].change_note ? '!' : '')).join('')).join(' '));
    log('wide', await B.wide(t), 'errors', t.errors, t.errors2);
    await t.ctx.close();
  }
  await B.done();
})().catch((e) => { console.error(String(e.stack || e).split('\n').slice(0, 8).join('\n')); process.exit(1); });

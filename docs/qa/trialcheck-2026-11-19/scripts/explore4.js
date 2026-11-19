'use strict';
const X = require('./common');
const { C, tag, btns, vis, log, shot, cardText, seen, sleep } = X;
(async () => {
  const { E, page } = await X.start({ seed: ['A', 'B', 'C'] });
  await shot(page, '10-three-versions-A-' + tag);
  await X.tab(page, 'B');
  log('TAB B:', await cardText(page));
  log(await btns(page));
  await shot(page, '11-tab-B-' + tag);
  // caption on B
  const cap = vis(page, C + ' textarea');
  log('cap placeholder:', await cap.getAttribute('placeholder'), 'value:', await cap.inputValue(), 'class', await cap.getAttribute('class'));
  await cap.click(); await cap.fill('Version B own words.'); await sleep(300);
  await shot(page, '12-B-caption-typing-' + tag);
  // switch tab while typing, without leaving the box
  await X.tab(page, 'C');
  await sleep(1200);
  log('after typing B then tab C; calls:', JSON.stringify(E.M.calls.map((c) => c.action + ':' + c.letter + ':' + (c.caption || ''))));
  log('TAB C:', await cardText(page));
  log('C cap value:', await vis(page, C + ' textarea').inputValue(), '| card.caption=', E.card.caption, '| B.caption=', (E.M.versions[1] || {}).caption);
  await X.tab(page, 'B'); await sleep(400);
  log('B cap value now:', await vis(page, C + ' textarea').inputValue());
  log('B view:', await cardText(page)); await shot(page, '13a-B-saved-' + tag);
  log(await btns(page));
  const gen = vis(page, C + ' .cal-cap-gen');
  if (await gen.count()) { await gen.click({ timeout: 5000 }).catch((e) => log('GEN CLICK FAILED', e.message.slice(0, 200))); await sleep(3000); log('GEN:', JSON.stringify(await seen(page)), 'posts', JSON.stringify(E.G.posts).slice(0, 400)); log('after gen card:', await cardText(page)); await shot(page, '13-B-generate-' + tag); log(await btns(page)); }
  // CTA on B
  const cta = vis(page, C + ' input[placeholder="Call to action"], ' + C + ' .cal-fld-cta');
  if (await cta.count()) { await cta.fill('B cta'); await cta.press('Enter'); await sleep(900); }
  // thumbnail on B
  log('calls:', JSON.stringify(E.M.calls.map((c) => c.action + ':' + c.letter + ':' + JSON.stringify({ cap: c.caption, cta: c.cta, th: c.thumbnail_url }))));
  log('card caption:', E.card.caption, 'cta:', E.card.cta, 'upserts:', JSON.stringify(E.S.upserts).slice(0, 300));
  log('errors', E.errors);
  await E.S.close();
})().catch(require('./common').die);

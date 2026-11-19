'use strict';
// The call to action typed while Version B's tab is selected.
const X = require('./common');
const { C, tag, vis, log, shot, sleep } = X;
(async () => {
  const { E, page } = await X.start({ seed: ['A', 'B', 'C'] });
  await X.tab(page, 'B');
  const cta = vis(page, C + ' .cal-fld-cta');
  await cta.fill('Typed on tab B'); await shot(page, '14a-cta-typed-on-B-' + tag);
  await cta.press('Tab'); await sleep(1200);
  log('writes:', JSON.stringify(E.S.upserts.map((u) => u.post)), 'trial calls:', JSON.stringify(E.M.calls), 'B.cta =', E.M.versions[1].cta, '| card.cta =', E.card.cta);
  await X.tab(page, 'A'); await sleep(500); await shot(page, '14b-cta-shows-on-A-' + tag);
  await X.tab(page, 'C'); await sleep(500);
  log('C tab cta value:', await vis(page, C + ' .cal-fld-cta').inputValue());
  await E.S.close();
})().catch(X.die);

require('./p').go(async ({ p, seed, see, touch, mk, read, sleep }) => {
  await see('start');
  touch('u0', { asset_url: 'https://f.io/FixtureClip2', video_status_at: new Date().toISOString() }); await read(); await sleep(1500); await see('redelivered'); await p.screenshot({ path: '/tmp/k/r1.png' });
  for (let i = 5; i < 60; i++) seed.cards.push(mk(i)); await read(); await sleep(2000); await see('grew to 60');
  touch('u0', { video_status: 'Client Approval', status: 'Kasper Approval' }); await read(); await sleep(1500); await see('video approved elsewhere'); await p.screenshot({ path: '/tmp/k/r2.png' });
  touch('u0', { video_status: 'In Progress', graphic_status: 'In Progress', caption_status: 'In Progress', status: 'In Progress' }); await read(); await sleep(1500); await see('pulled back'); await p.screenshot({ path: '/tmp/k/r3.png' });
});

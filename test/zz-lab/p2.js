require('./p').go(async ({ p, seed, see, touch, read, sleep }) => {
  const st = '#svReviewStage ';
  const long = 'https://example.invalid/' + 'averylonglinkwithoutanyspaces'.repeat(6) + ' ![photo](https://example.invalid/a.png) ' + 'Cut the pause before the hook and tighten it. '.repeat(25);
  const box = p.locator(st + 'textarea:visible').last();
  await box.fill(long); await box.press('Enter'); await sleep(2500); await see('long team note'); await p.screenshot({ path: '/tmp/k/n1.png' });
  await p.locator(st + 'button:visible:has-text("Change")').first().click(); await sleep(600); await p.keyboard.type('Half written change for post zero');
  touch('u0', { video_status: 'In Progress', graphic_status: 'In Progress', caption_status: 'In Progress', status: 'In Progress' }); await read(); await sleep(1500); await see('left while writing'); await p.screenshot({ path: '/tmp/k/n2.png' });
  console.log(await p.evaluate(() => { const r = document.getElementById('svReviewStage').shadowRoot; return JSON.stringify([...r.querySelectorAll('textarea')].filter(e => e.offsetHeight).map(e => e.value.slice(0, 60))); }));
  await p.keyboard.press('Enter'); await sleep(2500); await see('after enter'); await p.screenshot({ path: '/tmp/k/n3.png' });
});

'use strict';

/*
 * MOVING A CLIENT'S WHOLE DAY, AND WHAT A CHIP COUNTS, in a real browser (all backend answered by mocks, invented
 * names only). With a slow save, leaving the page right after dragging a client with twelve videos must still
 * send every video's new day, once. And a chip in the team table opens as many videos as it says, for its own batch only.
 *
 *   node docs/syncview-design/tests/workload-group-move-browser.js
 */

const http = require('http');
const H = require('./workload-harness-lib.js');

let checks = 0;
function expect(ok, message) {
  if (!ok) throw new Error('WORKLOAD_GROUP_MOVE ' + message);
  checks++;
  console.log('  ok  ' + message);
}
const row = (id, over) => H.issueRow({ id, identifier: 'VID-' + id, title: 'Video ' + id, client_name: 'Client A', team_key: 'VID', team_name: 'Video', assignee_id: 'ed-1', assignee_name: 'editor-1', status: 'To Do', status_type: 'unstarted', due_date: H.FRI, ...over });
const batch = id => H.parentRow({ id, identifier: 'Batch ' + id, title: 'Batch ' + id, client_name: 'Client A' });
const tweak = (id, parent_id) => row(id, { parent_id, status: 'Tweak Needed', status_type: 'started', due_date: H.MON });

const videos = Array.from({ length: 12 }, (_, i) => row(String(101 + i), { parent_id: 'p1' }));
const issues = [batch('p1'), batch('p2'), ...videos, tweak('301', 'p1'), tweak('302', 'p1'), tweak('303', 'p2')];

(async () => {
  const h = await H.launchWorkloadHarness({
    nativeSnapshot: true, issues, plans: videos.map(v => ({ issue_id: v.id, plan_date: H.TUE })),
    flagRows: [{ key: 'workload_calm_staff', value: { all: true } }],
  });
  const p = h.page;
  p.setDefaultTimeout(6000);
  try {
    await H.waitForPlanSettled(p);
    await p.waitForTimeout(500);

    const chips = p.locator('a.wl-now-client-chip').filter({ hasText: 'Client A' });
    const opened = [];
    for (let i = 0; i < await chips.count(); i++) {
      const says = Number((await chips.nth(i).innerText()).match(/(\d+)\s*$/)[1]);
      await chips.nth(i).click();
      await p.locator('#wlPopover .wl-calm-row').first().waitFor();
      opened.push([says, await p.locator('#wlPopover .wl-calm-row').count()]);
      await p.keyboard.press('Escape');
      await p.waitForTimeout(80);
    }
    expect(opened.length === 2 && opened.every(([says, rows]) => says === rows), 'a chip opens as many videos as it counts ' + JSON.stringify(opened));

    // The saves go to a real server on another address, as on the live site: a mock inside the browser never sees what
    // a page sends while it is being left. Each save takes 1.2 seconds and the page is left before the first answer.
    const sent = [];
    const server = http.createServer((req, res) => {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': req.headers['access-control-request-headers'] || '*', 'access-control-allow-methods': 'POST' };
      if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
      let text = '';
      req.on('data', part => { text += part; });
      req.on('end', () => {
        const body = JSON.parse(text);
        sent.push([String(body.issue_id), body.plan_date]);
        setTimeout(() => {
          res.writeHead(200, { ...cors, 'content-type': 'application/json' });
          res.end(JSON.stringify({ ok: true, plan: { issue_id: body.issue_id, plan_date: body.plan_date } }));
        }, 1200);
      });
    });
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    try {
      await p.evaluate(url => {
        const real = window.fetch;
        window.fetch = (to, opts) => (String(to).includes('/workload-plan') && opts && /"action":"set"/.test(opts.body || '') ? real(url, opts) : real(to, opts));
      }, `http://127.0.0.1:${server.address().port}/functions/v1/workload-plan`);
      await h.context.unrouteAll({ behavior: 'ignoreErrors' });
      const group = p.locator(`[data-wl-drag-handle="group"][data-wl-date="${H.TUE}"][data-wl-client="Client A"]`).first();
      await group.dragTo(p.locator(`[data-wl-day="${H.THU}"]`).first(), { targetPosition: { x: 60, y: 120 } });
      for (let i = 0; i < 20 && sent.length < 6; i++) await p.waitForTimeout(50);
      expect(sent.length === 6, 'six videos are saved at a time (' + sent.length + ')');
      await p.goto('about:blank');
      for (let i = 0; i < 40 && sent.length < 12; i++) await p.waitForTimeout(50);
      await p.waitForTimeout(300);
      const ids = sent.map(s => s[0]).sort();
      expect(ids.join() === videos.map(v => v.id).sort().join() && sent.every(s => s[1] === H.THU), 'leaving the page still sends all twelve, each once (' + sent.length + ')');
    } finally { server.close(); }
    console.log('workload-group-move-browser: all ' + checks + ' checks passed');
  } finally { await h.close(); }
})().catch(error => { console.error(error && error.stack || error); process.exit(1); });

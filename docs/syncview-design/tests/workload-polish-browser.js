'use strict';

/*
 * THE WORKLOAD POLISH OF 24 DEC 2026, in a real browser (all backend answered by mocks, invented names only):
 * the weekend list closes like every other pop-up, the client box works from the keyboard, a filter that is on is said
 * in words, long names in Needs assignment read as numbers, Month starts on Monday, the first paint already shows this
 * week's work, an unchanged redraw writes nothing, an open group survives a refresh, and a window that was narrow for a
 * moment gets its arrows and its Refresh button back. On a 1024 screen Plan + Due Date keeps client names readable.
 *
 *   node docs/syncview-design/tests/workload-polish-browser.js
 */

const H = require('./workload-harness-lib.js');

let checks = 0;
function expect(ok, message) {
  if (!ok) throw new Error('WORKLOAD_POLISH ' + message);
  checks++;
  console.log('  ok  ' + message);
}
const row = (id, over) => H.issueRow({ id, identifier: 'VID-' + id, title: 'Video 1', client_name: 'Client A', team_key: 'VID', team_name: 'Video', assignee_id: 'ed-1', assignee_name: 'editor-1', status: 'To Do', status_type: 'unstarted', ...over });
const parent = (id, client) => H.parentRow({ id, identifier: client + ' batch', title: client + ' batch', client_name: client });
// The pinned day is a Monday; `day(n)` counts from it.
const day = n => { const d = new Date(H.MON + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

const issues = [
  parent('p1', 'Client A'), parent('p2', 'Client B'),
  // Due late next week with room today: the automatic plan puts it on today, its latest day is next week.
  row('101', { parent_id: 'p1', due_date: day(10) }),
  row('102', { parent_id: 'p1', title: 'Video 2', due_date: day(3) }),
  row('103', { parent_id: 'p2', client_name: 'Client B', due_date: day(3) }),
  row('104', { parent_id: 'p1', title: 'Video 3', due_date: day(5) }),
  // Pinned to Friday and due after it, with a name of two lines: its deadline box shares the Friday column.
  parent('p3', 'Client Long Name Of Several Words'),
  row('105', { parent_id: 'p3', client_name: 'Client Long Name Of Several Words', assignee_id: 'ed-2', assignee_name: 'editor-2', title: 'Video 6 \u2014 Video 6 - Five things', due_date: day(9) }),
  row('107', { parent_id: 'p3', client_name: 'Client Long Name Of Several Words', assignee_id: 'ed-2', assignee_name: 'editor-2', title: 'Video 7', due_date: day(11) }),
  // A test client's work, hidden until "test clients" is on.
  parent('p4', 'Client Trial'), row('106', { parent_id: 'p4', client_name: 'Client Trial', due_date: day(1) }),
  ...[1, 2, 3, 4].map(n => row('20' + n, { parent_id: 'p2', client_name: 'Client B', assignee_id: null, assignee_name: null, title: 'Video ' + n + ' \u2014 A long working title number ' + n, due_date: day(8) })),
];

(async () => {
  const h = await H.launchWorkloadHarness({
    nativeSnapshot: true, issues, plans: [{ issue_id: '105', plan_date: day(4) }, { issue_id: '107', plan_date: day(4) }],
    flagRows: [{ key: 'workload_calm_staff', value: { all: true, staff: ['qa_staff'] } }],
  });
  const p = h.page;
  p.setDefaultTimeout(5000);
  const wait = (ms = 250) => p.waitForTimeout(ms);
  // The list of test clients can be held back, as on a slow line.
  let holdTests = null, testReads = 0;
  await h.context.route(url => /\/rest\/v1\/clients$/.test(url.pathname) && url.searchParams.get('kind') === 'eq.test', async route => {
    testReads++;
    if (holdTests) await holdTests;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ slug: 'client-trial', display_name: 'Client Trial' }]) });
  });
  // The address the app writes, so a refresh is a real refresh here too.
  await h.context.route(url => url.pathname === '/workload', async route => route.fulfill({ response: await route.fetch({ url: new URL('/', route.request().url()).href }) }));
  const hasTrial = () => p.evaluate(() => /Client Trial/.test(document.querySelector('.workload-view').innerText));
  try {
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.waitForSelector('.workload-day-card');
    await H.waitForPlanSettled(p);
    await wait(800);
    expect(!(await hasTrial()), 'a test client is not on the board');

    console.log('--- the weekend list');
    const notice = p.locator('#wlWeekendNotice');
    const isOpen = () => notice.evaluate(n => n.open);
    await notice.locator('summary').click(); await wait();
    expect(await isOpen() && /Client A · Video 3/.test(await notice.innerText()), 'it opens and names the client');
    await p.keyboard.press('Escape'); await wait();
    expect(!(await isOpen()), 'Escape closes it');
    await notice.locator('summary').click(); await wait();
    await p.locator('[data-wl-calm-view-btn]').click(); await wait();
    expect(!(await isOpen()) && await p.locator('#wlCalmViewMenu').isVisible(), 'one press on View closes it and opens View');

    console.log('--- the client box, by keyboard');
    const box = p.locator('#wlClientSearchInput');
    expect(await p.locator('#wlClientSearchClear').isHidden(), 'an empty box has no cross');
    await box.click(); await box.fill('Client');
    await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); await wait(100);
    const picked = await p.locator('.wl-client-search-result.active').innerText();
    await p.keyboard.press('Enter'); await wait();
    expect(await p.evaluate(() => wlState.client) === picked, 'the arrows and Enter pick the marked client');
    await box.fill('zz'); await p.keyboard.press('Escape'); await wait();
    expect(await p.locator('#wlClientSearchResults').isHidden() && await p.locator('#wlCalmViewMenu').isVisible() && await p.evaluate(() => wlState.client) === picked, 'Escape closes the list only, and the filter stays');
    await p.keyboard.press('Escape'); await wait();
    expect(await p.locator('#wlCalmViewMenu').isHidden(), 'the next Escape closes View');

    console.log('--- a filter in words');
    const words = p.locator('[data-wl-calm-filters]');
    expect((await words.innerText()).includes('Only ' + picked), 'the filter is named beside the dates');
    await p.locator('[data-wl-calm-clear]').click(); await wait();
    expect(await words.isHidden() && await p.evaluate(() => wlState.client) === 'all', 'Show all clears it');

    console.log('--- Needs assignment');
    await p.locator('[data-wl-calm-toggle="wlUnassigned"]').click(); await wait();
    expect((await p.locator('#wlUnassigned .wl-calm-loose-work').first().innerText()).trim() === '1 to 4', 'four named videos read as "1 to 4"');
    expect(/A long working title number 3/.test(await p.locator('#wlUnassigned .wl-calm-loose-item').first().getAttribute('data-tip')), 'their names are in the tip');

    expect(await p.evaluate(() => {
      const el = document.querySelector('#wlUnassigned .wl-calm-loose-item');
      el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      return new Promise(res => setTimeout(() => { const t = document.querySelector('.global-tip'); res(!!t && getComputedStyle(t).whiteSpace === 'pre-line'); }, 900));
    }), 'with one name to a line');
    await p.mouse.move(2, 2);

    console.log('--- the open View menu at the very end of the page');
    await p.setViewportSize({ width: 1440, height: 620 });
    await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await wait();
    await p.locator('[data-wl-calm-view-btn]').evaluate(b => b.click()); await wait();
    const spots = () => p.evaluate(() => ({ menu: document.getElementById('wlCalmViewMenu').getBoundingClientRect().top, btn: document.querySelector('[data-wl-calm-view-btn]').getBoundingClientRect().bottom }));
    const before = await spots();
    await p.evaluate(() => document.querySelector('#wlTeamPills [data-wl-team="graphics"]').click()); await wait();
    const after = await spots();
    expect(Math.abs(after.menu - before.menu) < 2 && after.menu >= after.btn - 1, 'the menu stays put and never covers its button ' + JSON.stringify({ before, after }));
    await p.evaluate(() => document.querySelector('#wlTeamPills [data-wl-team="all"]').click()); await wait();
    const back = await spots();
    expect(Math.abs(back.menu - before.menu) < 2 && Math.abs(back.btn - before.btn) < 2, 'and both are back where they were when the board grows again ' + JSON.stringify(back));
    await p.keyboard.press('Escape'); await wait();
    // Room was added at the end of the page; the press that closes the menu must still land where it was aimed.
    await p.evaluate(() => document.querySelector('#wlTeamPills [data-wl-team="video"]').click()); await wait();
    await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await wait();
    await p.locator('[data-wl-calm-view-btn]').evaluate(b => b.click()); await wait();
    await p.evaluate(() => { const v = document.querySelector('.workload-view'); v.style.paddingBottom = (parseFloat(getComputedStyle(v).paddingBottom) + 70) + 'px'; window.scrollTo(0, document.documentElement.scrollHeight); }); await wait();
    const clear = await p.locator('[data-wl-calm-clear]').boundingBox();
    expect(clear.y > 70, 'the words are in sight, below the header');
    await p.mouse.move(clear.x + clear.width / 2, clear.y + clear.height / 2);
    await p.mouse.down(); await wait(120); await p.mouse.up(); await wait(400);
    expect(await p.evaluate(() => wlState.team) === 'all' && await p.locator('#wlCalmViewMenu').isHidden(), 'Show all works with the menu still open');
    expect(await p.evaluate(() => !document.querySelector('.workload-view').style.paddingBottom && !document.getElementById('wlCalmViewMenu').style.marginTop), 'and nothing is left behind once it closes');
    await p.setViewportSize({ width: 1440, height: 900 });
    await p.evaluate(() => window.scrollTo(0, 0)); await wait();

    console.log('--- redraws');
    const writes = await p.evaluate(async () => {
      let n = 0;
      const seen = new MutationObserver(list => { n += list.length; });
      for (const id of ['wlBody', 'wlOverviewRows', 'wlUnassignedChips']) seen.observe(document.getElementById(id), { childList: true, subtree: true, attributes: true, characterData: true });
      renderWorkloadAll(); renderWorkloadAll();
      await new Promise(r => setTimeout(r, 50));
      return n;
    });
    expect(writes === 0, 'an unchanged redraw writes nothing (' + writes + ')');

    console.log('--- Month');
    await p.locator('[data-wl-calm-view-btn]').click();
    await p.locator('[data-wl-view="month"]').click(); await wait();
    const first = await p.evaluate(() => ({ head: document.querySelector('.workload-weekday').textContent.trim(), dow: new Date(document.querySelector('.workload-day').dataset.wlDay + 'T12:00:00Z').getUTCDay() }));
    expect(first.head === 'Mon' && first.dow === 1, 'the month starts on Monday, heading and day alike');
    await p.locator('[data-wl-view="week"]').click();
    await p.keyboard.press('Escape'); await wait();

    console.log('--- Plan + Due Date on a small laptop');
    await p.setViewportSize({ width: 1024, height: 800 });
    await p.evaluate(() => document.querySelector('[data-wl-deadline-mode="deadlines"]').click()); await wait();
    const squeezed = await p.evaluate(() => [...document.querySelectorAll('.workload-timeline-plan-chip .workload-day-card-chip-name')].map(n => n.getBoundingClientRect()).filter(r => r.width < 20 || r.height > 40).length);
    expect(await p.locator('.workload-timeline-plan-chip').count() > 0 && squeezed === 0, 'no client name is squeezed to a letter a line');
    const boxes = await p.evaluate(() => {
      const wrap = document.querySelector('.workload-timeline-wrap'); let covered = 0, shared = 0;
      for (const track of document.querySelectorAll('.workload-timeline-relationship')) {
        const c = track.querySelector('.workload-timeline-plan-chip').getBoundingClientRect();
        for (const d of track.querySelectorAll('.workload-timeline-due')) {
          const r = d.getBoundingClientRect();
          if (r.left < c.right && r.right > c.left) { shared++; if (r.top < c.bottom) covered++; }
        }
      }
      const order = [...document.querySelectorAll('.workload-timeline-due.workload-timeline-continuation')].filter(d => d.dataset.wlClient.startsWith('Client Long'))
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map(d => d.dataset.wlDate);
      return { covered, shared, order, sideways: wrap.scrollWidth - wrap.clientWidth };
    });
    expect(boxes.shared > 1 && boxes.covered === 0, 'a deadline box in the same column never covers the name ' + JSON.stringify(boxes));
    expect(boxes.order.length === 2 && boxes.order[0] < boxes.order[1], 'the boxes under a name stand in the order of their dates');
    expect(boxes.sideways <= 0, 'and the week fits without sideways scrolling');
    await p.evaluate(() => document.querySelector('[data-wl-deadline-mode="plan"]').click()); await wait();

    console.log('--- narrow for a moment, then wide');
    await p.setViewportSize({ width: 600, height: 800 }); await wait(500);
    // Outside the View menu too, Escape hides the suggestions and keeps what was typed.
    const small = await p.evaluate(() => {
      const box = document.getElementById('wlClientSearchInput'), list = document.getElementById('wlClientSearchResults');
      if (box.closest('#wlCalmViewMenu')) return { outside: false };
      box.value = 'Client'; box.dispatchEvent(new Event('input', { bubbles: true }));
      const opened = !list.hidden;
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const out = { outside: true, opened, hidden: list.hidden, text: box.value };
      box.value = ''; return out;
    });
    expect(small.outside && small.opened && small.hidden && small.text === 'Client', 'on a narrow window Escape hides the client list and keeps the words ' + JSON.stringify(small));
    await p.setViewportSize({ width: 1440, height: 900 }); await wait(600);
    expect(await p.locator('[data-wl-nav="prev"]').innerText() === '‹' && await p.locator('[data-wl-nav="next"]').innerText() === '›', 'the arrows are arrows again');
    expect(await p.locator('#wlCalmViewMenu [data-wl-nav="refresh"]').count() === 1, 'Refresh is back in the View menu');

    console.log('--- refresh: the group stays open, and the first paint is the week');
    await p.locator('details.workload-day-client-group > summary').first().click(); await wait();
    // 105 is pinned by hand, and saved plans are never kept in the browser: it takes its place when they arrive.
    const settled = await p.evaluate(() => [...wlState.calendarByDate].map(([d, l]) => d + ':' + l.map(s => s.id).filter(id => id !== '105' && id !== '107').sort()).filter(d => !d.endsWith(':')).sort().join(' '));
    expect(settled.includes('101'), 'the far deadline is on the board');
    const title = await p.evaluate(() => { document.querySelectorAll('details.workload-day-client-group').forEach(d => { d.open = true; }); return document.querySelector('.workload-view').innerText; });
    expect(/Video 6 \u2014 Five things/.test(title) && !/Video 6 \u2014 Video 6/.test(title), 'a title says its number once');
    await p.evaluate(() => document.querySelectorAll('details.workload-day-client-group').forEach((d, i) => { d.open = i === 0; })); await wait();
    await p.setViewportSize({ width: 1440, height: 500 });
    await p.evaluate(() => window.scrollTo(0, 180)); await wait();
    const scrolled = await p.evaluate(() => Math.round(window.scrollY));
    let letTests; holdTests = new Promise(r => { letTests = r; });
    const readsBefore = testReads;
    h.state.holdNativeRead();
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.waitForSelector('.workload-day-card');
    const drawn = await p.evaluate(() => ({ loading: wlState.planLoading, days: [...wlState.calendarByDate].map(([d, l]) => d + ':' + l.map(s => s.id).filter(id => id !== '105' && id !== '107').sort()).filter(d => !d.endsWith(':')).sort().join(' ') }));
    expect(drawn.loading && drawn.days === settled, 'the saved copy already shows every card on its final day');
    expect(!(await hasTrial()), 'and the test client is not drawn first and taken away after');
    letTests(); holdTests = null;
    h.state.releaseNative();
    await H.waitForPlanSettled(p); await wait(500);
    expect(await p.locator('details.workload-day-client-group[open]').count() === 1, 'the opened client is still open');
    expect(testReads > readsBefore, 'the list of test clients is still asked for again');
    const landed = await p.evaluate(() => Math.round(window.scrollY));
    expect(scrolled > 100 && Math.abs(landed - scrolled) < 4, 'the page is where it was scrolled to (' + landed + ' of ' + scrolled + ')');
    await p.setViewportSize({ width: 1440, height: 900 });
    expect(h.state.pageErrors.length === 0, 'no page error (' + h.state.pageErrors.join(' | ') + ')');
    console.log('--- a load that failed, and Try again');
    await p.evaluate(() => { wlState.planned = []; wlState.nowWorking = []; wlState.undated = []; wlState.unassigned = []; wlState.error = 'Workload could not load a complete snapshot. Please retry.'; wlState.loading = false; wlState.planStatus = 'ready'; renderWorkloadAll(); });
    const failed = p.locator('#wlBody .workload-error');
    expect((await failed.innerText()).replace(/\s+/g, ' ').trim() === 'Workload could not load. Try again', 'one sentence and the button');
    h.state.holdNativeRead();
    await failed.locator('button').click(); await wait(150);
    expect(await p.locator('#wlBody .sv-skeleton-line').count() > 0 && await failed.count() === 0, 'a press shows the loading shape at once');
    h.state.releaseNative(); await p.waitForSelector('.workload-day-card');
    expect(await failed.count() === 0, 'and the board comes back');
    console.log('workload-polish-browser: all ' + checks + ' checks passed');
  } finally { await h.close(); }
})().catch(error => { console.error(error && error.stack || error); process.exit(1); });

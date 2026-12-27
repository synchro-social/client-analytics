'use strict';
/*
 * A made-up Production list for a browser test: one client, two people, and as many work items as asked for. Every read the
 * list makes is answered here and anything else outside this computer is refused. Call it BEFORE the test's own page.route
 * lines, because Playwright lets the last one win.
 */
const AT = '2026-11-18T12:00:00.000000+00:00';
const PEOPLE = [
  { id: 'browser-test-member', name: 'Browser Test', role: 'admin', team: 'video', active: true },
  { id: 'editor', name: 'Browser Editor', role: 'editor', team: 'video', active: true },
];
const CLIENTS = [{ slug: 'list-fixture', display_name: 'List Fixture', active: true, kind: 'video', linear_project_ids: [{ id: 'project-list' }] }];

function workItems(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `vid-${i + 1}`, identifier: `VID-${i + 1}`, raw_project_id: 'project-list', client_slug: 'list-fixture', team: 'video',
    title: `Video ${i + 1}`, status: ['todo', 'in_progress', 'smm_approval'][i % 3], status_at: AT, brief: 'The brief',
    assignee_id: 'editor', due_date: `2026-12-${String(1 + i % 28).padStart(2, '0')}`, created_at: AT, updated_at: AT,
  }));
}

async function installProductionList(page, count = 60) {
  const items = workItems(count);
  const flags = [{ key: 'prod_authority', value: { video: 'syncview', graphics: 'syncview' } }];
  const answer = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort());
  await page.route('**/rest/v1/**', (route) => {
    const url = new URL(route.request().url());
    const table = url.pathname.split('/').pop();
    if (table === 'clients') return answer(route, CLIENTS);
    if (table === 'team_members') return answer(route, PEOPLE);
    if (table === 'syncview_runtime_flags') return answer(route, url.search.includes('prod_authority') ? flags : []);
    if (table !== 'deliverables' && table !== 'production_deliverables_browser_v1') return answer(route, []);
    const asked = String(url.searchParams.get('id') || '').match(/vid-\d+/g);
    if (asked) return answer(route, items.filter(item => asked.includes(item.id)));
    const from = Number(url.searchParams.get('offset')) || 0;
    return answer(route, items.slice(from, from + (Number(url.searchParams.get('limit')) || count)));
  });
}

module.exports = { installProductionList };

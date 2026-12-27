'use strict';
require('../../../test/helpers/closed-browser');
// Native product renders, fictional data, and fully intercepted transports.
// Local review uses headless Chrome per the owner's no-focus request; CI may supply its own browser.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');
const { heightFor } = require('../../../qa/client-phone/profiles');
const { seedStaffGate } = require('../../../qa/staff-gate-seed');
const phoneRules = require('../../../qa/staff-phone-rule-checks');
const BASE_ROW = { id:'p_phone_fixture',client_slug:'phone-fixture',post_type:'Reel',type:'Reel',caption_alt:'',caption_status:'Kasper Approval',cta:'Try one small change today.',scheduled_date:'2026-10-12',platforms:['instagram'],tweaks:[],graphic_status:'Kasper Approval',video_status:'Kasper Approval' };
const root = path.resolve(__dirname, '../../..');
const arg = name => process.argv.find(x => x.startsWith('--' + name + '='))?.split('=').slice(1).join('=');
const before = process.argv.includes('--capture-before');
const base = path.resolve(arg('before-root') || root);
const desktop = process.argv.includes('--desktop');
const warmDesktop = desktop && process.argv.includes('--warm-desktop');
const widths = arg('widths') ? arg('widths').split(',').map(Number) : arg('width') ? [Number(arg('width'))] : desktop ? [1024,1280,1440,1920] : [360,390,430];
const out = arg('out');
const themes = arg('theme') ? [arg('theme')] : ['light','dark'];
const only = arg('only');
const exactStates = arg('states')?.split(',');
const selected = t => (!only || only.split(',').some(label=>t.label.includes(label))) && (!exactStates || exactStates.includes(t.label));
const failures = [], rows = [];
let checks = 0, chartStates = 0;
const expect = (value, message) => { checks++; if (!value) failures.push(message); };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
let chartSource = null;
async function loadChartSource() {
  // The app's pinned public asset is the only optional network read. All
  // staff/client data and actions remain answered by the local fixture.
  const cache = path.join(require('node:os').tmpdir(),'syncview-chart-js-4.4.0.min.js');
  const file = process.env.POCKET_CHART_FILE || cache;
  const expected = '0e2326c6868072bec1592760c6729043caeea2960a2b46cee6a2192aac6abff0';
  let bytes;
  if(fs.existsSync(file)) bytes=fs.readFileSync(file);
  else {
    const response=await fetch('https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js',{signal:AbortSignal.timeout(20000)});
    if(!response.ok) throw new Error('Pinned Chart.js asset HTTP '+response.status);
    bytes=Buffer.from(await response.arrayBuffer());
  }
  if(require('node:crypto').createHash('sha256').update(bytes).digest('hex')!==expected) throw new Error('Chart.js asset differs from the app pinned 4.4.0 bytes');
  if(!process.env.POCKET_CHART_FILE && !fs.existsSync(cache)) fs.writeFileSync(cache,bytes);
  return bytes.toString('utf8');
}
const profile = { slug: 'phone-fixture', display_name: 'Example workspace', email: 'contact@example.invalid', instagram_handle: '@example', keywords: 'Daily routines', content_description: 'Useful practical advice.', source: 'sheet', extra: {}, updated_at: '2026-10-01T10:00:00Z', archived_at: null };
const fixture = { ...BASE_ROW, id: 'p_phone_reviewer_fixture', name: 'Make room for a better day.', status: 'Kasper Approval', video_status: 'Kasper Approval', graphic_status: 'Kasper Approval', caption_status: 'Kasper Approval', caption: 'A small habit can change the rest of your day. Start with one thing you can keep doing.', graphic_deliverable_id:'00000000-0000-4000-8000-000000000002', thumbnail_url: 'https://images.example.invalid/phone.png', asset_url: 'https://media.example.invalid/example-video', scheduled_date: '2026-10-12', tweaks: [] };
const item = { client: 'Example workspace', slug: 'phone-fixture', post: fixture, _expanded: false, smm: { name: 'Team member' } };
const tests = [];
const add = (label, tab, setup, action) => tests.push({ label, tab, setup, action });
add('review-empty', 'review');
add('review-queue', 'review', data => { _kasperState.items = [data]; _kasperPaintReviewNow(); });
add('review-open', 'review', data => { data._expanded = true; _kasperState.items = [data]; _kasperPaintReviewNow(); });
add('review-finish-ready', 'review', data => { data._expanded = true; data.post.status = data.post.video_status = data.post.graphic_status = data.post.caption_status = 'Approved'; _kasperState.items = [data]; _kasperPaintReviewNow(); });   // drawn by the review page now (permanent since 2026-12-15), not the old card
add('review-single', 'review', data => { data._expanded = true; data.post.video_status = 'Approved'; data.post.graphic_status = 'Approved'; _kasperState.items = [data]; _kasperPaintReviewNow(); });
add('review-unsaved', 'review', data => { data._expanded = true; _kasperState.items = [data]; _kasperState.saveAlerts = [{ pid: data.post.id, client: data.client, name: data.post.name, text: 'Your decision has not saved. Keep this page open and retry.' }]; _kasperPaintReviewNow(); });
add('review-error', 'review', () => { _kasperState.items = []; _kasperState.error = 'The review queue could not load. Try again.'; _kasperPaintReviewNow(); });
add('review-loading', 'review', () => { document.getElementById('kasperContent').innerHTML = _svLoadingSkeletonHtml('kasper', { label: 'Loading review queue' }); });
add('messages-empty', 'replies');
add('messages', 'replies', data => {
  data.post.name = 'Make room for a better day with one small habit you can keep.';
  data.post.caption_comments = [{ id: 'm_fixture_old', role: 'kasper', author: 'Reviewer', audience: 'internal', is_tweak: false, body: 'Keep the tone relaxed.', created_at: '2026-10-02T10:00:00Z' }, { id: 'm_fixture_root', role: 'kasper', author: 'Reviewer', audience: 'internal', is_tweak: false, body: 'Please simplify this opening sentence.', created_at: '2026-10-03T10:00:00Z' }, { id: 'm_fixture_reply', parent_id: 'm_fixture_root', role: 'smm', author: 'Team member', audience: 'internal', is_tweak: false, body: 'The opening is shorter now. Please take another look.', created_at: '2026-10-04T10:00:00Z' }];
  _kasperMarkSeenAt(data.post.id, '2026-10-03T12:00:00Z');
  data._showAllReplies = true; _kasperState.replies = [data]; _kasperRenderReplies();
});
add('messages-compose', 'replies', data => { data._replyDraft = 'Thanks — I will check the updated version.'; data._showAllReplies = true; _kasperState.replies = [data]; _kasperRenderReplies(); });
add('editors-empty', 'editors');
add('editors', 'editors', () => { _kasperState.editorsData = { weekStart: '2026-09-28T05:00:00Z', weekLabel: 'Last week', editors: [{ key: 'fixture-editor', id: 'fixture-editor', name: 'Example editor', videos: [], perDay: {}, finished: 0, stillOpen: 2 }], unattributedTransitions: 0 }; _kedPaint(); });
add('editor-info', 'editors', null, p => p.locator('#kedInfoBtn').click());
add('filming-empty', 'filming');
add('filming', 'filming', () => { _kasperState.filmingData = { rows: [{ client: 'Example workspace', slug: 'phone-fixture', status: 'amber', contentTotal: 12, docUrl: 'https://docs.example.invalid/plan', latestPlanMonth: '2026-09', tabTitles: ['September plan'], months: new Set(['2026-09']), nextDue: '2026-10-15', reason: 'A new plan is due soon.' }] }; _filmsPaint(); _kasperRefreshTabCounts(); });
add('filming-details', 'filming', tests.find(test => test.label === 'filming').setup, async page => {
  expect(await page.locator('[data-kasper-count="filming"]').innerText() === '1', 'Filming: native count matches the one uncovered client');
  await page.locator('.kfilm-name').tap();
  await page.locator('.kfilm-row.open .kfilm-strip').waitFor({state:'visible'});
  expect(await page.locator('.kfilm-row.open .kfilm-cell').count() === 6, 'Filming: native disclosure contains six month cells');
  expect(await page.locator('.kfilm-cell--on a').count() === 1, 'Filming: covered fixture month retains its document link');
});
add('filming-info', 'filming', null, p => p.locator('#kfilmInfoBtn').click());
add('time-off-empty', 'time-off', () => { _ptoAdminState.overview = { admin_members: [], pending_requests: [], as_of_date: '2026-10-05' }; _ptoAdminState.loading = false; _ptoAdminState.error = ''; _ptoRenderAdmin(); });
add('time-off', 'time-off', () => { _ptoAdminState.overview = { as_of_date: '2026-10-05', admin_members: [{ member_id: 'fixture-member', name: 'Example team member', role: 'creative', team: 'video', pto_enabled: true, pto_start_date: '2026-01-01', wellness_granted: 10, wellness_available: 7, sick_available: 5 }], pending_requests: [{ id: 'fixture-request', member_id: 'fixture-member', member_name: 'Example team member', type: 'wellness', start_date: '2026-10-14', end_date: '2026-10-16', days: 3, note: 'A few days away to recharge.', status: 'pending' }], upcoming_approved_requests: [], recent_requests: [], absences: [], holidays: [] }; _ptoAdminState.loading = false; _ptoAdminState.error = ''; _ptoRenderAdmin(); });
add('time-off-error', 'time-off', () => { _ptoAdminState.overview = null; _ptoAdminState.loading = false; _ptoAdminState.error = 'Could not load requests. Your decisions have not changed.'; _ptoRenderAdmin(); });
add('sales-intake', 'sales-intake');
add('hiring-empty', 'hiring-process');
add('hiring', 'hiring-process', () => { _hpState.list = [{ id: '00000000-0000-4000-8000-000000000001', name: 'Example applicant', email: 'applicant@example.invalid', status: 'new', submitted_at: '2026-10-01T10:00:00Z' }]; _hpState.loadingList = false; _hpState.listError = ''; _hpPaint(); });
add('hiring-detail', 'hiring-process', () => { _hpState.list = [{ id: '00000000-0000-4000-8000-000000000001', name: 'Example applicant', email: 'applicant@example.invalid', status: 'new', submitted_at: '2026-10-01T10:00:00Z' }]; _hpState.selectedId = _hpState.list[0].id; _hpState.detail = { ..._hpState.list[0], answers: [{ question: 'What would you bring to this role?', answer: 'Clear communication and a consistent approach to client work.' }], when_can_start: 'In two weeks', invite_state: 'none' }; _hpState.loadingList = false; _hpState.loadingDetail = false; _hpState.listError = ''; _hpPaint(); });
add('hiring-error', 'hiring-process', () => { _hpState.list = []; _hpState.listError = 'Applications could not load. Try again.'; _hpState.loadingList = false; _hpPaint(); });
add('onboarding-empty', 'onboarding');
add('credentials-empty', 'client-credentials');
add('credentials', 'client-credentials', () => { _ccState.kasper.credentials = [{ id: 'fixture-credential', client_slug: 'phone-fixture', client_name: 'Example workspace', platform: 'instagram', handle: '@example', password: '', notes: 'Example account; no private information.', status: 'active' }]; _ccState.kasper.loaded = true; _ccState.kasper.loading = false; _ccState.kasper.error = null; _ccExpanded.add('phone-fixture'); _ccPaintKasper(); });
add('credentials-masked', 'client-credentials', () => { _ccState.kasper.credentials = [{ id: 'fixture-credential', client_slug: 'phone-fixture', client_name: 'Example workspace', platform: 'instagram', handle: '@example', password: 'synthetic-fixture-value', notes: 'Fictional value, shown masked.', status: 'active' }]; _ccState.kasper.loaded = true; _ccState.kasper.loading = false; _ccState.kasper.error = null; _ccExpanded.add('phone-fixture'); _ccPaintKasper(); });
add('credential-add', 'client-credentials', null, p => p.locator('.cc-topbar .cc-btn').filter({ hasText: 'Add credential' }).click());
add('clients', 'clients', (data, row) => { _caState.rows = [row]; _caState.loaded = true; _caState.loading = false; _caState.error = null; _caState.selected = null; _caPaint(); });
add('clients-empty', 'clients', () => { _caState.rows = []; _caState.loaded = true; _caState.loading = false; _caState.error = null; _caState.selected = null; _caPaint(); });
add('clients-archived-empty', 'clients', (data,row) => { Object.assign(_caState,{rows:[{...row,archived_at:'2026-10-01T10:00:00Z'}],loaded:true,loading:false,error:null,selected:null,search:'',searchOpen:false,listOpen:false,showArchived:false}); _caRender(); });
add('clients-create-menu','clients',()=>{Object.assign(_caState,{rows:[],loaded:true,loading:false,error:null,selected:null,search:'',searchOpen:false,listOpen:false});_caRender();},async page=>{
  await page.route('**/functions/v1/client-onboarding',r=>r.fulfill({status:200,headers:CORS,contentType:'application/json',body:JSON.stringify({ok:true,managers:[{slug:'fixture-manager',name:'Example manager',slack_id:true},{slug:'fixture-manager-two',name:'Example manager two',slack_id:true}]})}));
  if(desktop) await page.locator('#caNewBtn').click(); else await page.locator('#caNewBtn').tap();
  expect(await page.locator('.cn-dialog').isVisible(),'Clients: New client opens the native dialog from an empty list');
});
for (const label of ['clients-create-manager-menu','clients-create-empty','clients-create-loading']) {
 add(label,'clients',tests.find(t=>t.label==='clients-create-menu').setup,async page=>{
  await page.route('**/functions/v1/client-onboarding',async r=>{
   if(label==='clients-create-loading'){await page.waitForEvent('close',{timeout:0});return;}
   return r.fulfill({status:200,headers:CORS,contentType:'application/json',body:JSON.stringify({ok:true,managers:label==='clients-create-empty'?[]:[{slug:'fixture-manager',name:'Example manager',slack_id:true},{slug:'fixture-manager-two',name:'Example manager two',slack_id:true}]})});
  });
  await page.locator('#caNewBtn').click();
  await page.locator('.cn-dialog').waitFor();
  if(label==='clients-create-manager-menu') {
   if(desktop || before){await page.waitForFunction(()=>document.querySelectorAll('#cnManager option').length===3);return;}
   await page.locator('#cnManagerBtn:not([disabled])').waitFor();
   await page.locator('#cnManagerBtn').tap();
   await page.locator('#cnManagerMenu').waitFor({state:'visible'});
  } else if(!desktop && !before) {
   if(label==='clients-create-empty') await page.waitForFunction(()=>Array.isArray(_cnState.managers));
   await page.getByRole('combobox',{name:'Social media manager'}).waitFor();
   expect(await page.locator('#cnManagerBtn').isDisabled(),label+': unavailable manager choices stay disabled');
   expect(await page.locator('#cnManagerLabel').innerText()===(label.endsWith('loading')?'Pick a manager':'No managers available'),label+': loading and empty managers have distinct honest labels');
  }
 });
}
add('clients-loading', 'clients', null, async page => {
  let release;const held=new Promise(resolve=>{release=resolve;});
  page.__releaseClientsLoad=release;
  await page.route('**/functions/v1/analytics-read',async route=>{
    const body=route.request().postDataJSON();
    if(body?.action!=='list_client_profiles')return route.fallback();
    await held;
    if(!page.isClosed())await route.fulfill({status:200,headers:CORS,contentType:'application/json',body:JSON.stringify({ok:true,clients:[],authority:{video:'syncview',graphics:'syncview'}})});
  });
  await page.evaluate(()=>{
    _kasperGotoTab('review');
    _caState.rows=[];_caState.loaded=false;_caState.loading=false;_caState.error=null;_caState.selected=null;
    _kasperGotoTab('clients');
  });
  await page.waitForFunction(()=>_caState.loading===true);
  await page.getByRole('status',{name:'Loading clients'}).waitFor();
});
add('client-detail', 'clients', (data, row) => { _caState.rows = [row]; _caState.loaded = true; _caState.loading = false; _caState.error = null; _caState.selected = row.slug; _caPaint(); });
add('clients-error', 'clients', () => { _caState.rows = []; _caState.loading = false; _caState.loaded = false; _caState.error = 'The client list could not load. Refresh to try again.'; _caPaint(); });
// Every menu starts from its own native state; preceding Edit/History cases
// must not silently change which controls the next screenshot can reach.
const clientMenus = (data, row) => {
  Object.assign(_caState, { rows:[row],loaded:true,loading:false,error:null,
    selected:row.slug,search:'',searchOpen:false,listOpen:false,showArchived:false,
    edit:null,folds:{},picker:false,pickerBusy:false,history:null,historyOpen:false,
    managers:[{slug:'fixture-manager',name:'Example manager'},{slug:'fixture-manager-two',name:'Another manager'}],
    assignments:{[row.slug]:'fixture-manager'},managersError:null,managersLoading:false });
  _caRender();
};
add('clients-list-menu','clients',clientMenus,async page=>{
  await page.locator('#caAllBtn').click();
  expect(await page.locator('#caDrop .ca-row').count()===1,'Clients: All clients opens the native fixture list');
  await page.locator('#caDrop .ca-row').click();
  expect(await page.locator('#caDrop').isHidden(),'Clients: selecting a native list row closes the list');
  expect(await page.evaluate(()=>_caState.selected==='phone-fixture'),'Clients: list selection reaches the correct fixture profile');
  await page.locator('#caAllBtn').click();
});
add('clients-search-menu','clients',clientMenus,async page=>{
  await page.locator('#caSearch').fill('example');
  expect(await page.locator('#caSearchPop .ca-opt').count()===1,'Clients: native search filters the fixture name');
  await page.locator('#caSearch').press('ArrowDown');
  await page.locator('#caSearch').press('Enter');
  expect(await page.locator('#caSearchPop').isHidden(),'Clients: keyboard selection closes the search results');
  expect(await page.evaluate(()=>_caState.selected==='phone-fixture'),'Clients: keyboard selection reaches the matching fixture');
  await page.locator('#caSearch').fill('example');
});
add('client-manager-menu','clients',clientMenus,async page=>{
  await page.locator('#caMgrBtn').click();
  expect(await page.locator('#caMgrPop .ca-mgr-opt').count()===2,'Clients: native manager menu contains the fictional roster');
  if(!before && !desktop) {
    const phoneCopy="One manager per client. Changes appear in the client's history.";
    expect(await page.locator('.ca-mgr-foot').textContent()===phoneCopy,'Clients: phone manager footer describes the history');
    const viewport=page.viewportSize();
    await page.setViewportSize({width:1440,height:900});
    await page.waitForFunction(()=>!document.documentElement.classList.contains('pocket-admin-phone'));
    expect((await page.locator('.ca-mgr-foot').textContent()).includes('The change is kept in the history'),'Clients: desktop manager footer is restored');
    await page.setViewportSize(viewport);
    await page.waitForFunction(()=>document.querySelector('.ca-mgr-foot')?.classList.contains('pocket-admin-manager-copy'));
    expect(await page.locator('.ca-mgr-foot').textContent()===phoneCopy,'Clients: phone manager footer returns after resizing');
  }
  await page.keyboard.press('Escape');
  expect(await page.locator('#caMgrPop').count()===0,'Clients: Escape closes the manager menu');
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const focus=await page.locator('#caMgrBtn').evaluate(node=>({restored:node===document.activeElement,active:document.activeElement?.id||document.activeElement?.className}));
  expect(focus.restored,'Clients: closing the manager menu restores focus '+JSON.stringify(focus));
  await page.locator('#caMgrBtn').click();
  if(!desktop) {
    await page.locator('.ca-scrim').tap({position:{x:10,y:10}});
    expect(await page.locator('#caMgrPop').count()===0,'Clients: tapping the backdrop closes the manager sheet');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    expect(await page.locator('#caMgrBtn').evaluate(node=>node===document.activeElement),'Clients: backdrop dismissal restores the current manager trigger');
    await page.locator('#caMgrBtn').tap();
  }
});
// These native saves never leave the browser fixture. Verify optimistic
// concurrency and the rendered result, rather than merely clicking a button.
async function clientWrite(page,action,response,run) {
  const requests=[];
  const handler=async route=>{
    if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers:CORS,body:''});
    const payload=route.request().postDataJSON();requests.push(payload);
    expect(payload.action===action,'Clients: expected native write action '+action);
    return route.fulfill({status:200,headers:CORS,json:response(payload)});
  };
  await page.route('**/functions/v1/client-profile-write',handler);
  try {await run(requests);} finally {await page.unroute('**/functions/v1/client-profile-write',handler);}
}
add('client-manager-change-actions','clients',clientMenus,async page=>{
  await clientWrite(page,'assign_manager',payload=>({ok:true,manager_slug:payload.manager_slug}),async requests=>{
    await page.locator('#caMgrBtn').click();
    await page.locator('#caMgrPop .ca-mgr-opt').filter({hasText:'Another manager'}).click();
    await page.waitForFunction(()=>!_caState.pickerBusy&&!_caState.picker&&_caState.assignments['phone-fixture']==='fixture-manager-two');
    expect(requests.length===1&&requests[0].slug==='phone-fixture'&&requests[0].expected_manager_slug==='fixture-manager'&&requests[0].manager_slug==='fixture-manager-two','Clients: one fixture manager write retains the expected previous assignment');
    expect((await page.locator('#caMgrBtn').innerText()).includes('Another manager'),'Clients: successful native assignment renders the new manager');
  });
});
add('client-edit-save-actions','clients',clientMenus,async page=>{
  await page.evaluate(()=>{_caState.authority={source:'syncview'};});
  await clientWrite(page,'update_client_profile',payload=>({ok:true,native:true,row:{...profile,...payload.changes}}),async requests=>{
    await page.locator('.ca-edit-btn').click();
    await page.locator('#caIn_email').fill('updated@example.invalid');
    await page.locator('.ca-save').click();
    await page.waitForFunction(()=>!_caState.edit&&_caState.rows[0].email==='updated@example.invalid');
    expect(requests.length===1&&requests[0].slug==='phone-fixture'&&requests[0].expected_updated_at===profile.updated_at&&JSON.stringify(requests[0].changes)===JSON.stringify({email:'updated@example.invalid'}),'Clients: one native fixture save retains the expected version and exact edited field');
    expect(await page.locator('.ca-edit-btn').count()===1,'Clients: successful save returns to the native read-only profile');
  });
});
add('client-history-open','clients',clientMenus,async page=>{
  await page.evaluate(()=>{_caState.history={edits:[{edited_at:'2026-10-04T14:00:00Z',edited_by:'Example manager',field:'keywords',old_value:'Daily habits',new_value:'Daily routines'}],moves:[]};});
  await page.locator('#caHistBtn').click();
  expect(await page.locator('.ca-hist-row').count()===1,'Clients: history disclosure shows the native fixture change');
  await page.locator('#caHistBtn').click();
  expect(await page.locator('.ca-hist').count()===0,'Clients: history disclosure closes');
  await page.locator('#caHistBtn').click();
});
add('client-research-open','clients',clientMenus,async page=>{
  const fold=page.locator('details[data-ca-fold="research"]');
  await fold.locator('summary').click();
  expect(await fold.evaluate(node=>node.open),'Clients: native research disclosure opens');
  await fold.locator('summary').click();
  expect(!(await fold.evaluate(node=>node.open)),'Clients: native research disclosure closes');
  await fold.locator('summary').click();
});
for(const kind of ['open','step-menu','loading']) add('client-onboarding-'+kind,'clients',clientMenus,async page=>{
  await page.route('**/functions/v1/client-onboarding',async route=>{
    const body=route.request().postDataJSON();
    expect(body.action==='get'&&body.slug==='phone-fixture','Clients: checklist uses the native read for the selected fictional profile');
    if(kind==='loading'){await page.waitForEvent('close',{timeout:0});return;}
    return route.fulfill({status:200,headers:CORS,json:{ok:true,resources:{present:{email_present:true,instagram_present:true},stored:[]},steps:[
      {step_key:'fixture_step',position:1,label:'Check the filming plan',required:true,status:'todo',kind:'manual',responsible:'owner'},
      {step_key:'fixture_optional',position:2,label:'Add supporting references',required:false,status:'done',kind:'manual',responsible:'manager'}
    ]}});
  });
  await page.evaluate(()=>_cbReload());
  const fold=page.locator('details[data-ca-fold=onboarding]');
  await fold.locator('summary').click();
  if(kind==='loading')await page.locator('#cbChecklist .cb-lead').getByRole('status',{name:'Loading the checklist'}).waitFor();
  else {
    await page.locator('#cbChecklist [data-step=fixture_step]').waitFor();
    if(kind==='step-menu') {
      await page.locator('[data-step=fixture_step]').getByRole('button',{name:'Mark done',exact:true})[desktop?'click':'tap']();
      await page.locator('#cbEv_fixture_step').fill('Fictional plan checked');
      await page.locator('[data-step=fixture_step]').getByRole('button',{name:'Cancel',exact:true})[desktop?'click':'tap']();
      expect(await page.locator('#cbEv_fixture_step').count()===0,'Clients: cancelling the native checklist editor closes it');
      await page.locator('[data-step=fixture_step]').getByRole('button',{name:'Skip with a note',exact:true})[desktop?'click':'tap']();
      await page.locator('#cbNote_fixture_step').fill('Fictional optional follow-up');
    }
  }
});
add('quiz-empty', 'quiz-leads');
add('quiz', 'quiz-leads', () => { _kqlState.leads = [{ response_id: 'fixture-lead', contact_name: 'Example lead', contact_email: 'lead@example.invalid', result_category: 'consistency', created_at: '2026-10-01T10:00:00Z', answers: { q1: 3, q2: 4 } }]; _kqlState.loaded = true; _kqlState.loading = false; _kqlState.error = null; _kqlPaint(); });
add('quiz-detail', 'quiz-leads', () => { _kqlState.leads = [{ response_id: 'fixture-lead', contact_name: 'Example lead', contact_email: 'lead@example.invalid', result_category: 'consistency', created_at: '2026-10-01T10:00:00Z', answers: { q1: 3, q2: 4 } }]; _kqlState.loaded = true; _kqlState.loading = false; _kqlState.error = null; _kqlPaint(); _kqlToggle('fixture-lead'); });
add('quiz-error', 'quiz-leads', () => { _kqlState.loading = false; _kqlState.loaded = false; _kqlState.leads = []; _kqlState.error = 'Could not load quiz responses. Try again.'; _kqlPaint(); });
add('ads-empty', 'ad-performance');
add('ads', 'ad-performance', () => { _kadState.rows = [{ date: '2026-10-01', spend: 75, impressions: 1200, clicks: 38, bookings_all: 3 }]; _kadState.byAd = []; _kadState.loaded = true; _kadState.loading = false; _kadState.error = null; _kadPaint(); });
add('ads-error', 'ad-performance', () => { _kadState.loading = false; _kadState.loaded = false; _kadState.rows = []; _kadState.error = 'Ad performance could not load. Try again.'; _kadPaint(); });
add('ads-range-actions','ad-performance',()=>{
 _kadState.rows=['2026-08-01','2026-09-22','2026-10-01'].map((date,index)=>({date,spend:75+index*10,clicks:38,bookings_all:3}));
 _kadState.byAd=[];_kadState.loaded=true;_kadState.loading=false;_kadState.error=null;_kadState.range='all';_kadPaint();
},async page=>{
 for(const [label,count] of [['7d',1],['14d',2],['30d',2],['All',3]]) {
  await page.locator('.kad-range-toggle').getByRole('button',{name:label,exact:true}).tap();
  await page.waitForFunction(count=>_kadState.chart?.data.labels.length===count,count);
  expect(await page.locator('.kad-range-btn.active').innerText()===label,'Ads: native '+label+' control updates active range and expected filtered chart dates');
  if(!before && !desktop) expect(await page.locator('.pocket-admin-chart-legend button').count()===2,'Ads: range repaint has exactly one phone series legend');
 }
});
add('quiz-search-actions','quiz-leads',tests.find(t=>t.label==='quiz').setup,async page=>{
 const search=page.getByPlaceholder('Search name or email');
 for(const [value,count] of [['missing fixture',0],['lead@example.invalid',1],['EXAMPLE',1],['',1]]) {
  await search.fill(value);
  expect(await page.locator('[data-kql-row]:visible').count()===count,'Quiz: native name/email search shows expected result count for '+JSON.stringify(value));
 }
});

for(const [name,tab] of [['ads','ad-performance'],['quiz','quiz-leads']]) add(name+'-refresh-actions',tab,tests.find(t=>t.label===name).setup,async page=>{
 const ads=name==='ads',requests=[];
 const endpoint=await page.evaluate(ads=>ads?KASPER_AD_PERF_EF_URL:KASPER_QUIZ_LEADS_EF_URL,ads);
 const result=await page.evaluate(ads=>ads?{ok:true,rows:_kadState.rows}:{ok:true,leads:_kqlState.leads},ads);
 let refuse=true;
 const reader=route=>{requests.push(route.request().method());return route.fulfill({status:refuse?503:200,contentType:'application/json',body:JSON.stringify(refuse?{ok:false,error:'Fictional reader unavailable. Try again.'}:result)});};
 await page.context().route(endpoint,reader);
 try {
  await page.evaluate(ads=>{if(ads){_kadState.loaded=false;_kadState.rows=[];_kadPaint();}else{_kqlState.loaded=false;_kqlState.leads=[];_kqlPaint();}},ads);
  await page.getByRole('button',{name:'Refresh',exact:true}).tap();
  await page.getByText(ads?'Could not load ad performance':'Could not load quiz leads',{exact:true}).waitFor();
  expect(!(await page.locator(ads?'#kadBody':'#kqlBody').innerText()).includes(ads?'No data yet':'No quiz leads yet'),name+': refused read remains an error, not an empty screen');
  refuse=false;
  await page.getByRole('button',{name:'Try again',exact:true}).tap();
  await page.waitForFunction(ads=>{const state=ads?_kadState:_kqlState;return state.loaded&&!state.loading&&!state.error;},ads);
  expect(requests.length===2 && requests.every(method=>method==='GET'),name+': Refresh and retry use exactly two native reads');
  expect(await page.evaluate(ads=>ads?_kadState.rows.length===1:_kqlState.leads.length===1,ads),name+': retry restores the returned native data');
 } finally {await page.context().unroute(endpoint,reader);}
});
add('save-problems-empty', 'save-problems');
add('save-problems', 'save-problems', () => { _spState.loaded = true; _spState.loading = false; _spState.error = null; _spState.data = { rows: [{ surface: 'calendar', ui_action: 'Approve', operation: 'review', code: 'network_failure', recorded_at: '2026-10-01T10:00:00Z', attempts: 2, page: 'staff_page', staff_role: 'admin', detail: 'The connection was interrupted. Your decision has not saved.', browser: 'Chrome', os: 'Fixture OS', card_ref: 'fixture-card' }], total: 1 }; _spPaint(); });
add('save-problems-error', 'save-problems', () => { _spState.loading = false; _spState.error = 'Save problems could not load. Try again.'; _spPaint(); });
add('save-problems-long', 'save-problems', () => {
 _spState.loaded=true;_spState.loading=false;_spState.error=null;
 _spState.data={rows:[{surface:'calendar',ui_action:'Approve a caption with a longer title',operation:'review',code:'network_failure',recorded_at:'2026-10-01T10:00:00Z',attempts:3,page:'staff_page',staff_role:'admin',detail:'Your decision has not saved. Keep your draft open and try again when the connection returns. '.repeat(3),browser:'Chrome',os:'Fixture OS',card_ref:'fixture-reference-with-an-unbroken-long-identifier-012345678901234567890123456789',app_version:'2026-10-01T10:00:00'}],total:1};_spPaint();
});
add('save-problems-many', 'save-problems', () => {
 _spState.loaded=true;_spState.loading=false;_spState.error=null;
 _spState.data={rows:Array.from({length:12},(_,i)=>({surface:'calendar',ui_action:'Approve',code:'network_failure',recorded_at:'2026-10-01T10:00:00Z',page:'staff_page',staff_role:'admin',detail:'Your decision has not saved. Try again.',card_ref:'fixture-card-'+i})),total:12};_spPaint();
});
add('save-problems-filter-actions','save-problems',tests.find(t=>t.label==='save-problems').setup,async p=>{
 const requests=[],endpoint=await p.evaluate(()=>SP_EF_URL);
 const result=await p.evaluate(()=>_spState.data);
 await p.context().route(endpoint,r=>{requests.push(JSON.parse(r.request().postData()));return r.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,result})});});
 for(const [index,label] of [[0,'Last 30 days'],[1,'Calendar'],[2,'Staff']]) {
  await p.locator('.sp-control .sv-select-trigger').nth(index).tap();
  await p.getByRole('option',{name:label,exact:true}).tap();
  await p.waitForFunction(()=>!_spState.loading);
 }
 await p.locator('[data-sp-automation]').check();await p.waitForFunction(()=>!_spState.loading);
 await p.locator('[data-sp-refresh]').tap();await p.waitForFunction(()=>!_spState.loading);
 expect(requests.length===5,'Save problems: every native filter/automation/refresh tap requests a fresh read');
 expect(requests.at(-1).days===30 && requests.at(-1).surface==='calendar' && requests.at(-1).page==='staff_page' && requests.at(-1).include_automation===true,'Save problems: native filters preserve the expected read payload');
 expect(await p.locator('.sp-table tbody tr').count()===1,'Save problems: refresh preserves the returned record');
});
add('more', 'review', null, p => p.locator('[data-kasper-more-trigger]').click());
add('tabs', 'review', null, async p => { if (!before && !desktop) await p.getByRole('button', { name: 'Tabs', exact: true }).click(); });
add('tabs-client-picker','review',null,async p=>{ if(!before&&!desktop){ await p.getByRole('button',{name:'Tabs',exact:true}).click();await p.locator('.sv-phone-change-client').click(); } else await p.locator('#svClientBadge').click();await p.locator('#svClientSearch').fill('Example'); });
add('account', 'review', null, async p => { if (!before && !desktop) { await p.locator('[data-kasper-more-trigger]').click(); await p.locator('#kasperMoreMenu .pocket-admin-account').click(); } else await p.evaluate(() => _syncviewOpenStaffAccount()); });


add('client-edit', 'clients', (data,row) => { _caState.rows=[row];_caState.selected=row.slug;_caState.loaded=true;_caState.loading=false;_caState.error=null;_caPaint(); }, p => p.locator('.ca-detail-head .cc-btn').filter({hasText:'Edit'}).click());
add('credential-history','client-credentials',null,async p => { await p.evaluate(()=>_ccOpenHistory('','phone-fixture'));await p.locator('#ccHistBody').waitFor(); });
add('credential-platform','client-credentials',null,async p => { await p.evaluate(()=>_ccOpenEdit('','kasper','phone-fixture'));await p.locator('#ccEditPlatformBtn').click(); });
add('sales-date','sales-intake',null,async p => { if(!before&&!desktop) await p.locator('[data-sv-date-trigger]').click(); });
add('sales-draft','sales-intake',null,async p => { await p.locator('[data-si=client_name]').fill('Example customer');await p.locator('[data-si=deliverables]').fill('Four useful videos each month.'); });
// The old review list's note box is gone with the old page (review page permanent since 2026-12-15): this state now
// checks that the review page is what shows (see REVIEW_PAGE below).
add('review-note','review',data => {data._expanded=true;_kasperState.items=[data];_kasperPaintReviewNow();});
add('review-lightbox','review',data => {data._expanded=true;_kasperState.items=[data];_kasperPaintReviewNow();},async p => {await p.evaluate(()=>_kasperOpenLightbox('p_phone_reviewer_fixture'));});
for (const [label,tab,state,paint] of [['credentials','client-credentials','_ccState.kasper','_ccPaintKasper'],['quiz','quiz-leads','_kqlState','_kqlPaint'],['ads','ad-performance','_kadState','_kadPaint'],['save-problems','save-problems','_spState','_spPaint']]) {
 add(label+'-loading',tab,new Function('data','row',state+'.loading=true;'+state+'.loaded=false;'+state+'.error=null;'+paint+'();'));
}
add('onboarding','onboarding',null,async p => {
 await p.context().route('**/functions/v1/onboarding-full**',r=>r.fulfill({status:200,headers:CORS,contentType:'application/json',body:JSON.stringify({submissions:[{id:'fixture-submission',slug:'phone-fixture',first_name:'Example',last_name:'customer',email:'contact@example.invalid',funnel:'standard',created_at:'2026-10-01T10:00:00Z',answers:{brand_guidelines:'https://docs.example.invalid/brand',ideal_customer:'Busy people who want sustainable routines.',pain_points:'Too many complicated plans and too little time.',desired_outcomes:'A simpler routine that fits a real working day.',process:'One practical step at a time, with clear examples.',success:'Explain useful ideas clearly and consistently.',anything_else:'Keep the tone relaxed and the pace comfortable.',photos_link:'https://images.example.invalid/examples',source_material:'https://docs.example.invalid/source',instagram_username:'@example',subtitle_style:'bold'}}]})}));
 await p.evaluate(()=>_obvRefresh());await p.locator('.obv-card').waitFor();
});
add('onboarding-detail','onboarding',null,async p => { await p.locator('.obv-card').first().click();await p.locator('.obv-back').waitFor(); });
add('onboarding-error','onboarding',null,async p => { await p.context().route('**/functions/v1/onboarding-full**',r=>r.fulfill({status:503,headers:CORS,contentType:'application/json',body:'{}'}));await p.evaluate(()=>_obvRefresh());await p.locator('.obv-empty').waitFor(); });
add('standalone-credentials','client-credentials',null,p=>p.evaluate(()=>_svOpenStaffPage('client-credentials')));
add('standalone-onboarding','onboarding',null,p=>p.evaluate(()=>_svOpenStaffPage('staff-onboarding')));

// 16 Dec 2026 (Sidney): Editors and Filming Plans are switched off, Quiz Leads and Save problems are removed, so
// Kasper's tab no longer opens them and their states are dropped here (their fixtures above stay as a record).
for (let i = tests.length - 1; i >= 0; i--) if (['editors', 'filming', 'quiz-leads', 'save-problems'].includes(tests[i].tab)) tests.splice(i, 1);

function serve() {
  const server = http.createServer((req,res) => {
    const u = new URL(req.url,'http://127.0.0.1');
    const file = path.resolve(base, '.' + decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
    if (!file.startsWith(base + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': file.endsWith('.html') ? 'text/html' : file.endsWith('.css') ? 'text/css' : 'text/javascript' });
    res.end(fs.readFileSync(file));
  });
  return new Promise(resolve => server.listen(0,'127.0.0.1',() => resolve(server)));
}
async function capture(page,label,width,theme) {
  await page.locator('.kasper-wrap').waitFor({state:'visible'});
  if(warmDesktop) {
    await page.setViewportSize({width,height:heightFor(width,arg('height'))});
    await page.waitForFunction(()=>!document.documentElement.classList.contains('pocket-admin-phone'));
  }
  // Native taps can scroll the main container. Start ordinary screen captures
  // at its top; preserve the actual position of open sheets and pickers.
  if(!(await page.locator('dialog[open], .cal-import-overlay.open, .kasper-lightbox.open, .dp-popup:visible, .kasper-more.open, #staffAccountPopover:not([hidden])').count())) {
    await page.evaluate(()=>{scrollTo({top:0,left:0,behavior:'instant'});document.getElementById('mainWrap')?.scrollTo({top:0,left:0,behavior:'instant'});});
  }
  await page.mouse.move(0,0);
  // Visible labels only, for public proof. Native controls/handlers stay intact.
  await page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) { const n = walker.currentNode; if (!n.parentElement.closest('style,script')) {const text=n.textContent.replace(/\bKasper\b/g,'Reviewer');if(text!==n.textContent)n.textContent=text;} }
    document.querySelectorAll('[aria-label],[data-tip],[title],[placeholder]').forEach(n => { for (const attr of ['aria-label','data-tip','title','placeholder']) if (n.hasAttribute(attr)) n.setAttribute(attr,n.getAttribute(attr).replace(/\bKasper\b/g,'Reviewer')); });
    document.querySelectorAll('#kasperContent video').forEach(video => { video.pause();video.poster='https://images.example.invalid/phone.png'; });
    // Preserve phone menu/editor focus: blurring to body before keyboard
    // actions produces an artificial Escape failure outside the dialog.
    if (!window.matchMedia('(max-width: 767px)').matches) document.activeElement?.blur();
  });
  await page.evaluate(() => document.fonts.ready);
  // Public-label substitution schedules the native header fit on animation
  // frames. Measure its settled geometry, as the PNG capture does, rather
  // than fingerprinting the old label's temporarily retained pill width.
  await page.evaluate(() => new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  if(!before && !desktop && ['clients-list-menu','clients-search-menu','clients-loading'].includes(label)) {
    const heading=await page.locator('.pocket-admin-heading').boundingBox();
    expect(heading && heading.y>=0 && heading.height>=40 && heading.y+heading.height<=heightFor(width,arg('height')),label+': settled capture keeps the native phone heading fully visible');
    expect(await page.locator('.pocket-admin-heading h1').innerText()==='Clients',label+': native heading identifies the Clients screen');
    for(const selector of ['#caSearch','#caAllBtn','#caNewBtn']) expect(await page.locator(selector).isVisible(),label+': header control remains visible '+selector);
  }
  const metrics = await page.evaluate(() => {
    const visible = n => n.checkVisibility({ checkVisibilityCSS: true }) && n.getBoundingClientRect().height > 0;
    const controls = [...document.querySelectorAll('button,a[href],[role=button],[role=option],summary,input:not([type=hidden]),select,textarea')].filter(visible).filter(n => !(n.getBoundingClientRect().width <= 1 && getComputedStyle(n).opacity === '0')).map(n => { const target = n.matches('input[type=radio],input[type=checkbox]') ? n.closest('label') || n : n; const r = target.getBoundingClientRect(); return { name: (n.id || n.className || n.tagName).toString().slice(0,90), w:r.width,h:r.height }; });
    const fields = [...document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]),textarea,select,[contenteditable=true]')].filter(visible).map(n => parseFloat(getComputedStyle(n).fontSize));
    const heading=document.querySelector('.pocket-admin-heading');
    const headingAncestors=[];
    for(let node=heading;node;node=node.parentElement){const r=node.getBoundingClientRect();headingAncestors.push({tag:node.tagName,id:node.id,className:node.className,y:r.y,height:r.height,scrollTop:node.scrollTop});}
    const rgb=value=>value.match(/[\d.]+/g).map(Number);
    const luminance=c=>c.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    const clientsSupporting=[...document.querySelectorAll('.ca-field dt,.ca-field dt label,.ca-empty,.ca-mgr-count,.ca-mgr-foot,.ca-drop-head>span,.ca-opt-sub,.ca-row-sub,.ca-fold-tag,.ca-prov,.ca-hist-when,.ca-status,.ca-land-label,.ca-hs-band .cb-lead,.cn-label,.cn-lead,.cn-hint,.cn-opt,.cn-dialog .sv-select-trigger,.cn-dialog .sv-select-option,#caOnboarding .cb-lead,#caOnboarding .cb-res-sub,#caOnboarding .cb-step-sub,#caOnboarding .cb-badge,#caOnboarding .cb-pill,#caOnboarding .cb-form-label,#caOnboarding .cb-res-group h5,#caOnboarding .cb-summary')].filter(visible).map(node=>{
      let background=[255,255,255,1];
      for(let parent=node;parent;parent=parent.parentElement){const color=rgb(getComputedStyle(parent).backgroundColor);if(color.length===3||color[3]===1){background=color;break;}}
      const style=getComputedStyle(node),foreground=luminance(rgb(style.color)),back=luminance(background);
      return {className:node.className||node.tagName,font:parseFloat(style.fontSize),contrast:(Math.max(foreground,back)+.05)/(Math.min(foreground,back)+.05)};
    });
    return { width:innerWidth, scrollWidth:document.documentElement.scrollWidth,controls,fields,scrollY,headingAncestors,clientsSupporting };
  });
  if (!before && !desktop) {
    const surface=await phoneRules.activeSurface(page);
    const geometry=await phoneRules.inspect(page,surface);
    expect(!geometry.overlaps.length,label+': controls overlap '+JSON.stringify(geometry.overlaps));
    expect(!geometry.misalignedActions.length,label+': caption actions detached or misaligned '+JSON.stringify(geometry.misalignedActions));
    if(surface!=='body')await phoneRules.scrollLock(page,surface);
    expect(metrics.scrollWidth <= width + 1,label + ': sideways page scroll ' + metrics.scrollWidth);
    for (const c of metrics.controls) expect(c.w >= 43.5 && c.h >= 43.5,label + ': target below 44px ' + JSON.stringify(c));
    for (const f of metrics.fields) expect(f >= 16,label + ': text field below 16px');
    for (const text of metrics.clientsSupporting) expect(text.font>=13 && text.contrast>=4.5,label+': Clients supporting text is readable '+JSON.stringify(text));
  }
  rows.push({ label,width,theme,...metrics });
  if (out) {
    if(desktop) {
      const styles=await page.evaluate(()=>[...document.querySelectorAll('body *')].map(n=>{const r=n.getBoundingClientRect(),s=getComputedStyle(n);return [n.tagName,[...s].sort().map(k=>k+':'+s.getPropertyValue(k).replaceAll(location.origin,'__LOCAL_ORIGIN__')).join(';'),Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)].join('|');}).join('\n'));
      rows[rows.length-1].styleHash=require('node:crypto').createHash('sha256').update(styles).digest('hex');
      if(process.argv.includes('--dump-styles')) {
        fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,label+'-'+theme+'-'+width+'-styles.txt'),styles);
        const elements=await page.evaluate(()=>[...document.querySelectorAll('body *')].map(node=>({tag:node.tagName,id:node.id,className:node.getAttribute('class')})));
        fs.writeFileSync(path.join(out,label+'-'+theme+'-'+width+'-elements.json'),JSON.stringify(elements));
      }
    }
    fs.mkdirSync(out,{recursive:true});
    const overlay = await page.locator('dialog[open], .cn-dialog, .cal-import-overlay.open, .kasper-lightbox.open, .dp-popup, .kasper-more.open, #staffAccountPopover:not([hidden]), .ca-scrim').count();
    if(!desktop && !overlay) await page.screenshot({path:path.join(out,label+'-'+theme+'-'+width+'-viewport.png'),fullPage:false,animations:'disabled'});
    // Chrome mobile fullPage clips short pages in the emulator. Use the real
    // viewport for those; expand only when there is content below it.
    const longPage=await page.evaluate(()=>Math.max(document.documentElement.scrollHeight,document.body.scrollHeight)>innerHeight+1);
    const png=await require('../../../qa/client-phone/native-captures').capture(page,{path:path.join(out,label+'-'+theme+'-'+width+'.png'),fullPage:!overlay&&longPage,animations:'disabled'});
    if(!desktop && !overlay) expect(png.readUInt32BE(16)===width && png.readUInt32BE(20)>=heightFor(width,arg('height')),label+': ordinary phone capture retains its full viewport dimensions');

  }
}
async function open(browser,origin,width,theme) {
  const ctx = await browser.newContext({ viewport:warmDesktop?{width:393,height:852}:{width,height:heightFor(width,arg('height'))},isMobile:warmDesktop||width<768,hasTouch:warmDesktop||width<768,reducedMotion:'reduce',locale:'en-US',timezoneId:'America/Guatemala' });
  await ctx.route(u => !u.toString().startsWith(origin), async route => {
    const q = route.request(),u = new URL(q.url());
    const json = body => route.fulfill({ status:200,headers:CORS,contentType:'application/json',body:JSON.stringify(body) });
    if (q.method() === 'OPTIONS') return route.fulfill({ status:204,headers:CORS,body:'' });
    if (u.hostname === 'images.example.invalid') return route.fulfill({ status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><rect width="1080" height="1350" fill="#e6ddf5"/><circle cx="720" cy="400" r="220" fill="#c8b6e9"/><path d="M0 1000Q450 600 1080 1100V1350H0Z" fill="#9580b8"/></svg>' });
    if (u.pathname.endsWith('/analytics-read')) return json({ ok:true,principal:'staff',clients:[profile] });
    if (u.pathname.endsWith('/client-credentials')) return json({ ok:true,credentials:[],clients:[{slug:profile.slug,name:profile.display_name}],history:[] });
    if (u.pathname.endsWith('/client-profile-write')) return json({ ok:true,sheet_configured:true,row:profile });
    if (u.pathname.endsWith('/filming-plans')) return json({ok:true,plans:[]});
    if (u.pathname.endsWith('/syncview_runtime_flags') && u.search.includes('pto_enabled')) return json([{ key:'pto_enabled',value:{mode:'on'} }]);
    // The Messages states below prove the replies view the page keeps until
    // production-comments gains the inbox; answer `inbox` as that function
    // does today, so the page falls back to it (326-core-messages-inbox).
    // The page reads the inbox list with GET ?action=inbox first; a function without the inbox answers a GET with
    // 405, as the deployed one does, and the page then sends the same read once as POST (answered just below).
    if (u.pathname.endsWith('/production-comments') && q.method() === 'GET' && u.searchParams.get('action') === 'inbox') return route.fulfill({ status:405,headers:CORS,contentType:'application/json',body:JSON.stringify({ ok:false,error:'method_not_allowed' }) });
    if (u.pathname.endsWith('/production-comments') && /"action":"inbox/.test(q.postData() || '')) return route.fulfill({ status:400,headers:CORS,contentType:'application/json',body:JSON.stringify({ ok:false,error:'invalid_deliverable_id' }) });
    if (/\/rest\/v1\//.test(u.pathname)) return json([]);
    if (/\/functions\/|\/webhook\//.test(u.pathname)) return json({ ok:true,applications:[],leads:[],rows:[],daily:[],editors:[],submissions:[],pending_requests:[],admin_members:[] });
    return route.abort(); // Fonts/CDNs/images never escape the fixture.
  });
  await require('../../../test/fixtures/analytics-shown.js').analyticsShown(ctx);   // the Overview action opens Analytics only while it is shown (hidden by default; staff then land on the Calendar)
  await ctx.route('**/*',r => {
    if(r.request().resourceType()==='image' && !new URL(r.request().url()).pathname.startsWith('/nav-icons/')) return r.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><rect width="1080" height="1350" fill="#e6ddf5"/><circle cx="720" cy="400" r="220" fill="#c8b6e9"/><path d="M0 1000Q450 600 1080 1100V1350H0Z" fill="#9580b8"/></svg>'});
    if(r.request().resourceType()==='media') return r.abort();
    return r.fallback();
  });
  if(desktop) await ctx.addInitScript(() => {
    // These are deliberately seeded snapshots. Foregrounding another proof
    // window must not replace their data with the empty background transport.
    window.addEventListener('focus',e=>{if(e.target===window)e.stopImmediatePropagation();},true);
    window.addEventListener('pageshow',e=>e.stopImmediatePropagation(),true);
    document.addEventListener('visibilitychange',e=>e.stopImmediatePropagation(),true);
  });
  await seedStaffGate(ctx);
  await ctx.addInitScript(() => { const NativeDate = Date; const stamp = NativeDate.parse('2026-10-05T14:00:00Z'); window.Date = class extends NativeDate { constructor(...args) { super(...(args.length ? args : [stamp])); } static now() { return stamp; } }; });
  await ctx.addInitScript(t => { sessionStorage.setItem('syncview_kasper_unlocked','ok');localStorage.setItem('syncview_theme',t); },theme);
  if (process.env.POCKET_FONT_DIR) {
    const css = [400,500,600,700,800].map(w => "@font-face{font-family:'Plus Jakarta Sans';font-weight:"+w+";src:url(data:font/ttf;base64,"+fs.readFileSync(path.join(process.env.POCKET_FONT_DIR,'plus-jakarta-'+w+'.ttf')).toString('base64')+") format('truetype');font-display:block}").join('\n');
    await ctx.route('https://fonts.googleapis.com/**',r => r.fulfill({status:200,contentType:'text/css',body:css}));
  }
  const page = await ctx.newPage();
  require('../../../qa/client-phone/native-captures').prepareCaptures(page);
  // OPEN_REPAIRS 675: 15 s, not 5. Every bare wait in this suite inherits this default, and in a busy CI lane one
  // 5 s wait for an error state ran out once (#2527, quiz-refresh-actions at 430) though the page was right. A longer
  // wait only costs time when something is missing, so a real failure still fails, just later.
  page.setDefaultTimeout(15000);
  const errors = []; page.on('pageerror',e => errors.push(e.message));
  await page.goto(origin+'/#kasper',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => typeof _kasperGotoTab === 'function');
  await page.waitForTimeout(1200);
  // Same freeze as the desktop gate: a running placeholder pulse must not
  // masquerade as a computed-style change between identical product pages.
  await page.addStyleTag({content:'*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}'});
  if(chartSource) { await page.addScriptTag({content:chartSource});await page.evaluate(()=>{Chart.defaults.animation=false;}); }
  await page.evaluate(() => {
    WL_CLIENT_NAMES.splice(0,WL_CLIENT_NAMES.length,'Example workspace');
    WL_CLIENT_CANONICAL.clear(); WL_CLIENT_CANONICAL.set('phone-fixture','Example workspace');
    _ptoStoreFlagValue({ mode:'on' });
    document.getElementById('content').innerHTML = renderKasperView(); mountKasperView();
  });
  return {ctx,page,errors};
}
async function measureSaveProblemsLoading(page) {
 return page.locator('#spBody .cal-loader').evaluate(el=>({height:el.getBoundingClientRect().height,label:el.getAttribute('aria-label'),calendarCards:[...el.querySelectorAll('.cal-skeleton-card')].filter(card=>card.checkVisibility({checkVisibilityCSS:true})).length}));
}
async function measureUtilityReadability(page) {
 return page.locator('#kasperContent').evaluate(root=>{
  const visible=node=>node.checkVisibility({checkVisibilityCSS:true});
  const buttons=[...root.querySelectorAll('.kad-refresh,.kql-refresh')].filter(visible).map(node=>{
   const box=node.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(node);
   const text=range.getBoundingClientRect();
   return {label:node.textContent.trim(),textFits:text.left>=box.left+7 && text.right<=box.right-7 && node.scrollWidth<=node.clientWidth+1};
  });
  const textMetrics=node=>{
   const rgb=value=>value.match(/[\d.]+/g).map(Number);
   const luminance=c=>c.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
   let bg=[255,255,255,1];
   for(let parent=node;parent;parent=parent.parentElement) {const c=rgb(getComputedStyle(parent).backgroundColor);if(c.length===3||c[3]===1){bg=c;break;}}
   const style=getComputedStyle(node),fg=luminance(rgb(style.color)),back=luminance(bg);
   return {contrast:(Math.max(fg,back)+.05)/(Math.min(fg,back)+.05),font:parseFloat(style.fontSize)};
  };
  const description=root.querySelector('.kad-card-sub');
  const supporting=[...root.querySelectorAll('.kad-stat-label,.kad-stat-sub,.kad-section-sub')].filter(visible).map(textMetrics);
  const nestedEmpty=[...root.querySelectorAll('#kadBody .kad-card > .kasper-empty')].filter(visible).map(node=>node.getBoundingClientRect().height);
  const loader=root.querySelector('#kadBody .cal-loader,#kqlBody .cal-loader');
  const quizRefresh=root.querySelector('.kql-card-head .kql-refresh'),quizSearch=root.querySelector('.kql-search');
  const quizControlGap=quizRefresh&&quizSearch?quizSearch.getBoundingClientRect().top-quizRefresh.getBoundingClientRect().bottom:null;
  return {buttons,description:description&&visible(description)?textMetrics(description):{contrast:null,font:null},supporting,nestedEmpty,quizControlGap,loader:loader?{height:loader.getBoundingClientRect().height,label:loader.getAttribute('aria-label'),calendarCards:[...loader.querySelectorAll('.cal-skeleton-card')].filter(visible).length}:null};
 });
}
async function verifyAdsChart(page,width,theme) {
 await page.locator('.pocket-admin-chart-legend').waitFor({state:'visible'});
 const snapshot=()=>page.evaluate(()=>({
  version:Chart.version,display:_kadState.chart.options.plugins.legend.display,
  labels:_kadState.chart.data.labels,values:_kadState.chart.data.datasets.map(dataset=>dataset.data),
  expectedLabels:_kadState.rows.map(row=>row.date),expectedValues:[_kadState.rows.map(row=>Number(row.spend||0)),_kadState.rows.map(row=>Number(row.bookings_all||0))],
  axes:Object.values(_kadState.chart.scales).map(scale=>({color:scale.options.ticks.color,font:scale.options.ticks.font.size})),
  wanted:_svCss('--text-secondary'),date:_kadState.chart.scales.x.ticks[0].label,
  calendarDates:['2026-10-01','2026-03-08','2026-12-31'].map(label=>_kadState.chart.options.scales.x.ticks.callback.call({getLabelForValue:()=>label},0)),
  visible:[0,1].map(index=>_kadState.chart.isDatasetVisible(index))
 }));
 try {
 const first=await snapshot();
 expect(first.version==='4.4.0' && !first.display,'Ads: actual production Chart.js and phone-owned accessible legend');
 expect(JSON.stringify(first.labels)===JSON.stringify(first.expectedLabels) && JSON.stringify(first.values)===JSON.stringify(first.expectedValues),'Ads: phone presentation preserves every native chart date/value');
 expect(first.axes.every(axis=>axis.font>=12 && axis.color===first.wanted) && first.date==='Oct 1','Ads: readable theme-colored axes and short phone dates');
 expect(JSON.stringify(first.calendarDates)===JSON.stringify(['Oct 1','Mar 8','Dec 31']),'Ads: ISO calendar dates keep their day west of UTC, including DST and year-end dates');
 const legend=page.locator('.pocket-admin-chart-legend');
 const bookings=legend.getByRole('button',{name:'Bookings',exact:true}),spend=legend.getByRole('button',{name:'Spend',exact:true});
 await bookings.tap();expect(await bookings.getAttribute('aria-pressed')==='false' && (await snapshot()).visible[1]===false,'Ads: Bookings tap invokes the native series toggle');
 await bookings.tap();
 await spend.focus();await spend.press('Enter');expect((await snapshot()).visible[0]===false,'Ads: legend works with Enter');
 await spend.press('Space');expect((await snapshot()).visible.every(Boolean),'Ads: Space restores the native series');
 const other=theme==='dark'?'light':'dark';
 await page.evaluate(theme=>document.documentElement.setAttribute('data-theme',theme),other);
 await page.waitForFunction(()=>_kadState.chart.options.scales.y.ticks.color===_svCss('--text-secondary'));
 expect(await spend.evaluate(node=>node===document.activeElement),'Ads: theme refresh preserves legend keyboard focus');
 await page.evaluate(theme=>document.documentElement.setAttribute('data-theme',theme),theme);
 await page.waitForFunction(()=>_kadState.chart.options.scales.y.ticks.color===_svCss('--text-secondary'));
 await page.setViewportSize({width:1280,height:844});
 await page.waitForFunction(()=>!document.documentElement.classList.contains('pocket-admin-phone'));
 const desktopState=await page.evaluate(()=>({legend:document.querySelectorAll('.pocket-admin-chart-legend').length,display:_kadState.chart.options.plugins.legend.display,color:_kadState.chart.options.scales.y.ticks.color,family:_kadState.chart.options.scales.y.ticks.font?.family||Chart.defaults.font.family,date:_kadState.chart.scales.x.ticks[0].label,defaultColor:Chart.defaults.color,defaultFamily:Chart.defaults.font.family,role:_kadState.chart.canvas.getAttribute('role'),label:_kadState.chart.canvas.getAttribute('aria-label')}));
 expect(!desktopState.legend && desktopState.display && desktopState.color===desktopState.defaultColor && desktopState.family===desktopState.defaultFamily && desktopState.date===first.labels[0] && desktopState.role===null && desktopState.label===null,'Ads: desktop crossing restores original native chart options, dates and attributes '+JSON.stringify(desktopState));
 await page.setViewportSize({width,height:heightFor(width,arg('height'))});
 await page.locator('.pocket-admin-chart-legend').waitFor({state:'visible'});
 expect(JSON.stringify((await snapshot()).values)===JSON.stringify(first.values),'Ads: crossing back keeps native chart data');
 chartStates++;
 } finally {
  await page.setViewportSize({width,height:heightFor(width,arg('height'))});
  await page.evaluate(theme=>{document.documentElement.setAttribute('data-theme',theme);if(_kadState.chart?.canvas?.isConnected){for(const index of [0,1])_kadState.chart.setDatasetVisibility(index,true);_kadState.chart.update('none');}},theme);
 }
}
async function runMain() {
  if (process.argv.includes('--list')) {
    console.log(JSON.stringify(tests.map(t=>({name:t.label,tab:t.tab,lane:'admin'})),null,2));
    return;
  }
  if(tests.some(t=>t.tab==='ad-performance' && selected(t))) chartSource=await loadChartSource();
  const server = await serve(); const origin = 'http://127.0.0.1:'+server.address().port;
  const browser = await chromium.launch({headless:!process.argv.includes('--headed')});
  try {
    for (const width of widths) for (const theme of themes) {
      const {ctx,page,errors} = await open(browser,origin,width,theme);
      try {
        for (const t of tests.filter(t => selected(t) && (!desktop || (exactStates && ['clients','ad-performance'].includes(t.tab)) || ['review-empty','review-open','review-single','messages','editors','filming','time-off','sales-intake','hiring-detail','onboarding','onboarding-detail','credentials','client-detail','quiz-detail','ads','save-problems','credential-add','account'].includes(t.label)))) {
          try {
            await page.evaluate(tab => {
              hideToast(); // A preceding fictional save is not this state's status.
              document.activeElement?.blur(); _syncviewCloseStaffAccount(); _kasperSetMoreOpen(false,false,false);
              _cnClose(true); // A New client dialog must not leak into the next native state.
              document.querySelector('dialog.pocket-admin-tabs')?.dispatchEvent(new Event('cancel',{cancelable:true}));
              _ccCloseModal();
              document.getElementById('ccEditClose')?.click();
              document.getElementById('ccHistClose')?.click();
              document.getElementById('ccObClose')?.click();
              _kasperCloseLightbox();
              document.querySelector('.dp-popup .dp-close')?.click();
              document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
              if(currentNav !== 'kasper') navTo('kasper');
              _kasperState.items = []; _kasperState.replies = []; _kasperState.saveAlerts = []; _kasperState.error = '';
              _kasperState.lastLoaded = Date.now(); _kasperState.loading = false;
              _ptoStoreFlagValue({ mode:'on' }); // Each fictional state uses the declared enabled flag, including after background refresh.
              _kasperState.editorsData = { editors:[] }; _kasperState.filmingData = { rows:[] };
              if(tab==='save-problems') { _spState.days=7;_spState.screen='';_spState.page='';_spState.automation=false; }
              _kasperGotoTab(tab);
              // Ad Performance is parked as a subtab (Sidney, 5 Dec) but its code is kept, so open it the way the tab does.
              if (tab === 'ad-performance' && _kasperState.tab !== tab) { _kasperState.tab = tab; _kasperRenderTab(); }
            },t.tab);
            await page.waitForTimeout(250);
            const nativeTab = await page.evaluate(() => _kasperState.tab);
            if (nativeTab !== t.tab) throw new Error('Native tab mismatch: wanted '+t.tab+', got '+nativeTab);
            // Opening the Clients tab after a state that left the list unloaded (clients-error) starts the tab's own
            // list read; its answer must land before this state's fixture rows, or it replaces them.
            if (t.setup && t.tab === 'clients') await page.waitForFunction(() => !_caState.loading && !_caState.managersLoading);
            if (t.setup) {
              const source = t.setup.toString();
              await page.evaluate(({source,item,profile}) => new Function('data','row','return ('+source+')(data,row)')(item,profile),{source,item:JSON.parse(JSON.stringify(item)),profile});
            }
            if (t.action) await t.action(page);
            if (t.label === 'filming-empty') {
              await page.getByText('No filming plans yet.',{exact:false}).waitFor();
              expect(!(await page.locator('#kasperContent').innerText()).includes('Invalid filming plans response'),'Filming empty must be a successful empty response');
            }
            if (!before && !desktop) {
              await page.waitForTimeout(50);
              if(t.tab==='clients' && await page.locator('#caNewBtn').count()) {
                expect(await page.locator('#caNewBtn span').isVisible(),t.label+': New client has a visible label, including outside the empty state');
              }
              if(['clients-empty','clients-archived-empty'].includes(t.label)) {
                const lead=page.locator('.ca-land-lead');
                const expected=t.label==='clients-empty'?'No clients yet. Choose New client to add the first one.':'No active clients. Open All clients and choose Show archived.';
                expect(await lead.innerText()===expected,t.label+': empty guidance points to an available native action');
                await page.setViewportSize({width:1440,height:900});
                await page.waitForFunction(()=>!document.documentElement.classList.contains('pocket-admin-phone'));
                expect(await lead.innerText()==='0 clients. Search above, or open All clients.',t.label+': desktop crossing restores the original guidance');
                await page.setViewportSize({width,height:heightFor(width,arg('height'))});
                await page.waitForFunction(()=>document.documentElement.classList.contains('pocket-admin-phone'));
                expect(await lead.innerText()===expected,t.label+': phone guidance returns without navigating or changing rows');
                if(t.label==='clients-archived-empty') {
                  await page.locator('#caAllBtn').tap();await page.locator('#caDrop .ca-link').tap();
                  expect(await page.locator('#caDrop .ca-row.is-archived').count()===1,t.label+': named actions reveal the archived fixture');
                  await page.locator('#caDrop .ca-iconbtn').tap();
                }
              }
              if (['ad-performance','quiz-leads'].includes(t.tab)) {
                if(t.label==='ads-empty' || t.label==='quiz-empty') {
                  const selector=t.tab==='ad-performance'?'#kadBody':'#kqlBody';
                  const copy=t.label==='ads-empty'?'Ad results update twice daily. Check back after the next update.':'New quiz submissions will appear here.';
                  expect((await page.locator(selector+' > .kasper-empty .kasper-empty-sub').innerText())===copy,t.label+': plain phone empty copy explains the next useful state');
                  await page.setViewportSize({width:1280,height:844});
                  await page.waitForFunction(()=>!document.documentElement.classList.contains('pocket-admin-phone'));
                  expect((await page.locator(selector+' > .kasper-empty .kasper-empty-sub').innerText())===(t.label==='ads-empty'?'The n8n pull writes here twice a day — check back after the next run.':'Submissions from /quiz will show up here once the funnel is live.'),t.label+': desktop crossing restores original empty copy');
                  await page.setViewportSize({width,height:heightFor(width,arg('height'))});
                  await page.waitForFunction(()=>document.documentElement.classList.contains('pocket-admin-phone'));
                }
                if(t.label.endsWith('-error')) expect(await page.getByText(t.tab==='ad-performance'?'Could not load ad performance':'Could not load quiz leads',{exact:true}).count()===1,t.label+': native error fixture renders an error, not cached/empty data');
                const utility=await measureUtilityReadability(page);
                expect(utility.buttons.length>0 && utility.buttons.every(button=>button.textFits),t.label+': Refresh/retry labels fit inside their buttons with visible padding '+JSON.stringify(utility.buttons));
                if(t.tab==='ad-performance') expect(utility.description.font>=13 && utility.description.contrast>=4.5,t.label+': supporting description is readable '+JSON.stringify(utility.description));
                if(t.tab==='ad-performance') {
                  expect(utility.supporting.every(text=>text.font>=13 && text.contrast>=4.5),t.label+': metric/section captions are readable '+JSON.stringify(utility.supporting));
                  expect(utility.nestedEmpty.every(height=>height<=120),t.label+': empty sections are compact instead of nested full-page empty panels '+JSON.stringify(utility.nestedEmpty));
                }
                if(t.tab==='quiz-leads') expect(utility.quizControlGap>=8 && utility.quizControlGap<=24,t.label+': related Refresh/search controls have a deliberate compact gap '+utility.quizControlGap);
                if(t.label.endsWith('-loading')) expect(utility.loader?.height<=210 && utility.loader.label===(t.tab==='ad-performance'?'Loading ad performance':'Loading quiz leads') && !utility.loader.calendarCards,t.label+': compact labelled utility loader has no painted Calendar media/action placeholders '+JSON.stringify(utility.loader));
                if(t.label==='ads') await verifyAdsChart(page,width,theme);
              }
              if(t.label==='save-problems-loading') {
                const loader=await measureSaveProblemsLoading(page);
                expect(loader.height<=210 && loader.label==='Loading save problems' && !loader.calendarCards,'Save problems: a compact labelled loader never presents Calendar media/action placeholders');
              }
              if (t.label === 'save-problems' || t.label === 'save-problems-long' || t.label === 'save-problems-many') {
                const filters=await page.locator('.sp-control .sv-select-trigger').evaluateAll(nodes=>nodes.map(node=>{const r=node.getBoundingClientRect();return {left:r.left,width:r.width};}));
                expect(filters.length===3 && Math.max(...filters.map(r=>r.left))-Math.min(...filters.map(r=>r.left))<1 && Math.max(...filters.map(r=>r.width))-Math.min(...filters.map(r=>r.width))<1,'Save problems: all three filters align and have equal width');
                const cards = await page.locator('.sp-table tbody tr').evaluateAll(rows=>rows.map(row=>{
                  const box=row.getBoundingClientRect(),error=row.children[5].getBoundingClientRect(),message=row.children[6].getBoundingClientRect();
                  return {fits:row.scrollWidth<=row.clientWidth+1 && [...row.children].every(cell=>{const r=cell.getBoundingClientRect();return r.left>=box.left && r.right<=box.right && cell.scrollWidth<=cell.clientWidth+1;}),errorFirst:error.top<=message.top && message.bottom<=row.children[0].getBoundingClientRect().top+1,labels:[...row.children].map(cell=>getComputedStyle(cell,'::before').content)};
                }));
                expect(cards.length===(t.label==='save-problems-many'?12:1),'Save problems: every fixture row is present');
                expect(cards.every(card=>card.fits),'Save problems: all fields fit without sideways scrolling, including long identifiers');
                expect(cards.every(card=>card.errorFirst),'Save problems: error and recovery message lead each record');
                expect(cards.every(card=>card.labels.every(label=>label!=='none'&&label!=='normal')),'Save problems: every value has a visible field label');
              }
              const dashboard = ['review','replies'].includes(t.tab) && !t.label.startsWith('staff-');
              expect(await page.locator('.kasper-subtabs:visible').count() === (dashboard ? 1 : 0), t.label+': reviewer navigation belongs only to dashboard');
              if (dashboard) {
                // Since 2026-12-15 Kasper's review page is permanent: its one header shows Review and Messages (Filming Plans
                // moves into More, which a phone reaches from the header), so the bar is two equal columns.
                const segments=await page.locator('.kasper-subtabs > .kasper-primary-tab:visible').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {top:r.top,width:r.width};}));
                expect(segments.length===2 && Math.max(...segments.map(s=>s.width))-Math.min(...segments.map(s=>s.width))<1 && Math.max(...segments.map(s=>s.top))-Math.min(...segments.map(s=>s.top))<1,t.label+': reviewer segments fill two equal columns on every view ('+JSON.stringify(segments)+')');
              }
              const header = await page.locator('.pocket-admin-heading').evaluate(el => ({ tabs:!!el.querySelector('button[aria-haspopup="dialog"] svg path[d="m5 7 5 5 5-5"]'),dots:[...el.querySelectorAll('.pocket-admin-more-icon circle,.pocket-admin-heading-actions > .pocket-admin-account circle')].map(n=>n.getAttribute('r')) }));
              expect(header.tabs && header.dots.length===3 && header.dots.every(r=>r==='1.7'), t.label+': approved Calendar header icons');
              // REVIEW_PAGE: since 2026-12-15 the review page is permanent on Kasper's tab, so every state that puts cards in
              // the queue shows it (one card on stage, its own Finish reviewing), never the old list and its buttons.
              if (['review-open','review-finish-ready','review-note','review-queue','review-single'].includes(t.label)) {
                const rp = await page.evaluate(() => { const h=document.getElementById('svReviewStage'); const r=h&&h.shadowRoot; const vis=el=>!!el&&el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden'; return { stage: !!(h&&!h.hidden&&vis(h)), parts: r ? r.querySelectorAll('#stepper > *, .pn').length : 0, finish: !!(r && [...r.querySelectorAll('button')].some(b=>/Finish reviewing/.test(b.textContent))), old: [...document.querySelectorAll('.kcard, .kcard-done-btn, .cal-review-textarea')].some(vis) }; });
                expect(rp.stage && rp.parts > 0, t.label+': the review page shows the card ('+JSON.stringify(rp)+')');
                expect(rp.finish, t.label+': the review page has its Finish reviewing button');
                expect(!rp.old, t.label+': the old review list and its buttons are not on screen');
              }
              if (t.label==='credentials' || t.label==='credentials-masked') {
                expect(await page.locator('.cc-secret code').textContent()===(t.label==='credentials'?'No password saved':'••••••'),'Credentials: absent and hidden values have clear, distinct labels');
                const tops=await page.locator('.cc-card-head .cc-actions button').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().top));
                expect(tops.length===2 && Math.max(...tops)-Math.min(...tops)<1,'Credentials: History and Add share one row');
                const toolbar=await page.locator('.cc-topbar .cc-actions button').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().top));
                expect(toolbar.length===3 && Math.max(...toolbar)-Math.min(...toolbar)<1,'Credentials: Refresh, Import and Add fit one row');
              }
              if (t.label==='hiring') {
                expect(await page.locator('.hp-detail:visible').count()===0,'Hiring hides unselected detail panel');
                for (const filter of ['.hp-filters','.hp-roles']) {
                  const tops=await page.locator(filter+' button').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().top));
                  expect(Math.max(...tops)-Math.min(...tops)<1,'Hiring filters stay in one horizontally scrollable row');
                  const scroll=await page.locator(filter).evaluate(n=>{const style=getComputedStyle(n);n.scrollLeft=40;const result={hidden:style.scrollbarWidth==='none',overflow:style.overflowX,overflows:n.scrollWidth>n.clientWidth,moved:n.scrollLeft>0};n.scrollLeft=0;return result;});
                  expect(scroll.hidden && scroll.overflow==='auto' && (!scroll.overflows || scroll.moved),'Hiring hides the scrollbar without disabling chip scrolling');
                }
              }
              if (t.label==='messages') {
                const badge=await page.locator('.kasper-replies-newfrom').evaluate(n=>{const range=document.createRange();range.selectNodeContents(n);return {text:n.textContent,nowrap:getComputedStyle(n).whiteSpace,lines:range.getClientRects().length};});
                expect(badge.text==='New' && badge.nowrap==='nowrap' && badge.lines===1,'Messages badge stays short and on one line');
                const text=await page.locator('.kasper-replies-title').evaluate(n=>({height:n.getBoundingClientRect().height,line:parseFloat(getComputedStyle(n).lineHeight),whiteSpace:getComputedStyle(n).whiteSpace}));
                expect(text.whiteSpace==='normal' && text.height>text.line && text.height<=text.line*2+1,'Messages title wraps to two lines');
                const toggle=page.getByRole('switch',{name:'Only new',exact:true});
                expect(await toggle.getAttribute('aria-checked')==='false','Only-new toggle starts off while all messages are shown');
                expect(await page.locator('.kasper-replies-thread').evaluate(n=>n.firstElementChild.matches('.pocket-admin-new-toggle') && Math.abs(n.firstElementChild.getBoundingClientRect().left-n.getBoundingClientRect().left)<1),'Only-new toggle sits at the top edge of the message list');
                expect(await page.locator('.kasper-replies-thread .cal-review-comment').count()===3,'All messages includes the older conversation');
                await toggle.click();
                expect(await toggle.getAttribute('aria-checked')==='true' && await page.locator('.kasper-replies-thread .cal-review-comment').count()===2,'Only-new toggle invokes the native filter and retains its unread conversation');
                await toggle.click();
                expect(await toggle.getAttribute('aria-checked')==='false' && await page.locator('.kasper-replies-thread .cal-review-comment').count()===3,'Turning off Only-new restores all messages');
              }
            }
            await capture(page,t.label,width,theme);
            if(t.label==='clients-loading') {
              if(!before&&!desktop) {
                await page.locator('.pocket-admin-heading button[aria-haspopup=dialog]').tap();
                expect(await page.locator('dialog[open]').isVisible(),'Clients: Tabs remain usable during the native pending initial read');
                await page.keyboard.press('Escape');
              }
              page.__releaseClientsLoad();
              await page.waitForFunction(()=>_caState.loaded&&!_caState.loading);
              expect(await page.locator('#caSearch').isVisible()&&await page.locator('#caAllBtn').isVisible()&&await page.locator('#caNewBtn').isVisible(),'Clients: initial read completion preserves every shell action');
              if(!before&&!desktop)expect(await page.locator('.pocket-admin-heading h1').innerText()==='Clients','Clients: pending-to-loaded transition retains its native heading');
            }
            if(!before && !desktop && t.label==='clients-create-manager-menu') {
              await page.keyboard.press('Escape');
              expect(await page.locator('.cn-dialog').isVisible() && await page.locator('#cnManagerBtn').getAttribute('aria-expanded')==='false','Clients: first Escape closes only the manager picker');
              expect(await page.locator('#cnManagerBtn').evaluate(n=>n===document.activeElement),'Clients: closing the picker returns focus to its trigger');
              await page.keyboard.press('ArrowDown');await page.keyboard.press('End');await page.keyboard.press('Enter');
              expect(await page.locator('#cnManager').inputValue()==='fixture-manager-two' && await page.evaluate(()=>_cnState.manager)==='fixture-manager-two','Clients: keyboard selection updates the native manager state');
              await page.setViewportSize({width:1440,height:900});
              await page.waitForFunction(()=>!!document.querySelector('select#cnManager'));
              expect(await page.locator('select#cnManager').count()===1 && await page.locator('#cnManager').inputValue()==='fixture-manager-two','Clients: desktop restores the native select and selected manager');
              await page.setViewportSize({width,height:heightFor(width,arg('height'))});
              await page.locator('#cnManagerBtn').waitFor();
              expect(await page.locator('#cnManagerBtn').count()===1 && await page.locator('#cnManager').inputValue()==='fixture-manager-two','Clients: returning to the phone retains the selected manager');
              await page.locator('#cnManagerBtn').tap();await page.locator('#cnTitle').tap();
              expect(await page.locator('#cnManagerBtn').getAttribute('aria-expanded')==='false','Clients: tapping another field dismisses the manager picker');
              await page.keyboard.press('Escape');
              // The form holds typed details (a manager is picked), so Escape asks before discarding them (owner rule 2026-10-14).
              expect(await page.locator('#confirmOverlay.active').count()===1 && await page.locator('.cn-dialog').isVisible(),'Clients: Escape on a filled-in form asks before discarding it');
              await page.keyboard.press('Escape');
              expect(await page.locator('#confirmOverlay.active').count()===0 && await page.locator('.cn-dialog').isVisible(),'Clients: Escape on the question keeps the form and its details');
              await page.keyboard.press('Escape');
              await page.locator('#confirmYes').click();
              expect(!(await page.locator('.cn-dialog').isVisible()),'Clients: the next Escape dismisses the form');
            }
            if(!before && !desktop && t.label==='clients-create-menu') {
              await page.getByRole('button',{name:'Cancel',exact:true}).tap();
              expect(!(await page.locator('.cn-dialog').isVisible()),'Clients: Cancel dismisses the native New client dialog');
              await page.locator('#caNewBtn').tap();await page.keyboard.press('Escape');
              expect(!(await page.locator('.cn-dialog').isVisible()),'Clients: Escape dismisses the native New client dialog');
            }
            if (!before && !desktop && ['review-open','messages'].includes(t.label)) {
              await page.setViewportSize({width:1280,height:844}); await page.waitForTimeout(100);
              if (t.label==='review-open') {
                // The review page (permanent since 2026-12-15) has its own Close card at the top right of the card on desktop.
                const dk = await page.evaluate(() => { const r=document.getElementById('svReviewStage')?.shadowRoot; return { close: !!(r && [...r.querySelectorAll('button')].some(b=>/^\s*Close card\s*$/.test(b.textContent))), phoneLabel: document.querySelectorAll('.pocket-admin-close-label').length }; });
                expect(dk.close && dk.phoneLabel===0,'Desktop: the review page shows its own Close card and no phone close label ('+JSON.stringify(dk)+')');
              } else {
                expect(await page.locator('.kasper-replies-showall').textContent()==='Show only new' && await page.locator('.kasper-replies-showall').getAttribute('role')===null,'Desktop restores the original message-filter text and semantics');
                expect(await page.locator('.kasper-replies-thread .cal-review-comment').count()===3,'Desktop resize retains the selected message filter');
                expect(await page.locator('.kasper-replies-newfrom').textContent()==='New from Team' && await page.locator('.kasper-replies-newfrom').getAttribute('aria-label')===null,'Desktop restores the original unread-source badge');
              }
              await page.setViewportSize({width,height:heightFor(width,arg('height'))}); await page.waitForTimeout(100);
            }
            if (!before && !desktop && t.label === 'tabs') {
              await page.keyboard.press('Escape');
              expect(await page.locator('dialog.pocket-admin-tabs').count() === 0,'Tabs Escape closes dialog');
              expect(await page.evaluate(()=>document.activeElement?.textContent.trim()==='Tabs'),'Tabs Escape returns focus');
              expect(await page.locator('header #headerNav').count() === 1,'Tabs restores original navigation');
              expect(await page.locator('header #svClientBar').count()===1,'Tabs restores original client picker');
              await page.getByRole('button',{name:'Tabs',exact:true}).click();
              await page.getByRole('button',{name:'Overview',exact:true}).click();
              await page.waitForFunction(()=>currentNav==='home');
              expect(await page.locator('html.pocket-admin-phone').count()===0,'Overview invokes the native home action');
            }
            if (!before && !desktop && t.label === 'more') {
              await page.keyboard.press('Escape');
              expect(await page.locator('.kasper-more.open').count() === 0,'More Escape closes menu');
              await page.locator('[data-kasper-more-trigger]').click();
              await page.locator('.pocket-admin-more-backdrop').click({position:{x:5,y:5}});
              expect(await page.locator('.kasper-more.open').count() === 0,'More backdrop dismisses menu');
              expect(await page.evaluate(()=>_kasperState.tab==='review'),'More backdrop preserves current page');
            }
            if (!before && !desktop && t.label === 'account') {
              await page.keyboard.press('Escape');
              expect(await page.evaluate(()=>document.activeElement?.matches('[data-kasper-more-trigger]')),'Account Escape returns focus to More');
            }
            if (!before && !desktop && t.label === 'sales-draft') {
              await page.locator('.si-actions .si-btn-ghost').click();
              expect(await page.locator('#confirmOverlay.active').count()===1,'Clear form asks first');
              await page.keyboard.press('Escape');
              expect(await page.locator('[data-si=client_name]').inputValue()==='Example customer','Saying no keeps what was typed');
              await page.setViewportSize({width:1280,height:844}); await page.waitForTimeout(100);
              expect(await page.locator('.pocket-admin-heading').count()===0,'Desktop removes phone header');
              expect(await page.locator('html.pocket-admin-phone').count()===0,'Desktop removes phone marker');
              expect(await page.locator('.kasper-subtabs .kasper-more').count()===1,'Desktop restores native More location');
              expect(await page.locator('[data-si=client_name]').inputValue()==='Example customer','Resize preserves saved draft');
              await page.setViewportSize({width,height:heightFor(width,arg('height'))});await page.waitForTimeout(100);
              await page.locator('.si-actions .si-btn-ghost').click(); await page.locator('#confirmYes').click();
              expect(await page.locator('[data-si=client_name]').inputValue()==='','Clear form clears after a yes');
            }
          } catch (e) { failures.push(t.label+' '+theme+' '+width+': '+e.message.slice(0,180)); }
        }
        if (!before) expect(errors.length===0,width+' '+theme+': browser errors '+JSON.stringify(errors));
      } finally { await ctx.close(); }
    }
  } finally { await browser.close();await new Promise(r => server.close(r)); }
  if (out) fs.writeFileSync(path.join(out,'measurements.json'),JSON.stringify({checks,rows,failures},null,2));
  failures.forEach(x => console.error('FAIL '+x));
  if(chartSource) console.log('KASPER_ADMIN_CHART: pinned production 4.4.0 bytes; '+chartStates+' phone chart action/theme/desktop-restore states checked'+(before||desktop?'; capture/parity mode, no phone acceptance asserted.':'.'));
  console.log('KASPER_ADMIN_EXPANDED: '+rows.length+' native states; '+checks+' checks; '+failures.length+' failures; fictional data; no live writes.');
  if (failures.length) process.exitCode=1;
}
module.exports = {runMain,loadChartSource};
if (require.main===module) runMain().catch(e => {console.error(e);process.exitCode=1;});

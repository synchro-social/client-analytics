// Full, unchanged request handler and shared authorization over disposable SQL.
// Only Supabase transport, Deno environment/serve and external fetch are replaced.
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import assert from 'node:assert/strict';import {spawnSync,execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
if(process.env.WORKLOAD_TEST_CONFIRM!=='LOCAL_DISPOSABLE_ONLY'||!/^workload_[a-f0-9]{16}$/.test(process.env.WORKLOAD_TEST_DB||''))throw Error('Disposable SQL binding required');
const psql=process.env.WORKLOAD_TEST_PSQL,port=process.env.WORKLOAD_TEST_PORT,database=process.env.WORKLOAD_TEST_DB;
if(!path.isAbsolute(psql||'')||!/^\d{4,5}$/.test(port||''))throw Error('Explicit local transport required');
if(process.env.WORKLOAD_TEST_REQUIRE==='1'&&!process.env.WORKLOAD_TEST_PASSWORD)throw Error('Required Workload SQL lane needs an explicit fixture password');
const sqlEnv=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^PG/i.test(key)));
if(process.env.WORKLOAD_TEST_PASSWORD!==undefined)sqlEnv.PGPASSWORD=process.env.WORKLOAD_TEST_PASSWORD;
const quote=v=>v==null?'null':"'"+String(v).replaceAll("'","''")+"'";
function sql(text){const r=spawnSync(psql,['-X','-w','-q','-A','-t','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p',port,'-U','postgres','-d',database],{input:text,encoding:'utf8',env:sqlEnv,windowsHide:true,timeout:10000,maxBuffer:16e6});if(r.status!==0)throw Error(r.stderr);return r.stdout.trim();}
let rpcMissing=false, rpcFault=false, rpcHangMs=0, planReadHangMs=0, rpcCalls=0, legacyWrites=0, external=0;
const db={rpc:async(name,params={})=>{rpcCalls++;
 // A HANGING rpc, not a rejecting one. Codex P1 on #1344: `unavailable` is most
 // often SLOW rather than thrown, and a promise that never settles slips past
 // any try/catch -- the compatibility client then aborts at 8s having received
 // nothing, which is the same board-wide loss as a refusal. rpcFault alone
 // could not express that, so the lane could not see it.
 if(rpcHangMs)await new Promise(r=>setTimeout(r,rpcHangMs));
 if(rpcFault)return {data:null,error:{code:'fixture-refusal'}};
 if(rpcMissing&&['workload_native_snapshot_cached_v1','workload_native_snapshot_warm_v1'].includes(name))return {data:null,error:{code:'PGRST202'}};
 if(!['workload_native_snapshot_v1','workload_native_snapshot_cached_v1','workload_native_snapshot_warm_v1','workload_native_plan_target_v1','workload_native_plan_set_v1'].includes(name))throw Error('Unapproved SQL RPC');
 try {return {data:JSON.parse(sql(`select public.${name}(${Object.entries(params).map(([k,v])=>k+'=>'+quote(v)).join(',')});`)||'null'),error:null};}
 catch {return {data:null,error:{code:'sql_refused'}};}},
 from:table=>{if(!['workload_plan','workload_issues','syncview_runtime_flags','clients','client_access'].includes(table))throw Error('Unapproved SQL table');
 // The builder must express EVERY read the handler makes, or a path it cannot
 // express is a path this lane silently does not cover. listPlans -- the bounded
 // compatibility read behind `action:'list'` -- uses not/order/limit/gt, none of
 // which existed here, which is exactly why a Codex P1 could route `list`
 // through the snapshot validator without any handler check noticing.
 let columns='*',where=[],write=null,one=false,orderBy='',limitRows=0;const run=()=>{try{let result;
 if(write){legacyWrites++;const cols=Object.keys(write);result=sql(`with written as(insert into ${table}(${cols.join(',')}) values(${cols.map(c=>quote(write[c])).join(',')}) on conflict(issue_id)do update set plan_date=excluded.plan_date,updated_by=excluded.updated_by,updated_at=excluded.updated_at returning *)select coalesce(jsonb_agg(to_jsonb(written)),'[]')from written;`);}
 else result=sql(`select coalesce(jsonb_agg(to_jsonb(r)),'[]')from(select ${columns} from ${table}${where.length?' where '+where.join(' and '):''}${orderBy}${limitRows?' limit '+limitRows:''})r;`);
 const rows=JSON.parse(result);return {data:one?(rows[0]||null):rows,error:null};}catch{return {data:null,error:{code:'sql_refused'}};}};
 const column=k=>{if(!/^[a-z_][a-z0-9_]*$/.test(String(k)))throw Error('Unapproved SQL column');return k;};
 const q={select(c){columns=c;return q;},eq(k,v){where.push(column(k)+'='+quote(v));return q;},
 gt(k,v){where.push(column(k)+'>'+quote(v));return q;},
 not(k,op,v){if(op!=='is'||v!==null)throw Error('Unapproved SQL negation');where.push(column(k)+' is not null');return q;},
 order(k,opts){orderBy=' order by '+column(k)+((opts&&opts.ascending===false)?' desc':' asc');return q;},
 limit(n){if(!Number.isSafeInteger(n)||n<=0)throw Error('Unapproved SQL limit');limitRows=n;return q;},
 maybeSingle(){one=true;return Promise.resolve(run());},upsert(v){write=v;return q;},
 // A SLOW bounded read, scoped to workload_plan selects. Needed to express the
 // case where enrichment lands after the budget but still BEFORE the paged read
 // -- without it the lane cannot tell "the fallback was genuinely first" from
 // "we threw away an enrichment we already had".
 then(a,b){const wait=(planReadHangMs&&table==='workload_plan'&&!write)
  ?new Promise(r=>setTimeout(r,planReadHangMs)):Promise.resolve();
  return wait.then(()=>run()).then(a,b);}};return q;}};
globalThis.__workloadDb=db;
globalThis.fetch=async()=>{external++;throw Error('External transport prohibited');};
const secrets={SUPABASE_URL:'https://fixture.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture-service',ROLE_KEY_ADMIN:'fixture-admin',ROLE_KEY_SMM:'fixture-smm',ROLE_KEY_CREATIVE:'fixture-creative'};
let handler;globalThis.Deno={env:{get:key=>secrets[key]},serve:value=>handler=value};
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'workload-handler-'));
const current=fs.readFileSync(path.join(root,'supabase/functions/workload-plan/index.ts'),'utf8');
function rewritten(source){const importPattern=/import \{\s*createClient,\s*type SupabaseClient,\s*\} from "npm:@supabase\/supabase-js@2\.49\.8";/;
 if(!importPattern.test(source))throw Error('Handler loader import drift');
 return source.replace(importPattern,'const createClient=()=>globalThis.__workloadDb; type SupabaseClient=any;')
 .replaceAll('"../_shared/browser-write-auth.ts"',JSON.stringify(pathToFileURL(path.join(root,'supabase/functions/_shared/browser-write-auth.ts')).href))
 .replaceAll('"../_shared/staff-pass.ts"',JSON.stringify(pathToFileURL(path.join(root,'supabase/functions/_shared/staff-pass.ts')).href))
 .replaceAll('"../_shared/staff-role-auth.ts"',JSON.stringify(pathToFileURL(path.join(root,'supabase/functions/_shared/staff-role-auth.ts')).href))
 .replaceAll('"./native-snapshot.mjs"',JSON.stringify(pathToFileURL(path.join(root,'supabase/functions/workload-plan/native-snapshot.mjs')).href));}
let checks=0;const ok=(v,m)=>{assert.ok(v,m);checks++;};
async function request(body,key='fixture-admin',extra={}){const response=await handler(new Request('https://fixture.invalid/workload-plan',{method:'POST',headers:{'content-type':'application/json',...(key?{'x-syncview-key':key}:{}),...extra},body:JSON.stringify(body)}));return {status:response.status,body:await response.json()};}
const log=console.log;console.log=()=>{};
try{
 const file=path.join(scratch,'candidate.ts');fs.writeFileSync(file,rewritten(current));await import(pathToFileURL(file).href);
 for(const key of ['fixture-admin','fixture-smm','fixture-creative']){const r=await request({action:'native_snapshot'},key);ok(r.status===200&&r.body.complete&&r.body.count===1009,'actual staff reader exposes complete native snapshot');}
 // Cached v2 (migrations/2026-09-23-workload-native-snapshot-cache.sql), through the real handler.
 {let v=await request({action:'native_snapshot_v2'});
  ok(v.status===200&&v.body.contract==='workload-native-snapshot-v2'&&v.body.count===1009&&/^[0-9a-f]{32}$/.test(v.body.version)
   &&typeof v.body.parents==='object'&&v.body.rows.every(row=>!('linear_parent_ids' in row)),'staff v2 read serves the slim cached body with its version');
  const u=await request({action:'native_snapshot_v2',if_version:v.body.version});
  ok(u.status===200&&u.body.unchanged===true&&u.body.version===v.body.version&&!('rows' in u.body),'the held version is answered "unchanged" with no body');
  const n=rpcCalls;const anon=await request({action:'native_snapshot_v2',if_version:v.body.version},'');
  ok(anon.status===401&&rpcCalls===n,'anonymous v2 is refused before any SQL, even with a valid version');
  ok((await request({action:'native_snapshot_v2',if_version:'not-a-version'})).status===400,'a malformed version is refused');
  rpcMissing=true;const m=await request({action:'native_snapshot_v2'});rpcMissing=false;
  ok(m.status===501&&m.body.error==='snapshot_cache_unavailable','before the migration is applied v2 answers 501 so the browser falls back');
  {const w=await request({action:'warm_snapshot'});
   ok(w.status===200&&w.body.ok===true&&typeof w.body.rebuilt==='boolean'&&!('rows' in w.body),'staff warm-up answers rebuilt/fresh and no data');
   const n2=rpcCalls;const aw=await request({action:'warm_snapshot'},'');
   ok(aw.status===401&&rpcCalls===n2,'anonymous warm-up is refused before any SQL');
   rpcMissing=true;const mw=await request({action:'warm_snapshot'});rpcMissing=false;
   ok(mw.status===501,'before the warm-up migration is applied it answers 501 and the browser stops asking');}
  rpcFault=true;const f=await request({action:'native_snapshot_v2'});rpcFault=false;
  ok(f.status===503,'a failed cached read is a failed read, never empty success');}
  // v2 sends only what the board draws (boardSnapshot): closed sub-issues and
  // parents with no open child are omitted, count follows, and four unread row
  // fields are dropped. Proven through the real handler, not just the helper.
  {sql(`insert into batches(id,client_slug,name)values('bat_closed','fixture','Closed batch');
   insert into deliverables(id,batch_id,client_slug,team,kind,title,status,linear_raw)values
   ('del_closed_a','bat_closed','fixture','video','video','Closed work','posted','{"issue":{"labels":{"nodes":[],"pageInfo":{"hasNextPage":false}}}}'),
   ('del_closed_b','bat_closed','fixture','video','video','Canceled work','canceled','{"issue":{"labels":{"nodes":[],"pageInfo":{"hasNextPage":false}}}}'),
   ('del_closed_c','bat_fixture','fixture','video','video','Closed beside open','posted','{"issue":{"labels":{"nodes":[],"pageInfo":{"hasNextPage":false}}}}');`);
   const full=(await request({action:'native_snapshot'})).body,slim=(await request({action:'native_snapshot_v2'})).body;
   const closed=new Set(['completed','canceled','duplicate','triage']);
   const open=full.rows.filter(row=>row.is_sub_issue&&!closed.has(String(row.status_type||'').toLowerCase()));
   const parents=new Set(open.map(row=>row.parent_id));
   const want=full.rows.filter(row=>row.is_sub_issue?!closed.has(String(row.status_type||'').toLowerCase()):parents.has(row.id)).map(row=>row.id);
   const got=slim.rows.map(row=>row.id);
   ok(['del_closed_a','del_closed_b','del_closed_c'].every(id=>full.rows.some(row=>row.id===id)),'fixture closed rows are in the full snapshot');
   ok(full.rows.length>want.length&&JSON.stringify(got)===JSON.stringify(want)&&slim.count===got.length,'v2 omits closed sub-issues and childless parents and counts what it sends');
   ok(['del_closed_a','del_closed_b','del_closed_c'].every(id=>!got.includes(id))&&got.includes('del_fixture'),'closed work is absent from v2, open work stays');
   ok(slim.rows.every(row=>['native_assignee_id','native_sync_state','native_sort_key','native_kind'].every(f=>!(f in row))),'v2 drops the four unread row fields');
   ok(JSON.stringify(slim.plans.map(p=>p.issue_id).sort())===JSON.stringify(full.plans.map(p=>p.issue_id).sort()),'v2 keeps every saved work day');
   sql(`delete from deliverables where id like 'del_closed_%';delete from batches where id='bat_closed';`);}
 let before=rpcCalls;let r=await request({action:'native_snapshot'},'');ok(r.status===401&&rpcCalls===before,'anonymous refused before native roster/plan read');
 r=await request({action:'native_snapshot'},'bad',{'x-syncview-role':'admin'});ok(r.status===401&&rpcCalls===before,'forged role cannot read private snapshot');
 r=await request({action:'set',issue_id:'del_fixture',client:'Fixture',plan_date:'2030-03-01'},'fixture-creative');ok(r.status===403,'creative writer policy unchanged');
 r=await request({action:'set',issue_id:'del_fixture',client:'Other',plan_date:'2030-03-01'});ok(r.status===409,'wrong exact client refuses');
 for(const id of ['del_fixture','old-fixture']){r=await request({action:'set',issue_id:id,client:'Fixture',plan_date:'2030-03-01'});
 ok(r.status===200&&r.body.updated===1&&r.body.plan.issue_id===id,'actual native/old-ID writer preserves requested acknowledgement');}
 ok(sql("select count(*)from workload_plan where issue_id in('old-fixture','del_fixture');")==='1','actual handler never duplicates plan storage');
 r=await request({action:'list'});ok(r.status===200&&r.body.plans.filter(p=>p.plan_date==='2030-03-01').length===2,'old list exposes both aliases of one stored row');
 rpcFault=true;r=await request({action:'native_snapshot'});ok(r.status===503,'missing SQL capability is failed read, never empty success');
 // THE OLD BUNDLE MUST STILL GET ITS PLANS. Codex P1 on #1344: routing `list`
 // through the snapshot validator made any all-or-nothing refusal -- not just
 // the drift check OPEN_REPAIRS 177 relaxed -- return 503 to a browser that has
 // no other source, which paints every pill at its raw deadline with editing
 // disabled. The enriched answer is attempted; the bounded table read is the
 // floor. Exercised with the RPC actually broken, not with a mocked error.
 r=await request({action:'list'});
 ok(r.status===200&&Array.isArray(r.body.plans)&&r.body.plans.length>0,
  'an old bundle still receives its stored work days when the snapshot cannot be validated');
 ok(r.body.plans.every(p=>p.plan_date),'the degraded list carries real work days, not cleared history');
 ok(r.body.ok===true&&r.body.complete===true,'and keeps the response shape the old bundle parses');
 rpcFault=false;
 r=await request({action:'list'});ok(r.status===200,'and the healthy list is unchanged');

 // THE SLOW SNAPSHOT, which a rejecting fixture cannot represent. The enriched
 // read is raced against a budget well inside the client's 8s abort, so the
 // bounded read still reaches the browser.
 // 9s: LONGER than the client's 8s abort. A shorter hang proves nothing -- the
 // pre-race handler also answered before the browser gave up, so a 6s fixture
 // passed against the very code it was meant to catch.
 rpcHangMs=9000;
 {const started=Date.now();
  r=await request({action:'list'});
  const elapsed=Date.now()-started;
  ok(r.status===200&&Array.isArray(r.body.plans)&&r.body.plans.length>0,
   'a HANGING snapshot still returns the stored work days rather than nothing');
  ok(elapsed<8000,`and answers inside the compatibility client's abort (${elapsed}ms)`);}
 rpcHangMs=0;

 // LATE ENRICHMENT STILL WINS. Budget 3s, snapshot 3.5s, bounded read 5s: the
 // enriched answer is available before the fallback, so returning unaliased
 // rows here would drop provider aliases an old bundle needs, for nothing worse
 // than transient latency.
 rpcHangMs=3500;planReadHangMs=5000;
 {const started=Date.now();
  r=await request({action:'list'});
  const elapsed=Date.now()-started;
  ok(r.status===200&&r.body.plans.filter(p=>p.plan_date==='2030-03-01').length===2,
   'enrichment that lands after the budget but before the bounded read is still used');
  ok(elapsed<8000,`and still answers inside the client's abort (${elapsed}ms)`);}
 rpcHangMs=0;planReadHangMs=0;
 rpcFault=true;
 before=legacyWrites;r=await request({action:'set',issue_id:'legacy-con',client:'Fixture',plan_date:'2030-03-01'});ok(r.status===503&&legacyWrites===before,'unreadable native ownership never falls through to legacy write');rpcFault=false;
 r=await request({action:'set',issue_id:'legacy-con',client:'Fixture',plan_date:'2030-03-01'});ok(r.status===200&&legacyWrites===before+1,'explicit CON compatibility writes existing sidecar path');
 sql("insert into workload_issues values('legacy-video-only',true,true,'VID','Video','Fixture','started');");
 r=await request({action:'set',issue_id:'legacy-video-only',client:'Fixture',plan_date:'2030-03-01'});ok(r.status===409,'native-authority orphan cannot be rescued by provider row');
 sql("update syncview_runtime_flags set value='{}';");r=await request({action:'set',issue_id:'legacy-video-only',client:'Fixture',plan_date:'2030-03-01'});ok(r.status===503,'unreadable authority cannot authorize provider fallback');
 sql("update syncview_runtime_flags set value='{\"video\":\"linear\",\"graphics\":\"syncview\"}';");r=await request({action:'set',issue_id:'legacy-video-only',client:'Fixture',plan_date:'2030-03-01'});ok(r.status===200,'explicit provider authority retains existing write contract');
 r=await request({action:'set',issue_id:'old-fixture',client:'Fixture',plan_date:'2030-03-02'});
 ok(r.status===200&&sql("select issue_id from workload_plan where issue_id in('old-fixture','del_fixture');")==='old-fixture','provider-era existing UUID plan retains its storage key');
 r=await request({action:'native_snapshot'});ok(r.status===200&&r.body.plans.some(p=>p.issue_id==='old-fixture'&&p.plan_date==='2030-03-02'),'provider-authority board sees its saved UUID plan');
 sql("delete from workload_plan where issue_id in('old-fixture','del_fixture');");
 r=await request({action:'set',issue_id:'old-fixture',client:'Fixture',plan_date:'2030-03-03'});
 ok(r.status===200&&sql("select issue_id from workload_plan where issue_id in('old-fixture','del_fixture');")==='old-fixture','provider first plan is stored under its historic UUID contract');
 sql("update syncview_runtime_flags set value='{\"video\":\"syncview\",\"graphics\":\"syncview\"}';");
 r=await request({action:'native_snapshot'});ok(r.status===200&&r.body.plans.some(p=>p.issue_id==='del_fixture'&&p.plan_date==='2030-03-03'),'native flip projects the existing UUID plan without rewriting it');
 sql("delete from workload_plan where issue_id in('old-fixture','del_fixture');");
 r=await request({action:'set',issue_id:'del_fixture',client:'Fixture',plan_date:'2030-03-04'});
 ok(r.status===200&&sql("select issue_id from workload_plan where issue_id in('old-fixture','del_fixture');")==='del_fixture','native first plan uses the canonical owner');
 sql("update syncview_runtime_flags set value='{\"video\":\"linear\",\"graphics\":\"syncview\"}';");
 r=await request({action:'native_snapshot'});ok(r.status===200&&r.body.plans.some(p=>p.issue_id==='old-fixture'&&p.storage_issue_id==='del_fixture'&&p.plan_date==='2030-03-04'),'flipback displays a native-stored plan on its provider card');
 r=await request({action:'set',issue_id:'old-fixture',client:'Fixture',plan_date:'2030-03-05'});
 ok(r.status===200&&sql("select issue_id from workload_plan where issue_id in('old-fixture','del_fixture');")==='del_fixture','old bundle update after flipback keeps the canonical storage row');
 sql("update syncview_runtime_flags set value='{\"video\":\"syncview\",\"graphics\":\"syncview\"}';");
 r=await request({action:'native_snapshot'});ok(r.status===200&&r.body.plans.some(p=>p.issue_id==='del_fixture'&&p.plan_date==='2030-03-05'),'second native flip preserves the latest plan');
 // The same public contract must work for Graphics, not just Video.
 sql("update deliverables set team='graphics',assignee_id='00000000-0000-0000-0000-000000000002' where id='del_fixture';update workload_issues set team_key='GRA',team_name='Graphics' where id='old-fixture';delete from workload_plan where issue_id in('old-fixture','del_fixture');update syncview_runtime_flags set value='{\"video\":\"syncview\",\"graphics\":\"linear\"}';");
 r=await request({action:'set',issue_id:'old-fixture',client:'Fixture',plan_date:'2030-03-06'});
 ok(r.status===200&&sql("select issue_id from workload_plan where issue_id in('old-fixture','del_fixture');")==='old-fixture','Graphics provider first plan preserves UUID storage');
 sql("update syncview_runtime_flags set value='{\"video\":\"syncview\",\"graphics\":\"syncview\"}';");
 r=await request({action:'native_snapshot'});
 ok(r.status===200&&r.body.rows.find(row=>row.id==='del_fixture').native_assignee_eligible===true
   &&r.body.plans.some(p=>p.issue_id==='del_fixture'&&p.plan_date==='2030-03-06'),'Graphics native flip retains its plan and eligible designer');
 const baseline=execFileSync('git',['show','99d31c815de3e1a46deeb01c45c09bf2937040ad:supabase/functions/workload-plan/index.ts'],{cwd:root,encoding:'utf8'});
 const oldFile=path.join(scratch,'baseline.ts');fs.writeFileSync(oldFile,rewritten(baseline));await import(pathToFileURL(oldFile).href);
 r=await request({action:'native_snapshot'});ok(r.status===400&&r.body.error==='invalid_action','exact baseline actual handler does not implement native snapshot');
 ok(external===0,'native handler/SQL journeys have zero external fetches');
 console.log=log;console.log(JSON.stringify({classification:'ISOLATED_HANDLER_POSTGRES',checks,external_calls:external,limits:['SDK shim over real SQL','actual shared auth','no Deno/serving proof']}));
}finally{console.log=log;for(const name of fs.readdirSync(scratch))fs.unlinkSync(path.join(scratch,name));fs.rmdirSync(scratch);}

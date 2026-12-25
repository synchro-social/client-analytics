// Separate dormant WR101 release. Browser claims never become verified principals.
import {createClient} from 'npm:@supabase/supabase-js@2.49.8';
import {authorizeStaffKey,timingSafeEqual} from '../_shared/staff-role-auth.ts';
import {makeRefusalReceipt,requestTraffic} from '../_shared/write-refusal-diagnostics.mjs';
import {browserDetail,browserEnv,browserPerson,shapeBrowserReceipt} from './browser-detail.mjs';
import { withStaffPass } from "../_shared/staff-pass.ts";
const headers={'content-type':'application/json','cache-control':'no-store','access-control-allow-origin':'*','access-control-allow-headers':'content-type,x-diagnostics-runner-key,x-syncview-traffic,x-syncview-key','access-control-allow-methods':'POST,OPTIONS'};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
// The v2 record RPC arrives with migration 20260927200000. Until it is applied
// a claim still records through v1, without the detail fields.
const missingRpc=(error:{code?:string}|null)=>!!error&&(error.code==='PGRST202'||error.code==='42883');
Deno.serve(withStaffPass(async(req:Request)=>{
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});if(req.method!=='POST')return json({ok:false},405);
 if(Deno.env.get('WRITE_DIAGNOSTICS_ENABLED')!=='true')return json({ok:false,error:'dormant'},503);
 let body;try{const reader=req.body?.getReader();if(!reader)throw Error();let raw='',size=0;const decoder=new TextDecoder('utf-8',{fatal:true});try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>2048){await reader.cancel();return json({ok:false},413);}raw+=decoder.decode(part.value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}body=JSON.parse(raw);if(!body||typeof body!=='object'||Array.isArray(body))throw Error();}catch{return json({ok:false},400);}
 const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');if(!url||!key)return json({ok:false},503);
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 // A staff role is stored only when the page's staff key verifies here; the
 // key itself is never stored or echoed.
 const staffKey=req.headers.get('x-syncview-key')||'';
 const staff=staffKey?authorizeStaffKey(staffKey,['admin','smm','creative']):null;
 if(body.action==='browser_claim'){
  // OPEN_REPAIRS 674: a page that says a test robot drives it (navigator.webdriver) is automation, whatever its user
  // agent says (headless Firefox's reads as a person's). It can only mark a report as automation, never hide one.
  const receipt=shapeBrowserReceipt(await makeRefusalReceipt({surface:body.surface,operation:body.operation,identifiers:body.identifiers},body.code,body.status,'browser_claim',{traffic:body.automation===true?'automation':requestTraffic(req),claimed_page:body.page}),body);
  const detail=browserDetail(body,req.headers.get('user-agent'),staff?.ok?staff.role:null),env=browserEnv(body);
  // v3 (migration 20261101220000, OPEN_REPAIRS 626) also keeps the review boards' code and the store's
  // fill. Until it is applied a claim records through v2 without them, then v1.
  const record=async(r:Record<string,unknown>)=>{
   let result=env?await db.rpc('production_write_refusal_record_browser_v3',{p_receipt:r,p_detail:detail,p_env:env}):null;
   // OPEN_REPAIRS 638: v3 refusing for ANY reason (missing, or a value its table does not take yet, such as a board
   // added before its migration) must not lose the report: it is recorded through v2 without the extra fields. v3
   // records through v2 inside its own transaction, so a refused v3 has written nothing and v2 records it once.
   if(!result||result.error)result=await db.rpc('production_write_refusal_record_browser_v2',{p_receipt:r,p_detail:detail});
   if(missingRpc(result.error))result=await db.rpc('production_write_refusal_record_v1',{p_receipt:r});
   return result;
  };
  let result=await record(receipt);
  // OPEN_REPAIRS 643: a surface the table does not take yet (before migration 20261102180000) is recorded as
  // 'unknown', as before, so no report is lost.
  if(result.error&&receipt.surface!=='unknown'&&!['calendar','sxr','production'].includes(receipt.surface))result=await record({...receipt,surface:'unknown'});
  // The name goes beside the kept report, best effort: before migration 20261223180000, or on any failure, the report
  // stands without it.
  const person=!result.error&&result.data?.recorded===true?browserPerson(body,staff?.ok?staff.role:null):null;
  if(person&&!result.data?.duplicate){try{await db.rpc('production_write_refusal_name_v1',{p_attempt_id:receipt.attempt_id,p_name:person});}catch{/* the report is kept */}}
  return json({ok:!result.error&&result.data?.recorded===true},result.error?503:202);
 }
 // Staff "Save problems" page: admin role key only.
 if(body.action==='staff_list'){
  if(!staff||!staff.ok)return json({ok:false},staff?.role?403:401);
  if(staff.role!=='admin')return json({ok:false},403);
  const days=Number.isInteger(body.days)?body.days:7;
  const surface=['calendar','sxr','production','workload','unknown'].includes(body.surface)?body.surface:null;
  const page=['client_link','staff_page','unknown'].includes(body.page)?body.page:null;
  const result=await db.rpc('production_write_refusal_list_v1',{p_days:days,p_include_automation:body.include_automation===true,p_limit:300,p_surface:surface,p_page:page});
  return result.error?json({ok:false,error:'telemetry_unavailable'},503):json({ok:true,result:result.data});
 }
 const runner=Deno.env.get('WRITE_DIAGNOSTICS_RUNNER_KEY');if(!runner||!timingSafeEqual(req.headers.get('x-diagnostics-runner-key')||'',runner))return json({ok:false},401);
 if(!['health','lookup','retention','list'].includes(body.action))return json({ok:false},400);
 const result=body.action==='retention'?await db.rpc('production_write_refusal_retention_v1')
  :body.action==='list'?await db.rpc('production_write_refusal_list_v1',{p_days:Number.isInteger(body.days)?body.days:7,p_include_automation:body.include_automation===true,p_limit:500})
  :await db.rpc('production_write_refusal_read_v1',{p_identifier_hash:body.action==='lookup'?body.identifier_hash:null});
 return result.error?json({ok:false,error:'telemetry_unavailable'},503):json({ok:true,result:result.data});
}));

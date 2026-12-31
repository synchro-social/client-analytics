'use strict';
// The Analytics "What's Working This Month" content summary was a paid model call
// through n8n. Writing new ones was retired with the main Sheet (owner, 2026-12-30):
// a saved summary still shows, and nothing on the page can start one, for anyone.
// Executes the built page's own buildContentSummarySection in an isolated realm.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {extractFunction}=require('./helpers/extract-function');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
let checks=0;const ok=(v,m)=>{assert.ok(v,m);checks++;console.log('  ok  '+m);};
function realm(state,{clientLink=false,videos=true}={}){
 const calls=[];
 const context={console,_isClientLink:clientLink,contentSummaryState:state,
  topVideos:[{client_name:'Fixture',scraped_date:'2026-09-20'}],
  getTopMonthlyVideos:()=>videos?[{platform:'instagram',video_url:'u'}]:[],
  setTimeout:()=>{calls.push('timer');},fetch:async()=>{calls.push('fetch');}};
 vm.createContext(context);
 vm.runInContext(extractFunction(html,'buildContentSummarySection'),context);
 return {context,calls};
}
ok(!/generateContentSummary|refreshContentSummary|generate-content-summary/.test(html),'the page has no way to ask for a new summary');
for(const clientLink of [false,true]){
 const who=clientLink?'client link':'staff';
 for(const [label,state] of [['no summary',{}],['an error',{Fixture:{loading:false,data:null,error:'x'}}],['an old loading state',{Fixture:{loading:true,data:null,error:null}}]]){
  const r=realm(state,{clientLink});
  ok(r.context.buildContentSummarySection('Fixture')===''&&!r.calls.length,`${who} with ${label}: the section is not shown and nothing is requested`);}
 for(const [label,date,fresh] of [['a current summary','2026-09-21',true],['an older summary','2026-09-01',false]]){
  const r=realm({Fixture:{loading:false,data:{bullets:'- saved words',date},error:null}},{clientLink});
  const out=r.context.buildContentSummarySection('Fixture');
  ok(/saved words/.test(out)&&/Up to date/.test(out)===fresh&&!/onclick=|Regenerate|Generate summary/.test(out)&&!r.calls.length,`${who} with ${label}: the saved words show, with nothing to press`);}
}
ok(realm({Fixture:{data:{bullets:'- saved words',date:'2026-09-21'}}},{videos:false}).context.buildContentSummarySection('Fixture')==='','no videos to describe: no section');
console.log(`PASS analytics content summary, saved only: ${checks} checks.`);

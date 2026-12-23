// OPEN_REPAIRS 101 release A: the extra fields a browser refusal claim may
// carry. Everything here is coarse or an id; the error message is cleaned
// again in SQL (write_refusal_diagnostics.clean_detail_v1), which is the
// authority, so this only trims and type-checks.
const CARD=/^[A-Za-z0-9_.:-]{1,80}$/,ACTION=/^[a-z0-9_]{1,40}$/,VERSION=/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$/;
export function agentFamily(agent){
 const a=String(agent||'');
 const browser=/SamsungBrowser/.test(a)?'samsung':/Edg\//.test(a)?'edge':/Firefox\/|FxiOS/.test(a)?'firefox':/Chrome\/|CriOS/.test(a)?'chrome':/Safari\//.test(a)?'safari':'other';
 const os=/iPhone|iPad|iPod/.test(a)?'ios':/Android/.test(a)?'android':/Windows/.test(a)?'windows':/Mac OS X|Macintosh/.test(a)?'mac':/Linux/.test(a)?'linux':'other';
 return {browser,os};
}
// Card id: the calendar card when the page named one, else the deliverable id.
export function browserDetail(body,agent,staffRole){
 const ids=body&&typeof body.identifiers==='object'&&body.identifiers||{};
 const card=[ids.card,ids.id].find(v=>typeof v==='string'&&CARD.test(v))||null;
 const action=typeof body?.operation==='string'&&ACTION.test(body.operation)?body.operation:null;
 const detail=typeof body?.message==='string'&&body.message.trim()?body.message.slice(0,200):null;
 const version=typeof body?.app_version==='string'&&VERSION.test(body.app_version)?body.app_version:null;
 return {card_ref:card,ui_action:action,detail,...agentFamily(agent),app_version:version,staff_role:['admin','smm','creative'].includes(staffRole)?staffRole:null};
}
// OPEN_REPAIRS 101 follow-up (2026-09-28), two corrections to the receipt the
// shared builder makes for a browser claim:
//  - one record per click: the page sends one attempt id for a save and its
//    automatic retries; reusing it makes a retry a duplicate of the first row
//    (the database then counts it in `attempts`) instead of a new row;
//  - a save that never reached a server is 'network_failure' with NO status.
//    The builder would otherwise call it 'browser_refusal' and invent 500.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// OPEN_REPAIRS 643: a report from the Workload calendar is stored as surface 'workload', not 'unknown' (the shared
// receipt maker keeps only the Production surfaces, and it is also production-write's, so it stays as it is).
export const BROWSER_ONLY_SURFACES=['workload'];
export function shapeBrowserReceipt(receipt,body){
 const out={...receipt};
 if(BROWSER_ONLY_SURFACES.includes(body?.surface))out.surface=body.surface;
 if(typeof body?.attempt==='string'&&UUID.test(body.attempt))out.attempt_id=body.attempt.toLowerCase();
 if(body?.failure==='network'){out.code='network_failure';out.status=null;}
 return out;
}
// OPEN_REPAIRS 626 (2026-11-01): the review boards' own code for what happened, which
// board (kasper or client; workload and calendar since OPEN_REPAIRS 638) and part it was on, and how full the browser's store is. Codes are a short snake_case word; the store is counted in
// thousands of characters and as a percent of the ~5.2 million where browsers stop.
const UI_CODE=/^[a-z0-9_]{1,60}$/;
export function browserEnv(body){
 const e=body&&body.env&&typeof body.env==='object'&&!Array.isArray(body.env)?body.env:null;
 if(!e)return null;
 const out={
  ui_code:typeof e.code==='string'&&UI_CODE.test(e.code)?e.code:null,
  board:['kasper','client','workload','calendar'].includes(e.board)?e.board:null,
  part:['video','graphic','caption','title'].includes(e.part)?e.part:null,
  storage_kc:Number.isInteger(e.storage_kc)&&e.storage_kc>=0&&e.storage_kc<=100000?e.storage_kc:null,
  storage_pct:Number.isInteger(e.storage_pct)&&e.storage_pct>=0&&e.storage_pct<=100?e.storage_pct:null
 };
 return Object.values(out).some(v=>v!==null)?out:null;
}
// Who had the problem (docs/ops/SITE_LOGGING.md): the name a staff page signs its saves with. Kept only when the staff
// key verified, and only if it is on the team list (production_write_refusal_name_v1 checks that).
export function browserPerson(body,staffRole){
 const name=typeof body?.person==='string'?body.person.trim():'';
 return staffRole&&name&&name.length<=80?name:null;
}

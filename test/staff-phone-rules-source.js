'use strict';
require('./helpers/single-file-index');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const {isStaffPhoneFile}=require('../scripts/staff-phone-changed');
const {stripBlockComments}=require('./helpers/strip-comments');
for(const file of ['src/index/020-styles-surfaces.css.part','qa/staff-phone-design-browser.js','docs/syncview-design/staff-phone-rules.css','docs/syncview-design/tests/staff-calendar-expanded-browser.js','index.html'])assert(isStaffPhoneFile(file),'phone change skipped: '+file);
for(const file of ['docs/ops/OPEN_REPAIRS.md','docs/audits/report.md','supabase/functions/example/index.ts','src/indexer.js'])assert(!isStaffPhoneFile(file),'unrelated change runs phone matrix: '+file);
const workflow=fs.readFileSync(path.join(root,'.github/workflows/calendar-unit-tests.yml'),'utf8');
// The phone matrix is gated by the `changes` job (scripts/ci-changes.js), which keeps every
// file above in the phone set and widens it to page code, the build and the shared helpers.
const {jobBlock,decide}=require('../scripts/ci-changes');
const phoneJob=jobBlock(workflow,'staff-phone-rules');
assert(phoneJob.includes('needs: changes')&&phoneJob.includes("if: needs.changes.outputs.full == 'true' && needs.changes.outputs.phone == 'true'"),'phone job missing file gate');
assert(/phone: \$\{\{ steps\.files\.outputs\.phone \}\}/.test(jobBlock(workflow,'changes'))&&/node scripts\/ci-changes\.js/.test(jobBlock(workflow,'changes')),'changes job no longer computes the phone gate');
for(const file of ['src/index/020-styles-surfaces.css.part','qa/staff-phone-design-browser.js','docs/syncview-design/staff-phone-rules.css','docs/syncview-design/tests/staff-calendar-expanded-browser.js','index.html'])assert(decide([file],{event:'pull_request',fullLane:true}).phone,'phone change skips the phone matrix: '+file);
for(const file of ['docs/ops/OPEN_REPAIRS.md','docs/audits/report.md','supabase/functions/example/index.ts'])assert(!decide([file],{event:'pull_request'}).phone,'unrelated change runs phone matrix: '+file);
assert(decide([],{event:'push'}).phone,'a push to main must run the phone matrix');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const marker=/\/\* STAFF-PHONE-RULES:BEGIN[\s\S]*?\/\* STAFF-PHONE-RULES:END \*\//g;
for(const [artifact,target] of [['docs/syncview-design/staff-phone-rules.css','src/index/020-styles-surfaces.css.part'],['docs/syncview-design/staff-phone-rules.js','src/index/099-staff-phone-bar.js.part']]) {
  const expected=read(artifact).trim();
  assert.deepEqual(read(target).match(marker),[expected],artifact+': transplant drift');
  assert(read('index.html').includes(expected),'assembled app dropped the artifact');
}
const css=stripBlockComments(read('docs/syncview-design/staff-phone-rules.css'),'').trim();
assert(css.startsWith('@media (max-width: 767px) {') && css.endsWith('}'),'phone cap missing');
const rules=[...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
assert(rules.length>10,'no phone rules');
// A deleted line once left its selectors running into the next rule, which hid the switches of More (OPEN_REPAIRS 885).
const bodiesOf=part=>rules.filter(([,selectors])=>selectors.split(',').some(selector=>selector.trim().endsWith(part))).map(([, ,body])=>body.replace(/\s/g,'')).join(';');
assert(bodiesOf('.sv-phone-more-native .cal-kebab-toggle').includes('grid-column:1/-1')&&!bodiesOf('.cal-kebab-toggle').includes('display:none'),'the switches of More must keep a full row on the phone');
for(const [,selectors] of rules)for(const selector of selectors.split(','))assert(selector.trim().startsWith('html.sv-staff-phone ' )||selector.trim().startsWith('html.sv-staff-phone.'),'unscoped phone selector '+selector);
console.log('staff-phone-rules-source: artifact CSS/JS transplanted byte-identically; '+rules.length+' rules phone-capped and staff-scoped');

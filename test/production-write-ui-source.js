'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { world } = require('./helpers/prod-save-line-bench');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const edge = fs.readFileSync(path.join(__dirname, '..', 'supabase/functions/production-write/index.ts'), 'utf8');
let failures = 0;
function ok(value, label) {
  if (value) console.log('  ok  ' + label);
  else { failures++; console.error('FAIL  ' + label); }
}
/*
 * Slice one function out of the shipped file by balancing its braces.
 *
 * It tracks quotes AND comments. Comments matter: an apostrophe in a `//` line
 * -- "the dialog's own subtitle" -- used to open a string that never closed, so
 * brace tracking ran off the end and `extract` returned a MILLION characters
 * instead of the function. That is worse than a crash. A negative assertion
 * ("this function must not mention X") then scans the whole file and fails for
 * the wrong reason, and a positive one ("this function must contain Y") passes
 * for the wrong reason -- silently, across every assertion built from it. Found
 * 2026-08-22 when one added comment turned a green suite red.
 *
 * The size guard refuses an extraction that swallowed the file, so this can
 * never again degrade quietly into a whole-file scan.
 *
 * Honest note on coverage: NEITHER comment branch is load-bearing against the
 * source as it stands, because the apostrophe that exposed this was in a
 * comment that has since been reverted for unrelated reasons. Removing either
 * branch leaves this suite green today. That is a fact about today's source,
 * not about the hazard -- the failure was real, observed, and cost a red run
 * before it was understood, and plenty of functions in the shipped file carry
 * both comment styles. It stays, and this note says plainly that it is
 * defensive rather than implying a proof that no longer holds.
 */
function extract(name) {
  const match = new RegExp(`function\\s+${name}\\s*\\(`).exec(source);
  if (!match) throw new Error(`missing ${name}`);
  const start = match.index;
  const brace = source.indexOf('{', start);
  let depth = 0, quote = '', escaped = false, lineComment = false, blockComment = false;
  for (let i = brace; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];
    if (lineComment) { if (ch === '\n') lineComment = false; continue; }
    if (blockComment) { if (ch === '*' && next === '/') { blockComment = false; i++; } continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '/' && next === '/') { lineComment = true; i++; continue; }
    if (ch === '/' && next === '*') { blockComment = true; i++; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) {
      const body = source.slice(start, i + 1);
      if (body.length > source.length / 4) {
        throw new Error(`${name} extraction ran away (${body.length} chars) -- brace tracking lost its place`);
      }
      return body;
    }
  }
  throw new Error(`unclosed ${name}`);
}

function extractConst(name) {
  const match = new RegExp(`const\\s+${name}\\s*=\\s*`).exec(source);
  if (!match) throw new Error(`missing const ${name}`);
  const start = match.index + match[0].length;
  const open = source[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    if (source[i] === open) depth++;
    else if (source[i] === close && --depth === 0) {
      return `const ${name} = ${source.slice(start, i + 1)};`;
    }
  }
  throw new Error(`unclosed const ${name}`);
}

const context = {
  identity: { role: 'smm', member: { team: null } },
  clientKind: 'video',
  _prodState: { authority: { video: 'linear', graphics: 'syncview' } },
};
context._calEscAttr = value => String(value || '');
context._prodTeamLabel = value => value === 'graphics' ? 'Graphics' : 'Video';
context._syncviewStaffIdentityForHeaders = () => context.identity;
context._prodClient = () => ({ raw: { active: true, kind: context.clientKind } });
vm.createContext(context);
vm.runInContext([
  extractConst('PROD_CREATIVE_STATUS_TRANSITIONS'),
  extractConst('PROD_CREATIVE_ASSIGNEE_BOUND_OPERATIONS'),
  extract('_prodAuthorityValue'),
  extract('_prodWriteTeam'),
  extract('_prodAttributionResolved'),
  // The gate text asks whether a native row is merely waiting on the Linear
  // mirror before it names a repair, so its helper comes with it.
  extract('_prodAttributionSyncPending'),
  extract('_prodAttributionGateText'),
  extract('_prodIdentityRepairGateText'),
  extract('_prodCreativeNextStatuses'),
  extract('_prodCreativeOwnsTarget'),
  extract('_prodRoleCanWrite'),
  extract('_prodRoleGateText'),
  extract('_prodCanWrite'),
  extract('_prodWriteGateText'),
  extract('_prodWriteGateAttrs'),
].join('\n'), context);

// F136: every fixture carries a current status and an assignee, because the
// browser gate now reads both. `sourceStatus: 'todo'` + `assignee: 'me'` is the
// creative's own in-flight work.
const video = { id: 'v', team: 'video', project: 'client', authorityProject: 'client', attribution: { state: 'resolved' }, sourceStatus: 'todo', assignee: 'me' };
const graphics = { id: 'g', team: 'graphics', project: 'client', authorityProject: 'client', attribution: { state: 'resolved' }, sourceStatus: 'todo', assignee: 'me' };
ok(context._prodAuthorityValue({ video: 'linear', graphics: 'syncview' }).graphics === 'syncview', 'strict authority parser accepts the two known team stances');
ok(context._prodAuthorityValue({ video: 'linear' }) === null
  && context._prodAuthorityValue({ video: 'linear', graphics: 'other' }) === null
  && context._prodAuthorityValue(null) === null,
'missing, malformed, or unknown authority fails closed');
/* A read that got no answer (no internet, a server error) leaves the last answer of this visit as it was; it opens nothing
   by itself, and an answer that cannot be used still closes. */
const authorityReads = (async () => {
  const live = vm.createContext({ _prodState: { authority: null, authorityLoaded: false }, PROD_AUTHORITY_FLAG_KEY: 'prod_authority', encodeURIComponent, Date });
  vm.runInContext(['_prodAuthorityValue', '_prodAuthorityTake'].map(name => extract(name)).join('\n') + '\nasync ' + extract('_prodFetchAuthority'), live);
  const read = async answer => {
    live._prodRestRows = async () => { if (answer instanceof Error) throw answer; return answer; };
    live._prodAuthorityTake(await live._prodFetchAuthority());
    return live._prodState.authority && live._prodState.authority.video;
  };
  const failed = status => Object.assign(new Error('read failed'), status ? { status } : {});
  const both = video => [{ value: { video, graphics: 'syncview' } }];
  ok(await read(failed()) === null && live._prodState.authorityLoaded, 'no answer on the first read: editing stays off');
  ok(await read(both('syncview')) === 'syncview' && await read(failed()) === 'syncview' && await read(failed(503)) === 'syncview' && await read(failed(429)) === 'syncview',
    'no internet, a server error or too many requests: the last answer stands');
  ok(await read(both('linear')) === 'linear' && await read(failed()) === 'linear', 'also when that answer was no');
  ok(await read(both('syncview')) === 'syncview' && await read(failed(403)) === null
    && await read(both('syncview')) === 'syncview' && await read(new SyntaxError('Unexpected token')) === null, 'a refused read closes, and so does an answer that is not JSON');
  ok(await read(both('syncview')) === 'syncview' && await read([]) === null && await read(both('syncview')) === 'syncview' && await read(both('other')) === null, 'and so does an answer without a usable value');
})();
ok(context._prodCanWrite(video, 'status') === false && context._prodCanWrite(graphics, 'status') === true,
'team controls follow independent video/graphics authority stances');
/* CORRECTED 2026-08-06. This previously asserted an active TEST client could
   write while authority was still Linear. It could not: the browser stamped
   `test_override`, which `production-write` rejects from any browser credential
   (401 `invalid_test_override`), and the server waives the authority check only
   for a service-role principal — so dropping the flag alone would have produced
   409 `team_is_linear_authoritative`. The control could not succeed by any
   route, and the owner spent a session re-authenticating against it because the
   UI renders every 401 as "Your staff sign-in expired".

   TEST clients now follow the same authority rule as everyone else. */
context.clientKind = 'test';
ok(context._prodCanWrite(video, 'status') === false,
'an active TEST client gets no browser write bypass while its team authority is Linear');
ok(context._prodCanWrite(graphics, 'status') === true,
'a TEST client still writes normally once its team authority is syncview');
const provisionalTest = { id: 'p', team: 'video', project: 'client', attribution: { state: 'provisional_child_family' } };
ok(context._prodCanWrite(provisionalTest, 'status') === false
  && /provisional/.test(context._prodWriteGateText(provisionalTest, 'status')),
'provisional/repair attribution stays fail-closed');
context.clientKind = 'video';
context.identity = { role: 'creative', member: { id: 'me', team: 'video' } };
ok(context._prodCanWrite(video, 'status') === false, 'authority still blocks an otherwise compatible creative');
context._prodState.authority.video = 'syncview';
ok(context._prodCanWrite(video, 'status') === true
  && context._prodCanWrite(video, 'comment') === true
  && context._prodCanWrite(video, 'due') === false
  && context._prodCanWrite(video, 'labels') === false
  && context._prodCanWrite(graphics, 'comment') === false,
'creative access is own-team status/comment only; labels, due, assignee, and cross-team remain closed');
// F136 browser mirror: reviewer/terminal current state and peer-owned work are
// closed in the UI exactly as they are in the gateway, and each denial says why.
const reviewerRow = { ...video, sourceStatus: 'client_approval' };
const terminalRow = { ...video, sourceStatus: 'posted' };
const peerRow = { ...video, assignee: 'someone-else' };
const unassignedRow = { ...video, assignee: '' };
// OWNER RULING 2026-08-17: reviewer and terminal rows are no longer closed to a
// creative. This pin asserted the opposite until today; it now asserts that the
// UI opens them, and that the one remaining closed case — a row whose status the
// app does not recognise — says something true about itself.
const unknownStatusRow = { ...video, sourceStatus: 'not-a-status' };
ok(context._prodCanWrite(reviewerRow, 'status') === true
  && context._prodCanWrite(terminalRow, 'status') === true
  && context._prodCanWrite(unknownStatusRow, 'status') === false
  && /no recognised status/.test(context._prodWriteGateText(unknownStatusRow, 'status'))
  && !/reviewer-owned/.test(context._prodWriteGateText(unknownStatusRow, 'status')),
'creative status is open on reviewer and terminal rows, and only an unrecognised status is refused');
ok(context._prodCanWrite(peerRow, 'status') === false
  && context._prodCanWrite(unassignedRow, 'status') === false
  && /not assigned to you/.test(context._prodWriteGateText(peerRow, 'status'))
  && context._prodCanWrite(peerRow, 'comment') === true,
'creative status is assignee-bound in the UI while comment stays same-team-wide');
const ALL_STATUSES = ['triage', 'backlog', 'todo', 'in_progress', 'smm_approval', 'alfred_review', 'rocio_approval', 'video_review',
  'kasper_approval', 'client_approval', 'tweak', 'approved', 'scheduled', 'posted',
  'canceled', 'duplicate'];
ok(JSON.stringify(context._prodCreativeNextStatuses({ sourceStatus: 'in_progress' }).slice().sort()) === JSON.stringify(ALL_STATUSES.slice().sort())
  && context._prodCreativeNextStatuses({ sourceStatus: 'approved' }).length === ALL_STATUSES.length
  && context._prodCreativeNextStatuses({}).length === 0,
'the browser table offers every status out of any real status, and still nothing out of an unknown one');
context.identity = { role: 'admin', member: { id: 'boss', team: null } };
ok(context._prodCanWrite(reviewerRow, 'status') === true
  && context._prodCanWrite(peerRow, 'status') === true,
'Admin authority is unchanged by the creative state machine');
context.identity = { role: 'creative', member: { id: 'me', team: 'video' } };
context.identity = null;
ok(context._prodCanWrite(video, 'status') === false, 'missing verified staff identity fails closed');
const deniedAttrs = context._prodWriteGateAttrs(video, 'due', { tip: 'Set due date' });
ok(deniedAttrs.includes('data-prod-write="off"')
  && deniedAttrs.includes('aria-disabled="true"')
  && deniedAttrs.includes('aria-description="Sign in with your staff account to edit."')
  && deniedAttrs.includes('data-prod-tip="Sign in with your staff account to edit."'),
'signed-out controls expose the exact staff sign-in lock to styling, accessibility, and tooltips');
context.identity = { role: 'smm', member: { team: null } };
context._prodState.authority.video = 'syncview';
const allowedAttrs = context._prodWriteGateAttrs(video, 'assignee', { title: 'Alex Editor', tip: 'Assignee: Alex Editor' });
ok(allowedAttrs.includes('data-prod-write="on"')
  && allowedAttrs.includes('aria-disabled="false"')
  && allowedAttrs.includes('aria-description="Alex Editor"')
  && allowedAttrs.includes('data-prod-tip="Assignee: Alex Editor"'),
'writable controls preserve their allowed-state title and tooltip copy');

ok(/PROD_WRITE_EF_URL\s*=\s*CAL_SUPABASE_URL \+ '\/functions\/v1\/production-write'/.test(source), 'browser uses the one authenticated Production write gateway');
ok(/operation,\s*surface: 'production',\s*entity: 'deliverable',\s*id: issue\.id/.test(source), 'gateway envelope pins Production surface and native deliverable identity');
ok(/payload\.expected_updated_at = issue\.updatedRaw/.test(source)
  && /payload\.expected_status = issue\.sourceStatus/.test(source),
'scalar writes carry current-row CAS and status transitions carry current status');
ok(/headers: _syncviewEfHeaders\(\{[\s\S]{0,320}\}, PROD_WRITE_EF_URL\)/.test(source), 'verified staff role key and roster actor are attached by the shared EF header path');
const corsBlock = (edge.match(/"Access-Control-Allow-Headers":\s*\[([\s\S]*?)\]\.join\("[, ]+"\)/) || [])[1] || '';
const allowedHeaders = new Set(Array.from(corsBlock.matchAll(/"([^"]+)"/g), match => match[1].toLowerCase()));
const callerHeaders = new Set();
const productionWriteCallers = [
  ['_writeUiGatewayPost', 'WRITE_UI_PRODUCTION_WRITE_URL'],
  ['_writeUiReadRepairReceipt', 'WRITE_UI_PRODUCTION_WRITE_URL'],
  ['_runNativeIntakeJob', 'PROD_WRITE_EF_URL'],
  ['_prodLoadCreateOptions', 'PROD_WRITE_EF_URL'],
  ['_prodPostCreatePayload', 'PROD_WRITE_EF_URL'],
  ['_prodGatewayWrite', 'PROD_WRITE_EF_URL'],
];
let parsedProductionWriteCallers = 0;
for (const [name, urlConstant] of productionWriteCallers) {
  const body = extract(name);
  const pattern = new RegExp(`headers:\\s*_syncviewEfHeaders\\(\\{([\\s\\S]*?)\\}\\s*,\\s*${urlConstant}\\)`);
  const object = (body.match(pattern) || [])[1] || '';
  if (object) parsedProductionWriteCallers++;
  for (const match of object.matchAll(/(?:^|[,\n])\s*(?:['"]([^'"]+)['"]|([A-Za-z][A-Za-z0-9-]*))\s*:/g)) {
    callerHeaders.add(String(match[1] || match[2]).toLowerCase());
  }
}
for (const match of extract('_syncviewEfHeaders').matchAll(/out\[['"]([^'"]+)['"]\]\s*=/g)) {
  callerHeaders.add(match[1].toLowerCase());
}
ok(parsedProductionWriteCallers === productionWriteCallers.length,
  'the CORS contract enumerates every SPA production-write caller');
ok(callerHeaders.size > 0 && Array.from(callerHeaders).every(header => allowedHeaders.has(header)),
  'production-write CORS allows every explicit header added by all SPA callers and the shared credential helper');
ok(callerHeaders.has('x-syncview-source') && allowedHeaders.has('x-syncview-source'),
  'write-UI source attribution survives browser preflight');
ok(!/payload\.test_override/.test(source)
  && !/_prodTestWriteOverride/.test(source.slice(source.indexOf('async function _prodGatewayWrite'), source.indexOf('async function _prodRunPickerWrite')))
  && !/legacy_parity\s*=|legacy_parity:/.test(source.slice(source.indexOf('async function _prodGatewayWrite'), source.indexOf('async function _prodRunPickerWrite'))),
'no browser write path can stamp test_override, and Production never requests legacy parity');
ok(/json\.native_committed !== true/.test(source) && /_prodApplyGatewayRow\(json\.row\)/.test(source), 'UI accepts success only after the gateway proves a native commit');
ok(/const previousDueDate = issue\.dueRaw/.test(extract('_prodGatewayWrite'))
  && /rowHasDueDate && \(operation === 'due' \|\| committedDueDate !== previousDueDate\)/.test(extract('_prodGatewayWrite'))
  // Sent even when this tab has not loaded Workload (the receipt is for OTHER
  // tabs' boards), through the area registry, which calls the same function.
  && /const receiptRow = json\.row;\s*svArea\('workload'\)\.then\(wl => wl\.publishNativeDueReceipt\(receiptRow\)/.test(extract('_prodGatewayWrite'))
  && /publishNativeDueReceipt: row => wlPublishNativeDueReceipt\(row\)/.test(source),
'exact Production due writes and status-driven due changes broadcast through the native sibling-tab convergence signal');
ok(/team_is_linear_authoritative[\s\S]{0,220}_prodRefreshAuthority/.test(source), 'a stale-tab authority rejection immediately refreshes the local stance');
ok(/setInterval\([\s\S]{0,220}_prodRefreshAuthority\(\{ silent: true \}\)[\s\S]{0,80}30000/.test(source)
  && /_prodRefreshAuthority\(\{ silent: true \}\);\s*_prodLoadData/.test(source),
'open tabs re-read authority on a bounded timer and every focus/refresh path');
ok(/kind === 'assign' \? 'assignee' : kind/.test(source)
  && /PROD_STATUS_FROM_ARTIFACT\[value\]/.test(source)
  && /_prodDueIso\(value\)/.test(source),
'status, assignee, and ISO due-date pickers route through gateway operations');
ok(/action: 'labels_read', surface: 'production', id/.test(source)
  && /json\.complete !== true/.test(extract('_prodEnsureLabels'))
  && /selected_label_ids/.test(extract('_prodAdoptLabelPayload'))
  && /selected_labels/.test(extract('_prodAdoptLabelPayload')),
'labels use a protected complete catalog/selection read and reject partial state');
ok(/const verificationEpoch = _syncviewStaffVerificationEpoch/.test(extract('_prodEnsureLabels'))
  && /const requestToken = _prodNextLabelRequestToken\(id\)/.test(extract('_prodEnsureLabels'))
  && (extract('_prodEnsureLabels').match(/if \(!requestStillCurrent\(\)\) return null;/g) || []).length === 2,
'label reads discard stale responses and errors after sign-out or a newer same-issue read');
ok(/const verificationEpoch = _syncviewStaffVerificationEpoch/.test(extract('_prodRunLabelsWrite'))
  && /const requestToken = _prodNextLabelRequestToken\(id\)/.test(extract('_prodRunLabelsWrite'))
  && /if \(!json\) \{[\s\S]*current\.saving = false;[\s\S]*_prodEnsureLabels\(id, true\)/.test(extract('_prodRunLabelsWrite'))
  && /if \(!requestStillCurrent\(\)\) \{[\s\S]*if \(identityStillCurrent\(\)\) _prodEnsureLabels\(id, true\)/.test(extract('_prodRunLabelsWrite')),
'label write acknowledgements cannot repopulate state after identity or request generation changes');
ok(/_prodState\.writes\.has\(id \+ ':labels'\)/.test(extract('_prodEnsureLabels'))
  && /_prodState\.labels = new Map\(\[\.\.\._prodState\.labels\]\.filter/.test(extract('_prodRefresh')),
'Production refreshes preserve a pending label write and do not race it with an older protected read');
ok(/_prodGatewayWrite\(issue, 'labels', \{ label_ids: labelIds,\s*\.\.\.\(state\.catalogVersion \? \{ catalog_version: state\.catalogVersion \} : \{\}\) \}\)/.test(extract('_prodRunLabelsWrite'))
  && /payload\.expected_updated_at = issue\.updatedRaw/.test(source)
  && /_prodWriteRequestId\(operation\)/.test(extract('_prodGatewayWrite')),
'label toggles send one full selected-id set through the existing CAS/idempotency envelope');
ok(/data-prod-label-search-input/.test(source)
  && /role="checkbox"/.test(source)
  && /_prodLabelColorStyle\(label\)/.test(source)
  && /label\.description \|\| label\.name/.test(source)
  && /layer\.innerHTML && !layer\.contains\(el\)/.test(source),
'label picker exposes search, colors, checkbox selection, and description tooltips inside the active layer');
const createRole = extract('_prodCreateRoleAllowed');
const createGate = extract('_prodCreateGateText');
const ensureOverlays = extract('_prodEnsureOverlays');
const createOptions = extract('_prodLoadCreateOptions');
const createSubmit = extract('_prodSubmitCreate');
const createForm = extract('_prodCreateFormHTML');
const createAssigneeField = extract('_prodCreateAssigneeFieldHTML');
const createAssigneeNormalize = extract('_prodNormalizeCreateAssignees');
const createOpen = extract('_prodOpenCreate');
const createParentChange = extract('_prodCreateParentChange');
const createSavedDraft = extract('_prodCreateSavedDraft');
const createPersistDraft = extract('_prodPersistCreateDraft');
const createRenewIntent = extract('_prodRenewCreateIntent');
const createRecoveryGate = extract('_prodCreateRecoveryGateText');
const createErrorText = extract('_prodCreateErrorText');
const createPayload = extract('_prodCreatePayload');
const createPost = extract('_prodPostCreatePayload');
const createPoll = extract('_prodPollCreatePayload');
const staffPurge = extract('_syncviewStaffPurgeSensitiveState');
ok(/role === 'admin' \|\| role === 'smm'/.test(createRole)
  && /Choose an active roster client/.test(createGate)
  && /client\.raw && client\.raw\.kind[\s\S]{0,100}=== 'test'/.test(createGate)
  && /service-authenticated write drill/.test(createGate + createRecoveryGate)
  && /_prodState\.authority\[team\] !== 'syncview'/.test(createGate)
  && /parent && \(!_prodAttributionResolved\(parent\) \|\| parent\.parent\)/.test(createGate),
'Production creation is Admin/SMM-only, active-roster scoped, authority-gated, and refuses unresolved or nested parents');
ok(/action: 'create_options'[\s\S]{0,160}surface: 'production'[\s\S]{0,120}client_slug: draft\.clientSlug[\s\S]{0,80}team: draft\.team/.test(createOptions)
  && /headers: _syncviewEfHeaders\(\{[\s\S]{0,320}\}, PROD_WRITE_EF_URL\)/.test(createOptions)
  && /json\.complete !== true/.test(createOptions)
  && /_prodNormalizeLabelList\(json\.catalog\)/.test(createOptions)
  && /_prodNormalizeCreateAssignees\(json\.assignees\)/.test(createOptions)
  && /class="prod-create-label-search"/.test(createForm)
  && /type="checkbox"/.test(createForm + extract('_prodCreateCatalogHTML'))
  && /_prodLabelColorStyle\(label\)/.test(extract('_prodCreateCatalogHTML'))
  && /label\.description \|\| label\.name/.test(extract('_prodCreateCatalogHTML')),
'creation loads a protected complete label catalog and exposes search, colors, checkboxes, selected state, and descriptions');
ok(/if \(!Array\.isArray\(values\)\) return null/.test(createAssigneeNormalize)
  && /!id \|\| !name \|\| seen\.has\(id\)/.test(createAssigneeNormalize)
  && /_prodState\.createAssignees \|\| \[\]/.test(extract('_prodCreateAssignees'))
  && /allowedAssignees = new Set\(assignees\.map\(member => member\.id\)\)/.test(createOptions)
  && /draft\.assigneeId && !allowedAssignees\.has\(draft\.assigneeId\)/.test(createOptions)
  && /draft\.assigneeId && !assigneeIds\.has\(draft\.assigneeId\)/.test(createSubmit)
  && /data-prod-create-assignee-field/.test(createForm)
  && /_prodCreateAssigneeFieldHTML\(_prodState\.createDraft\)/.test(extract('_prodRenderCreateAssignees'))
  && /_prodRestRows\('team_members', 'id,name,email,role,team,avatar_color,active'/.test(extract('_prodLoadData'))
  && !/_prodRestRows\('team_members', '[^']*linear_user_id/.test(extract('_prodLoadData')),
'the create assignee picker consumes only protected server-approved IDs/names and never exposes Linear identity mappings in the public Production read');
ok(/operation: 'create'[\s\S]{0,100}surface: 'production'/.test(createPayload)
  && /client_slug: draft\.clientSlug/.test(createPayload)
  && /team: draft\.team/.test(createPayload)
  && /parent_id: draft\.mode === 'subissue' \? draft\.parentId : null/.test(createPayload)
  && /title: String\(draft\.title\)\.trim\(\)/.test(createPayload)
  && /description: String\(draft\.description \|\| ''\)/.test(createPayload)
  && /status: draft\.status/.test(createPayload)
  && /due_date: draft\.dueDate \|\| null/.test(createPayload)
  && /assignee_id: draft\.assigneeId \|\| null/.test(createPayload)
  && /label_ids: \[\.\.\.\(draft\.labelIds \|\| \[\]\)\]/.test(createPayload)
  && /request_id: draft\.requestId/.test(createPayload)
  && /source_edited_at: draft\.sourceEditedAt/.test(createPayload)
  && /_prodCreateValidDate\(draft\.dueDate\)/.test(createSubmit),
'parent and sub-issue creation send the complete guarded payload with exact Markdown, full-year due date, labels, and one intent identity');
ok(((createForm + createAssigneeField).match(/_svSelectHtml\('prodCreate/g) || []).length === 6
  && /_svDateHtml\('prodCreateDue', draft\.dueDate, \{[\s\S]{0,220}today: wlWorkloadTodayISO\(\)[\s\S]{0,220}onchange:/.test(createForm)
  && !/<select\b/.test(createForm)
  && !/<input[^>]*type="date"/.test(createForm)
  && ['Mode', 'Client', 'Team', 'Parent', 'Status', 'Due', 'Assignee'].every(id =>
    new RegExp(`label for="prodCreate${id}Btn"`).test(createForm + createAssigneeField))
  && /e\.defaultPrevented \|\| document\.getElementById\('svDatePickerPopup'\)/.test(ensureOverlays),
'the creation modal uses SyncView select/date controls with the ratified day source and no exposed native picker');
ok(/sessionStorage\.getItem\(PROD_CREATE_DRAFT_KEY\)/.test(createSavedDraft)
  && /requestId:[\s\S]{0,180}_prodWriteRequestId\('create'\)/.test(createSavedDraft)
  && /sourceEditedAt: Number\.isFinite\(Date\.parse/.test(createSavedDraft)
  && /sessionStorage\.setItem\(PROD_CREATE_DRAFT_KEY/.test(createPersistDraft)
  && /draft\.requestId = _prodWriteRequestId\('create'\)/.test(createRenewIntent)
  && /draft\.sourceEditedAt = new Date\(\)\.toISOString\(\)/.test(createRenewIntent)
  && /Number\(error\.status\) >= 500[\s\S]{0,100}draft\.ambiguous = true/.test(createSubmit)
  && /_prodPollCreatePayload\(payload, firstResult\)/.test(createSubmit)
  && /for \(const delay of \[250, 500, 1000\]\)[\s\S]{0,180}_prodPostCreatePayload\(payload\)/.test(createPoll)
  && /json\.mirror_pending[\s\S]{0,120}draft\.ambiguous = true/.test(createSubmit)
  && /code === 'idempotency_conflict'[\s\S]{0,500}error\.nativeCommitted && error\.row && error\.row\.id[\s\S]{0,360}_prodOpenDeliverable\(createdId\)/.test(createSubmit)
  && !/code === 'idempotency_conflict'[\s\S]{0,500}_prodRenewCreateIntent\(\)/.test(createSubmit),
'reload, catching-up polls, and terminal conflicts retain one exact intent; a committed conflict opens the saved native issue instead of minting a duplicate');
ok(/identity_repair_state:linear_raw->identity_repair->>state/.test(source)
  && /identity_repair_reason:linear_raw->identity_repair->>reason/.test(source)
  && /identity_repair_resolved_linear_issue_id:linear_raw->identity_repair->>resolved_linear_issue_id/.test(source)
  && /identityRepair: _prodRawIdentityRepair\(d\)/.test(extract('_prodAdapter'))
  && /_prodHasOwn\(row, 'identity_repair_resolved_linear_issue_id'\)/.test(extract('_prodRawIdentityRepair'))
  && /state === 'resolved'[\s\S]{0,160}resolvedLinearIssueId === currentLinearIssueId/.test(extract('_prodRawIdentityRepair'))
  && /_prodIdentityRepairGateText\(issue\)/.test(extract('_prodCanWrite'))
  && /_prodIdentityRepairGateText\(parent\)/.test(createGate)
  && /data-prod-identity-repair-notice="required"/.test(extract('_prodAttributionNoticeHTML'))
  && /status, description, label, due date, assignee, comment, or sub-issue write/.test(extract('_prodAttributionNoticeHTML'))
  && /'sync_state'/.test(extract('_prodAdoptRow'))
  && /'identity_repair_state'/.test(extract('_prodAdoptRow'))
  && /_prodAdoptRow\(row\);/.test(extract('_prodApplyGatewayRow')),
'a deterministic create-id conflict survives refresh as a visible read-only quarantine for every mutable issue and child-create path');
ok(/const lockedScope = draft\.mode === 'subissue' && !!parent/.test(createForm)
  && /_svSelectHtml\('prodCreateMode'[\s\S]{0,220}disabled: parentFixed \|\| recoveryLocked/.test(createForm)
  && /_svSelectHtml\('prodCreateClient'[\s\S]{0,260}disabled: lockedScope \|\| recoveryLocked/.test(createForm)
  && /_svSelectHtml\('prodCreateTeam'[\s\S]{0,260}disabled: lockedScope \|\| recoveryLocked/.test(createForm)
  && /_svSelectHtml\('prodCreateParent'[\s\S]{0,260}disabled: parentFixed \|\| recoveryLocked/.test(createForm)
  && /_svSelectHtml\('prodCreateStatus'[\s\S]{0,260}disabled: recoveryLocked/.test(createForm)
  && /_svDateHtml\('prodCreateDue'[\s\S]{0,260}disabled: recoveryLocked/.test(createForm)
  && /_svSelectHtml\('prodCreateAssignee'[\s\S]{0,260}disabled: draft\.ambiguous === true/.test(createAssigneeField)
  && /if \(!parent \|\| parent\.parent \|\| !_prodAttributionResolved\(parent\)\)/.test(createParentChange)
  && /draft\.clientSlug = parent\.project/.test(createParentChange)
  && /draft\.team = _prodWriteTeam\(parent\.team\)/.test(createParentChange)
  && /parentId && \(!parent \|\| parent\.parent/.test(createOpen),
'Add Sub locks the parent/client/team scope and nested sub-issue creation stays unavailable');
ok(!/function _prodAddSubIssueButtonHTML/.test(source)
  && !/data-prod-add-subissue/.test(source),
'the Add sub-issue affordance is removed outright, not just gated -- Production cannot create sub-issues (CLAUDE.md)');
ok(/const recovering = !!\(saved && saved\.ambiguous\)/.test(createOpen)
  && /_prodState\.createDraft = recovering[\s\S]{0,80}\? saved/.test(createOpen)
  && /if \(parent && !recovering\)/.test(createOpen)
  && /_prodState\.createDraft\.ambiguous[\s\S]{0,100}_prodCreateRecoveryGateText/.test(createOpen),
'Add Sub cannot retarget an ambiguous saved request and instead reopens its exact recovery intent');
ok(/json\.native_committed !== true[\s\S]{0,100}!json\.row \|\| !json\.row\.id/.test(createPost)
  && /await _prodLoadData\(\{ silent: true \}\)/.test(createSubmit)
  && /if \(_prodIssue\(createdId\)\) _prodOpenDeliverable\(createdId\)/.test(createSubmit),
'creation accepts only a native commit receipt, refreshes Production, and opens the returned row');
ok(!/\btest_override\b|\blegacy_parity\b|\bcard_id\b|\borigin\b|\bcalendar\b|\bsample\b|calendar-upsert|sample-review-upsert/i.test(createSubmit)
  && !/_prodTestWriteOverride/.test(createGate + createOpen + createSubmit)
  && /client\.raw\.kind[\s\S]{0,100}!== 'test'/.test(createForm)
  && /test_scope_service_only/.test(createErrorText)
  && (createPost.match(/fetch\(PROD_WRITE_EF_URL/g) || []).length === 1,
'Production creation cannot self-enter service-only TEST/parity lanes or create, choose, or link Calendar/Samples state');
ok(/_prodState\.createCatalogToken\+\+/.test(staffPurge)
  && /_prodState\.createCatalog = \[\]/.test(staffPurge)
  && /_prodState\.createAssignees = \[\]/.test(staffPurge)
  && /_prodState\.createDraft = null/.test(staffPurge)
  && /sessionStorage\.removeItem\(PROD_CREATE_DRAFT_KEY\)/.test(staffPurge)
  && /_prodClearLayer\(\)/.test(staffPurge)
  && /token !== _prodState\.createCatalogToken \|\| !_prodState\.createDraft/.test(createOptions),
'sign-out purges the create draft/catalog/modal and invalidates delayed create-options responses');
ok(/_prodState\.archiveRepair\.listRequestToken = Number\(_prodState\.archiveRepair\.listRequestToken \|\| 0\) \+ 1/.test(staffPurge)
  && /_prodState\.archiveRepair\.detailRequestToken = Number\(_prodState\.archiveRepair\.detailRequestToken \|\| 0\) \+ 1/.test(staffPurge)
  && /_prodState\.archiveRepair = null/.test(staffPurge)
  && /data-prod-archive-modal[\s\S]{0,120}_prodClearLayer\(\)/.test(staffPurge),
'sign-out clears archive asset repair state, invalidates its in-flight request tokens, and removes its overlay');
ok(/const verificationEpoch = _syncviewStaffVerificationEpoch;[\s\S]{0,900}verificationEpoch === _syncviewStaffVerificationEpoch/.test(extract('_prodArchiveLoadList'))
  && /const verificationEpoch = _syncviewStaffVerificationEpoch;[\s\S]{0,900}verificationEpoch === _syncviewStaffVerificationEpoch/.test(extract('_prodArchiveOpenIssue')),
'archive list and detail responses are bound to the staff verification epoch so a sign-out mid-flight cannot render rescued private links');
ok(/localStorage\.removeItem\(PROD_CACHE_KEY\)/.test(extract('_prodCachePurge'))
  && /_prodCachePurge\(\)/.test(staffPurge)
  && /status === 401 \|\| status === 403\) _prodCachePurge\(\)/.test(extract('_prodLoadData')),
'the production first-paint cache is purged on staff sign-out and on a 401/403 live read (stale after the reland narrows grants)');
ok(/label_selection_out_of_catalog/.test(createErrorText)
  && /assignee_mapping_unavailable/.test(createErrorText)
  && /create_parent_not_found/.test(createErrorText)
  && /production_create_parent_scope/.test(createErrorText)
  && /production_create_parent_nested/.test(createErrorText)
  && /production_create_batch_scope/.test(createErrorText)
  && /production_create_parent_route/.test(createErrorText),
'Production creation maps the gateway’s exact catalog, assignee, and parent-scope failures to actionable recovery copy');
ok(/_prodState\.labels = new Map\(\[\.\.\._prodState\.labels\]\.filter/.test(extract('_prodRefresh'))
  && /_prodEnsureLabels\(openRowId, false\)/.test(extract('_prodRender')),
'refresh discards non-pending label state and reopens from the protected source');
ok(/linear_project_ids/.test(source)
  && /raw_project_id:linear_raw->issue->project->>id/.test(source)
  && /raw_attribution_state:linear_raw->attribution->>state/.test(source)
  && /client\.active !== true/.test(extract('_prodResolveAttributions')),
'F200 attribution reads only active-roster project IDs plus lightweight project/attribution aliases');
ok(/'direct_project'/.test(extract('_prodResolveAttributions'))
  && /'nearest_mapped_ancestor'/.test(extract('_prodResolveAttributions'))
  && /'provisional_child_family'/.test(extract('_prodResolveAttributions'))
  && /persisted\.schema === 'syncview_attribution_v1'/.test(extract('_prodResolveAttributions'))
  && /persisted\.explicit_owner_approved === true/.test(extract('_prodResolveAttributions'))
  && /\^\[a-f0-9\]\{64\}\$/.test(extract('_prodResolveAttributions'))
  && /PROD_ATTRIBUTION_NEEDS/.test(extract('_prodAdapter'))
  && /PROD_ATTRIBUTION_CONFLICT/.test(extract('_prodAdapter')),
'F200 resolves direct, ancestor, owner-proved explicit, provisional, needs-repair, and conflict display states');
ok(/!_prodAttributionResolved\(issue\)/.test(extract('_prodCanWrite'))
  && /data-prod-attribution-chip/.test(source)
  && /This is an attribution repair group, not a client project/.test(extract('_prodOpenProject')),
'non-resolved attribution is visibly repair-only, non-navigable, and excluded from writes');
ok(/action: 'description_read'/.test(extract('_prodEnsureDescription'))
  && /projectionGeneration === _prodState\.projectionGeneration/.test(extract('_prodEnsureDescription'))
  // The client+team scope rule moved into _prodIssueScopeSignature so the
  // terminal tail could apply the SAME rule to an already-landed value
  // (2026-08-31). Still the same comparison, still both halves of it.
  && /_prodIssueScopeSignature\(liveIssue\) === scopeSignature/.test(extract('_prodEnsureDescription'))
  && /authorityProject \|\| issue\.storedClientSlug \|\| issue\.project/.test(extract('_prodIssueScopeSignature'))
  && /_prodWriteTeam\(issue\.team\)/.test(extract('_prodIssueScopeSignature'))
  && /Description could not refresh\. The text shown may be outdated\./.test(extract('_prodEnsureDescription'))
  && /_prodInvalidateScopedReads\(\)/.test(extract('_prodRefresh')),
'description reads use the guarded scope and discard late identity/projection completions immediately on refresh');
// A batch parent writes the POST's description onto the batch row through its
// own operation (2026-09-01), so the call selects between the two. That
// selection moved into _prodDescriptionOperation the same day, because the two
// gates around this call were still hardcoding `description` and refusing the
// write the other arm sends. Pinning the helper pins both arms.
ok(/const operation = _prodDescriptionOperation\(issue\);/.test(extract('_prodSaveDescription'))
  && /_prodSavesPut\(operation, issue, description, seen, /.test(extract('_prodSaveDescription'))
  && /text\.includes\('\\0'\)/.test(extract('_prodDescriptionTrouble')) && /_prodDescriptionTrouble\(state\)/.test(extract('_prodSaveDescription'))
  && /'brief', 'file_url', 'artifact_revision', 'sync_state',\s*'updated_at', 'linear_raw', 'identity_repair_state', 'identity_repair_reason'/.test(extract('_prodAdoptRow')),
'a description goes to the save line as the operation its row needs, a NUL is refused, and the guarded gateway brief is adopted');
// The save itself, executed: the shipped editor and save line against a stand-in for the gateway (helpers/prod-save-line-bench.js).
const descriptionSaves = (async () => {
  const text = '# Hook\n\n* one\n  * two  \n\n<b>raw</b> \\_literal\\_ \u00a0end\n\n';
  const w = world({ rows: [{ id: 'd1', brief: 'before' }] });
  const page = w.page({ editor: true });
  page.openId = 'd1';
  const sends = () => w.server.log.map(entry => entry.body).filter(body => body.operation === 'description');
  // What the guarded read gives the editor.
  const land = () => page.live._prodAdoptDescriptionValue('d1', w.server.rows.get('d1').brief, w.server.rows.get('d1').updated_at);
  const state = () => page.state.descriptions.get('d1');
  const write = value => {
    if (!state().editing) page.live._prodBeginDescriptionEdit('d1');
    state().draft = value;
    page.live._prodSaveDescription(null, 'd1');
  };
  land();
  const read = page.state.descriptionRequestTokens.get('d1') || 0;
  write(text);
  await w.pass(3000);
  ok(sends().length === 1 && sends()[0].description === text && w.server.rows.get('d1').brief === text && state().value === text,
    'description edits preserve exact Markdown, to the last space');
  ok(page.state.descriptionRequestTokens.get('d1') > read, 'and a read that was on its way when they landed cannot put the old text back');

  w.server.change('d1', { brief: 'theirs' });
  write('mine');
  await w.pass(3000);
  ok(w.server.rows.get('d1').brief === 'theirs' && state().editing && state().draft === 'mine' && !!state().error,
    'a text that somebody else overtook is not saved, and stays in the editor with the reason');
  ok(state().value === 'theirs' && state().sourceUpdatedAt === w.server.rows.get('d1').updated_at && state().baseline === text && state().remoteChanged === true,
    'the page knows what the server holds now, with its time stamp, and remembers the text that mine was started from');
  const ids = new Set(sends().map(body => body.request_id));
  write('mine');
  await w.pass(3000);
  ok(w.server.rows.get('d1').brief === 'mine' && !ids.has(sends().pop().request_id), 'so saving again, having seen it, replaces theirs, as a new request');
})();
ok(/state\.draft = value/.test(extract('_prodDescriptionDraftInput'))
  && /state\.error = state\.remoteChanged \? PROD_DESC_CHANGED : ''/.test(extract('_prodDescriptionDraftInput'))
  && /_prodFocusDescriptionControl\(id, _prodDescriptionEditorControl\(state\)\)/.test(extract('_prodSaveDescription')),
'typing keeps the warning that somebody else changed the text, and a text that cannot be saved keeps the focus in the editor');
ok(!/_prodRestRows/.test(extract('_prodLoadBriefs'))
  && /Descriptions are hydrated only on demand through the guarded/.test(extract('_prodLoadBriefs'))
  && /_prodState\.briefsLoaded = true/.test(extract('_prodLoadBriefs')),
'legacy bulk brief hydration is removed; descriptions load only through the protected per-issue reader');
// The editor is in place since 2026-09-06: the visual surface (`rich`) is
// the default and the Markdown textarea (`source`) is one toggle away.
ok(/data-prod-description-control="source"/.test(source)
  && /data-prod-description-control="rich"/.test(source)
  && /data-prod-description-control="markdown-tab"/.test(source)
  && /maxlength="100000"/.test(source)
  && /event\.key === 'Escape'/.test(extract('_prodDescriptionEditorKeydown'))
  && /_prodFocusDescriptionControl\(id, 'edit'\)/.test(extract('_prodCancelDescriptionEdit'))
  && /_prodCaptureDescriptionFocus\(root\)/.test(extract('_prodRender')),
'description source/preview editing is bounded, keyboard accessible, and preserves focus/caret across rerenders');
// F94: assignee candidates come only from the gateway's eligible-assignee
// projection. The browser must not rebuild them from the roster, and must offer
// nothing selectable while the projection is loading, refused, or unavailable.
ok(!/editors\[k\]\.active !== false[\s\S]{0,120}editors\[k\]\.raw\.team/.test(source)
  && /action: 'assignee_options'/.test(source),
'the assign menu never builds its names from the roster');
{
  // Executed: the shipped menu for one team, for two, and while an answer is missing or refused.
  const answers = new Map();
  const team = { v1: 'video', v2: 'video', g1: 'graphics', parent: 'video' };
  const menu = vm.createContext({
    Map, Set,
    _prodIssue: id => (team[id] ? { id, team: team[id], syntheticBatchParent: id === 'parent' } : null),
    _prodWriteTeam: value => value,
    _prodEditors: () => ({ roster: { name: 'Only In The Roster', active: true, raw: { team: 'video' } } }),
    _prodAssigneeOptionsState: value => answers.get(value) || null,
    _prodIcon: () => '', _prodAvatar: () => '', _prodInitials: () => '', _calEsc: String,
  });
  vm.runInContext([extract('_prodAssigneeTeams'), extract('_prodPickerSpec')].join('\n') + '\nthis.spec = _prodPickerSpec;', menu);
  const offered = ids => menu.spec('assign', ids).items.filter(item => !item.disabled).map(item => item.v + (item.ids ? '>' + Array.from(item.ids).join('+') : ''));
  const candidates = (...ids) => ({ status: 'ready', candidates: ids.map(id => ({ id, name: 'Name ' + id })) });
  ok(offered(['v1']).length === 0 && menu.spec('assign', ['v1']).waiting === true, 'assignee choices fail closed while the eligible-assignee projection is not there');
  answers.set('video', { status: 'loading', candidates: [{ id: 'early', name: 'Early' }] });
  ok(offered(['v1']).length === 0, 'and while it is still being read');
  answers.set('video', { status: 'error', error: 'Could not be loaded', candidates: [] });
  ok(offered(['v1']).length === 0 && menu.spec('assign', ['v1']).notice === 'Could not be loaded' && menu.spec('assign', ['v1']).noticeRetry === true,
    'and when it was refused: the reason and a way to try again, and no names');
  answers.set('video', candidates('a', 'b'));
  ok(offered(['v1', 'v2']).join() === '_,a>v1+v2,b>v1+v2', 'with an answer, exactly the people in it');
  ok(offered(['v1', 'g1']).join() === 'a>v1,b>v1' && menu.spec('assign', ['v1', 'g1']).waiting === true,
    'a selection of videos and graphics offers a name only for the issues of its own team, and nothing for a team without an answer');
  answers.set('graphics', candidates('c'));
  ok(offered(['v1', 'g1', 'v2']).join() === '_,a>v1+v2,b>v1+v2,c>g1', 'and everybody once both teams have answered');
}
ok(/data-prod-comment-form/.test(source)
  && /audience: draft\.audience/.test(source)
  && /maxlength="20000"/.test(source),
'native composer sends bounded body plus explicit internal/client audience');
ok(/if \(draft\.body !== body\) draft\.requestId = ''/.test(source)
  && /if \(!draft\.requestId\) draft\.requestId = _prodWriteRequestId\('comment'\)/.test(source),
'an ambiguous comment retry keeps one request id until the semantic draft changes');
ok(!/localStorage[\s\S]{0,100}commentDrafts|commentDrafts[\s\S]{0,100}localStorage/.test(source), 'comment drafts remain memory-only');
ok(/code === 'write_conflict'/.test(source) && /Current values were reloaded/.test(source), 'conflicts surface the reloaded-current-row retry path');
ok(/await _prodRebaseCommentEditDraft\(id, draft, error\)/.test(source)
  && /draft\.expectedVersion = Number\(refreshed\.version\)/.test(extract('_prodRebaseCommentEditDraft'))
  && /draft\.expectedUpdatedAt = String\(refreshed\.row_updated_at\)/.test(extract('_prodRebaseCommentEditDraft'))
  && /draft\.currentBody = String\(refreshed\.body/.test(extract('_prodRebaseCommentEditDraft'))
  && /draft\.requestId = ''/.test(extract('_prodRebaseCommentEditDraft'))
  && /draft\.rebased = true/.test(extract('_prodRebaseCommentEditDraft')),
'Production second-device edit conflicts preserve the draft, refresh the exact CAS cursor, and reset intent identity');
const rowRenderers = ['_prodRow', '_prodSubIssueRowHTML', '_prodProjectIssueRowHTML'].map(extract);
ok(rowRenderers.every(body => /_prodWriteGateAttrs\([^,]+, 'due'/.test(body)
  && /_prodWriteGateAttrs\([^,]+, 'assignee'/.test(body)),
'list, sub-issue, and project-issue rows share due and assignee gate attributes');
ok(/_prodWriteGateAttrs\(issue, 'status'/.test(extract('_prodStatusIcon'))
  && ['status', 'assignee', 'due'].every(operation => extract('_prodFactButtons').includes(`_prodWriteGateAttrs(d, '${operation}'`)),
'status icons and detail properties reuse the shared write-gate attribute helper');

(async () => {
  const draft = {
    action: 'edit',
    commentId: 'comment-fixture',
    body: 'local draft survives',
    expectedVersion: 2,
    expectedUpdatedAt: '2026-07-23T10:00:00Z',
    currentBody: 'old remote',
    requestId: 'stale-intent',
    lifecycleRequestId: 'stale-lifecycle',
    error: '',
    rebased: false,
  };
  const rebaseContext = {
    result: null,
    _prodState: { commentDrafts: new Map([['issue-fixture', draft]]) },
    _prodComments: {
      async readCanonical() { return true; },
      find() {
        return {
          id: 'comment-fixture',
          body: 'newer remote body',
          version: 3,
          row_updated_at: '2026-07-23T10:05:00Z',
        };
      },
    },
  };
  vm.createContext(rebaseContext);
  vm.runInContext(
    extract('_prodRebaseCommentEditDraft').replace(
      'function _prodRebaseCommentEditDraft',
      'async function _prodRebaseCommentEditDraft',
    )
      + '\nresult = _prodRebaseCommentEditDraft("issue-fixture", _prodState.commentDrafts.get("issue-fixture"), {status:409});',
    rebaseContext,
  );
  await rebaseContext.result;
  ok(draft.body === 'local draft survives'
    && draft.currentBody === 'newer remote body'
    && draft.expectedVersion === 3
    && draft.expectedUpdatedAt === '2026-07-23T10:05:00Z'
    && draft.requestId === ''
    && draft.lifecycleRequestId === ''
    && draft.rebased === true,
  'second-device conflict refresh retains local text and makes the next submit target the current server version');

  await descriptionSaves;
  await authorityReads;
  if (failures) {
    console.error(`\n${failures} Production write UI check(s) failed`);
    process.exit(1);
  }
  console.log('\nProduction write UI checks passed');
})().catch(error => {
  console.error(error && error.stack ? error.stack : String(error));
  process.exit(1);
});

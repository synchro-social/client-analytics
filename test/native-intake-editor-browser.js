'use strict';
// Always-offline actual browser functions. No credential, network or SQL input.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const {extractFunction}=require('./helpers/extract-function');
const {pinnedShow}=require('./helpers/pinned-source');
const root=path.join(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const base='69ae5d338486bd8084e6bbdbe65be1c44f63dbe1';
/*
 * The gateway baseline had to split from `base` at the 2026-09-15 catch-up.
 *
 * `base` (69ae5d33) is a BRANCH commit: it already carries this branch's
 * native-epoch routing through autoAssigneeForIntake/intakeAssigneePool. Frozen
 * main carries the auto-assign opt-out and none of the native work. So after
 * merging main, NO single pre-existing commit holds both, and the four gateway
 * symbols below could not be byte-equal to either one.
 *
 * Re-baselining the gateway to the reviewed catch-up merge is the honest move:
 * that commit is exactly "branch native work + main's opt-out", it is the state
 * the owner reviewed, and the guard keeps its full strength against every later
 * change. `base` stays where it is so the browser comparison above keeps its
 * longer history.
 */
const gatewayBase='8a63649b261f09dcf140dd9c0de6e0d5c8fdd6f8';
/*
 * `base` and the two native-attribution commits below were commits of one feature branch that main squashed
 * (87283f927). They were reachable on GitHub and did not come over when the repository restarted on GitLab
 * (13 Nov 2026), and the history backup holds only what was on a branch, so their bytes are gone. Where they
 * cannot be read, the comparisons that need them are made against the GitLab snapshot instead (db3bf24, the
 * tree of GitHub main at f227e6ae1, on which this suite ran green). That is a whole-symbol equality with no
 * accounted regions, so it is stricter, not looser; every accounted block below is still found exactly once.
 * The other pins are read through test/helpers/pinned-source.js (git, or a committed extract).
 */
const SNAPSHOT='db3bf2419';
let historicBase=true;
try{pinnedShow(base,'supabase/functions/production-write/index.ts');pinnedShow('ecb6db5f76ce142193ae589dc6ccb55e4693c11e','supabase/functions/production-write/index.ts');}catch{historicBase=false;}
const oldHtml=historicBase?pinnedShow(base,'index.html'):null;
const oldGateway=historicBase?pinnedShow(base,'supabase/functions/production-write/index.ts'):null;
const snapshotGateway=historicBase?null:execFileSync('git',['show',SNAPSHOT+':supabase/functions/production-write/index.ts'],{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024});
const gatewaySymbolSource=pinnedShow(gatewayBase,'supabase/functions/production-write/index.ts');
const gateway=fs.readFileSync(path.join(root,'supabase/functions/production-write/index.ts'),'utf8');
let checks=0;
function pass(label){checks++;console.log('ok '+label);}
if(historicBase){
 assert.equal(extractFunction(html,'_calLegacyVideoEditorPool').replace('_calLegacyVideoEditorPool','_calNativeVideoEditorPool'),extractFunction(oldHtml,'_calNativeVideoEditorPool'));
}else{
 const snapshotFragment=execFileSync('git',['show',SNAPSHOT+':src/index/170-calendar-links-status.js.part'],{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024});
 assert.equal(extractFunction(html,'_calLegacyVideoEditorPool'),extractFunction(snapshotFragment,'_calLegacyVideoEditorPool'));
}
pass('provider browser loader body remains exact');
for(const symbol of ['intakeAssigneePool','assertEligibleAssignee']) {
 assert.equal(extractFunction(gateway,symbol),extractFunction(gatewaySymbolSource,symbol));pass(symbol+' remains exact');
}
/*
 * B2 Slice 8 (production-write makes no Linear reads) changed exactly one line
 * of handleCreateOptions: its catalog now comes from the native label catalog
 * instead of Linear. That one literal is named here; every other byte must
 * still equal the reviewed baseline, and each literal occurs exactly once.
 */
{
 const CATALOG_WAS='    linearLabelCatalog(scope.teamId, scope.team),\n';
 const CATALOG_NOW='    nativeCatalogOrHeld(supabase, scope.team),\n';
 const was=extractFunction(gatewaySymbolSource,'handleCreateOptions'),now=extractFunction(gateway,'handleCreateOptions');
 assert.equal(was.split(CATALOG_WAS).length,2);assert.equal(now.split(CATALOG_NOW).length,2);
 assert.equal(now,was.replace(CATALOG_WAS,CATALOG_NOW));
 assert.ok(!/linearLabelCatalog|api\.linear\.app/.test(gateway));
 pass('handleCreateOptions remains exact apart from its native-only catalog source');
}
/*
 * autoAssigneeForIntake is no longer byte-equal to the reviewed baseline, and
 * that is the point of this guard working. The open-work count moved into the
 * database on 2026-09-19 (`production_native_intake_open_load`): the parent
 * half of what this function used to download had reached 3,232 rows against
 * PostgREST's 1,000-row cap, so the picker refused the truncated answer and the
 * Create Post Video editor dropdown greyed out, while this path -- which had no
 * completeness check at all -- had been balancing on a truncated count.
 *
 * Rather than re-baseline the whole symbol, the exact bytes that changed are
 * named here, the same way this suite already treats handleIntakeCreate's
 * additive routing metadata: everything outside this one contiguous region must
 * still be byte-identical to the reviewed baseline, and each literal must occur
 * exactly once on its own side. Any other drift in this function still fails.
 */
const OPEN_LOAD_WAS = `  const { data: deliverables, error: loadError } = await supabase.from("deliverables")
    .select("assignee_id,status,linear_issue_uuid")
    .eq("team", "video")
    .in("status", INTAKE_LOAD_LIVE_STATUSES as unknown as string[]);
  if (loadError) throw new GatewayError(503, "assignee_load_unavailable");
  /*
   * A BATCH PARENT IS NOT ON ANYONE'S PLATE.
   *
   * Measured 2026-08-27: 75 of 535 open deliverable rows are batch parent
   * issues — the container that titles a batch and carries its brief — about
   * 30 of them assigned to a person. Counting them here charged an editor for
   * a row nobody can complete, so the "freest" pick drifted toward whoever
   * happened to hold fewer briefs, not fewer videos. A row is a parent when
   * some other row names its issue as \`raw_issue_parent_id\`; children may sit
   * in any status, so the parent set is read over the whole team rather than
   * derived from the open rows alone. If this read fails the count proceeds
   * uncorrected — a slightly skewed suggestion beats a refused submission.
   *
   * The read goes to production_deliverables_browser_v1, NOT the deliverables
   * table: raw_issue_parent_id is a view-derived column and does not exist on
   * the table. The first shipped version asked the table for it, PostgREST
   * answered 42703, and because a failed read here degrades to an empty set BY
   * DESIGN, the correction silently never applied (found 2026-08-27 when the
   * same wrong column killed the B1 import lane, which does NOT degrade).
   */
  let parentUuids = new Set<string>();
  try {
    const { data: parentRows } = await supabase.from("production_deliverables_browser_v1")
      .select("raw_issue_parent_id")
      .eq("team", "video")
      .not("raw_issue_parent_id", "is", null);
    parentUuids = new Set(((parentRows || []) as JsonMap[])
      .map(row => clean(row.raw_issue_parent_id)).filter(Boolean));
  } catch (_) { parentUuids = new Set<string>(); }
  const load = new Map(editors.map(member => [clean(member.id), 0]));
  for (const row of (deliverables || []) as JsonMap[]) {
    if (parentUuids.has(clean(row.linear_issue_uuid))) continue;
    const id = clean(row.assignee_id);
    if (load.has(id)) load.set(id, Number(load.get(id) || 0) + 1);
  }
`;
const OPEN_LOAD_IS = `  const counted = await intakeOpenLoad(supabase, "video", "assignee_load_unavailable");
  /*
   * A BATCH PARENT IS NOT ON ANYONE'S PLATE.
   *
   * Measured 2026-08-27: 75 of 535 open deliverable rows are batch parent
   * issues — the container that titles a batch and carries its brief — about
   * 30 of them assigned to a person. Counting them here charged an editor for
   * a row nobody can complete, so the "freest" pick drifted toward whoever
   * happened to hold fewer briefs, not fewer videos. A row is a parent when
   * some other row names its issue as \`raw_issue_parent_id\`; children may sit
   * in any status, so the parent set is read over the whole team rather than
   * derived from the open rows alone.
   *
   * The exclusion now happens inside the same SQL aggregate as the count, so
   * the two populations can no longer disagree and there is no second read to
   * degrade. It also ends this path's older hazard in the other direction: the
   * open-work read here had no completeness check, so once the live population
   * passed PostgREST's 1,000-row cap it had been balancing on a silently
   * truncated count. One aggregate, or a refusal.
   */
  const load = new Map(editors.map(member =>
    [clean(member.id), Number(counted.get(clean(member.id)) || 0)]));
`;
{
 const baselineBody=extractFunction(gatewaySymbolSource,'autoAssigneeForIntake');
 const currentBody=extractFunction(gateway,'autoAssigneeForIntake');
 assert.equal(baselineBody.split(OPEN_LOAD_WAS).length,2);
 assert.equal(currentBody.split(OPEN_LOAD_IS).length,2);
 assert.equal(currentBody,baselineBody.replace(OPEN_LOAD_WAS,OPEN_LOAD_IS));
 pass('autoAssigneeForIntake differs from the baseline by exactly the SQL open-load swap');
}
// Accepted native intake now adds routing metadata to its terminal response.
// Remove ONLY these exact additive bytes before pinning the entire historical
// handler. Authorization, intake/receipt creation and every old response field
// must still match; this does not waive arbitrary handler drift.
/*
 * B2 Slice 8 (every team SyncView-authoritative; production-write never calls
 * linear-outbound) changed exactly these bounded regions of the handler: the
 * per-team parity derivation is constant false, the legacy-parity gate call is
 * gone, and each drain leg is the static not-applicable mirror result with
 * mirror_pending false. Each [now, was] pair must occur exactly once and is put
 * back before the whole-handler equality below, so no other drift is waived.
 */
const SLICE8_INTAKE_CHANGES=[
 ["    authorityByTeam[team] = principal.testOnly ? \"syncview\" : await authorityFor(supabase, team);\n    // Every team is SyncView-authoritative (B2 Slice 8): no parity lane.\n    parityByTeam[team] = false;\n",
  "    authorityByTeam[team] = principal.testOnly ? \"syncview\" : await authorityFor(supabase, team);\n    // Native intake is already an authenticated native-first flow. The server\n    // selects parity only for the still-Linear-authoritative leg; a mixed\n    // graphics-first request therefore takes one normal and one parity lane.\n    parityByTeam[team] = !principal.testOnly && authorityByTeam[team] === \"linear\";\n    if (nativeEpochByTeam[team] && parityByTeam[team]) throw new GatewayError(409, \"team_is_linear_authoritative\");\n"],
 ["    generationByTeam[team] = await f27WriteAuthorizationGeneration(supabase, team);\n  }\n",
  "    generationByTeam[team] = await f27WriteAuthorizationGeneration(supabase, team);\n  }\n  if (Object.values(parityByTeam).some(Boolean)) await assertLegacyParityEnabled(supabase);\n"],
 ["     * be resolved for each team. That happens a few lines below -- the shared\n     * route and `ownsDistinctParent`. (The Linear parent read that used to\n     * compare the parent issue's PROJECT was removed in B2 Slice 8; a route\n     * that would need it now fails closed.) A batch that genuinely cannot\n",
  "     * be resolved for each team. That happens a few lines below -- the shared\n     * route, `ownsDistinctParent`, and `validateLinearBatchParent`, which still\n     * compares the parent issue's PROJECT and so still refuses the mirrored\n     * shape `synthesizeParentMap` can produce. A batch that genuinely cannot\n"],
 ["    drainPlans = await providerDrainPlans(supabase, drainPlans);\n    const mirrorResults: JsonMap[] = drainPlans.map(plan => ({\n      dedup_key: plan.dedup_key,\n      ...notApplicableMirror(),\n    }));\n    const mirrorPending = false;\n",
  "    drainPlans = await providerDrainPlans(supabase, drainPlans);\n    const mirrorResults: JsonMap[] = [];\n    for (const plan of drainPlans) {\n      if (plan.targeted === true) {\n        mirrorResults.push({ dedup_key: plan.dedup_key, ...await targetedDrain(clean(plan.dedup_key), principal) });\n      }\n    }\n    const syncviewLiveDrain = drainPlans.some(plan => plan.targeted !== true\n      && authorityByTeam[normalizeTeam(plan.team)] === \"syncview\")\n      && await outboundLiveForDrain(supabase);\n    if (syncviewLiveDrain) {\n      scheduleSyncviewLiveDrains(\n        drainPlans.filter(plan => plan.targeted !== true\n          && authorityByTeam[normalizeTeam(plan.team)] === \"syncview\")\n          .map(plan => clean(plan.dedup_key)),\n        principal,\n      );\n    }\n    const targetedFailure = mirrorResults.some(result => result.acknowledged !== true);\n    const hasNormalPending = drainPlans.some(plan => plan.targeted !== true);\n    const mirrorPending = targetedFailure || hasNormalPending;\n"],
 ["      started_at_create_normalized: startedAtCreate.normalized,\n    }, exactReplay ? 200 : 201);\n",
  "      started_at_create_normalized: startedAtCreate.normalized,\n    }, targetedFailure ? 202 : (exactReplay ? 200 : 201));\n"],
 ["  drainPlans = await providerDrainPlans(supabase, drainPlans);\n  const mirrorResults: JsonMap[] = drainPlans.map(plan => ({\n    dedup_key: plan.dedup_key,\n    ...notApplicableMirror(),\n  }));\n",
  "  drainPlans = await providerDrainPlans(supabase, drainPlans);\n  const mirrorResults: JsonMap[] = [];\n  for (const plan of drainPlans) {\n    if (plan.targeted === true) {\n      mirrorResults.push({ dedup_key: plan.dedup_key, ...await targetedDrain(clean(plan.dedup_key), principal) });\n    }\n  }\n  const syncviewLiveDrain = drainPlans.some(plan => plan.targeted !== true\n    && authorityByTeam[normalizeTeam(plan.team)] === \"syncview\")\n    && await outboundLiveForDrain(supabase);\n  if (syncviewLiveDrain) {\n    scheduleSyncviewLiveDrains(\n      drainPlans.filter(plan => plan.targeted !== true\n        && authorityByTeam[normalizeTeam(plan.team)] === \"syncview\")\n        .map(plan => clean(plan.dedup_key)),\n      principal,\n    );\n  }\n"],
 ["  }\n  const mirrorPending = false;\n",
  "  }\n  const targetedFailure = mirrorResults.some(result => result.acknowledged !== true);\n  const hasNormalPending = drainPlans.some(plan => plan.targeted !== true);\n  const mirrorPending = targetedFailure || hasNormalPending;\n"],
 ["    started_at_create_normalized: startedAtCreate.normalized,\n  }, 201);\n",
  "    started_at_create_normalized: startedAtCreate.normalized,\n  }, targetedFailure ? 202 : 201);\n"]
];
function slice8Restore(source){
 let out=source;
 for(const [now,was] of SLICE8_INTAKE_CHANGES){
  assert.equal(out.split(now).length,2,'B2 Slice 8 intake block must occur exactly once');
  out=out.replace(now,was);
 }
 return out;
}
const currentIntake=slice8Restore(extractFunction(gateway,'handleIntakeCreate'));
const materializationBlock=`  // Browser routing metadata only. The epoch was resolved server-side from
  // the accepted manifest/receipt before any provider read; absent metadata
  // intentionally leaves existing provider-era browser jobs unchanged.
  const cardMaterialization = teamList.length > 0
    && currentResponseItems.length === plannedItems.length
    && teamList.every(team => !!clean(nativeEpochByTeam[team]))
    && currentResponseItems.every(item => !!clean(nativeEpochByTeam[normalizeTeam(item.team)]))
    ? { version: 1, native_epochs: Object.fromEntries(teamList.map(team => [team, nativeEpochByTeam[team]])) }
    : null;
`;
const materializationField='    ...(cardMaterialization ? { card_materialization: cardMaterialization } : {}),\n';
assert.equal(currentIntake.split(materializationBlock).length,2);
assert.equal(currentIntake.split(materializationField).length,2);
const legacyParameter='  requireNativeCompletion = false,\n';
const legacyGuard=`  // Server-owned legacy triage may NEVER fall back to provider preparation.
  // The existing epoch RPC binds prior acceptance and fails closed on drift.
  if (requireNativeCompletion && teamList.some(team => !nativeEpochByTeam[team])) {
    throw new GatewayError(409, "legacy_intake_native_epoch_required");
  }
`;
assert.equal(currentIntake.split(legacyParameter).length,2);
assert.equal(currentIntake.split(legacyGuard).length,2);
// The owner's merged post-naming release is an independently pinned change.
// Account for its exact three handler additions, retaining the whole-handler
// equality check around them rather than waiving unrelated intake drift.
const namingRelease='70715496a44e7120f0b819deafdb84cd62d78f9b';
const namedGateway=pinnedShow(namingRelease,'supabase/functions/production-write/index.ts');
const namedIntake=extractFunction(namedGateway,'handleIntakeCreate');
function pinnedSlice(start,end){const a=namedIntake.indexOf(start),b=namedIntake.indexOf(end,a);assert(a>=0&&b>a);return namedIntake.slice(a,b);}
let intakeWithoutNaming=currentIntake;
for(const block of [pinnedSlice('    /* The optional post name','    if ((!appendToBatch'),pinnedSlice('  /*\n   * ONE NAME PER CARD','  const plannedItems: JsonMap[] = [];')]){
 assert.equal(intakeWithoutNaming.split(block).length,2);intakeWithoutNaming=intakeWithoutNaming.replace(block,'');
}
const titleBlock=pinnedSlice('    /*\n     * v8 (2026-09-07)','    const sourceBrief');
assert.equal(intakeWithoutNaming.split(titleBlock).length,2);
intakeWithoutNaming=intakeWithoutNaming.replace(titleBlock,'    const title = team === "graphics" ? `${intakeTitlePrefix}Thumbnail ${videoNumber}` : clean(item.title) || fallbackTitle;\n');
const namedIntent='["team", "title", "name", "brief", "videoNumber", "number", "status", "assignee_id", "due_date", "priority", "card_id", "sort_key"]';
assert.equal(intakeWithoutNaming.split(namedIntent).length,2);
intakeWithoutNaming=intakeWithoutNaming.replace(namedIntent,namedIntent.replace('"name", ',''));
// PR #1361 (Submit-tab notes no longer block AI thumbnail generation) is a
// SECOND independently pinned change inside this same handler, merged into
// main after the lane-B gateway was lifted. It gets the identical treatment
// as the naming release above -- account for its exact two additions,
// retaining the whole-handler equality check around them rather than waiving
// unrelated intake drift. Both sides come from PINNED SHAs and neither is
// hardcoded here: the release commit supplies the text to account for, and
// its first parent supplies the text to put back. That is what keeps this
// honest -- a literal typed into the suite would drift silently, and it would
// also let an edit to these regions be waived by editing the suite. The two
// regions are the retired-restore doc comment and the brief expression that
// now combines a caller note with the labelled generated line.
const thumbnailRelease='2c87a9430805ff74e24bccdb4ed2d04b34c6b1a0';
const preThumbnailRelease='b42f7025189344aad1bef5acab6b91973c5ae34c';
function pinnedIntake(sha){
 return extractFunction(pinnedShow(sha,'supabase/functions/production-write/index.ts'),'handleIntakeCreate');
}
const thumbnailIntake=pinnedIntake(thumbnailRelease),preThumbnailIntake=pinnedIntake(preThumbnailRelease);
function boundedSlice(source,start,end){
 const a=source.indexOf(start),b=source.indexOf(end,a);
 assert(a>=0&&b>a,'block boundaries not found');
 assert.equal(source.split(start).length,2,'block start is not unique');
 return source.slice(a,b);
}
for(const [start,end] of [
 ['   * It stays retired.','  const graphicBatchContext'],
 ['    const existingBrief','    const priority = item.priority'],
]) {
 const after=boundedSlice(thumbnailIntake,start,end),before=boundedSlice(preThumbnailIntake,start,end);
 assert.notEqual(after,before,'accounted #1361 block is not actually a change');
 assert.equal(intakeWithoutNaming.split(after).length,2,'the lifted handler does not carry #1361 exactly once');
 intakeWithoutNaming=intakeWithoutNaming.replace(after,before);
}
// The reviewed native-attribution repair passes the already accepted epoch to
// the persisted stamp. Account for exactly that one call-site line from its
// pinned commit and parent; keep the rest of the historical handler frozen.
const nativeAttributionRelease='42c1d00c4b9095ce6754a895705c79ea8c965ccd';
const preNativeAttributionRelease='ecb6db5f76ce142193ae589dc6ccb55e4693c11e';
function attributionCallLine(sha){
 const lines=pinnedIntake(sha).split('\n').filter(line=>line.includes('linear_raw: { attribution: intakeAttribution('));
 assert.equal(lines.length,1,'native attribution call-site must be unique');
 return lines[0];
}
const nativeAttributionAfter=historicBase?attributionCallLine(nativeAttributionRelease):null;
const nativeAttributionBefore=historicBase?attributionCallLine(preNativeAttributionRelease):null;
if(historicBase)assert.notEqual(nativeAttributionAfter,nativeAttributionBefore);
// New native rows have a known empty label set. Account for this exact bounded
// initialization while retaining whole-handler equality for every other line.
const nativeLabelInitialization=`      linear_raw: {
        attribution: intakeAttribution(client, team, projectByTeam[team] || "", nativeEpochByTeam[team] || ""),
        ...(nativeEpochByTeam[team] ? { issue: { labelIds: [], labels: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } } : {}),
      },`;
assert.equal(intakeWithoutNaming.split(nativeLabelInitialization).length,2);
if(historicBase){
 intakeWithoutNaming=intakeWithoutNaming.replace(nativeLabelInitialization,nativeAttributionAfter);
 assert.equal(intakeWithoutNaming.split(nativeAttributionAfter).length,2);
 intakeWithoutNaming=intakeWithoutNaming.replace(nativeAttributionAfter,nativeAttributionBefore);
}
// OPEN_REPAIRS 254: after each native commit the gateway links the EXISTING
// card's empty deliverable slots itself (card-link.mjs). Account for exactly
// those lines, each present once, and keep the rest of the handler frozen.
for(const line of [
 '    const cardLink = await linkCardsToCreatedDeliverables(supabase, responseItems);\n',
 '      card_link: cardLink,\n',
 '  const cardLink = await linkCardsToCreatedDeliverables(supabase, currentResponseItems);\n',
 '    card_link: cardLink,\n',
 // OPEN_REPAIRS 436: the raw copy of the request, stored first (best effort, never refuses).
 '  await recordIntakeRaw(supabase, requestId, client.slug, surface, publicIntake ? "public-intake" : "staff", body, items.length);\n',
]) {
 assert.equal(intakeWithoutNaming.split(line).length,2,'card-link line must appear exactly once: '+line.trim());
 intakeWithoutNaming=intakeWithoutNaming.replace(line,'');
}
const selfEditChanges=[
 ['  const selfByTeam = intakeSelfEditTeams(items, principal);\n',''],
 ['      : selfByTeam[team]\n        ? selfByTeam[team]\n',''],
];
// "Not assigned" (owner 2026-10-23): a video item may ask for nobody with
// `unassigned: true`. Account for exactly these four bounded changes, each
// present once, and keep whole-handler equality for every other byte.
for(const [now,was] of [
 ['    // "Not assigned" (owner 2026-10-23): a VIDEO item may ask for nobody,\n'
  +'    // spelled exactly `unassigned: true`, and never beside a named editor.\n'
  +'    // Graphics may too (30 Nov 2026), so a new batch can leave the designer open.\n'
  +'    if (item.unassigned !== undefined\n'
  +'        && (item.unassigned !== true\n'
  +'            || (normalizeTeam(item.team) !== "video" && normalizeTeam(item.team) !== "graphics"))) {\n'
  +'      throw new GatewayError(400, "intake_assignee_override_not_allowed", { item_index: index });\n'
  +'    }\n'
  +'    if (item.unassigned === true && clean(item.assignee_id)) {\n'
  +'      throw new GatewayError(400, "intake_assignee_override_conflict", { item_index: index });\n'
  +'    }\n',''],
 [gateway.slice(gateway.indexOf('  /*\n   * NOBODY IS A CHOICE TOO'),gateway.indexOf('  // The lane is the one resolved above for this request')),''],
 ['      : unassignedByTeam[team]\n        ? ""\n',''],
 ['      assignee_id: assigneeId || null,\n','      assignee_id: assigneeId,\n'],
 // "Me, with Claude" (owner 2026-12-23): the check lives in intakeSelfEditTeams; the handler gains these two changes.
 ...selfEditChanges,
]) {
 assert.ok(now.length>20,'accounted "Not assigned" block is empty');
 assert.equal(intakeWithoutNaming.split(now).length,2,'"Not assigned" block must appear exactly once: '+now.slice(0,60));
 intakeWithoutNaming=intakeWithoutNaming.replace(now,was);
}
if(historicBase)assert.equal(intakeWithoutNaming.replace(materializationBlock,'').replace(materializationField,'')
 .replace(legacyParameter,'').replace(legacyGuard,''),extractFunction(oldGateway,'handleIntakeCreate'));
else{
 // Same as the historic branch: the one accounted change since the snapshot (graphics may be "Not assigned", 30 Nov 2026) is put back before comparing.
 const graphicsNow='    // Graphics may too (30 Nov 2026), so a new batch can leave the designer open.\n'
  +'    if (item.unassigned !== undefined\n'
  +'        && (item.unassigned !== true\n'
  +'            || (normalizeTeam(item.team) !== "video" && normalizeTeam(item.team) !== "graphics"))) {\n';
 const graphicsWas='    if (item.unassigned !== undefined\n'
  +'        && (item.unassigned !== true || normalizeTeam(item.team) !== "video")) {\n';
 let cur=extractFunction(gateway,'handleIntakeCreate');
 for(const [now,was] of selfEditChanges){
  assert.equal(cur.split(now).length,2,'the "Me, with Claude" change must appear exactly once');
  cur=cur.replace(now,was);
 }
 assert.equal(cur.split(graphicsNow).length,2,'the graphics Not assigned change must appear exactly once');
 assert.equal(cur.replace(graphicsNow,graphicsWas),extractFunction(snapshotGateway,'handleIntakeCreate'),'handleIntakeCreate equals the GitLab snapshot exactly (less the one accounted change)');
}
pass('#1361 survives the lift as an accounted block, with the whole-handler equality check intact around it');
const intentSelector=currentIntake.slice(currentIntake.indexOf('  const intakeFields'),currentIntake.indexOf('  const rootManifest'))
 .replace('(input: JsonMap, keys: string[]): JsonMap','(input, keys)');
function selected(input){return JSON.parse(JSON.stringify(vm.runInNewContext(intentSelector+'\nintakeFields(input,keys)',{input,keys:JSON.parse(namedIntent)})));}
assert.deepEqual(selected({team:'video',name:'Launch',card_id:'card',credential:'secret'}),{team:'video',name:'Launch',card_id:'card'});
assert.deepEqual(selected({team:'video',card_id:'card'}),{team:'video',card_id:'card'});
pass('original native caller intent preserves a supplied post name, excludes credentials and leaves unnamed shape unchanged');
assert.ok(currentIntake.indexOf(legacyGuard)<currentIntake.indexOf('await projectForIntake('));
for(const [required,epochs,refused]of [[false,{},false],[true,{},true],[true,{video:'native'},false]]) {
 const invoke=()=>vm.runInNewContext(legacyGuard,{requireNativeCompletion:required,teamList:['video'],nativeEpochByTeam:epochs,
  GatewayError:class extends Error {constructor(status,code){super(code);this.status=status;}}});
 if(refused)assert.throws(invoke,error=>error.status===409&&error.message==='legacy_intake_native_epoch_required');else assert.doesNotThrow(invoke);
}
pass('intake remains exact around native routing metadata and the explicit native-only legacy completion guard');
const metadataSource=currentIntake.slice(currentIntake.indexOf(materializationBlock),currentIntake.indexOf(materializationBlock)+materializationBlock.length);
function metadata(teams,epochs,items,plannedCount=items.length) {
 return JSON.parse(JSON.stringify(vm.runInNewContext(metadataSource+'\n({'+materializationField+'})',{
  teamList:teams,nativeEpochByTeam:epochs,currentResponseItems:items,plannedItems:Array(plannedCount),
  clean:value=>String(value??'').trim(),normalizeTeam:value=>String(value??'').toLowerCase(),
 })));
}
for(const teams of [['video'],['graphics'],['video','graphics']]) {
 const epochs=Object.fromEntries(teams.map(team=>[team,'accepted-'+team]));
 assert.deepEqual(metadata(teams,epochs,teams.map(team=>({team}))),{card_materialization:{version:1,native_epochs:epochs}});
 pass('complete accepted '+teams.join('+')+' receipt emits its original routing epochs');
}
for(const [label,teams,epochs,items,count] of [
 ['no-team',[],{},[],0],['provider',['video'],{},[{team:'video'}],1],
 ['mixed-provider',['video','graphics'],{video:'accepted-video'},[{team:'video'},{team:'graphics'}],2],
 ['blank-epoch',['video'],{video:' '},[{team:'video'}],1],
 ['partial-items',['video'],{video:'accepted-video'},[],1],
 ['foreign-response-team',['video'],{video:'accepted-video'},[{team:'graphics'}],1],
]) {
 assert.deepEqual(metadata(teams,epochs,items,count),{});pass(label+' response cannot advertise native card transport');
}
// Existing-card options gained a separate capability after the intake picker.
// Keep its entire old authorization prefix and response contract pinned; only
// the reviewed capability lookup and eligible-roster provider are different.
const currentOptions=extractFunction(gateway,'handleAssigneeOptions');
if(!historicBase)assert.equal(currentOptions,extractFunction(snapshotGateway,'handleAssigneeOptions'),'handleAssigneeOptions equals the GitLab snapshot exactly');
const oldOptions=historicBase?extractFunction(oldGateway,'handleAssigneeOptions'):null;
if(historicBase){
const capabilityStart=currentOptions.indexOf('  const assignment = await existingAssignmentContext(');
const oldResponse=oldOptions.indexOf('  return json({');
const currentResponse=currentOptions.indexOf('  return json({');
assert.ok(capabilityStart>0 && currentResponse>capabilityStart && oldResponse>0);
assert.equal(currentOptions.slice(0,capabilityStart),oldOptions.slice(0,oldResponse));
assert.equal(currentOptions.slice(currentResponse).replace(
 'existingAssignmentOptions(supabase, team, clean(assignment.epoch))',
 'mappedCreateAssignees(supabase, team)'),oldOptions.slice(oldResponse));
}
pass('existing-card options preserve exact authorization and response around the separate assignment capability');
function world(result) {
 const context={console,Set,Number,JSON,Error,CAL_SUPABASE_URL:'https://synthetic.invalid',CAL_SUPABASE_ANON_KEY:'synthetic',
  _calNativePostState:{surface:'calendar',clientSlug:'synthetic-client'},actor:{key:'synthetic-key',role:'admin',member:{id:'synthetic-actor'}},
  rest:0,calls:[],reply:result};
 context._syncviewStaffIdentityForHeaders=()=>context.actor;
 context._nativePostViewSlug=()=>context._calNativePostState.clientSlug;
 context._syncviewEfHeaders=h=>h;
 context._calLegacyVideoEditorPool=async()=>{context.rest++;return [{id:'mapped',name:'Mapped',openCount:1}];};
 context.fetch=async(url,init)=>{context.calls.push(JSON.parse(init.body));if(context.hold)await context.hold;
  return {ok:context.httpOk!==false,status:context.httpStatus||(context.httpOk===false?503:200),json:async()=>context.reply};};
 vm.createContext(context);vm.runInContext('async '+extractFunction(html,'_calNativeVideoEditorPool'),context);return context;
}
const good={ok:true,complete:true,contract:'intake-editor-options-v1',surface:'calendar',client_slug:'synthetic-client',team:'video',lane:'native',editors:[{id:'unmapped',name:'Unmapped',openCount:0}]};
(async()=>{
 let c=world(good);assert.equal((await c._calNativeVideoEditorPool())[0].id,'unmapped');assert.equal(c.rest,0);pass('native minimal projection adopted without provider loader');
 c=world({...good,lane:'provider',editors:undefined});assert.equal((await c._calNativeVideoEditorPool())[0].id,'mapped');assert.equal(c.rest,1);pass('positive provider decision selects unchanged loader');
 for(const [label,result] of [
  ['null',null],['not-ok',{...good,ok:false}],['incomplete',{...good,complete:false}],['wrong-contract',{...good,contract:'old'}],
  ['wrong-surface',{...good,surface:'sxr'}],['wrong-client',{...good,client_slug:'other'}],['wrong-team',{...good,team:'graphics'}],
  ['unknown-lane',{...good,lane:'unknown'}],['empty',{...good,editors:[]}],['object',{...good,editors:{}}],
  ['duplicate',{...good,editors:[good.editors[0],good.editors[0]]}],['missing-id',{...good,editors:[{name:'Editor',openCount:0}]}],
  ['missing-name',{...good,editors:[{id:'id',openCount:0}]}],['bad-count',{...good,editors:[{id:'id',name:'Editor',openCount:-1}]}],
  ['missing-count',{...good,editors:[{id:'id',name:'Editor'}]}],['provider-roster',{...good,lane:'provider'}]]) {
  c=world(result);await assert.rejects(c._calNativeVideoEditorPool());assert.equal(c.rest,0);pass(label+' refuses without provider fallback');
 }
 c=world(good);c.httpOk=false;await assert.rejects(c._calNativeVideoEditorPool());assert.equal(c.rest,0);pass('failed HTTP refuses');
 // A 400 IS the provider lane. This browser ships to Pages on merge and the
 // gateway that answers this action ships later, so the deployed gateway
 // answers 400 unsupported_action for the whole window in between. Throwing
 // there would break the picker for every SMM until the Edge Function deploy;
 // no retry and no later state can turn a refused request SHAPE into an
 // answer. Every other non-200 still refuses rather than guessing a lane.
 c=world(good);c.httpOk=false;c.httpStatus=400;c.reply={ok:false,error:'unsupported_action'};
 assert.equal((await c._calNativeVideoEditorPool())[0].id,'mapped');assert.equal(c.rest,1);pass('400 from an older gateway degrades to the provider loader');
 for(const status of [401,403,404,409,500,502,503]) {
  c=world(good);c.httpOk=false;c.httpStatus=status;await assert.rejects(c._calNativeVideoEditorPool());assert.equal(c.rest,0);
  pass('HTTP '+status+' refuses rather than guessing the provider lane');
 }
 for(const change of ['dialog','surface','client','actor','key','role','actor-in-place','key-in-place','role-in-place']) {
  c=world(good);let release;c.hold=new Promise(resolve=>{release=resolve;});const pending=c._calNativeVideoEditorPool();
  if(change==='dialog')c._calNativePostState={...c._calNativePostState};
  else if(change==='surface')c._calNativePostState.surface='sxr';
  else if(change==='client')c._calNativePostState.clientSlug='other';
  else if(change==='actor')c.actor={...c.actor,member:{id:'other'}};
  else if(change==='actor-in-place')c.actor.member.id='other';
  else if(change==='key-in-place')c.actor.key='other';
  else if(change==='role-in-place')c.actor.role='other';
  else c.actor={...c.actor,[change]:'other'};
  release();await assert.rejects(pending);assert.equal(c.rest,0);pass('late '+change+' response withheld');
 }
 c=world(good);c.actor=null;await assert.rejects(c._calNativeVideoEditorPool());assert.equal(c.calls.length,0);pass('no local actor sends no roster request');
 c=world(good);c.actor.role='creative';await assert.rejects(c._calNativeVideoEditorPool());assert.equal(c.calls.length,0);pass('creative cannot invoke new browser projection');
 console.log(JSON.stringify({suite:'native-intake-editor-browser',checks,status:'PASS'}));
})().catch(error=>{console.error(error);process.exitCode=1;});

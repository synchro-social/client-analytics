'use strict';
// The Advisor topic of client_brain: topic parsing, path safety, who may read
// it (a flagged personal link, never the Team link), the hard size cap with
// paging, and the wiring in index.ts. Fictional text only; no network.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

(async () => {
  const a = await import(path.join(ROOT, 'supabase/functions/higgsfield-mcp/advisor.mjs'));

  // Topic parsing.
  assert.deepStrictEqual(a.parseAdvisorTopic('advisor'), { path: '', part: 1 });
  assert.deepStrictEqual(a.parseAdvisorTopic(' Advisor '), { path: '', part: 1 });
  assert.deepStrictEqual(a.parseAdvisorTopic('advisor#3'), { path: '', part: 3 });
  assert.deepStrictEqual(a.parseAdvisorTopic('advisor:05-funnels/webinars.md'), { path: '05-funnels/webinars.md', part: 1 });
  assert.deepStrictEqual(a.parseAdvisorTopic('ADVISOR: 05-funnels/webinars.md #2'), { path: '05-funnels/webinars.md', part: 2 });
  for (const no of ['', 'handbook', 'advisors', 'advisory', 'voice', 'the advisor', null, undefined]) assert.strictEqual(a.parseAdvisorTopic(no), null, `not the Advisor: ${no}`);

  // Path safety.
  assert.strictEqual(a.advisorPathName('00-map/router.md'), '00-map/router.md');
  assert.strictEqual(a.advisorPathName('/advisor/00-map/router.md'), '00-map/router.md');
  for (const bad of ['', '..', '../clients/x/money.md', 'a/../b.md', '.hidden.md', 'a//b.md', 'a b.md', 'a/%2e%2e/b.md', 'x'.repeat(130)]) assert.strictEqual(a.advisorPathName(bad), '', `unsafe path ${JSON.stringify(bad)}`);
  assert.ok(a.isHiddenPath('ACCESS.md') && a.isHiddenPath('x/access.md') && !a.isHiddenPath('00-map/router.md'));

  // Who may read: a flagged personal link only. Never the Team link, never an unset flag.
  assert.strictEqual(a.advisorAllowed('Alex', true), true);
  assert.strictEqual(a.advisorAllowed('Alex', false), false);
  assert.strictEqual(a.advisorAllowed('Alex', null), false);
  assert.strictEqual(a.advisorAllowed('Alex', undefined), false);
  assert.strictEqual(a.advisorAllowed('Alex', 'true'), false, 'only a real boolean true counts');
  assert.strictEqual(a.advisorAllowed('Team', true), false, 'the shared Team link never qualifies');
  assert.strictEqual(a.advisorAllowed('', true), false);
  assert.ok(!/instructions|router|pricing|revenue/i.test(a.ADVISOR_REFUSAL), 'the refusal reveals nothing about the contents');

  // Paging and the hard cap.
  const long = Array.from({ length: 4000 }, (_, i) => `line ${i} ` + 'x'.repeat(40)).join('\n');
  const parts = a.splitParts(long);
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= a.ADVISOR_MAX_CHARS), 'every part is within the cap');
  assert.strictEqual(parts.join('\n'), long, 'nothing is lost between parts');
  const oneLine = 'y'.repeat(a.ADVISOR_MAX_CHARS * 2 + 5);
  assert.ok(a.splitParts(oneLine).every((p) => p.length <= a.ADVISOR_MAX_CHARS) && a.splitParts(oneLine).join('') === oneLine, 'a single huge line is split too');
  const huge = 'z '.repeat(180000); // about the size of the biggest file
  for (let part = 1; part <= a.splitParts(huge).length; part++) assert.ok(a.partReply('page x', 'advisor:x.md', huge, part).length <= a.ADVISOR_MAX_REPLY, `part ${part} within the reply cap`);
  const first = a.partReply('page x.md', 'advisor:x.md', long, 1);
  assert.ok(/part 1 of \d+/.test(first) && first.includes('topic "advisor:x.md#2"'), 'a cut part says how to get the next');
  assert.ok(/no part 99/.test(a.partReply('page x.md', 'advisor:x.md', 'short', 99)));
  assert.ok(!/More follows/.test(a.partReply('page x.md', 'advisor:x.md', 'short', 1)), 'a short page has no "more" note');

  // Reading, with fake file access.
  const files = { 'advisor_instructions.md': 'Instructions text.', '00-map/router.md': 'Router text.', '00-map/big.md': huge, '00-map/ACCESS.md': 'secret', '05-funnels/one.md': 'Funnel page.' };
  const calls = [];
  const deps = {
    read: async (p) => { calls.push(p); return p in files ? { ok: true, status: 200, text: files[p] } : { ok: false, status: 404, text: '' }; },
    list: async (p) => (p === '05-funnels' ? { ok: true, status: 200, names: ['one.md', 'ACCESS.md', 'img.png'] } : { ok: false, status: 404, names: [] }),
  };
  const idx = await a.advisorRead('advisor', deps);
  assert.ok(idx.includes('Instructions text.') && idx.includes('Router text.') && /advisor:<path>/.test(idx), 'the index is the instructions then the router, with how to read a page');
  assert.ok((await a.advisorRead('advisor:05-funnels/one.md', deps)).includes('Funnel page.'));
  assert.ok(/one\.md/.test(await a.advisorRead('advisor:05-funnels', deps)) && !/ACCESS|img/.test(await a.advisorRead('advisor:05-funnels', deps)), 'a folder lists pages only, never the hidden one');
  assert.ok(/no page/.test(await a.advisorRead('advisor:nope/x.md', deps)));
  assert.ok(/no folder/.test(await a.advisorRead('advisor:nope', deps)));
  const before = calls.length;
  assert.ok(/not an Advisor page name/.test(await a.advisorRead('advisor:../clients/a/money.md', deps)));
  assert.ok(/not an Advisor page name/.test(await a.advisorRead('advisor:00-map/ACCESS.md', deps)) && !(await a.advisorRead('advisor:00-map/ACCESS.md', deps)).includes('secret'));
  assert.strictEqual(calls.length, before, 'refused names never reach the file read');
  const bigPart = await a.advisorRead('advisor:00-map/big.md#2', deps);
  assert.ok(/part 2 of/.test(bigPart) && bigPart.length <= a.ADVISOR_MAX_REPLY);
  assert.ok(/Could not read the Advisor \(500\)/.test(await a.advisorRead('advisor', { read: async () => ({ ok: false, status: 500, text: '' }), list: deps.list })), 'a failed read says so, never an empty answer');
  assert.strictEqual(await a.advisorRead('handbook', deps), '', 'other topics are not handled here');

  // The tool note appears only for an allowed link.
  const tools = [{ name: 'client_brain', description: 'D' }, { name: 'other', description: 'O' }];
  assert.strictEqual(a.withAdvisorNote(tools, false), tools);
  const noted = a.withAdvisorNote(tools, true);
  assert.ok(noted[0].description.includes('topic "advisor"') && noted[1].description === 'O');
  assert.ok(!tools[0].description.includes('advisor'), 'the base description never mentions it');

  // Wiring.
  const idxTs = read('supabase/functions/higgsfield-mcp/index.ts');
  const block = idxTs.slice(idxTs.indexOf('The Advisor rides on'), idxTs.indexOf('The handbook is also reachable'));
  assert.ok(/name === "client_brain" && parseAdvisorTopic\(/.test(block), 'only client_brain, only through topic');
  assert.ok(block.indexOf('advisorOk()') > -1 && block.indexOf('advisorOk()') < block.indexOf('advisorRead('), 'the access check runs before any read');
  assert.ok(/return ADVISOR_REFUSAL/.test(block), 'a refused link gets the plain refusal');
  assert.ok(/contents\/advisor\//.test(block) && !/clients\/|company\//.test(block), 'reads stay inside advisor/');
  const fn = idxTs.slice(idxTs.indexOf('async function advisorFor'), idxTs.indexOf('Deno.serve('));
  assert.ok(/eq\("token", pass\)/.test(fn) && /advisor_access/.test(fn) && /advisorAllowed\(/.test(fn) && /catch/.test(fn) && /return false/.test(fn), 'the check reads this link\'s own row by key and fails closed');
  assert.ok(/callTool\(toolName, callArgs, member, \(\) => advisorFor\(req\)\)/.test(idxTs), 'callTool gets the per-request check');
  assert.ok(/async \(\) => false/.test(idxTs.slice(idxTs.indexOf('async function callTool'), idxTs.indexOf('async function callTool') + 300)), 'callTool defaults to no access');
  assert.ok(!/advisor/i.test(idxTs.slice(idxTs.indexOf('const INSTRUCTIONS'), idxTs.indexOf('const INSTRUCTIONS') + 4000)), 'the server instructions every link sees never mention it');
  assert.ok(!/properties:[^}]*advisor/i.test(idxTs.slice(idxTs.indexOf('name: "client_brain"'), idxTs.indexOf('name: "import_file"'))), 'no new argument');

  // The allow-list is data: a column, default false; no names in code.
  const mig = fs.readdirSync(path.join(ROOT, 'supabase/migrations')).filter((f) => /hf_advisor_access/.test(f));
  assert.strictEqual(mig.length, 1);
  const sql = read('supabase/migrations/' + mig[0]);
  assert.ok(/add column if not exists advisor_access boolean not null default false/.test(sql) && /hf_team_members/.test(sql) && /functions-cope-without-this/.test(sql));
  assert.ok(!/\bupdate\b|\binsert\b/i.test(sql.replace(/--.*$/gm, '')), 'the migration sets no flag for anyone');

  console.log('higgsfield-advisor: topic and path checks, flagged personal links only (never Team), hard size cap with paging, fails closed ✅');
})().catch((e) => { console.error(e); process.exit(1); });

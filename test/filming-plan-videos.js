'use strict';
// The videos written in a filming plan, for Create Post (supabase/functions/filming-plan-tabs/videos.mjs), under Node
// on invented plans, plus how the function answers ?videos=<client>. Nothing here touches a network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const HANDLER = fs.readFileSync(path.join(ROOT, 'supabase/functions/filming-plan-tabs/index.ts'), 'utf8');

// A line of a Doc: "# text" is a heading, "**text**" bold, "- text" a dash bullet, "n) text" one of Google's own numbers.
const line = (text) => {
  const p = { elements: [], paragraphStyle: { namedStyleType: 'NORMAL_TEXT' } };
  if (text.startsWith('# ')) { p.paragraphStyle.namedStyleType = 'HEADING_2'; text = text.slice(2); }
  if (text.startsWith('- ')) { p.bullet = { listId: 'dots' }; text = text.slice(2); }
  if (text.startsWith('n) ')) { p.bullet = { listId: 'count' }; text = text.slice(3); }
  text.split(/(\*\*[^*]+\*\*|~~[^~]+~~|\[[^\]]+\]\([^)]+\))/).filter(Boolean).forEach((run) => {
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(run);
    const style = link ? { link: { url: link[2] } } : run.startsWith('**') ? { bold: true } : run.startsWith('~~') ? { strikethrough: true } : {};
    p.elements.push({ textRun: { content: link ? link[1] : run.replace(/^(\*\*|~~)|(\*\*|~~)$/g, ''), textStyle: style } });
  });
  p.elements.push({ textRun: { content: '\n', textStyle: {} } });
  return { paragraph: p };
};
const LISTS = { count: { listProperties: { nestingLevels: [{ glyphType: 'DECIMAL', glyphFormat: '%0.' }] } }, dots: { listProperties: { nestingLevels: [{ glyphSymbol: '●' }] } } };
const tab = (id, title, text, childTabs) => ({ tabProperties: { tabId: id, title }, documentTab: { body: { content: text.split('\n').map(line) }, lists: LISTS }, childTabs });

(async () => {
  const V = await import(pathToFileURL(path.join(ROOT, 'supabase/functions/filming-plan-tabs/videos.mjs')).href);
  const read = (text) => V.planVideos('DOC', { tabs: [tab('t.1', 'January', text)] })[0].videos;
  const list = (text) => read(text).map((v) => v.number + ' ' + v.name);

  // The usual shape: a number and a name, then the labels.
  const usual = read(`# January filming plan
Four videos about rest.
# 1. Three signs you are running on empty
**Format:** Talking head
**Reference:** [a reel](https://example.com/reel)
**Why:** It did well last month.
**Script:** Rest is not a reward.
1. Drink water.
2. Go to bed.
# 2. “Why rest feels like guilt”
**Format:** Walking
**Script:** You were taught to earn it.
# For patients
# 3. The five minute reset - APPROVED
**Hook:** Try this before a hard talk.`);
  assert.deepEqual(usual.map((v) => [v.number, v.name]), [[1, 'Three signs you are running on empty'], [2, 'Why rest feels like guilt'], [3, 'The five minute reset']]);
  assert.match(usual[0].brief, /^\*\*Format:\*\* Talking head/);
  assert.match(usual[0].brief, /\[a reel\]\(https:\/\/example\.com\/reel\)/, 'links are kept');
  assert.match(usual[0].brief, /1\. Drink water\.[\s\S]*2\. Go to bed\./, 'the steps inside a script stay in its text');
  assert(!/It did well/.test(usual[0].brief), 'why it was chosen is not for the editor');
  assert(!/For patients/.test(usual[1].brief), 'the heading of the next part is not this video\'s text');

  assert.deepEqual(list('**1. First idea**\nHook: Hello\n**2. Second idea**\nHook: Hey\n~~**3. Dropped idea**~~\n**4. Fourth idea**\nHook: Hi'), ['1 First idea', '2 Second idea', '4 Fourth idea'], 'a crossed out video is not offered');
  assert.deepEqual(list('n) **First idea**\nFormat: Talking\nn) **Second idea**\nFormat: Walking'), ['1 First idea', '2 Second idea'], 'Google\'s own numbers count too');
  assert.deepEqual(list('**Video 1**\nHook: Say this first\nScript: Hello there.\n**Video 2**\nHook: And then this\nScript: Goodbye.'), ['1 Say this first', '2 And then this'], 'no name written: the hook is the name');
  assert.deepEqual(list('# 1. Same\nScript: short\n# 2. Other\nScript: x\n# 1. Same\nScript: the long and full text'), ['1 Same', '2 Other'], 'listed twice, shown once');
  assert.equal(read('# 1. Same\nScript: short\n# 2. Other\nScript: x\n# 1. Same\nScript: the long and full text')[0].brief, 'Script: the long and full text', 'with the fuller text');
  assert.deepEqual(list('Notes for the shoot\nBring two shirts.\n1. Park behind the house.\nThen ring the bell.'), [], 'a list that is not of videos offers nothing');
  assert.deepEqual(list(''), []);
  const long = read('# 1. ' + 'word '.repeat(60) + '\nScript: ' + 'text '.repeat(9000));
  assert(long[0].name.length <= V.NAME_MAX + 1 && long[0].name.endsWith('…'), 'a name fits a card');
  assert(long[0].brief.length <= V.BRIEF_MAX + 60, 'and the text has an end');

  // Tabs, and tabs inside tabs, each with its own link.
  const doc = V.planVideos('DOC', { tabs: [tab('t.1', 'January', '# 1. One\nScript: a', [tab('t.2', 'Week 2', '# 1. Two\nScript: b')]), tab('t.3', 'Ideas', 'Nothing yet')] });
  assert.deepEqual(doc.map((t) => [t.id, t.title, t.url, t.videos.length]), [
    ['t.1', 'January', 'https://docs.google.com/document/d/DOC/edit?tab=t.1', 1],
    ['t.2', 'January, Week 2', 'https://docs.google.com/document/d/DOC/edit?tab=t.2', 1],
    ['t.3', 'Ideas', 'https://docs.google.com/document/d/DOC/edit?tab=t.3', 0]]);

  // The function: staff only, only a Doc saved as this client's plan, never cached, and no text of a plan in a log.
  const part = HANDLER.slice(HANDLER.indexOf('if (videosFor)'), HANDLER.indexOf('const deps = {'));
  assert(HANDLER.indexOf('requireStaff(req)') < HANDLER.indexOf('searchParams.get("videos")'), 'the staff key is asked for first');
  assert(/from\("filming_plans"\)\.select\("doc_id,doc_url"\)\.eq\("client_slug", videosFor\)/.test(part), 'the Doc comes from the saved plan, never from the caller');
  assert(/tabs: planVideos\(docId, read\.doc\)\.filter\(\(tab\) => tab\.videos\.length\)/.test(part), 'only tabs with videos');
  assert(/"plan_unreadable"/.test(part) && !/cache/i.test(part) && !/console\./.test(part));

  // The automatic thumbnail title finds the tab a post was made from by its name.
  const L = await import(pathToFileURL(path.join(ROOT, 'supabase/functions/thumbnail-titles/logic.mjs')).href);
  const plan = [{ name: 'January', text: '3. The five minute reset\nScript' }, { name: 'December', text: '3. Why rest feels like guilt\n4. A short one' }];
  assert.equal(L.tabByPostName(plan, 'Video 3 — The five minute reset').name, 'January');
  assert.equal(L.tabByPostName(plan, 'Video 14: Why rest feels like “guilt”').name, 'December', 'whatever number the batch gave it');
  assert.equal(L.tabByPostName(plan, 'Video 3'), null, 'no name, no guess');
  assert.equal(L.tabByPostName(plan.concat({ name: 'Ideas', text: 'The five minute reset' }), 'Video 3 — The five minute reset'), null, 'in two tabs: decided by the month as before');
  assert.equal(L.tabByPostName(plan, 'Video 4 — A short'), null, 'too short a name says nothing');
  console.log('filming-plan-videos: ok');
})().catch((e) => { console.error(e); process.exit(1); });

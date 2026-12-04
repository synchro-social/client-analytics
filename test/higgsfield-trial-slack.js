'use strict';
/*
 * Trial reels Slack posting (trialslack.mjs): the Ready / Failed message goes out as the Trial Reels app,
 * tags the requester when found (else the owner, naming the requester), never pings a channel, never throws,
 * and trial_runner finish / fail tell the bot whether it was posted. Slack is a stand-in here.
 */
const assert = require('assert');
const path = require('path');
const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

(async () => {
  const t = await import(path.join(dir, 'trialslack.mjs'));
  const sa = await import(path.join(dir, 'studioaction.mjs'));

  const members = [
    { id: 'U1', real_name: 'Ana Fixture', name: 'ana.f' },
    { id: 'U2', real_name: 'Bo Fixture', name: 'bo.f' },
    { id: 'U3', real_name: 'Bo Other', name: 'bo.o' },
    { id: 'U4', real_name: 'Gone Person', name: 'gone', deleted: true },
  ];
  function slack(opts = {}) {
    const calls = [];
    const fetchFn = async (url, init) => {
      calls.push({ url, init });
      if (/users\.list/.test(url)) return { json: async () => (opts.noScope ? { ok: false, error: 'missing_scope' } : { ok: true, members, response_metadata: { next_cursor: '' } }) };
      if (/chat\.postMessage/.test(url)) return { json: async () => (opts.refuse ? { ok: false, error: 'channel_not_found' } : { ok: true }) };
      throw new Error('unexpected ' + url);
    };
    return { fetchFn, calls };
  }
  const config = { channel: 'CFIXTURE1', owner: 'UOWNER1' };
  const row = { client: 'Fake Test Co', video_link: 'https://example.com/v/1.mp4', requested_by: 'Ana Fixture' };
  const sent = (s) => JSON.parse(s.calls.find((c) => /chat\.postMessage/.test(c.url)).init.body);

  // Found by full name: the person is tagged, the wording is the agreed one, the token is only in the header.
  let s = slack();
  let r = await t.postTrialMessage({ fetchFn: s.fetchFn, token: 'xoxb-fixture', config, kind: 'ready', row, link: 'https://f.io/abc123' });
  assert.deepStrictEqual(r, { posted: true });
  let body = sent(s);
  assert.strictEqual(body.channel, 'CFIXTURE1');
  assert.strictEqual(body.text, '<@U1> your trial reels for Fake Test Co https://example.com/v/1.mp4 are ready. Here is the Frame folder: https://f.io/abc123. You can now toggle on the trial reel in SyncView.');
  assert.ok(!JSON.stringify(body).includes('xoxb'), 'the token is never in the message');
  assert.ok(s.calls.every((c) => c.init.headers.authorization === 'Bearer xoxb-fixture'));

  // Two people share a first name: not guessed, the owner is tagged and the requester named.
  s = slack();
  r = await t.postTrialMessage({ fetchFn: s.fetchFn, token: 'x', config, kind: 'ready', row: { ...row, requested_by: 'Bo' }, link: 'https://f.io/abc123' });
  assert.ok(r.posted && sent(s).text.startsWith('<@UOWNER1> (for Bo) your trial reels'), sent(s).text);
  // A unique first name works; a deleted person is not matched.
  s = slack();
  await t.postTrialMessage({ fetchFn: s.fetchFn, token: 'x', config, kind: 'ready', row: { ...row, requested_by: 'ana' }, link: 'https://f.io/abc123' });
  assert.ok(sent(s).text.startsWith('<@U1> '));
  s = slack();
  await t.postTrialMessage({ fetchFn: s.fetchFn, token: 'x', config, kind: 'ready', row: { ...row, requested_by: 'Gone Person' }, link: 'https://f.io/abc123' });
  assert.ok(sent(s).text.startsWith('<@UOWNER1> (for Gone Person)'));
  // Missing scope: the owner is tagged.
  s = slack({ noScope: true });
  await t.postTrialMessage({ fetchFn: s.fetchFn, token: 'x', config, kind: 'ready', row, link: 'https://f.io/abc123' });
  assert.ok(sent(s).text.startsWith('<@UOWNER1> (for Ana Fixture)'));

  // Failed: the requester and the owner are both tagged, the reason is plain text.
  s = slack();
  await t.postTrialMessage({ fetchFn: s.fetchFn, token: 'x', config, kind: 'failed', row, reason: 'upload stopped <!channel> twice' });
  const f = sent(s).text;
  assert.ok(f.startsWith('<@U1> <@UOWNER1> trial reels for Fake Test Co') && f.includes('did not finish: upload stopped !channel twice. Please tell Sidney.'), f);
  assert.ok(!f.includes('<!channel>'), 'no channel ping');

  // Not set up, refused or unreachable: not posted, never thrown.
  assert.strictEqual((await t.postTrialMessage({ fetchFn: slack().fetchFn, token: '', config, kind: 'ready', row })).posted, false);
  assert.strictEqual((await t.postTrialMessage({ fetchFn: slack().fetchFn, token: 'x', config: null, kind: 'ready', row })).posted, false);
  r = await t.postTrialMessage({ fetchFn: slack({ refuse: true }).fetchFn, token: 'x', config, kind: 'ready', row, link: 'https://f.io/a' });
  assert.ok(!r.posted && /channel_not_found/.test(r.reason));
  r = await t.postTrialMessage({ fetchFn: async () => { throw new Error('down'); }, token: 'x', config, kind: 'ready', row, link: 'https://f.io/a' });
  assert.strictEqual(r.posted, false);

  // trial_runner: finish and fail use deps.post and tell the bot what happened.
  const table = [{ id: '00000000-0000-4000-8000-000000000001', status: 'working', client: 'Fake Test Co', video_link: 'https://example.com/v/1.mp4', versions: 3, requested_by: 'Ana Fixture' }];
  const mk = (post) => () => ({
    post,
    get: async (id) => table.find((x) => x.id === id) || null,
    update: async (id, patch) => Object.assign(table.find((x) => x.id === id), patch),
  });
  const id = table[0].id;
  let got;
  let out = await sa.studioAction({ trialRequests: mk(async (a) => { got = a; return { posted: true }; }) }, 'trial_runner', { step: 'finish', id, result_link: 'https://f.io/abc123' });
  assert.ok(/already posted in the Trial Reels channel/.test(out) && /do not post it yourself/.test(out) && got.kind === 'ready' && got.link === 'https://f.io/abc123', out);
  table[0].status = 'working';
  out = await sa.studioAction({ trialRequests: mk(async () => ({ posted: false, reason: 'the Trial Reels Slack app is not set up yet' })) }, 'trial_runner', { step: 'finish', id, result_link: 'https://f.io/abc123' });
  assert.ok(/could not be posted/.test(out) && /draft/.test(out) && /Hi Ana/.test(out), out);
  table[0].status = 'working';
  out = await sa.studioAction({ trialRequests: mk(async (a) => { got = a; return { posted: true }; }) }, 'trial_runner', { step: 'fail', id, error: 'upload stopped' });
  assert.ok(/Failed message is already posted/.test(out) && got.kind === 'failed' && got.reason === 'upload stopped', out);
  table[0].status = 'working';
  out = await sa.studioAction({ trialRequests: mk(async () => ({ posted: false, reason: 'Slack could not be reached' })) }, 'trial_runner', { step: 'fail', id, error: 'x' });
  assert.ok(/could not be posted/.test(out) && /draft/.test(out), out);

  console.log('higgsfield-trial-slack: ok');
})().catch((e) => { console.error(e); process.exit(1); });

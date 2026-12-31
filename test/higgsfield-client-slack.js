#!/usr/bin/env node
// studio_action "client_slack" (slackread.mjs): only a client's two channels, never a left-out client or a DM, never a
// write, off unless the setting says otherwise. Offline: Slack and the database are mocked; every name is made up.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');
const NOW = Date.parse('2026-12-20T12:00:00Z');
const ts = (hoursAgo) => `${Math.floor(NOW / 1000 - hoursAgo * 3600)}.000100`;

const ROWS = [
  { slug: 'alpha', client: 'CALPHACLIENT', creative: 'CALPHACREATE' },
  { slug: 'left', client: 'CLEFTCLIENT1', creative: 'CLEFTCREATE1' },
  { slug: 'shares', client: 'CLEFTCLIENT1', creative: 'DDIRECTMSG01' },
];
const USERS = { UTEAM: { real_name: 'Tess Team', team_id: 'T1' }, UCLIENT: { real_name: 'Cal Client', team_id: 'T1', is_restricted: true }, UBOT: { real_name: 'Bot', is_bot: true } };
const HISTORY = {
  CALPHACLIENT: [
    { ts: ts(30), user: 'UTEAM', text: 'here is the draft' },
    { ts: ts(5), user: 'UCLIENT', text: 'can we change the hook <@UTEAM>?' },
    { ts: ts(4), bot_id: 'B1', text: 'reminder' },
    { ts: ts(3), subtype: 'channel_join', user: 'UCLIENT', text: 'joined' },
  ],
  CALPHACREATE: [{ ts: ts(2), user: 'UTEAM', text: 'raws are up' }],
};

function deps(over = {}) {
  const calls = [];
  return {
    calls,
    person: async () => ({ name: 'Tess Team' }),
    setting: async () => ({ enabled: true, excluded: ['left'] }),
    findClient: async (q) => (ROWS.some((r) => r.slug === q) ? { plan: { client_slug: q, client_name: q.toUpperCase() } } : { choices: ['ALPHA'] }),
    channels: async () => ROWS,
    people: async () => ({ teamIds: ['UTEAM'], teamNames: [], clientIds: [] }),
    now: () => NOW,
    slack: async (method, p) => {
      calls.push([method, p.channel || p.user || '']);
      if (method === 'auth.test') return { ok: true, team_id: 'T1' };
      if (method === 'users.info') return { ok: true, user: USERS[p.user] };
      if (method === 'conversations.info') return { ok: true, channel: {} };
      if (method === 'conversations.history') return { ok: true, messages: HISTORY[p.channel] || [] };
      if (method === 'conversations.replies') return { ok: true, messages: [HISTORY.CALPHACLIENT[1]] };
      throw new Error('unexpected ' + method);
    },
    ...over,
  };
}

(async () => {
  const m = await import(path.join(dir, 'slackread.mjs'));

  // Recent: both channels, sides named, mentions resolved, joins skipped, quoted text flagged.
  let d = deps();
  let out = await m.slackRead(d, { client: 'alpha' });
  assert.ok(out.includes('Cal Client (client): can we change the hook @Tess Team?'));
  assert.ok(out.includes('raws are up') && out.includes(m.QUOTE_NOTE) && !out.includes('joined'));

  // Waiting: the client's unanswered line only; a team reaction counts as seen.
  out = await m.slackRead(deps(), { client: 'alpha', what: 'waiting' });
  assert.ok(out.includes('can we change the hook') && !out.includes('raws are up') && !out.includes('here is the draft'));
  const reacted = deps();
  const base = reacted.slack;
  reacted.slack = async (method, p) => (method === 'conversations.history' && p.channel === 'CALPHACLIENT'
    ? { ok: true, messages: [{ ...HISTORY.CALPHACLIENT[1], reactions: [{ users: ['UTEAM'] }] }] }
    : base(method, p));
  assert.ok(!(await m.slackRead(reacted, { client: 'alpha', what: 'waiting' })).includes('change the hook'));

  // A client's answer under a bot's post is found, also on a thread's second page.
  const bots = deps();
  const slack = bots.slack;
  bots.slack = async (method, p) => {
    if (method === 'conversations.history') return { ok: true, messages: p.channel === 'CALPHACLIENT' ? [{ ts: ts(20), bot_id: 'B1', text: 'ready to review', reply_count: 2, latest_reply: ts(1) }] : [] };
    if (method === 'conversations.replies') return p.cursor
      ? { ok: true, messages: [{ ts: ts(1), user: 'UCLIENT', text: 'please fix the ending' }] }
      : { ok: true, messages: [{ ts: ts(20), bot_id: 'B1', text: 'ready to review' }, { ts: ts(10), user: 'UTEAM', text: 'posted' }], response_metadata: { next_cursor: 'n' } };
    return slack(method, p);
  };
  assert.ok((await m.slackRead(bots, { client: 'alpha', what: 'waiting' })).includes('please fix the ending'));

  // Logins never leave: an invented kickoff is hidden whole, and values after login words are blanked.
  const safe = await import(path.join(dir, 'slacksafe.mjs'));
  const kickoff = '*New client — Fixture Person*\n\n*Account access*\n*Instagram* — fixture_ig / fixture-pass-1\n\n*TikTok* — fixture_tt / fixture-pass-2';
  for (const text of [kickoff, '*Instagram* — fixture_ig / fixture-pass-1', 'fixture@example.invalid / Zz9fixture!', 'fixture@example.invalid\nZz9fixture!', 'Username: fixture_ig\nPassword: Zz9fixture!', 'here you go\n*Onboarding form — Fixture*']) {
    assert.deepStrictEqual(safe.safeText({ text }), { text: safe.HIDDEN_ALL, files: [], hidden: true }, text);
  }
  assert.ok(safe.safeText({ text: 'see below', blocks: [{ text: { text: kickoff } }] }).hidden, 'blocks count');
  assert.ok(safe.safeText({ text: 'file', files: [{ name: 'notes', preview: kickoff }] }).hidden, 'file text counts');
  for (const text of ['the *password* is `Zz9fixture!`', 'Password:\n```\nZz9fixture!\n```', 'contraseña\nZz9fixture', '2FA: 123456', 'backup codes\n1111 2222\n3333 4444', 'login fixture_ig Zz9fixture', 'passcode 4821', 'Zz9fixture!']) {
    const out = safe.safeText({ text }).text;
    assert.ok(!/Zz9fixture|123456|2222|4444|fixture_ig|4821/.test(out) && out.includes('[hidden]'), text + ' -> ' + out);
  }
  assert.strictEqual(safe.safeText({ text: 'can we change the hook? see https://example.invalid/a1' }).text, 'can we change the hook? see https://example.invalid/a1');
  const secret = deps();
  const inner = secret.slack;
  secret.slack = async (method, p) => (method === 'conversations.history' && p.channel === 'CALPHACLIENT'
    ? { ok: true, messages: [{ ts: ts(9), user: 'UTEAM', text: kickoff }, { ts: ts(8), user: 'UCLIENT', text: 'new password: Zz9fixture!' }] }
    : inner(method, p));
  out = await m.slackRead(secret, { client: 'alpha' });
  assert.ok(out.includes(safe.HIDDEN_ALL) && !/fixture-pass|fixture_ig|Zz9fixture/.test(out), out);
  for (const word of ['Zz9fixture', 'fixture-pass', 'instagram']) {
    out = await m.slackRead(secret, { client: 'alpha', word });
    assert.ok(out.includes('client channel: nothing'), word + ' -> ' + out);
  }
  out = await m.slackRead(secret, { client: 'alpha', word: 'password' });
  assert.ok(out.includes('new password [hidden]') || out.includes('new password'), out);
  assert.ok(!out.includes('Zz9fixture'));

  // Search.
  out = await m.slackRead(deps(), { client: 'alpha', word: 'raws' });
  assert.ok(out.includes('raws are up') && !out.includes('change the hook'));

  // A left-out client is never read, nor its channel through another client's record, nor a DM id.
  for (const client of ['left', 'shares']) {
    d = deps();
    out = await m.slackRead(d, { client });
    assert.ok(out.includes('No channel SyncMate may read'));
    assert.ok(!d.calls.some(([method]) => method.startsWith('conversations.')), client);
  }

  // A thread link must be in one of this client's channels.
  d = deps();
  out = await m.slackRead(d, { client: 'alpha', link: 'https://x.slack.com/archives/CLEFTCLIENT1/p1797000000000100' });
  assert.ok(out.startsWith('Not allowed') && !d.calls.some(([method]) => method.startsWith('conversations.')));
  out = await m.slackRead(deps(), { client: 'alpha', link: 'https://x.slack.com/archives/CALPHACLIENT/p1797000000000100' });
  assert.ok(out.startsWith('Thread in ALPHA'));

  // Off unless the setting is there, on, and names who is left out. Bots and unknown people are refused.
  for (const setting of [async () => null, async () => ({ enabled: false, excluded: [] }), async () => ({ enabled: true }), async () => { throw new Error('down'); }]) {
    d = deps({ setting });
    assert.ok((await m.slackRead(d, { client: 'alpha' })).startsWith('Not allowed'));
    assert.strictEqual(d.calls.length, 0);
  }
  d = deps({ person: async () => ({ error: 'Bots cannot read Slack.' }) });
  assert.ok((await m.slackRead(d, { client: 'alpha' })).startsWith('Not allowed: Bots'));
  assert.strictEqual(d.calls.length, 0);

  // A channel the bot is not in says so instead of looking empty.
  d = deps();
  const ok = d.slack;
  d.slack = async (method, p) => (method === 'conversations.info' && p.channel === 'CALPHACLIENT' ? { ok: false, error: 'channel_not_found' } : ok(method, p));
  assert.ok((await m.slackRead(d, { client: 'alpha' })).includes('client channel: could not be read, the SyncView Bot is not in it'));

  // The Slack client can only read.
  let hit = 0;
  const reader = m.makeReader(async () => { hit++; return { status: 200, json: async () => ({ ok: true }) }; }, 't');
  for (const method of ['chat.postMessage', 'reactions.add', 'conversations.open', 'conversations.join']) assert.strictEqual((await reader(method, {})).error, 'method_not_allowed');
  assert.strictEqual(hit, 0);

  // Wiring.
  const sa = await import(path.join(dir, 'studioaction.mjs'));
  assert.ok(sa.ACTION_NAMES.includes('client_slack') && sa.TOOL_DESCRIPTION.includes('client_slack'));
  const who = await import(path.join(dir, 'who.mjs'));
  assert.ok(who.WHO_REQUIRED_ACTIONS.has('client_slack'));
  const idx = fs.readFileSync(path.join(dir, 'index.ts'), 'utf8');
  const block = idx.slice(idx.indexOf('function slackReadDeps('), idx.indexOf('// studio_action "calendar_move"'));
  assert.ok(/reviewBotOn\(member\)/.test(block) && /fpSetting\("slack_read"\)/.test(block));
  assert.ok(!/\.(insert|update|upsert|delete)\(|chat\./.test(block), 'read only');

  console.log('higgsfield client slack: ok');
})().catch((e) => { console.error(e); process.exit(1); });

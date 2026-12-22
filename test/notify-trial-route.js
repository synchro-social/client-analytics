'use strict';
// Trial version card, Q-Z (plan docs/plans/2026-11-trial-version-card/plan.md, step 4; round 17 M3, round 18 L4): the
// real notify handler with an injected database and Slack (no network). A status intent raised by trial-reels' placement
// push (request id trial-route:) is posted only while it is the work item's current status and its newest receipt, and
// then names the versions it is about; a stale or superseded one is recorded skipped (no post); it is never merged with a
// comment; any other intent is exactly as before.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { pathToFileURL } = require('node:url'), { spawnSync } = require('node:child_process');
if (!process.execArgv.includes('--experimental-strip-types')) { const r = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', __filename], { stdio: 'inherit' }); process.exit(r.status ?? 1); }
const root = path.resolve(__dirname, '..'), fn = path.join(root, 'supabase/functions/notify'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'notify-trial-'));
const href = (f) => JSON.stringify(pathToFileURL(f).href);
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; console.log('  ok  ' + m); };

(async () => {
  globalThis.fetch = async () => { throw Error('external transport refused'); };
  let handler, posts = [], receipts = [];
  const env = { NOTIFY_RUNNER_KEY: 'k', SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_SERVICE_ROLE_KEY: 's', SLACK_BOT_TOKEN: 't', NOTIFY_FORMAT: 'compact' };
  globalThis.Deno = { env: { get: (k) => env[k] }, serve: (f) => { handler = f; } };
  const ch = 'C1234567890', t0 = '2026-11-16T10:00:00Z';
  const T = {};
  // A small PostgREST stand-in that filters: in, eq, ilike (case aside); order and limit are no-ops.
  const q = (rows) => {
    let out = rows.slice();
    const o = {
      in: (c, v) => { out = out.filter((r) => v.map(String).includes(String(r[c]))); return o; },
      eq: (c, v) => { out = out.filter((r) => String(r[c]) === String(v)); return o; },
      ilike: (c, v) => { out = out.filter((r) => String(r[c]).toLowerCase() === String(v).replace(/\\(.)/g, '$1').toLowerCase()); return o; },
      not: () => o, is: () => o, order: () => o, limit: () => o,
      single: async () => ({ data: out[0] || null, error: out[0] ? null : {} }), maybeSingle: async () => ({ data: out[0] || null, error: null }),
      then: (r, j) => Promise.resolve({ data: out, error: null }).then(r, j),
    };
    return o;
  };
  globalThis.__db = { rpc: async (name, args) => { if (name === 'production_notification_claim') return { data: T.claims, error: null }; receipts.push(args); return { error: null }; },
    from: (n) => ({ select: () => q((T[n] || [])) }) };
  globalThis.__post = async (...a) => { posts.push(a); return { kind: 'sent', messageId: '1788800000.00000' + posts.length }; };
  let src = fs.readFileSync(path.join(fn, 'index.ts'), 'utf8');
  src = src.replace('import { createClient } from "npm:@supabase/supabase-js@2.49.8";', 'const createClient = () => globalThis.__db;')
    .replace('"../_shared/staff-role-auth.ts"', href(path.join(root, 'supabase/functions/_shared/staff-role-auth.ts'))).replace('"../_shared/trial-maker.mjs"', href(path.join(root, 'supabase/functions/_shared/trial-maker.mjs')))
    .replace('"./urgent-link.ts"', href(path.join(fn, 'urgent-link.ts'))).replace('"./format.ts"', href(path.join(fn, 'format.ts')))
    .replace('import { postSlackChannelMessage } from "./slack-api.ts";', 'const postSlackChannelMessage=(...a)=>globalThis.__post(...a);')
    .replace('import { postSlackDirectPreview } from "./slack-api.ts";', 'const postSlackDirectPreview=(...a)=>globalThis.__post(...a);')
    .replace('import { postSlackDirectUrgentPreview, postSlackUrgentMessage } from "./slack-api.ts";', 'const postSlackUrgentMessage=(...a)=>globalThis.__post(...a);const postSlackDirectUrgentPreview=(...a)=>globalThis.__post(...a);');
  const file = path.join(tmp, 'notify.ts'); fs.writeFileSync(file, src, { flag: 'wx' }); await import(pathToFileURL(file));
  const call = (b) => handler(new Request('http://127.0.0.1/notify', { method: 'POST', headers: { 'content-type': 'application/json', 'x-notify-runner-key': 'k' }, body: JSON.stringify(b || {}) })).then((r) => r.json());
  const cl = (id, text) => ({ intent_id: id, attempt: 1, destination_channel_id: ch, text, client_msg_id: id, allow_mentions: false });
  const I = (id, kind, extra) => ({ id, kind, destination_kind: 'client_creative_channel', destination_channel_id: ch, client_slug: 'synthetic-slug', deliverable_id: 'del_s1',
    source_comment_id: null, source_event_id: null, actor_member_id: 'm1', created_at: t0, ...extra });
  const ev = (id, to, key) => ({ id, deliverable_id: 'del_s1', action: 'status_change', to_status: to, payload: key ? { outbound: { dedup_key: 'write-ui:status:deliverable:del_s1:' + key } } : {} });
  const tw = { change: { by: 'smm', note: 'x' }, smm_ok_at: null, rev: 1 }, okp = { smm_ok_at: 't', kasper_ok_at: 't', client_ok_at: 't' };
  const reset = (o) => {
    posts = []; receipts = [];
    Object.assign(T, {
      deliverables: [{ id: 'del_s1', title: 'Synthetic Title', client_slug: 'synthetic-slug', origin: 'calendar', card_id: 'p_s1', kind: 'video', status: 'tweak', updated_at: t0 }],
      clients: [{ slug: 'synthetic-slug', display_name: 'Synthetic Client' }],
      production_comments: [{ id: 'c1', author_name: 'Synthetic Staff', body: 'Trim the intro', client_slug: 'synthetic-slug' }],
      deliverable_events: [ev(10, 'in_progress'), ev(11, 'tweak', 'trial-route:p_s1:video:abcd1234')],
      studio_trial_versions: [{ post_id: 'p_s1', client: 'synthetic-slug', letter: 'A', status: 'approved', frame_url: 'https://f.io/a', parts: { video: okp } },
        { post_id: 'p_s1', client: 'synthetic-slug', letter: 'C', status: 'change asked', frame_url: 'https://f.io/c', parts: { video: tw } }],
      production_notification_intents: [I('s1', 'status_tweak', { source_event_id: 11 })],
      claims: [cl('s1', 'Status update: Synthetic Title needs tweaks.')],
    }, o || {});
  };

  // 1. The current, newest push: posted, naming the version.
  reset();
  let r = await call();
  ok(r.sent === 1 && posts.length === 1 && JSON.stringify(posts[0]).includes('Version C needs tweaks'), 'a current trial push posts once and names the version (Version C needs tweaks)');
  // Format unset: today's plain post shape, the line in front of the SQL text.
  env.NOTIFY_FORMAT = undefined; reset(); r = await call();
  ok(posts.length === 1 && posts[0].length === 5 && posts[0][2] === 'Version C needs tweaks: Status update: Synthetic Title needs tweaks.', 'plain layout: the version line in front of the SQL text, call shape unchanged');
  env.NOTIFY_FORMAT = 'compact';

  // A video change goes back to who made the version (Sidney, 21 Dec 2026): the trial bot's own is not named to the editor.
  const byBot = { video: '7', hook: 'Fictional hook' }, ofBot = (o) => ({ studio_trial_versions: [
    { post_id: 'p_s1', client: 'synthetic-slug', letter: 'B', status: 'change asked', frame_url: 'https://f.io/b', parts: { video: tw }, video: 'card' },
    { post_id: 'p_s1', client: 'synthetic-slug', letter: 'C', status: 'change asked', frame_url: 'https://f.io/c', parts: { video: tw }, ...byBot }], studio_trial_requests: [{ id: 'r1', post_id: 'p_s1' }], ...o });
  env.CLAUDE_TRIAL_BOT_CLIENTS = 'synthetic-slug'; reset(ofBot()); await call();
  ok(JSON.stringify(posts[0]).includes('Version B needs tweaks'), 'a version the trial bot made and is fixing is left out of the editor\'s message');
  reset(ofBot({ studio_trial_requests: [] })); await call();
  ok(JSON.stringify(posts[0]).includes('Versions B and C need tweaks'), 'without a trial request on the card a person made it: named');
  env.CLAUDE_TRIAL_BOT_CLIENTS = 'another-slug'; reset(ofBot()); await call();
  ok(JSON.stringify(posts[0]).includes('Versions B and C need tweaks'), 'and so it is where the bot does not work');
  delete env.CLAUDE_TRIAL_BOT_CLIENTS; T.studio_trial_requests = [];

  // 2. Stale: the item moved on since the push: recorded skipped, no post.
  reset({ deliverables: [{ id: 'del_s1', title: 'Synthetic Title', client_slug: 'synthetic-slug', origin: 'calendar', card_id: 'p_s1', kind: 'video', status: 'smm_approval' }] });
  r = await call();
  ok(posts.length === 0 && receipts.length === 1 && receipts[0].p_outcome === 'skipped' && receipts[0].p_failure_code === 'trial_route_superseded' && r.skipped === 1 && r.ok === true,
    'a stale trial push (the item is elsewhere now) is recorded skipped and posts nothing');
  // 3. Not the newest receipt (a re-push of the same value came after): skipped; the newest one posts.
  reset({ deliverable_events: [ev(11, 'tweak', 'trial-route:p_s1:video:abcd1234'), ev(12, 'in_progress'), ev(13, 'tweak', 'trial-route:p_s1:video:efgh5678')],
    production_notification_intents: [I('s1', 'status_tweak', { source_event_id: 11 }), I('s2', 'status_tweak', { source_event_id: 13 })],
    claims: [cl('s1', 'Status update: needs tweaks.'), cl('s2', 'Status update: needs tweaks.')] });
  r = await call();
  ok(posts.length === 1 && receipts.find((x) => x.p_intent_id === 's1').p_outcome === 'skipped' && receipts.find((x) => x.p_intent_id === 's2').p_outcome === 'sent',
    'stale push then re-push: one card, the re-push (round 14 L4)');

  // 4. Never merged with a comment, even by the same actor within two minutes.
  reset({ production_notification_intents: [I('s1', 'status_tweak', { source_event_id: 11 }), I('c1', 'comment', { source_comment_id: 'c1' })],
    claims: [cl('s1', 'Status update: needs tweaks.'), cl('c1', 'x commented')] });
  r = await call();
  ok(posts.length === 2, 'a trial push is never merged with a comment (round 18 L4): two posts');

  // 5. A person's status change is exactly as before (no skip, no version names), and still merges.
  reset({ deliverable_events: [ev(11, 'tweak', 'ui-drag-12345678')], production_notification_intents: [I('s1', 'status_tweak', { source_event_id: 11 }), I('c1', 'comment', { source_comment_id: 'c1' })],
    claims: [cl('s1', 'Status update: needs tweaks.'), cl('c1', 'x commented')] });
  r = await call();
  ok(posts.length === 1 && !JSON.stringify(posts[0]).includes('Version C') && r.sent === 2, 'a person\'s status change: unchanged, still merged with its comment, no version names');

  // 6. A failing lookup never stops a delivery: no skip, plain text.
  reset();
  const saved = globalThis.__db.from;
  globalThis.__db.from = (n) => ({ select: () => (n === 'deliverable_events' ? { in: async () => ({ data: null, error: {} }) } : q(T[n] || [])) });
  r = await call();
  globalThis.__db.from = saved;
  ok(posts.length === 1 && r.sent === 1, 'an unreadable receipt leaves the intent as today: delivered');

  console.log('notify-trial-route: ' + checks + ' checks passed; external calls 0');
})().catch((e) => { console.error(e); process.exit(1); });

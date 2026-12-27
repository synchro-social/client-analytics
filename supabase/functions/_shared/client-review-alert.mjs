// client-review-alert: the "Notify client" button's server half.
//
// One general Slack alert to a client's PRIVATE channel (the roster's
// slack_channel_id, never creative_channel_id) saying new content or new
// samples are ready for review, with a link to that client's review page.
//
// The browser sends only { action, client, surface }. The channel and the link
// are looked up here, so a caller can never aim a message at another channel or
// attach another address. Staff keys only (admin, smm); a client token is not a
// staff key and never authorises anything here. The logic lives in this file so
// it can be tested in Node; supabase/functions/client-review-alert/index.ts only
// wires it to Deno, the role-key gate, Slack and a service-role client.
//
// Actions:
//   status   admin|smm  what the confirm box shows: the exact words and the last
//                       alert for this client and surface.
//   send     admin|smm  posts the alert to the client's private channel. Records
//                       every attempt first, so "last sent" is always true.
//   preview  admin      posts the exact same message to the owner's DM only
//                       (NOTIFY_PREVIEW_SLACK_USER_ID), never to a channel.
//   audit    admin      counts of active clients with no private channel, with
//                       a channel the bot is not a member of, and with no
//                       linked Slack person to tag.
//
// The reminder that lists the posts (owner, 2026-12-23; Calendar only): status
// also answers `waiting`, the cards with a part at Client Approval, and send
// takes `cards`, the ids the person ticked. The ids are only ever a choice from
// that list: every card is read again here for this client, and every word of
// the message is written here, so a caller still cannot put text in a client's
// channel. A ticked card that no longer waits stops the send (list_changed),
// because the client would get another message than the one on screen. With no
// ids the general alert goes out as before.
//
// Needs migration 20261014120000_client_review_alerts.sql applied first. Until
// it is, "send" answers log_unavailable and posts nothing.
//
// Tagging: when the client's profile names ONE Slack person
// (client_profiles.slack_mention_user_id, a U... or W... member id that staff
// set on the Kasper > Clients tab), the message starts with <@that id> so the
// client gets a real Slack notification. With no id it is unchanged. Until
// migration 2026-10-23-client-slack-mention.sql adds the column, every client
// reads as "not linked" and nothing else changes.
import { normalizeWriteClient } from './browser-write-auth-policy.mjs';
import { reviewTokenAction } from './client-review-token-policy.mjs';

export const CORS = Object.freeze({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-syncview-key, x-syncview-actor, x-syncview-role',
  'Cache-Control': 'no-store',
});
export const ACTIONS = Object.freeze(['status', 'send', 'preview', 'audit']);
export const MAX_BODY = 4096;
export const RECENT_MS = 6 * 60 * 60 * 1000;
// A send that was recorded but not yet answered by Slack counts as "just sent"
// for this long, so a double click cannot post twice.
export const PENDING_MS = 2 * 60 * 1000;
export const DEFAULT_ORIGIN = 'https://syncview.synchrosocial.com';
export const BUTTON_LABEL = 'Review now';
export const SURFACES = Object.freeze({
  calendar: Object.freeze({ view: 'calendar', headline: 'New content is ready for your review.' }),
  samples: Object.freeze({ view: 'sample-reviews', headline: 'New samples are ready for your review.' }),
});

// A Slack member id: U... (or W... on Enterprise Grid). Anything else is never
// put in a message, so a bad value can only mean "no tag", never stray markup.
export const SLACK_USER_ID = /^[UW][A-Z0-9]{8,}$/;
export const mentionIdOf = (value) => { const v = String(value == null ? '' : value).trim(); return SLACK_USER_ID.test(v) ? v : ''; };
const clean = (value) => String(value == null ? '' : value).trim();
const respond = (cors, body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// The same address the page's "Copy client link" builds (see
// _syncviewIssueClientShareUrl): samples carry sxr=1, then c, v and t. This link
// also carries tab=review, which only a client link reads: it opens the Calendar
// (or the Samples) on its Review view instead of the view last used in that browser.
// Links without it, including every copied one, keep working as before.
export function buildReviewLink({ origin, displayName, surface, token }) {
  const s = SURFACES[surface];
  if (!s) throw new Error('unknown_surface');
  const q = new URLSearchParams();
  if (surface === 'samples') q.set('sxr', '1');
  q.set('c', displayName);
  q.set('v', s.view);
  q.set('tab', 'review');
  q.set('t', token);
  return clean(origin).replace(/\/+$/, '') + '/?' + q.toString();
}

// Slack blocks: one bold line and, on the next line, a plain "Review now" link.
// No button: a button makes Slack call the app on every click, and an app with no
// interactivity address answers with a warning. A link sends nothing. No name, no
// count, no emoji. Slack wants & escaped inside a <url|text> link.
// With a linked Slack person the message STARTS with Slack's mention syntax
// <@U...> (in the notification text and in the block), which is what makes
// Slack notify them; the id is checked against SLACK_USER_ID first, so only a
// real member id is ever written inside < >. Without one the message is the same
// as before, byte for byte.
export function buildMessage(surface, link, mentionUserId) {
  const s = SURFACES[surface];
  if (!s) throw new Error('unknown_surface');
  const href = link.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const id = mentionIdOf(mentionUserId);
  const tag = id ? '<@' + id + '> ' : '';
  return {
    text: tag + s.headline + ' ' + BUTTON_LABEL + ': ' + link,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: tag + '*' + s.headline + '*\n<' + href + '|' + BUTTON_LABEL + '>' } },
    ],
  };
}

export const MAX_CARDS = 40;
const WAITS = 'client approval';
const PARTS = Object.freeze([['video', 'video', ['asset_url']], ['graphic', 'thumbnail', ['thumbnail_url']], ['caption', 'caption', ['caption', 'caption_alt']]]);
const day = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

// The cards that wait on this client's yes, the next to go out first, then the
// longest waiting. A part with no file or no words has nothing to approve yet.
export function waitingCards(rows, now) {
  const today = day(now), soon = day(now + 86400000);
  const out = [];
  for (const r of rows || []) {
    if (!r || /^(archived|posted|n\/?a)$/i.test(clean(r.status))) continue;
    const at = PARTS.filter(([key, , files]) => clean(r[key + '_status']).toLowerCase() === WAITS && files.some((f) => clean(r[f])));
    if (!at.length) continue;
    const since = at.map(([key]) => Date.parse(clean(r[key + '_status_at']))).filter(Number.isFinite).sort((a, b) => a - b)[0];
    const date = /^\d{4}-\d{2}-\d{2}/.test(clean(r.scheduled_date)) ? clean(r.scheduled_date).slice(0, 10) : '';
    out.push({
      id: clean(r.id), name: clean(r.name).replace(/\s+/g, ' ').slice(0, 80) || 'Untitled post',
      parts: at.map(([, word]) => word), date, since: since ? new Date(since).toISOString() : null,
      sample: clean(r.sample) === '1',
    });
  }
  const rank = (c) => (c.date === today ? 0 : c.date === soon ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b) || clean(a.since || '9').localeCompare(clean(b.since || '9')) || a.name.localeCompare(b.name)).slice(0, MAX_CARDS);
}

// The reminder's words. The page shows the same ones while cards are ticked
// (_notifyClientWords in 160-calendar-organize-ui); test/client-review-alert-handler.js
// holds the two together.
export function reminderWords(cards, now) {
    const today = day(now), tomorrow = day(now + 86400000);
    const soonDay = c => c.date && c.date === today ? 'today' : c.date && c.date === tomorrow ? 'tomorrow' : '';
    const n = cards.length, soon = cards.filter(soonDay), days = [...new Set(soon.map(soonDay))];
    const and = l => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1];
    // A sample is never posted, so it is never called a post.
    const samples = cards.filter(c => c.sample).length, many = (k, w) => k ? [k + ' ' + w + (k === 1 ? '' : 's')] : [];
    const lead = and([...many(n - samples, 'post'), ...many(samples, 'sample')]) + (n === 1 ? ' is' : ' are') + ' waiting for your yes' + (n === 1 && soon.length ? ', and it goes out ' + days[0] : '') + (n > 1 && soon.length ? '.' : ':');
    const first = n > 1 && soon.length
      ? (soon.length > 3 || days.length > 1 ? soon.length + ' of them go out by tomorrow' : and(soon.map(c => c.name)) + (soon.length === 1 ? ' goes' : ' go') + ' out ' + days[0]) + ', so ' + (soon.length === 1 ? 'that one' : 'those') + ' first:'
      : '';
    return { lead, first, items: cards.map(c => ({ name: c.name, parts: '(' + and(c.parts) + ')' })) };
}

const slackText = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// "Hey <@person>! 2 posts are waiting for your yes: ..." and the one review link.
// Card names are escaped, so a name can never tag anyone or carry a link.
export function buildReminder(cards, link, mentionUserId, now) {
  const w = reminderWords(cards, now), id = mentionIdOf(mentionUserId);
  const hey = 'Hey' + (id ? ' <@' + id + '>' : '') + '! ';
  const lines = w.items.map((i) => '\u2022 ' + slackText(i.name) + ' ' + i.parts);
  const head = '*' + slackText(w.lead + (w.first ? ' ' + w.first : '')) + '*';
  // Slack takes 3,000 characters a section; 40 short lines can pass that.
  const chunks = [hey + head];
  for (const line of lines) {
    if ((chunks[chunks.length - 1] + '\n' + line).length > 2500) chunks.push(line); else chunks[chunks.length - 1] += '\n' + line;
  }
  chunks.push('<' + slackText(link) + '|' + BUTTON_LABEL + '>');
  if (chunks.length === 2) chunks.splice(0, 2, chunks.join('\n'));
  return {
    text: hey + slackText(w.lead + (w.first ? ' ' + w.first : '')) + ' ' + lines.join(' ') + ' ' + BUTTON_LABEL + ': ' + link,
    blocks: chunks.map((text) => ({ type: 'section', text: { type: 'mrkdwn', text } })),
  };
}

// The words the confirm box shows. Same headline and link label as the
// message above, with no address in it (the link carries the client's token).
export function previewWords(surface) {
  const s = SURFACES[surface];
  // `button` is the old name for the link label; it is kept so a page cached from before this change still draws it.
  return { headline: s.headline, link_label: BUTTON_LABEL, button: BUTTON_LABEL };
}

// Was an alert sent for this client and surface inside the last six hours? A
// failed attempt does not count; one still waiting on Slack or whose outcome is
// unknown does, because it may already be in the channel.
export function lastCounted(rows, now) {
  let best = null;
  for (const r of rows || []) {
    const at = Date.parse(clean(r && r.created_at));
    if (!Number.isFinite(at)) continue;
    const status = clean(r.status);
    const counts = status === 'sent' || status === 'unknown' || (status === 'pending' && now - at < PENDING_MS);
    if (counts && (!best || at > best.at)) best = { at, row: r };
  }
  if (!best) return { last: null, recent: false };
  return {
    last: { at: new Date(best.at).toISOString(), by: clean(best.row.actor) || null, status: clean(best.row.status) },
    recent: now - best.at < RECENT_MS,
  };
}

export function buildHandler(deps) {
  // index.ts passes its own CORS table (the deploy checks read the literal there); CORS above is the same table.
  const cors = deps.cors || CORS;
  const json = (body, status = 200) => respond(cors, body, status);
  const now = () => (typeof deps.now === 'function' ? deps.now() : Date.now());

  async function context(db, slug, surface) {
    const client = await db.from('clients').select('slug,display_name,active').eq('slug', slug).maybeSingle();
    if (client.error) return { fail: json({ ok: false, error: 'lookup_unavailable' }, 503) };
    if (!client.data) return { fail: json({ ok: false, error: 'unknown_client' }, 404) };
    if (client.data.active !== true) return { fail: json({ ok: false, error: 'inactive_client' }, 410) };
    // Only the private channel is ever read. creative_channel_id is not selected.
    const profile = await db.from('client_profiles').select('slack_channel_id,archived_at').eq('slug', slug).maybeSingle();
    if (profile.error) return { fail: json({ ok: false, error: 'lookup_unavailable' }, 503) };
    const channelId = profile.data && !profile.data.archived_at ? clean(profile.data.slack_channel_id) : '';
    const access = await db.from('client_access').select('review_token').eq('slug', slug).maybeSingle();
    if (access.error) return { fail: json({ ok: false, error: 'lookup_unavailable' }, 503) };
    const decision = reviewTokenAction(access.data || null);
    const token = decision.action === 'reuse' ? clean(decision.token) : '';
    const mention = await mentionOf(db, slug);
    return { displayName: clean(client.data.display_name) || slug, channelId, token, mentionId: mention.id, mentionAvailable: mention.available };
  }

  async function history(db, slug, surface) {
    const res = await db.from('client_review_alerts').select('created_at,actor,status')
      .eq('client_slug', slug).eq('surface', surface).eq('mode', 'send')
      .order('created_at', { ascending: false }).limit(20);
    if (res.error) return null;
    return res.data || [];
  }

  // null = could not be read. Only Calendar has the list.
  async function waitingFor(db, slug, surface) {
    if (surface !== 'calendar') return [];
    try {
      const res = await db.from('calendar_posts')
        .select('id,name,sample,scheduled_date,status,video_status,graphic_status,caption_status,video_status_at,graphic_status_at,caption_status_at,asset_url,thumbnail_url,caption,caption_alt')
        .eq('client', slug).or('video_status.eq."Client Approval",graphic_status.eq."Client Approval",caption_status.eq."Client Approval"').limit(500);
      return res.error ? null : waitingCards(res.data || [], now());
    } catch (_e) { return null; }
  }

  return async function handle(req) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405);

    // Staff keys only, checked before the body is read or a database client is
    // made. A client review token is a different header and is never looked at.
    const staffKey = clean(req.headers.get('x-syncview-key'));
    const auth = staffKey ? deps.authorize(staffKey, ['admin', 'smm']) : { ok: false, role: null };
    if (!auth.ok || (auth.role !== 'admin' && auth.role !== 'smm')) {
      return json({ ok: false, error: 'unauthorized' }, auth.role ? 403 : 401);
    }
    const role = auth.role;

    try {
      const raw = await req.text();
      if (raw.length > MAX_BODY) return json({ ok: false, error: 'body_too_large' }, 413);
      let body;
      try { body = JSON.parse(raw || '{}'); } catch (_e) { return json({ ok: false, error: 'bad_json' }, 400); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ ok: false, error: 'bad_json' }, 400);
      const action = clean(body.action);
      if (!ACTIONS.includes(action)) return json({ ok: false, error: 'unknown_action' }, 400);
      if ((action === 'preview' || action === 'audit') && role !== 'admin') return json({ ok: false, error: 'unauthorized' }, 403);

      const db = deps.makeClient();
      if (!db) return json({ ok: false, error: 'server_not_configured' }, 503);
      const slackToken = clean(deps.slackToken());
      const slack = deps.slack;

      if (action === 'audit') {
        if (!slackToken) return json({ ok: false, error: 'slack_not_configured' }, 503);
        return await audit(db, slack, slackToken, body, json);
      }

      const slug = normalizeWriteClient(body.client);
      if (!slug) return json({ ok: false, error: 'invalid_client' }, 400);
      const surface = clean(body.surface);
      if (!SURFACES[surface]) return json({ ok: false, error: 'invalid_surface' }, 400);
      const ctx = await context(db, slug, surface);
      if (ctx.fail) return ctx.fail;
      const previewTarget = clean(deps.previewUserId());
      const canPreview = role === 'admin' && /^[UW][A-Z0-9]{8,}$/.test(previewTarget);

      if (action === 'status') {
        const [rows, waiting] = await Promise.all([history(db, slug, surface), waitingFor(db, slug, surface)]);
        const { last, recent } = rows ? lastCounted(rows, now()) : { last: null, recent: false };
        let channel = { name: null, bot_member: null };
        if (ctx.channelId && slackToken) {
          const info = await slack.channelInfo(slackToken, ctx.channelId);
          channel = { name: info.name || null, bot_member: info.ok ? info.member : (info.code === 'bot_not_in_channel' ? false : null) };
        }
        // Who the message will tag. The name and the membership are read from
        // Slack for this box only and never stored; either can be null when
        // Slack does not say (a missing scope, a timeout), which never blocks.
        const mention = { available: ctx.mentionAvailable, linked: !!ctx.mentionId, name: null, in_channel: null };
        if (ctx.mentionId && slackToken) {
          const who = typeof slack.userInfo === 'function' ? await slack.userInfo(slackToken, ctx.mentionId) : { ok: false };
          if (who.ok) mention.name = who.name || null;
          if (ctx.channelId && typeof slack.channelHasMember === 'function') {
            const has = await slack.channelHasMember(slackToken, ctx.channelId, ctx.mentionId);
            if (has.ok) mention.in_channel = has.member;
          }
        }
        return json({
          ok: true, client: slug, surface, ...previewWords(surface),
          has_channel: !!ctx.channelId, channel, link_ready: !!ctx.token, mention,
          waiting: waiting || [],
          last, recent, recent_hours: RECENT_MS / 3600000,
          log_available: rows !== null, sending_enabled: deps.sendingEnabled() === true, can_preview: canPreview,
        });
      }

      if (!ctx.token) return json({ ok: false, error: 'review_token_missing' }, 409);
      const link = buildReviewLink({ origin: deps.origin() || DEFAULT_ORIGIN, displayName: ctx.displayName, surface, token: ctx.token });
      const asked = Array.isArray(body.cards) ? [...new Set(body.cards.map(clean).filter(Boolean))] : [];
      if (asked.length > MAX_CARDS || (asked.length && surface !== 'calendar')) return json({ ok: false, error: 'invalid_cards' }, 400);
      let message = buildMessage(surface, link, ctx.mentionId);
      if (asked.length) {
        const waiting = await waitingFor(db, slug, surface);
        if (!waiting) return json({ ok: false, error: 'lookup_unavailable' }, 503);
        const cards = waiting.filter((c) => asked.includes(c.id));
        if (cards.length !== asked.length) return json({ ok: false, error: 'list_changed', waiting }, 409);
        message = buildReminder(cards, link, ctx.mentionId, now());
      }
      if (!slackToken) return json({ ok: false, error: 'slack_not_configured' }, 503);

      if (action === 'preview') {
        if (!canPreview) return json({ ok: false, error: 'preview_target' }, 400);
        const out = await slack.postDirect(slackToken, previewTarget, message);
        await record(db, deps, { slug, surface, mode: 'preview', actor: actorOf(req, role), role, channelId: '', out, at: now() });
        if (out.kind !== 'sent') return json({ ok: false, error: out.code }, 502);
        return json({ ok: true, previewed: true, tagged: !!ctx.mentionId });
      }

      // action === 'send'
      if (deps.sendingEnabled() !== true) return json({ ok: false, error: 'sending_not_enabled' }, 403);
      if (!ctx.channelId) return json({ ok: false, error: 'no_slack_channel' }, 409);
      const rows = await history(db, slug, surface);
      if (rows === null) return json({ ok: false, error: 'log_unavailable' }, 503);
      const { last, recent } = lastCounted(rows, now());
      if (recent && body.confirm_recent !== true) return json({ ok: false, error: 'recently_sent', last }, 409);
      // The attempt is written BEFORE Slack is called. If that write fails,
      // nothing is posted: an alert with no record would break "last sent".
      const id = deps.newId();
      const started = await db.from('client_review_alerts').insert({
        id, client_slug: slug, surface, mode: 'send', actor: actorOf(req, role), role, channel_id: ctx.channelId, status: 'pending',
        created_at: new Date(now()).toISOString(),
      });
      if (started.error) return json({ ok: false, error: 'log_unavailable' }, 503);
      const out = await slack.postChannel(slackToken, ctx.channelId, message, id);
      const status = out.kind === 'sent' ? 'sent' : out.kind === 'unknown' ? 'unknown' : 'failed';
      const finished = await db.from('client_review_alerts').update({
        status, slack_ts: out.kind === 'sent' ? out.messageId : null, slack_error: out.kind === 'sent' ? null : clean(out.code).slice(0, 80),
        finished_at: new Date(now()).toISOString(),
      }).eq('id', id);
      // The post already happened (or is unknown). A receipt that will not save
      // is reported, never retried into a second post.
      if (out.kind === 'sent') return json({ ok: true, sent: true, tagged: !!ctx.mentionId, cards: asked.length, receipt_saved: !finished.error });
      return json({ ok: false, error: out.code, unconfirmed: out.kind === 'unknown' }, 502);
    } catch (_e) {
      return json({ ok: false, error: 'request_failed' }, 500);
    }
  };
}

// The client's linked Slack person, read on its own so a database without the
// column (migration 2026-10-23-client-slack-mention.sql not applied yet) still
// sends the untagged message: { id: '', available: false }. An archived profile
// has no channel and no tag.
async function mentionOf(db, slug) {
  try {
    const res = await db.from('client_profiles').select('slack_mention_user_id,archived_at').eq('slug', slug).maybeSingle();
    if (res.error) return { id: '', available: false };
    const row = res.data;
    return { id: row && !row.archived_at ? mentionIdOf(row.slack_mention_user_id) : '', available: true };
  } catch (_e) {
    return { id: '', available: false };
  }
}

function actorOf(req, role) {
  // Attribution only. The role comes from the key; the name comes from the
  // header the page attaches and never widens what a caller may do.
  const name = clean(req.headers.get('x-syncview-actor')).replace(/[^\p{L}\p{N} .'_-]/gu, '').slice(0, 80);
  return name || 'staff:' + role;
}

async function record(db, deps, r) {
  try {
    await db.from('client_review_alerts').insert({
      id: deps.newId(), client_slug: r.slug, surface: r.surface, mode: r.mode, actor: r.actor, role: r.role,
      channel_id: r.channelId || null, status: r.out.kind === 'sent' ? 'sent' : r.out.kind === 'unknown' ? 'unknown' : 'failed',
      slack_ts: r.out.kind === 'sent' ? r.out.messageId : null, slack_error: r.out.kind === 'sent' ? null : clean(r.out.code).slice(0, 80),
      created_at: new Date(r.at).toISOString(), finished_at: new Date(r.at).toISOString(),
    });
  } catch (_e) { /* the preview's record is best effort */ }
}

// Counts only by default. The names of the clients behind each count are
// returned for the admin who asked, in `detail`, and are never stored.
async function audit(db, slack, token, body, json) {
  const clients = await db.from('clients').select('slug,kind,active').eq('active', true);
  const profiles = await db.from('client_profiles').select('slug,slack_channel_id,archived_at');
  if (clients.error || profiles.error) return json({ ok: false, error: 'lookup_unavailable' }, 503);
  const byProfile = new Map((profiles.data || []).map((p) => [clean(p.slug), p]));
  const real = (clients.data || []).filter((c) => clean(c.kind) === 'client');
  const noChannel = [], notMember = [], unchecked = [];
  for (const c of real) {
    const p = byProfile.get(clean(c.slug));
    const channel = p && !p.archived_at ? clean(p.slack_channel_id) : '';
    if (!channel) { noChannel.push(clean(c.slug)); continue; }
    const info = await slack.channelInfo(token, channel);
    if (info.ok && info.member === false) notMember.push(clean(c.slug));
    else if (!info.ok && info.code === 'bot_not_in_channel') notMember.push(clean(c.slug));
    else if (!info.ok) unchecked.push(clean(c.slug));
  }
  // Clients with no linked Slack person: their alerts post untagged. null (not
  // 0) while the column does not exist yet, so "nobody is missing" is never claimed.
  const mentions = await db.from('client_profiles').select('slug,slack_mention_user_id,archived_at');
  let noMention = null;
  if (!mentions.error) {
    const linked = new Set((mentions.data || []).filter((p) => !p.archived_at && mentionIdOf(p.slack_mention_user_id)).map((p) => clean(p.slug)));
    noMention = real.map((c) => clean(c.slug)).filter((slug) => !linked.has(slug));
  }
  const out = {
    ok: true, active_clients: real.length, without_channel: noChannel.length, bot_not_member: notMember.length, not_checked: unchecked.length,
    without_slack_person: noMention ? noMention.length : null, mention_available: !!noMention,
  };
  if (body.detail === true) out.detail = { without_channel: noChannel, bot_not_member: notMember, not_checked: unchecked, without_slack_person: noMention };
  return json(out);
}

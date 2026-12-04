#!/usr/bin/env node
// studio_action "vidiq" (vidiq.mjs). Offline: vidIQ is a fake.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'supabase', 'functions', 'higgsfield-mcp');

(async () => {
  const sa = await import(path.join(dir, 'studioaction.mjs'));
  const v = await import(path.join(dir, 'vidiq.mjs'));
  assert.ok(sa.ACTION_NAMES.includes('vidiq'), 'listed as an action');
  assert.ok(!/name: "vidiq"/.test(fs.readFileSync(path.join(dir, 'index.ts'), 'utf8')), 'no new top-level tool');
  assert.strictEqual(v.creditsFor('vidiq_keyword_research'), 5);
  assert.strictEqual(v.creditsFor('vidiq_balance'), 0);
  assert.strictEqual(v.creditsFor('vidiq_video_watch'), 25);
  assert.ok(v.isAllowed('vidiq_bookmarks_save') && v.isAllowed('vidiq_user_videos') && v.isAllowed('vidiq_generate_titles') && v.isAllowed('vidiq_keyword_research') && !v.isAllowed('vidiq_coach_message_create') && !v.isAllowed('vidiq_bookmarks_remove') && !v.isAllowed('vidiq_generate_video') && !v.isAllowed('vidiq_brand_new_delete_thing') && !v.isAllowed('keyword_research') && v.isAllowed('vidiq_brand_new_lookup'));

  function make(opts = {}) {
    const rows = []; const seen = [];
    const env = { VIDIQ_API_KEY: 'k', ...(opts.env || {}) };
    const resp = (status, body, headers = {}) => ({ ok: status < 300, status, headers: { get: (h) => headers[h.toLowerCase()] ?? null }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
    const d = {
      env: (k) => env[k], author: 'Ana', timeout: () => undefined, creditsUsed: async () => opts.used || 0,
      log: async (r) => rows.push(r),
      fetch: async (url, init) => {
        const b = JSON.parse(init.body); seen.push([b.method, init.headers.Authorization]);
        if (opts.status) return resp(opts.status, {});
        if (b.method === 'initialize') return resp(200, { jsonrpc: '2.0', id: 1, result: {} }, { 'mcp-session-id': 's1', 'content-type': 'application/json' });
        if (b.method === 'notifications/initialized') return resp(202, '');
        if (b.method === 'tools/list') return resp(200, { result: { tools: [{ name: 'vidiq_keyword_research', description: 'Find keywords', inputSchema: { properties: { query: {} } } }, { name: 'vidiq_coach_message_create', description: 'Send', inputSchema: {} }] } }, { 'content-type': 'application/json' });
        if (b.method === 'tools/call') {
          if (opts.sse) return resp(200, 'event: message\ndata: ' + JSON.stringify({ result: { content: [{ type: 'text', text: 'Volume high' }] } }) + '\n\n', { 'content-type': 'text/event-stream' });
          return resp(200, { result: { content: [{ type: 'text', text: 'Volume high' }] } }, { 'content-type': 'application/json' });
        }
      },
    };
    return { d, rows, seen };
  }

  let m = make({ env: { VIDIQ_API_KEY: '' } });
  assert.ok(/not switched on/.test(await v.vidiq(m.d, { tool: 'x' })));
  m = make(); let t = await v.vidiq(m.d, {});
  assert.ok(/keyword_research \(about 5 credits\)/.test(t), t);
  assert.strictEqual(m.seen[0][1], 'Bearer k'); assert.ok(!/coach_message/.test(t), 'blocked tools are not listed');
  m = make(); t = await v.vidiq(m.d, { tool: 'vidiq_keyword_research', arguments: { query: 'x' }, client: 'c' });
  assert.ok(/Volume high/.test(t) && /5 of 1000/.test(t), t);
  assert.strictEqual(m.rows[0].credits, 5); assert.strictEqual(m.rows[0].status, 'completed');
  m = make({ sse: true }); assert.ok(/Volume high/.test(await v.vidiq(m.d, { tool: 'vidiq_keyword_research' })));
  m = make({ used: 1498 }); assert.ok(/^Refused/.test(await v.vidiq(m.d, { tool: 'vidiq_keyword_research' })));
  assert.strictEqual(m.rows.length, 0, 'refused calls are not logged as spent');
  m = make(); assert.ok(/not allowed/.test(await v.vidiq(m.d, { tool: 'vidiq_bookmarks_remove' })));
  m = make({ status: 401 }); assert.ok(/refused the team key/.test(await v.vidiq(m.d, { tool: 'vidiq_keyword_research' })));
  assert.strictEqual(m.rows[0].credits, 0);
  m = make({ env: { VIDIQ_MONTHLY_CREDIT_CAP: 'lots' } }); assert.ok(/not a whole number/.test(await v.vidiq(m.d, { tool: 'vidiq_keyword_research' })));
  console.log('higgsfield-vidiq: ok');
})().catch((e) => { console.error(e); process.exit(1); });

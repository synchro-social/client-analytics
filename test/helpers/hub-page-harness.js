'use strict';
/*
 * Shared by the two Hub page browser tests. Serves the real hub/ folder from a tiny local web server,
 * puts a made-up admin sign-in in the browser, and answers the page's three network calls
 * (key-verify and the two data readers) with made-up replies. No hosted credentials, no live data.
 */
const fs = require('fs');
const http = require('http');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const SUPABASE = 'https://uzltbbrjidmjwwfakwve.supabase.co';

function serve() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p.endsWith('/')) p += 'index.html';
      const file = path.join(ROOT, p);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('no'); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'text/plain' });
      res.end(fs.readFileSync(file));
    }).listen(0, '127.0.0.1', () => resolve({ server, base: 'http://127.0.0.1:' + server.address().port }));
  });
}

/*
 * opts: { viewport, signedIn (default true), role ('admin'), verifyStatus, status, body, reader ('ads-hub-read' | 'projects-hub-read') }
 * state: { fail } flip fail to make the reader answer 500.
 */
async function openHub(browser, base, opts, defaultBody) {
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 900 } });
  const state = { fail: false, calls: { verify: 0, ads: 0, projects: 0 } };
  if (opts.signedIn !== false) {
    await ctx.addInitScript(() => {
      try { localStorage.setItem('syncview_staff_identity_v1', JSON.stringify({ key: 'test-key', role: 'admin', member: { id: 'm1', name: 'Test Admin' } })); } catch (e) {}
    });
  }
  await ctx.route(() => true, route => {
    const url = route.request().url();
    if (url.startsWith(base)) return route.continue();
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    if (url.startsWith(SUPABASE + '/functions/v1/key-verify')) {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
      state.calls.verify++;
      if (opts.verifyStatus) return json(opts.verifyStatus, { ok: false, error: 'key_not_valid' });
      return json(200, { ok: true, role: opts.role || 'admin', member: { id: 'm1', name: 'Test Admin', role: 'admin' } });
    }
    const reader = /\/functions\/v1\/(ads-hub-read|projects-hub-read)/.exec(url);
    if (reader) {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
      state.calls[reader[1] === 'ads-hub-read' ? 'ads' : 'projects']++;
      const body = (opts.bodies && opts.bodies[reader[1]]) || (reader[1] === opts.reader ? (opts.body || defaultBody()) : null) || defaultBody(reader[1]);
      if (state.fail) return json(500, { ok: false, error: 'read_failed' });
      return json(opts.status || 200, body);
    }
    return route.fulfill({ status: 200, contentType: 'text/css', body: '' });   // fonts and anything else: nothing
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  return { ctx, page, errors, state };
}

module.exports = { serve, openHub };

'use strict';
/* node --require this. Says what the browser really answered when a call into the page breaks off, and what the page
   looked like afterwards. Prints lines that start with WHY. Reads only. */
const path = require('path');
const fs = require('fs');
let core;
// The core that `playwright` itself uses: npm can put a newer one beside it for another package.
core = process.env.WHY_CORE || path.dirname(require.resolve('playwright-core/package.json', { paths: [path.dirname(require.resolve('playwright/package.json'))] }));
const say = (...a) => console.log('WHY ' + a.join(' '));
const { CRSession } = require(path.join(core, 'lib/server/chromium/crConnection.js'));
say('browser tool', require(path.join(core, 'package.json')).version);
const t0 = Date.now(), ms = () => String(Date.now() - t0).padStart(7);
const send = CRSession.prototype.send;
CRSession.prototype.send = function (method, params) {
  const began = Date.now(), p = send.call(this, method, params);
  if (!/^Runtime\.(callFunctionOn|evaluate)$/.test(method)) return p;
  return p.catch(e => {
    const waited = Date.now() - began;
    if (!/closed/i.test(e.message) || /navigated/i.test(e.message)) say(ms(), 'session', this._sessionId ? String(this._sessionId).slice(0, 6) : '-', method, 'refused after', waited + ' ms:', JSON.stringify(String(e.message).slice(0, 260)), 'last events:', JSON.stringify((this.__last || []).slice(-6)));
    throw e;
  });
};
const onMessage = CRSession.prototype._onMessage;
CRSession.prototype._onMessage = function (o) {
  if (o && o.method && /^(Page\.(frameNavigated|frameStartedLoading|frameStartedNavigating|frameRequestedNavigation|navigatedWithinDocument|frameDetached|loadEventFired|lifecycleEvent)|Runtime\.executionContext(Destroyed|sCleared|Created)|Inspector\.\w+|Target\.targetCrashed)$/.test(o.method) && o.method !== 'Page.lifecycleEvent') {
    const p = o.params || {}, last = this.__last || (this.__last = []);
    last.push(ms().trim() + ' ' + o.method + ' ' + JSON.stringify({ reason: p.reason, kind: p.navigationType || p.type || p.disposition, id: p.executionContextId, parent: p.frame && p.frame.parentId ? 'child' : undefined, url: ((p.frame && p.frame.url) || p.url || '').replace(/^https?:\/\/[^/]+/, '').slice(0, 60) || undefined }));
    if (last.length > 40) last.shift();
  }
  return onMessage.call(this, o);
};
// The page after a call broke off: is it still the same document, did the refresh finish by itself?
const state = `(() => { const g = n => { try { return (0, eval)(n); } catch (e) { return 'n/a'; } }; const s = g('_kasperState');
  return { born: Math.round(performance.timeOrigin), age: Math.round(performance.now()), path: location.pathname + location.hash, hidden: document.hidden, loading: s && s.loading, landedAgo: s && s.lastLoaded ? Date.now() - s.lastLoaded : null, open: g('_kasperReviewRunsOpen'), inFlight: String(!!g('_kasperReviewInFlight')), mark: window.__why || null }; })()`;
const pwPage = (() => { try { return require(path.join(core, 'lib/client/page.js')).Page; } catch (e) { return null; } })();
let shown = 0;
if (pwPage) {
  const evaluate = pwPage.prototype.evaluate;
  pwPage.prototype.evaluate = async function (fn, arg) {
    const text = String(fn), refresh = /_kasperLoadReview\(true\)/.test(text);
    if (!refresh) return evaluate.call(this, fn, arg);
    const before = await evaluate.call(this, state + ';').catch(() => null);
    await evaluate.call(this, () => { window.__why = 'before'; });
    const began = Date.now();
    try { const r = await evaluate.call(this, fn, arg); say(ms(), 'refresh ok', Date.now() - began, 'ms'); if (shown++ < 2) say('   a good one looks like', JSON.stringify(await evaluate.call(this, state).catch(x => String(x.message)))); return r; }
    catch (e) {
      say(ms(), 'REFRESH BROKE OFF after', Date.now() - began, 'ms:', JSON.stringify(e.message.split('\n')[0]));
      say('   before', JSON.stringify(before));
      for (const wait of [0, 250, 1000, 4000]) {
        await new Promise(d => setTimeout(d, wait));
        const now = await Promise.race([evaluate.call(this, state).catch(x => 'cannot read: ' + String(x.message).split('\n')[0]), new Promise(d => setTimeout(() => d('no answer in 3 s'), 3000))]);
        say('   +' + wait, JSON.stringify(now));
      }
      throw e;
    }
  };
} else say('no client page to watch');

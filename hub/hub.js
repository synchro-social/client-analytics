/* Hub page (/hub): the admin-only home of the Ads and Projects sections.
 *
 * It is its own page, not part of the SyncView app. It signs in with the same role keys
 * (admin only: the owner and Kasper), checks the key with the key-verify function before it
 * shows anything, and then draws the sections from hub-ads.js and hub-projects.js. The data
 * functions (ads-hub-read, projects-hub-read) refuse any key that is not an admin key, so
 * hiding the page is a courtesy and the real lock is on the server. Nothing here writes data.
 */
'use strict';

var CAL_SUPABASE_URL = 'https://uzltbbrjidmjwwfakwve.supabase.co';
var SV_HUB_APP_KEY = 'syncview_staff_identity_v1';   // written by the SyncView app when someone signs in there
var SV_HUB_OWN_KEY = 'syncview_hub_identity_v1';     // written here when someone signs in on this page
var SV_HUB_VERIFIED = null;                          // { key, role, member } once the server said yes

/* Same three headers the SyncView app sends to its staff functions. */
function _syncviewEfHeaders(headers, url) {
  var out = Object.assign({}, headers || {});
  if (SV_HUB_VERIFIED && String(url || '').indexOf(CAL_SUPABASE_URL + '/functions/v1/') === 0) {
    out['X-Syncview-Key'] = SV_HUB_VERIFIED.key;
    out['X-Syncview-Actor'] = SV_HUB_VERIFIED.member.name;
    out['X-Syncview-Role'] = SV_HUB_VERIFIED.role;
  }
  return out;
}

(function () {
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var VERIFY_URL = CAL_SUPABASE_URL + '/functions/v1/key-verify';
  var root = null, state = { sec: '', page: '' };

  function readStored() {
    var names = [SV_HUB_OWN_KEY, SV_HUB_APP_KEY];
    for (var i = 0; i < names.length; i++) {
      try {
        var v = JSON.parse(localStorage.getItem(names[i]) || 'null');
        if (v && v.key && v.member && (v.member.id || v.member.name)) return v;
      } catch (e) {}
    }
    return null;
  }

  /* Ask the server whether this key belongs to this person, and whether it is an admin key. */
  function verify(candidate) {
    var member = candidate.member.id ? { id: candidate.member.id } : { name: candidate.member.name };
    return fetch(VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Syncview-Key': String(candidate.key) },
      body: JSON.stringify({ surface: 'hub', member: member })
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (j) {
        if (r.status === 401) { var e = new Error('That key does not match that name.'); e.code = 'refused'; throw e; }
        if (!r.ok || !j || j.ok !== true || !j.member) throw new Error('Could not check the key right now. Try again in a moment.');
        if (j.role !== 'admin') { var n = new Error('This page is for admin keys only.'); n.code = 'notadmin'; throw n; }
        return { key: String(candidate.key), role: 'admin', member: { id: String(j.member.id), name: String(j.member.name) } };
      });
    });
  }

  function saveOwn(identity) { try { localStorage.setItem(SV_HUB_OWN_KEY, JSON.stringify(identity)); } catch (e) {} }
  function forgetOwn() { try { localStorage.removeItem(SV_HUB_OWN_KEY); } catch (e) {} }

  function gate(message, prefill) {
    root.innerHTML = '<div class="ah-gate"><form class="ah-gatecard" id="hubGate" autocomplete="off">' +
      '<h1>Hub</h1><p>Ads and projects. Admin keys only.</p>' +
      '<label for="hubName">Your name</label><input id="hubName" name="name" value="' + esc(prefill || '') + '" autocomplete="off">' +
      '<label for="hubKey">Admin key</label><input id="hubKey" name="key" type="password" autocomplete="off">' +
      (message ? '<div class="err" role="alert">' + esc(message) + '</div>' : '') +
      '<button class="go" type="submit">Open the Hub</button></form></div>';
    var form = root.querySelector('#hubGate');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = form.elements.name.value.trim(), key = form.elements.key.value.trim();
      if (!name || !key) { gate('Type your name and your admin key.', name); return; }
      form.querySelector('button').disabled = true;
      verify({ key: key, member: { name: name } }).then(function (identity) {
        SV_HUB_VERIFIED = identity; saveOwn(identity); shell();
      }, function (err) { gate(err.message, name); });
    });
  }

  function sections() { return [window.SvHubAds, window.SvHubProjects].filter(Boolean); }

  function parseHash() {
    var h = String(location.hash || '').replace(/^#/, '').split('/');
    var secs = sections(), sec = secs[0];
    secs.forEach(function (s) { if (s.id === h[0]) sec = s; });
    var page = sec.pages[0].id;
    sec.pages.forEach(function (p) { if (p.id === h[1]) page = p.id; });
    return { sec: sec.id, page: page };
  }

  function shell() {
    var secs = sections();
    var nav = secs.map(function (s) {
      return '<div class="ah-grp">' + esc(s.title) + '</div>' + s.pages.map(function (p) {
        return '<button type="button" class="ah-nav" data-sec="' + s.id + '" data-id="' + p.id + '">' + p.icon + esc(p.label) + '</button>';
      }).join('');
    }).join('');
    root.innerHTML = '<div class="ah-shell"><nav class="ah-side" aria-label="Hub"><div class="ah-logo"><span>SYNC</span><span class="ah-logo-sub">HUB</span></div>' + nav +
      '<div class="ah-who">' + esc(SV_HUB_VERIFIED.member.name) + '</div></nav>' +
      '<div class="ah-content" id="hubContent"></div></div>';
    root.querySelector('.ah-side').addEventListener('click', function (e) {
      var b = e.target.closest('.ah-nav');
      if (!b) return;
      go(b.dataset.sec, b.dataset.id, true);
    });
    var at = parseHash();
    go(at.sec, at.page, false);
  }

  // Back, Forward, or another Hub address typed or opened in this tab.
  window.addEventListener('popstate', function () {
    if (!SV_HUB_VERIFIED || !root || !root.querySelector('#hubContent')) return;
    var at = parseHash();
    if (at.sec !== state.sec || at.page !== state.page) go(at.sec, at.page, false);
  });

  function go(secId, pageId, push) {
    var sec = sections().filter(function (s) { return s.id === secId; })[0];
    if (!sec) return;
    var force = !!push && state.sec === secId && state.page === pageId;   // clicking the page you are on re-reads it
    state = { sec: secId, page: pageId };
    root.querySelectorAll('.ah-nav').forEach(function (n) { n.classList.toggle('on', n.dataset.sec === secId && n.dataset.id === pageId); });
    var host = root.querySelector('#hubContent');
    var title = (sec.pages.filter(function (p) { return p.id === pageId; })[0] || {}).label || sec.title;
    document.title = title + ' | Hub';
    // Each page is a step, so Back goes to the page before it instead of out of the Hub.
    if (push && !force) { try { history.pushState(null, '', '#' + secId + '/' + pageId); } catch (e) {} }
    // A fresh element each time, so a section never ends up with its click handler attached twice.
    host.textContent = '';
    var el = document.createElement('div');
    el.className = 'ah-mod';
    host.appendChild(el);
    sec.mount(el, pageId, force);
    window.scrollTo(0, 0);
  }

  window.SvHub = {
    start: function () {
      root = document.getElementById('hubRoot');
      var stored = readStored();
      if (!stored) { gate(''); return; }
      verify(stored).then(function (identity) {
        SV_HUB_VERIFIED = identity; shell();
      }, function (err) {
        var name = stored.member && stored.member.name || '';
        if (err.code === 'notadmin') gate(err.message, name);
        else if (err.code === 'refused') { forgetOwn(); gate('Please sign in again.', name); }
        else gate(err.message, name);
      });
    },
    go: go,
    state: function () { return state; }
  };
})();

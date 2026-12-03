/* Ads page (/ads-leads): everyone who came from an ad, on its own page (no SyncView header).
 *
 * Signs in with the same admin role keys as the Hub, checks the key with the key-verify function, then reads
 * the list from the crm-leads function (action "ads"), which is the real lock: it refuses any key without
 * Leads access. Nothing on this page writes data. Click a row to see the form answers and the timeline.
 */
'use strict';
(function () {
  var URL_BASE = 'https://uzltbbrjidmjwwfakwve.supabase.co/functions/v1/';
  var APP_KEY = 'syncview_staff_identity_v1', OWN_KEY = 'syncview_hub_identity_v1';
  var root = null, who = null;
  var state = { rows: null, error: '', loading: false, filter: 'all', q: '', tests: false, open: '' };
  var STATUS = { form_only: 'Form only', booked: 'Booked', rescheduled: 'Rescheduled', cancelled: 'Cancelled', no_show: 'No-show', call_done: 'Call done', won: 'Signed' };
  var FILTERS = [['all', 'All'], ['booked', 'Booked'], ['form_only', 'Form only'], ['cancelled', 'Cancelled'], ['call_done', 'Call done']];

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function day(iso) { var d = new Date(iso || ''); return isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); }
  function when(iso) { var d = new Date(iso || ''); return isNaN(d.getTime()) ? '' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); }
  function full(iso) { var d = new Date(iso || ''); return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + ' ' + d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }); }
  function stored() {
    var names = [OWN_KEY, APP_KEY];
    for (var i = 0; i < names.length; i++) {
      try { var v = JSON.parse(localStorage.getItem(names[i]) || 'null'); if (v && v.key && v.member && (v.member.id || v.member.name)) return v; } catch (e) {}
    }
    return null;
  }
  function verify(c) {
    var member = c.member.id ? { id: c.member.id } : { name: c.member.name };
    return fetch(URL_BASE + 'key-verify', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Syncview-Key': String(c.key) }, body: JSON.stringify({ surface: 'hub', member: member }) })
      .then(function (r) {
        return r.json().catch(function () { return null; }).then(function (j) {
          if (r.status === 401) { var e = new Error('That key does not match that name.'); e.code = 'refused'; throw e; }
          if (!r.ok || !j || j.ok !== true || !j.member) throw new Error('Could not check the key right now. Try again in a moment.');
          if (j.role !== 'admin') { var n = new Error('This page is for admin keys only.'); n.code = 'notadmin'; throw n; }
          return { key: String(c.key), role: 'admin', member: { id: String(j.member.id), name: String(j.member.name) } };
        });
      });
  }
  function gate(message, prefill) {
    root.innerHTML = '<div class="al-gate"><form class="al-gatecard" id="alGate" autocomplete="off"><h1>Ads</h1><p>Everyone who came from an ad. Admin keys only.</p>'
      + '<label for="alName">Your name</label><input id="alName" name="name" value="' + esc(prefill || '') + '"><label for="alKey">Admin key</label><input id="alKey" name="key" type="password">'
      + (message ? '<div class="al-err" role="alert">' + esc(message) + '</div>' : '') + '<button class="go" type="submit">Open Ads</button></form></div>';
    var f = root.querySelector('#alGate');
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var name = f.elements.name.value.trim(), key = f.elements.key.value.trim();
      if (!name || !key) { gate('Type your name and your admin key.', name); return; }
      f.querySelector('button').disabled = true;
      verify({ key: key, member: { name: name } }).then(function (id) { who = id; try { localStorage.setItem(OWN_KEY, JSON.stringify(id)); } catch (x) {} start2(); }, function (err) { gate(err.message, name); });
    });
  }
  function load() {
    if (state.loading) return;
    state.loading = true; state.error = ''; paint();
    fetch(URL_BASE + 'crm-leads', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Syncview-Key': who.key, 'X-Syncview-Actor': who.member.name, 'X-Syncview-Role': who.role }, body: JSON.stringify({ action: 'ads' }) })
      .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { if (!r.ok || !j || j.ok !== true) { var e = new Error((j && j.error) || ('HTTP ' + r.status)); e.status = r.status; throw e; } return j; }); })
      .then(function (j) { state.rows = Array.isArray(j.rows) ? j.rows : []; }, function (e) {
        state.error = e.status === 401 || e.status === 403 ? 'This key cannot open Ads. Ask an admin.' : 'Ads did not load (' + e.message + '). Try again in a minute.';
      }).then(function () { state.loading = false; paint(); });
  }
  function visible() {
    var q = state.q.trim().toLowerCase();
    return (state.rows || []).filter(function (r) {
      if (!state.tests && r.test) return false;
      if (state.filter === 'booked' && r.status !== 'booked' && r.status !== 'rescheduled') return false;
      if (state.filter !== 'all' && state.filter !== 'booked' && r.status !== state.filter) return false;
      return !q || [r.name, r.email, r.phone, r.instagram, r.ad, r.campaign, r.niche, r.first_name, r.last_name].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function pill(s) { return '<span class="al-pill al-s-' + esc(s) + '">' + esc(STATUS[s] || s) + '</span>'; }
  function row(r) {
    return '<tr class="al-row" tabindex="0" data-id="' + esc(r.id) + '"><td><span class="al-name">' + esc(r.email) + '</span>' + (r.test ? '<span class="al-test">test</span>' : '') + '</td>'
      + '<td>' + esc(r.first_name) + '</td><td>' + esc(r.last_name) + '</td>'
      + '<td class="al-ad">' + (r.ad ? esc(r.ad) : '<span class="al-none">Not recorded</span>') + '</td>'
      + '<td class="al-nowrap">' + esc(full(r.booked_at)) + '</td><td>' + pill(r.status) + '</td></tr>';
  }
  function paint() {
    if (!who) return;
    var shown = state.rows ? visible() : [], all = state.rows || [], real = all.filter(function (r) { return state.tests || !r.test; });
    var tests = all.length - all.filter(function (r) { return !r.test; }).length;
    var count = function (k) { return real.filter(function (r) { return k === 'all' ? true : k === 'booked' ? (r.status === 'booked' || r.status === 'rescheduled') : r.status === k; }).length; };
    var chips = FILTERS.map(function (f) { return '<button type="button" class="al-chip' + (state.filter === f[0] ? ' on' : '') + '" data-f="' + f[0] + '">' + f[1] + '<b>' + count(f[0]) + '</b></button>'; }).join('');
    var body;
    if (state.loading && !state.rows) body = '<div class="al-empty">Loading everyone who came from an ad. This takes a few seconds.</div>';
    else if (!state.rows) body = '';
    else if (!shown.length) body = '<div class="al-empty">Nobody matches.</div>';
    else body = '<div class="al-wrap"><table class="al-t"><thead><tr><th>Contact</th><th>First name</th><th>Last name</th><th>Ad it came from</th><th>Came in</th><th>Status</th></tr></thead><tbody>' + shown.map(row).join('') + '</tbody></table></div>';
    var keep = (root.querySelector('.al-search') || {}).value;
    root.innerHTML = '<header class="al-top"><div class="al-brand"><i></i>Ads</div><span class="al-who">' + esc(who.member.name) + '</span><a class="al-back" href="/leads">Back to Leads</a></header>'
      + '<main class="al-main"><h1>Ads</h1><p class="al-sub">Everyone who came from an ad, newest first. Click a person to see the answers they gave on the form.</p>'
      + (state.error ? '<div class="al-err" role="alert">' + esc(state.error) + '<button type="button" class="al-btn al-retry" data-act="retry">Try again</button></div>' : '')
      + '<div class="al-bar"><div class="al-chips">' + chips + '</div>' + (tests ? '<button type="button" class="al-toggle" data-act="tests">' + (state.tests ? 'Hide' : 'Show') + ' ' + tests + ' test booking' + (tests === 1 ? '' : 's') + '</button>' : '')
      + '<input class="al-search" type="search" placeholder="Search name, email or ad" aria-label="Search" value="' + esc(state.q) + '"></div>'
      + '<div class="al-card">' + body + '</div></main>' + (state.open ? panel() : '');
    var s = root.querySelector('.al-search');
    if (keep !== undefined && document.activeElement === document.body && state.q) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
  }
  function panel() {
    var r = (state.rows || []).filter(function (x) { return x.id === state.open; })[0];
    if (!r) return '';
    var qa = (r.answers || []).filter(function (a) { return !/^(email address|first name|last name|phone number)$/i.test(a.q); }).slice();
    qa.push({ q: 'Email Address', a: r.email }, { q: 'First Name', a: r.first_name }, { q: 'Last Name', a: r.last_name });
    if (r.phone) qa.push({ q: 'Phone Number', a: r.phone });
    var list = qa.filter(function (a) { return a.a; }).map(function (a, i) {
      var v = /instagram/i.test(a.q) ? '<a href="https://instagram.com/' + encodeURIComponent(String(a.a).replace(/^.*instagram\.com\//i, '').replace(/^@/, '').replace(/\/.*$/, '')) + '" target="_blank" rel="noopener">' + esc(a.a) + '</a>' : esc(a.a);
      return '<dt>' + (i + 1) + '. ' + esc(a.q) + '</dt><dd>' + v + '</dd>';
    }).join('');
    var note = r.answers.length ? '' : '<p class="al-muted">No booking questions stored. This person filled in our landing page form but never got as far as booking.</p>';
    var line = r.timeline.length ? '<ol class="al-line">' + r.timeline.map(function (t) { return '<li>' + esc(t.label) + (t.detail ? ' <span class="al-muted">(call ' + esc(when(t.detail)) + ')</span>' : '') + '<time>' + esc(full(t.at)) + '</time></li>'; }).join('') + '</ol>' : '';
    var title = [r.first_name, r.last_name].filter(Boolean).join(' ') || r.email;
    return '<div class="al-veil" data-act="close"></div><aside class="al-panel" role="dialog" aria-label="' + esc(title) + '"><button type="button" class="al-x" data-act="close" aria-label="Close">&times;</button>'
      + '<h2>' + esc(title) + '</h2><div>' + pill(r.status) + ' <span class="al-muted">' + esc(full(r.booked_at)) + '</span></div>'
      + '<section class="al-sec"><h3>Invitee questions' + (r.calendar ? ' · ' + esc(r.calendar) + ' call' : '') + '</h3>' + note + '<dl class="al-qa">' + list + '</dl></section>'
      + '<section class="al-sec"><h3>Where they came from</h3><dl class="al-kv"><dt>Ad</dt><dd>' + (r.ad ? esc(r.ad) : '<span class="al-none">Not recorded</span>') + '</dd>' + (r.campaign ? '<dt>Campaign</dt><dd>' + esc(r.campaign) + '</dd>' : '') + '</dl></section>'
      + (line ? '<section class="al-sec"><h3>What happened</h3>' + line + '</section>' : '') + '</aside>';
  }
  function start2() {
    root.addEventListener('click', function (e) {
      var c = e.target.closest('[data-f],[data-act],.al-row');
      if (!c) return;
      if (c.dataset.f) { state.filter = c.dataset.f; paint(); }
      else if (c.dataset.act === 'tests') { state.tests = !state.tests; paint(); }
      else if (c.dataset.act === 'retry') { load(); }
      else if (c.dataset.act === 'close') { state.open = ''; paint(); }
      else if (c.classList.contains('al-row')) { state.open = c.dataset.id; paint(); var x = root.querySelector('.al-x'); if (x) x.focus(); }
    });
    root.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.open) { state.open = ''; paint(); }
      else if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('al-row')) { e.preventDefault(); e.target.click(); }
    });
    root.addEventListener('input', function (e) { if (e.target.classList.contains('al-search')) { state.q = e.target.value; paint(); var s = root.querySelector('.al-search'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); } });
    load();
  }
  window.SvAdsLeads = {
    start: function () {
      root = document.getElementById('alRoot');
      var s = stored();
      if (!s) { gate(''); return; }
      verify(s).then(function (id) { who = id; start2(); }, function (err) {
        var name = s.member && s.member.name || '';
        if (err.code === 'refused') { try { localStorage.removeItem(OWN_KEY); } catch (e) {} gate('Please sign in again.', name); } else gate(err.message, name);
      });
    }
  };
})();

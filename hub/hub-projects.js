(function () {
'use strict';
/* global CAL_SUPABASE_URL, _syncviewEfHeaders */
    // Projects section of the Hub page (/hub). Reads projects-hub-read (admin role key) and draws
    // one page (Projects) from whatever rows exist. Nothing about a project is written here: a new
    // project, status word or labelled field in the tables just shows up. It never writes anything.
    var PROJECTS_HUB_EF_URL = CAL_SUPABASE_URL + '/functions/v1/projects-hub-read';
    window.SvHubProjects = (function () {
        var PH = { data: null, error: '', state: { page: 'projects', priority: 'all', waiting: 'all', open: {}, minorOpen: false, doneOpen: false } };
        var GOOD = ['active', 'on track', 'in progress', 'live', 'running', 'going well', 'started'];
        var AMBER = ['waiting', 'at risk', 'needs attention'];
        var RED = ['blocked', 'stuck', 'late', 'overdue'];
        var DONE = ['done', 'completed', 'complete', 'closed', 'shipped'];

        PH.esc = function (s) {
          return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
          });
        };
        var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        PH.pad = function (n) { return ('0' + n).slice(-2); };
        PH.ymd = function (d) { return d.getFullYear() + '-' + PH.pad(d.getMonth() + 1) + '-' + PH.pad(d.getDate()); };
        PH.today = function () { return PH.ymd(new Date()); };
        PH.addDays = function (s, n) { var p = s.split('-'); var d = new Date(+p[0], +p[1] - 1, +p[2] + n); return PH.ymd(d); };
        PH.weekStart = function (s) { var p = s.split('-'); var d = new Date(+p[0], +p[1] - 1, +p[2]); return PH.addDays(s, -((d.getDay() + 6) % 7)); };
        PH.short = function (s) { var p = s.split('-'); return MON[+p[1] - 1] + ' ' + (+p[2]); };
        PH.localDay = function (iso) { var d = new Date(iso); return isNaN(d) ? '' : PH.ymd(d); };
        PH.word = function (s) { return String(s || '').trim().toLowerCase(); };
        PH.isDone = function (t) { return !!t.done; };
        PH.ago = function (iso) {
          var d = new Date(iso); if (!iso || isNaN(d)) return 'no updates yet';
          var days = Math.floor((Date.now() - d.getTime()) / 864e5);
          if (days < 1) return 'today';
          return days === 1 ? 'yesterday' : days + ' days ago';
        };
        PH.isDoneProject = function (p) { return !!p.done_at || DONE.indexOf(PH.word(p.status)) >= 0; };
        PH.overdue = function (p) { return !!p.due_date && p.due_date < PH.today() && !PH.isDoneProject(p); };
        PH.pill = function (p) {
          var w = PH.word(p.status), cls = 'flat', label = p.status || 'unknown';
          if (PH.overdue(p)) { cls = 'bad'; label = 'overdue'; }
          else if (GOOD.indexOf(w) >= 0 || DONE.indexOf(w) >= 0) cls = 'good';
          else if (AMBER.indexOf(w) >= 0) cls = 'warn';
          else if (RED.indexOf(w) >= 0) cls = 'bad';
          return '<span class="pill ' + cls + '">' + PH.esc(label) + '</span>';
        };
        PH.value = function (v) {
          if (v === null || v === undefined || v === '') return '–';
          if (typeof v === 'string' && /^https?:\/\/[^\s"<>]+$/i.test(v)) return '<a href="' + PH.esc(v) + '" target="_blank" rel="noopener noreferrer">' + PH.esc(v.replace(/^https?:\/\//i, '').slice(0, 60)) + '</a>';
          if (typeof v === 'object') return PH.esc(JSON.stringify(v));
          return PH.esc(v);
        };
        PH.fields = function (details) {
          var keys = Object.keys(details || {}).filter(function (k) { return k !== 'Next step'; });
          if (!keys.length) return '';
          return '<dl class="ph-fields">' + keys.map(function (k) { return '<dt>' + PH.esc(k) + '</dt><dd>' + PH.value(details[k]) + '</dd>'; }).join('') + '</dl>';
        };

        PH.load = function () {
          return fetch(PROJECTS_HUB_EF_URL, { headers: _syncviewEfHeaders({}, PROJECTS_HUB_EF_URL), cache: 'no-store' }).then(function (r) {
            return r.json().catch(function () { return null; }).then(function (j) {
              if (!r.ok || !j || j.ok !== true) throw new Error(r.status === 401 || r.status === 403 ? 'This page is for admin keys only.' : ((j && j.error) || ('HTTP ' + r.status)));
              var D = PH.data = { generated_at: j.generated_at, projects: j.projects || [], tasks: j.tasks || [], byId: {} };
              D.projects.forEach(function (p) { D.byId[p.id] = p; });
              return D;
            });
          });
        };

        PH.header = function (title, sub) {
          var D = PH.data, d = D && D.generated_at ? new Date(D.generated_at) : null;
          var stamp = d && !isNaN(d) ? 'Read ' + MON[d.getMonth()] + ' ' + d.getDate() + ', ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : 'Read not yet';
          var h = '<div class="top"><h1>' + PH.esc(title) + '</h1><div class="stamps"><div>' + PH.esc(sub || '') + '</div><div class="stamp">' + PH.esc(stamp) + '</div></div></div>';
          if (PH.reloadError) h = '<div class="err">Could not refresh, showing the last data. ' + PH.esc(PH.reloadError) + '</div>' + h;
          return h;
        };

        PH.projectName = function (id) { var p = PH.data.byId[id]; return p ? p.name : ''; };
        PH.taskRow = function (t, flag, inProject) {
          var proj = !inProject && t.project_id ? PH.projectName(t.project_id) : '';
          return '<div class="top-ad"><div class="t"><div class="nm" title="' + PH.esc(t.title) + '">' + PH.esc(t.title) + '</div>' +
            '<div class="note">' + PH.esc([proj, t.owner].filter(Boolean).join(' · ') || (inProject ? '' : 'No project')) + '</div></div>' +
            '<div class="ah-num">' + (flag || '') + (t.due_date ? ' <span class="pill flat">' + PH.esc(PH.short(t.due_date)) + '</span>' : '') + '</div></div>';
        };
        PH.taskCard = function (title, tasks, flag, empty) {
          return '<div class="card"><div class="card-h"><span>' + PH.esc(title) + ' (' + tasks.length + ')</span></div>' +
            (tasks.length ? tasks.map(function (t) { return PH.taskRow(t, flag); }).join('') : '<p class="note">' + PH.esc(empty) + '</p>') + '</div>';
        };

        PH.next = function (p) { var v = p.details && p.details['Next step']; return v == null ? '' : String(v); };
        PH.chip = function (text, cls) { return '<span class="pill ' + (cls || 'flat') + '">' + PH.esc(text) + '</span>'; };
        PH.rank = { high: 0, medium: 1, low: 2 };
        PH.sorted = function (list) {
          return list.slice().sort(function (a, b) {
            var pa = a.priority in PH.rank ? PH.rank[a.priority] : 3, pb = b.priority in PH.rank ? PH.rank[b.priority] : 3;
            return (pa - pb) || String(a.due_date || '9999').localeCompare(String(b.due_date || '9999')) || (a.sort_order - b.sort_order);
          });
        };
        PH.line = function (p) {
          // One short row: name, status, who it waits on, due date, next step. Everything else is behind "details".
          var isOpen = !!PH.state.open[p.id], chips = '';
          // "waiting" says the same as the Waiting on chip, so show only one of them
          if (!(p.waiting_on && PH.word(p.status) === 'waiting') || PH.overdue(p)) chips = PH.pill(p);
          if (p.waiting_on) chips += ' ' + PH.chip('Waiting on ' + p.waiting_on, 'warn');
          if (p.due_date) chips += ' ' + PH.chip(PH.short(p.due_date), PH.overdue(p) ? 'bad' : 'flat');
          var h = '<div class="ph-row' + (isOpen ? ' open' : '') + '"><button type="button" class="ph-head" data-act="toggle" data-id="' + PH.esc(p.id) + '" aria-expanded="' + isOpen + '">' +
            '<span class="ph-name">' + PH.esc(p.name) + '</span><span class="ph-chips">' + chips + '</span>' +
            (PH.next(p) ? '<span class="ph-next">' + PH.esc(PH.next(p)) + '</span>' : '') + '</button>';
          if (isOpen) {
            var tasks = PH.data.tasks.filter(function (t) { return t.project_id === p.id; }).sort(function (a, b) { return (a.done ? 1 : 0) - (b.done ? 1 : 0); });
            h += '<div class="ph-more">';
            if (p.summary) h += '<p class="ph-sum">' + PH.esc(p.summary) + '</p>';
            if (p.owner) h += '<div class="note">Owner: ' + PH.esc(p.owner) + '</div>';
            if (p.link && /^https?:\/\/[^\s"<>]+$/i.test(p.link)) h += '<div class="note"><a href="' + PH.esc(p.link) + '" target="_blank" rel="noopener noreferrer">Open link</a></div>';
            h += PH.fields(p.details);
            if (tasks.length) h += '<div class="ph-sub">Tasks (' + tasks.length + ')</div>' + tasks.map(function (t) { return PH.taskRow(t, t.done ? '<span class="pill good">done</span>' : '', true); }).join('');
            if (p.updates.length) h += '<div class="ph-sub">Updates (' + p.updates.length + ')</div>' + p.updates.slice(0, 5).map(function (u) {
              return '<div class="ph-upd"><div class="note">' + PH.esc(PH.short(PH.localDay(u.created_at))) + (u.kind ? ' · ' + PH.esc(u.kind) : '') + '</div><div>' + PH.esc(u.body) + '</div></div>';
            }).join('');
            h += '</div>';
          }
          return h + '</div>';
        };
        PH.group = function (title, list, empty) {
          return '<div class="card"><div class="card-h"><span>' + PH.esc(title) + ' (' + list.length + ')</span></div>' +
            (list.length ? list.map(PH.line).join('') : '<p class="note">' + PH.esc(empty) + '</p>') + '</div>';
        };
        PH.chips = function () {
          var S = PH.state, h = '<div class="chips">';
          [['all', 'All'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']].forEach(function (c) {
            h += '<button type="button" class="chip' + (c[0] === 'all' ? ' all' : '') + (S.priority === c[0] ? ' on' : '') + '" data-act="priority" data-id="' + c[0] + '">' + c[1] + '</button>';
          });
          return h + '</div>';
        };
        /* Who the open projects are waiting on, with counts, so "what is stuck on Kasper" is one click. */
        PH.waitChips = function (open) {
          var S = PH.state, by = {};
          open.forEach(function (p) { if (p.waiting_on) by[p.waiting_on] = (by[p.waiting_on] || 0) + 1; });
          var names = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; });
          if (!names.length) return '';
          var h = '<div class="chips"><span class="plabel" style="align-self:center">Waiting on</span><button type="button" class="chip all' + (S.waiting === 'all' ? ' on' : '') + '" data-act="waiting" data-id="all">Anyone</button>';
          names.forEach(function (n) { h += '<button type="button" class="chip' + (S.waiting === n ? ' on' : '') + '" data-act="waiting" data-id="' + PH.esc(n) + '">' + PH.esc(n) + ' (' + by[n] + ')</button>'; });
          return h + '</div>';
        };
        PH.tile = function (label, value, note, cls) {
          return '<div class="tile" style="cursor:default;min-height:0"><div class="l">' + PH.esc(label) + '</div><div class="v">' + PH.esc(value) + '</div>' + (note ? '<div class="n"><span class="pill ' + (cls || 'flat') + '">' + PH.esc(note) + '</span></div>' : '') + '</div>';
        };
        PH.doneDay = function (p) { return p.done_at ? PH.localDay(p.done_at) : PH.localDay(p.last_activity); };
        PH.recent = function () {
          var D = PH.data, rows = [];
          D.projects.forEach(function (p) { (p.updates || []).forEach(function (u) { rows.push({ p: p, u: u }); }); });
          rows.sort(function (a, b) { return String(b.u.created_at).localeCompare(String(a.u.created_at)); });
          rows = rows.slice(0, 8);
          if (!rows.length) return '';
          return '<div class="card"><div class="card-h"><span>Latest news</span></div>' + rows.map(function (r) {
            return '<div class="ph-upd"><div class="note">' + PH.esc(PH.short(PH.localDay(r.u.created_at))) + ' · ' + PH.esc(r.p.name) + '</div><div>' + PH.esc(r.u.body) + '</div></div>';
          }).join('') + '</div>';
        };
        PH.pageProjects = function () {
          var S = PH.state, D = PH.data, today = PH.today();
          var openAll = D.projects.filter(function (p) { return !PH.isDoneProject(p); });
          var doneAll = D.projects.filter(PH.isDoneProject);
          var cutoff = PH.addDays(today, -30);
          var doneRecent = doneAll.filter(function (p) { return PH.doneDay(p) >= cutoff; }).length;
          var overdue = openAll.filter(PH.overdue).length, quiet = openAll.filter(function (p) { var l = PH.latest(p); return l && l < PH.addDays(today, -7); }).length;
          var all = openAll.filter(function (p) { return (S.priority === 'all' || p.priority === S.priority) && (S.waiting === 'all' || p.waiting_on === S.waiting); });
          var major = PH.sorted(all.filter(function (p) { return p.importance !== 'minor'; }));
          var minor = PH.sorted(all.filter(function (p) { return p.importance === 'minor'; }));
          var h = PH.header('Projects', '');
          if (!D.projects.length) return h + '<div class="card"><p class="note">No projects yet.</p></div>';
          h += '<div class="tiles ph-tiles" style="margin-bottom:14px">' + PH.tile('Open projects', openAll.length, openAll.filter(function (p) { return p.importance !== 'minor'; }).length + ' big picture') +
            PH.tile('Overdue', overdue, overdue ? 'needs a decision' : 'none', overdue ? 'bad' : 'good') +
            PH.tile('Quiet for a week', quiet, quiet ? 'no news for 7 days' : 'all moving', quiet ? 'warn' : 'good') +
            PH.tile('Finished, 30 days', doneRecent, doneAll.length + ' finished in all', doneRecent ? 'good' : 'flat') + '</div>';
          h += PH.chips() + PH.waitChips(openAll);
          h += PH.group('Big picture', major, 'Nothing here');
          if (minor.length) {
            h += '<details class="card ph-minor"' + (S.minorOpen ? ' open' : '') + '><summary data-act="minor">Minor (' + minor.length + ')</summary>' + minor.map(PH.line).join('') + '</details>';
          }
          h += PH.recent();
          if (doneAll.length) {
            var ds = doneAll.slice().sort(function (a, b) { return PH.doneDay(b).localeCompare(PH.doneDay(a)); });
            h += '<details class="card ph-minor"' + (S.doneOpen ? ' open' : '') + '><summary data-act="donesec">Finished (' + doneAll.length + ')</summary>' + ds.map(function (p) { return PH.line(p).replace('</span></button>', '</span><span class="ph-next">Finished ' + PH.esc(PH.short(PH.doneDay(p))) + '</span></button>'); }).join('') + '</details>';
          }
          return h;
        };
        PH.latest = function (p) {
          return PH.localDay(p.last_activity);
        };

        var PAGES = { projects: ['pageProjects', 'Projects'] };
        var ICONS = {
            projects: '<svg viewBox="0 0 16 16"><path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" stroke-width="1.8" fill="none"/></svg>'
        };
        var loading = false;
        function parts(host) { return { ah: host, main: host.querySelector('.ah-main') }; }
        function draw(root) {
            var p = parts(root);
            if (!p.ah || !document.body.contains(p.ah)) return;
            try { p.main.innerHTML = PH[PAGES[PH.state.page][0]](); }
            catch (e) { p.main.innerHTML = '<div class="err">Something went wrong drawing this page: ' + PH.esc(e.message) + '</div>'; }
        }
        var cur = null;
        function load(root) {
            cur = root;
            if (loading) return;
            loading = true;
            PH.load().then(function () { loading = false; PH.reloadError = ''; draw(cur); }).catch(function (e) {
                loading = false;
                if (PH.data) { PH.reloadError = e.message; draw(cur); }
                var p = parts(cur);
                if (p.main && !PH.data) p.main.innerHTML = '<div class="err">Could not load the data. ' + PH.esc(e.message) + '</div>';
            });
        }
        function wire(root) {
            var p = parts(root), S = PH.state;
            p.ah.addEventListener('click', function (e) {
                var el = e.target.closest('[data-act]'); if (!el) return;
                var act = el.dataset.act, id = el.dataset.id;
                if (act === 'priority') S.priority = id;
                else if (act === 'waiting') S.waiting = id;
                else if (act === 'donesec') { e.preventDefault(); S.doneOpen = !S.doneOpen; }
                else if (act === 'toggle') S.open[id] = !S.open[id];
                else if (act === 'minor') { e.preventDefault(); S.minorOpen = !S.minorOpen; }
                else return;
                draw(root);
            });
        }

        var FRESH_MS = 60000, loadedAt = 0;
        return {
            id: 'projects', title: 'Projects',
            pages: Object.keys(PAGES).map(function (k) { return { id: k, label: PAGES[k][1], icon: ICONS[k] }; }),
            mount: function (host, pageId, force) {
                if (PAGES[pageId]) PH.state.page = pageId;
                host.innerHTML = '<div class="ah-main"><p class="loading">Loading</p></div>';
                wire(host);
                if (PH.data) draw(host);
                if (!PH.data || force || Date.now() - loadedAt > FRESH_MS) { loadedAt = Date.now(); load(host); }
            }
        };
    })();
})();

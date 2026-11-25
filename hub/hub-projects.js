(function () {
'use strict';
/* global CAL_SUPABASE_URL, _syncviewEfHeaders */
    // Projects section of the Hub page (/hub). Reads projects-hub-read (admin role key) and draws
    // two pages (This week, Projects) from whatever rows exist. Nothing about a project is written here: a new
    // project, status word or labelled field in the tables just shows up. It never writes anything.
    var PROJECTS_HUB_EF_URL = CAL_SUPABASE_URL + '/functions/v1/projects-hub-read';
    window.SvHubProjects = (function () {
        var PH = { data: null, error: '', state: { page: 'week', status: 'all', open: {} } };
        var GOOD = ['active', 'on track', 'in progress', 'live', 'running', 'going well', 'started'];
        var WARN = ['blocked', 'at risk', 'waiting', 'stuck', 'needs attention', 'late'];
        var DONE = ['done', 'completed', 'complete', 'closed', 'shipped'];
        var QUIET_OK = DONE.concat(['paused', 'on hold', 'idea', 'someday', 'backlog']);
        var QUIET_DAYS = 7;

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
        PH.quiet = function (p) {
          var d = new Date(p.last_activity); if (!p.last_activity || isNaN(d)) return false;
          return QUIET_OK.indexOf(PH.word(p.status)) < 0 && (Date.now() - d.getTime()) / 864e5 > QUIET_DAYS;
        };
        PH.pill = function (status) {
          var w = PH.word(status), cls = DONE.indexOf(w) >= 0 ? 'flat' : GOOD.indexOf(w) >= 0 ? 'good' : WARN.indexOf(w) >= 0 ? 'bad' : 'flat';
          return '<span class="pill ' + cls + '">' + PH.esc(status || 'unknown') + '</span>';
        };
        PH.value = function (v) {
          if (v === null || v === undefined || v === '') return '–';
          if (typeof v === 'string' && /^https?:\/\/[^\s"<>]+$/i.test(v)) return '<a href="' + PH.esc(v) + '" target="_blank" rel="noopener noreferrer">' + PH.esc(v.replace(/^https?:\/\//i, '').slice(0, 60)) + '</a>';
          if (typeof v === 'object') return PH.esc(JSON.stringify(v));
          return PH.esc(v);
        };
        PH.fields = function (details) {
          var keys = Object.keys(details || {});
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
        PH.taskRow = function (t, flag) {
          var proj = t.project_id ? PH.projectName(t.project_id) : '';
          return '<div class="top-ad"><div class="t"><div class="nm" title="' + PH.esc(t.title) + '">' + PH.esc(t.title) + '</div>' +
            '<div class="note">' + PH.esc([proj, t.owner].filter(Boolean).join(' · ') || 'No project') + '</div></div>' +
            '<div class="ah-num">' + (flag || '') + (t.due_date ? ' <span class="pill flat">' + PH.esc(PH.short(t.due_date)) + '</span>' : '') + '</div></div>';
        };
        PH.taskCard = function (title, tasks, flag, empty) {
          return '<div class="card"><div class="card-h"><span>' + PH.esc(title) + ' (' + tasks.length + ')</span></div>' +
            (tasks.length ? tasks.map(function (t) { return PH.taskRow(t, flag); }).join('') : '<p class="note">' + PH.esc(empty) + '</p>') + '</div>';
        };

        PH.pageWeek = function () {
          var D = PH.data, today = PH.today(), mon = PH.weekStart(today), sun = PH.addDays(mon, 6);
          var open = D.tasks.filter(function (t) { return !PH.isDone(t); });
          var overdue = open.filter(function (t) { return t.due_date && t.due_date < today; });
          var week = open.filter(function (t) { return t.due_date && t.due_date >= today && t.due_date <= sun; });
          var later = open.filter(function (t) { return !t.due_date || t.due_date > sun; });
          var doneWeek = D.tasks.filter(function (t) { return PH.isDone(t) && t.done_at && PH.localDay(t.done_at) >= mon; });
          var quiet = D.projects.filter(PH.quiet);
          var tile = function (l, v, n) { return '<div class="tile"><div class="l">' + l + '</div><div class="v">' + v + '</div><div class="n">' + n + '</div></div>'; };
          var h = PH.header('This week', PH.short(mon) + ' to ' + PH.short(sun));
          h += '<div class="card"><div class="tiles">' +
            tile('Open tasks', open.length, 'Not done yet') +
            tile('Done this week', doneWeek.length, 'Finished since Monday') +
            tile('Overdue', overdue.length, overdue.length ? 'Past their date' : 'Nothing late') +
            tile('Quiet projects', quiet.length, 'No update in ' + QUIET_DAYS + ' days') + '</div></div>';
          h += PH.taskCard('Overdue', overdue, '<span class="pill bad">late</span>', 'Nothing is overdue.');
          h += PH.taskCard('Due this week', week, '', 'Nothing is due this week.');
          h += PH.taskCard('Later or no date', later, '', 'Nothing else is open.');
          h += PH.taskCard('Done this week', doneWeek, '<span class="pill good">done</span>', 'Nothing finished yet this week.');
          var recent = [];
          D.projects.forEach(function (p) { p.updates.slice(0, 5).forEach(function (u) { recent.push({ p: p, u: u }); }); });
          recent.sort(function (a, b) { return String(b.u.created_at).localeCompare(String(a.u.created_at)); });
          h += '<div class="card"><div class="card-h"><span>Latest updates</span></div>' + (recent.length ? recent.slice(0, 8).map(function (r) {
            return '<div class="top-ad"><div class="t"><div class="nm">' + PH.esc(r.p.name) + '</div><div class="note">' + PH.esc(r.u.body) + '</div></div><div class="ah-num">' + PH.esc(PH.ago(r.u.created_at)) + '</div></div>';
          }).join('') : '<p class="note">No updates yet.</p>') + '</div>';
          return h;
        };

        PH.statuses = function () {
          var by = {};
          PH.data.projects.forEach(function (p) { var k = PH.word(p.status) || 'unknown'; by[k] = by[k] || { label: p.status || 'unknown', n: 0 }; by[k].n++; });
          return by;
        };
        PH.chips = function () {
          var by = PH.statuses(), S = PH.state;
          var h = '<div class="chips"><button class="chip all' + (S.status === 'all' ? ' on' : '') + '" data-act="status" data-id="all">All projects (' + PH.data.projects.length + ')</button>';
          Object.keys(by).sort().forEach(function (k) {
            h += '<button class="chip' + (S.status === k ? ' on' : '') + '" data-act="status" data-id="' + PH.esc(k) + '">' + PH.esc(by[k].label) + ' (' + by[k].n + ')</button>';
          });
          return h + '</div>';
        };
        PH.projectCard = function (p) {
          var isOpen = !!PH.state.open[p.id], quiet = PH.quiet(p), last = p.updates[0];
          var tasks = PH.data.tasks.filter(function (t) { return t.project_id === p.id; });
          var h = '<div class="card ph-card"><div class="card-h"><span>' + PH.esc(p.name) + '</span>' + PH.pill(p.status) + '</div>';
          if (p.owner) h += '<div class="note">Owner: ' + PH.esc(p.owner) + '</div>';
          if (p.summary) h += '<p class="ph-sum">' + PH.esc(p.summary) + '</p>';
          h += '<div class="note">Last update ' + PH.esc(PH.ago(p.last_activity)) + (quiet ? ' <span class="pill warn">quiet</span>' : '') + '</div>';
          if (last) h += '<p class="note">' + PH.esc(last.body) + '</p>';
          h += '<button type="button" class="chip" data-act="toggle" data-id="' + PH.esc(p.id) + '" aria-expanded="' + isOpen + '">' + (isOpen ? 'Hide details' : 'Show details') + '</button>';
          if (isOpen) {
            h += PH.fields(p.details);
            if (tasks.length) h += '<div class="card-h"><span>Tasks (' + tasks.length + ')</span></div>' + tasks.map(function (t) { return PH.taskRow(t, t.done ? '<span class="pill good">done</span>' : ''); }).join('');
            h += '<div class="card-h"><span>Updates (' + p.updates.length + ')</span></div>' + (p.updates.length ? p.updates.map(function (u) {
              return '<div class="ph-upd"><div class="note">' + PH.esc(PH.short(PH.localDay(u.created_at))) + (u.kind ? ' · ' + PH.esc(u.kind) : '') + '</div><div>' + PH.esc(u.body) + '</div>' + PH.fields(u.details) + '</div>';
            }).join('') : '<p class="note">No updates yet.</p>');
          }
          return h + '</div>';
        };
        PH.pageProjects = function () {
          var S = PH.state, list = PH.data.projects.filter(function (p) { return S.status === 'all' || (PH.word(p.status) || 'unknown') === S.status; });
          var h = PH.header('Projects', list.length + ' shown') + PH.chips();
          list.sort(function (a, b) { return (a.sort_order - b.sort_order) || String(b.last_activity || '').localeCompare(String(a.last_activity || '')); });
          if (!list.length) return h + '<div class="card"><p class="note">No projects yet. Each project appears here as soon as it is added to the Projects tables, and each update shows under it.</p></div>';
          return h + '<div class="grid">' + list.map(PH.projectCard).join('') + '</div>';
        };

        var PAGES = { week: ['pageWeek', 'This week'], projects: ['pageProjects', 'Projects'] };
        var ICONS = {
            week: '<svg viewBox="0 0 16 16"><path d="M2 3h12v11H2zM2 6.5h12M5 1.5v3M11 1.5v3" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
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
                if (act === 'status') S.status = id;
                else if (act === 'toggle') S.open[id] = !S.open[id];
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

(function () {
'use strict';
/* global CAL_SUPABASE_URL, _syncviewEfHeaders */
    // Projects section of the Hub page (/hub). Reads projects-hub-read (admin role key) and draws
    // one page (Projects) from whatever rows exist. Nothing about a project is written here: a new
    // project, status word or labelled field in the tables just shows up. It never writes anything.
    var PROJECTS_HUB_EF_URL = CAL_SUPABASE_URL + '/functions/v1/projects-hub-read';
    window.SvHubProjects = (function () {
        var PH = { data: null, error: '', state: { page: 'projects', open: {}, collapsed: {}, doneOpen: false } };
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

        PH.next = function (p) { var v = p.details && p.details['Next step']; return v == null ? '' : String(v); };
        PH.link = function (p) { return p.link && /^https?:\/\/[^\s"<>]+$/i.test(p.link) ? p.link : ''; };

        /* Build the tree from the open projects. A project whose parent is finished, missing or archived becomes a top level one,
           and a loop of parents (A under B under A) is cut so the page can never hang. Siblings go by sort_order: lower = higher priority. */
        PH.build = function (list) {
          var byId = {}, kids = {}, roots = [], seen = {};
          list.forEach(function (p) { byId[p.id] = p; });
          var byOrder = function (a, b) { return (a.sort_order - b.sort_order) || String(a.name).localeCompare(String(b.name)); };
          list.forEach(function (p) {
            if (p.parent_id && p.parent_id !== p.id && byId[p.parent_id]) (kids[p.parent_id] = kids[p.parent_id] || []).push(p);
            else roots.push(p);
          });
          roots.sort(byOrder);
          Object.keys(kids).forEach(function (k) { kids[k].sort(byOrder); });
          var mark = function (p) { if (seen[p.id]) return; seen[p.id] = true; (kids[p.id] || []).forEach(mark); };
          roots.forEach(mark);
          list.slice().sort(byOrder).forEach(function (p) { if (!seen[p.id]) { roots.push(p); mark(p); } });   // loops: the first one met becomes a top level node
          var out = { roots: roots, kids: {} }, placed = {};
          var walk = function (p) {
            placed[p.id] = true;
            out.kids[p.id] = (kids[p.id] || []).filter(function (c) { return !placed[c.id]; });
            out.kids[p.id].forEach(walk);
          };
          roots.forEach(function (r) { if (!placed[r.id]) walk(r); });
          return out;
        };

        PH.detail = function (p) {
          var tasks = PH.data.tasks.filter(function (t) { return t.project_id === p.id && !t.done; });
          var h = '<div class="ph-more">';
          var next = PH.next(p), link = PH.link(p);
          if (p.summary) h += '<p class="ph-sum">' + PH.esc(p.summary) + '</p>';
          if (next) h += '<div class="ph-k">Next step</div><p class="ph-v">' + PH.esc(next) + '</p>';
          if (p.notes) h += '<div class="ph-k">Notes</div><p class="ph-v ph-notes">' + PH.esc(p.notes) + '</p>';
          if (link) h += '<p class="ph-v"><a href="' + PH.esc(link) + '" target="_blank" rel="noopener noreferrer">Open link</a></p>';
          h += PH.fields(p.details);
          if (tasks.length) h += '<div class="ph-k">To do</div><ul class="ph-list">' + tasks.map(function (t) { return '<li>' + PH.esc(t.title) + '</li>'; }).join('') + '</ul>';
          if ((p.updates || []).length) h += '<div class="ph-k">Latest news</div>' + p.updates.slice(0, 3).map(function (u) { return '<p class="ph-v ph-upd">' + PH.esc(u.body) + '</p>'; }).join('');
          if (!p.summary && !next && !p.notes && !link && !tasks.length && !(p.updates || []).length && !Object.keys(PH.detailKeys(p)).length) h += '<p class="ph-v ph-empty">Nothing written here yet.</p>';
          return h + '</div>';
        };
        PH.detailKeys = function (p) { var o = {}; Object.keys(p.details || {}).forEach(function (k) { if (k !== 'Next step') o[k] = 1; }); return o; };

        /* One row. Rows with something under them get a minus/plus that folds them; rows without get a plus that opens their details.
           The name always opens the details. Everything starts unfolded; "Projects only" folds the cards down to their titles. */
        PH.node = function (p, T, depth) {
          var S = PH.state, kids = T.kids[p.id] || [], isOpen = !!S.open[p.id], isFold = !!S.collapsed[p.id] && kids.length > 0;
          var showKids = kids.length > 0 && !isFold;
          var tog = kids.length
            ? '<button type="button" class="ph-tog" data-act="fold" data-id="' + PH.esc(p.id) + '" aria-expanded="' + showKids + '" aria-label="' + (showKids ? 'Hide' : 'Show') + ' what is under ' + PH.esc(p.name) + '">' + (showKids ? '\u2212' : '+') + '</button>'
            : '<button type="button" class="ph-tog" data-act="open" data-id="' + PH.esc(p.id) + '" aria-expanded="' + isOpen + '" aria-label="' + (isOpen ? 'Hide' : 'Show') + ' details of ' + PH.esc(p.name) + '">' + (isOpen ? '\u2212' : '+') + '</button>';
          var h = '<div class="ph-node l' + Math.min(depth, 3) + '" role="treeitem" aria-level="' + (depth + 1) + '"' + (kids.length ? ' aria-expanded="' + showKids + '"' : '') + '><div class="ph-line' + (isOpen ? ' open' : '') + '">' +
            '<span class="ph-dot" aria-hidden="true"></span>' +
            '<button type="button" class="ph-name d' + Math.min(depth, 3) + '" data-act="open" data-id="' + PH.esc(p.id) + '" aria-expanded="' + isOpen + '">' + PH.esc(p.name) + '</button>' + tog + '</div>';
          if (isOpen) h += PH.detail(p);
          if (showKids) h += '<div class="ph-kids" role="group">' + kids.map(function (c) { return PH.node(c, T, depth + 1); }).join('') + '</div>';
          return h + '</div>';
        };

        PH.pageProjects = function () {
          var S = PH.state, D = PH.data;
          var h = PH.header('Projects', '');
          if (!D.projects.length) return h + '<div class="card"><p class="note">No projects yet.</p></div>';
          var open = D.projects.filter(function (p) { return !PH.isDoneProject(p); });
          var done = D.projects.filter(PH.isDoneProject).sort(function (a, b) { return String(PH.doneDay(b)).localeCompare(String(PH.doneDay(a))); });
          var T = PH.build(open);
          h += '<div class="ph-tools"><button type="button" class="ph-btn" data-act="all">Show all</button><button type="button" class="ph-btn" data-act="none">Projects only</button></div>';
          h += T.roots.length ? '<div class="ph-cards" role="tree">' + T.roots.map(function (p) { return '<div class="ph-card">' + PH.node(p, T, 0) + '</div>'; }).join('') + '</div>' : '<div class="card"><p class="note">Nothing open.</p></div>';
          if (done.length) {
            h += '<details class="card ph-minor"' + (S.doneOpen ? ' open' : '') + '><summary data-act="donesec">Finished (' + done.length + ')</summary><div class="ph-tree">' +
              done.map(function (p) { return '<div class="ph-node"><div class="ph-line' + (S.open[p.id] ? ' open' : '') + '"><span class="ph-dot" aria-hidden="true"></span><button type="button" class="ph-name d0" data-act="open" data-id="' + PH.esc(p.id) + '" aria-expanded="' + !!S.open[p.id] + '">' + PH.esc(p.name) + '</button></div>' + (S.open[p.id] ? PH.detail(p) : '') + '</div>'; }).join('') + '</div></details>';
          }
          return h;
        };
        PH.doneDay = function (p) { return p.done_at ? PH.localDay(p.done_at) : PH.localDay(p.last_activity); };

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
                if (act === 'donesec') { e.preventDefault(); S.doneOpen = !S.doneOpen; }
                else if (act === 'open') S.open[id] = !S.open[id];
                else if (act === 'fold') S.collapsed[id] = !S.collapsed[id];
                else if (act === 'all') { S.collapsed = {}; }
                else if (act === 'none') { S.open = {}; S.collapsed = {}; PH.data.projects.forEach(function (p) { S.collapsed[p.id] = true; }); }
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
                host.innerHTML = '<div class="ah-main"><div class="ah-skel" aria-hidden="true"><i></i><i></i><i></i></div></div>';
                wire(host);
                if (PH.data) draw(host);
                if (!PH.data || force || Date.now() - loadedAt > FRESH_MS) { loadedAt = Date.now(); load(host); }
            }
        };
    })();
})();

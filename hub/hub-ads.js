(function () {
'use strict';
/* global CAL_SUPABASE_URL, _syncviewEfHeaders */
    // Ads section of the Hub page (/hub). Reads ads-hub-read (admin role key) and draws four pages
    // (Insights, Dashboard, Analysis, Ads) from stored daily rows. Everything lives in one function so the many
    // small helpers stay out of the page's shared scope. It never writes anything.
    var ADS_HUB_EF_URL = CAL_SUPABASE_URL + '/functions/v1/ads-hub-read';
    // This standalone page does not load the main app's tooltip controller.
    if (typeof document !== 'undefined' && document.addEventListener) {
        (function () {
            var tip;
            function hide() { if (tip) tip.remove(); }
            function show(e) {
                var el = e.target.closest && e.target.closest('#hubRoot [data-tip]');
                hide();
                if (!el || !el.dataset.tip || (e.type === 'focusin' && !e.target.matches(':focus-visible'))) return;
                if (!tip) {
                    tip = document.createElement('div');
                    tip.className = 'ah-tip';
                    tip.setAttribute('role', 'tooltip');
                }
                tip.textContent = el.dataset.tip;
                document.body.appendChild(tip);
                var r = el.getBoundingClientRect(), box = tip.getBoundingClientRect();
                var left = Math.min(innerWidth - box.width - 6, r.left + (r.width - box.width) / 2);
                tip.style.left = Math.max(6, left) + 'px';
                tip.style.top = (r.top > box.height + 14 ? r.top - box.height - 8 : r.bottom + 8) + 'px';
            }
            ['mouseover', 'focusin'].forEach(function (type) { document.addEventListener(type, show); });
            ['mouseout', 'focusout', 'pointerdown', 'scroll'].forEach(function (type) { document.addEventListener(type, hide, true); });
            document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hide(); });
            window.addEventListener('resize', hide);
        }());
    }
    window.SvHubAds = (function () {
        /* Data loading, aggregation and formatting. No framework, no build step. */
        var AH = {};

        AH.esc = function (s) {
          return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
          });
        };

        /* ---------- dates (plain YYYY-MM-DD strings, no time zones) ---------- */
        AH.toDate = function (s) { var p = s.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); };
        AH.iso = function (d) { return d.toISOString().slice(0, 10); };
        AH.addDays = function (s, n) { var d = AH.toDate(s); d.setUTCDate(d.getUTCDate() + n); return AH.iso(d); };
        AH.weekStart = function (s) { var d = AH.toDate(s); var wd = (d.getUTCDay() + 6) % 7; return AH.addDays(s, -wd); };
        AH.monthStart = function (s) { return s.slice(0, 7) + '-01'; };
        AH.today = function () { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); };
        var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        AH.short = function (s) { var p = s.split('-'); return MON[+p[1] - 1] + ' ' + (+p[2]); };
        AH.monthLabel = function (s) { var p = s.split('-'); return MON[+p[1] - 1] + ' \u2019' + p[0].slice(2); };
        AH.daysBetween = function (a, b) { return Math.round((AH.toDate(b) - AH.toDate(a)) / 864e5); };

        /* ---------- formatting ---------- */
        AH.dash = '–';
        AH.ok = function (v) { return v !== null && v !== undefined && isFinite(v); };
        AH.int = function (v) { return AH.ok(v) ? Math.round(v).toLocaleString('en-US') : AH.dash; };
        AH.compact = function (v) {
          if (!AH.ok(v)) return AH.dash;
          if (Math.abs(v) >= 100000) return Math.round(v / 1000) + 'k';
          if (Math.abs(v) >= 10000) return (v / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
          return Math.round(v).toLocaleString('en-US');
        };
        AH.money = function (v, d) {
          if (!AH.ok(v)) return AH.dash;
          d = d == null ? 2 : d;
          return '$' + v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
        };
        AH.pct = function (v, d) { return AH.ok(v) ? v.toFixed(d == null ? 2 : d) + '%' : AH.dash; };
        AH.dec = function (v, d) { return AH.ok(v) ? v.toFixed(d == null ? 2 : d) : AH.dash; };
        AH.div = function (a, b) { return b > 0 ? a / b : null; };

        /* ---------- loading ---------- */
        AH.load = function () {
          return fetch(ADS_HUB_EF_URL, { headers: _syncviewEfHeaders({}, ADS_HUB_EF_URL), cache: 'no-store' }).then(function (r) {
            return r.json().catch(function () { return null; }).then(function (j) {
              if (!r.ok || !j || j.ok !== true) throw new Error(r.status === 401 || r.status === 403 ? 'This page is for admin keys only.' : ((j && j.error) || ('HTTP ' + r.status)));
              var D = AH.data = { meta: j.meta || {}, daily: j.daily || [], entities: j.entities || { campaigns: [], adsets: [], ads: [] }, weekly: j.weekly || { weeks: [], account: { reach: [], spend: [] }, campaigns: {} } };
              D.campaigns = {}; D.adsets = {}; D.ads = {};
              D.entities.campaigns.forEach(function (c) { D.campaigns[c.id] = c; });
              D.entities.adsets.forEach(function (c) { D.adsets[c.id] = c; });
              D.entities.ads.forEach(function (c) { D.ads[c.id] = c; });
              /* Rows may mention an entity the entities list does not know yet: keep the page alive. */
              D.entities.ads.forEach(function (a) {
            if (!D.campaigns[a.campaign_id]) D.campaigns[a.campaign_id] = { id: a.campaign_id, name: 'Campaign ' + a.campaign_id, effective_status: 'UNKNOWN', result_label: 'Results' };
            if (!D.adsets[a.adset_id]) D.adsets[a.adset_id] = { id: a.adset_id, name: 'Ad set ' + a.adset_id, campaign_id: a.campaign_id };
          });
          D.entities.adsets.forEach(function (s) {
            if (!D.campaigns[s.campaign_id]) D.campaigns[s.campaign_id] = { id: s.campaign_id, name: 'Campaign ' + s.campaign_id, effective_status: 'UNKNOWN', result_label: 'Results' };
          });
          D.daily.forEach(function (r) {
                if (!D.campaigns[r.campaign_id]) D.campaigns[r.campaign_id] = { id: r.campaign_id, name: 'Campaign ' + r.campaign_id, effective_status: 'UNKNOWN', result_label: 'Results' };
                if (!D.adsets[r.adset_id]) D.adsets[r.adset_id] = { id: r.adset_id, name: 'Ad set ' + r.adset_id, campaign_id: r.campaign_id };
                if (!D.ads[r.ad_id]) D.ads[r.ad_id] = { id: r.ad_id, name: 'Ad ' + r.ad_id, campaign_id: r.campaign_id, adset_id: r.adset_id, effective_status: 'UNKNOWN' };
              });
              D.lastDate = D.daily.length ? D.daily.reduce(function (m, r) { return r.date > m ? r.date : m; }, '0') : AH.today();
              D.firstDate = D.daily.length ? D.daily.reduce(function (m, r) { return r.date < m ? r.date : m; }, '9') : AH.today();
              return D;
            });
          });
        };

        /* ---------- aggregation ---------- */
        AH.blank = function () { return { spend: 0, impressions: 0, reach: 0, link_clicks: 0, results: 0, resSpend: 0, lpv: 0, plays: 0, thru: 0, days: 0 }; };
        /* label: only rows of campaigns with that result type count towards Results and Cost per result */
        AH.sum = function (rows, label) {
          var a = AH.blank(), D = AH.data;
          rows.forEach(function (r) {
            a.spend += r.spend; a.impressions += r.impressions; a.reach += r.reach; a.link_clicks += r.link_clicks;
            a.lpv += r.landing_page_views; a.plays += r.video_plays; a.thru += r.thruplays; a.days++;
            if (!label || D.campaigns[r.campaign_id].result_label === label) { a.results += r.results; a.resSpend += r.spend; }
          });
          a.spend = Math.round(a.spend * 100) / 100;
          return a;
        };
        AH.inRange = function (rows, from, to) { return rows.filter(function (r) { return r.date >= from && r.date <= to; }); };
        AH.forCampaign = function (id) { return id === 'all' ? AH.data.daily : AH.data.daily.filter(function (r) { return r.campaign_id === id; }); };

        /* The Results tile counts one result type at a time: the campaign's own, or for "All" the type that took most spend. */
        AH.resultLabel = function (campaignId) {
          var D = AH.data;
          if (campaignId !== 'all') return D.campaigns[campaignId].result_label || 'Results';
          var by = {};
          D.daily.forEach(function (r) { var l = D.campaigns[r.campaign_id].result_label || 'Results'; by[l] = (by[l] || 0) + r.spend; });
          var best = null;
          Object.keys(by).forEach(function (l) { if (best === null || by[l] > by[best]) best = l; });
          return best || 'Results';
        };

        /* Unique weekly reach comes from its own file because reach cannot be added across days. */
        AH.weekReach = function (campaignId, weekMon) {
          var W = AH.data.weekly, i = W.weeks.indexOf(weekMon);
          if (i < 0) return null;
          if (campaignId === 'all') return W.account.reach[i];
          var c = W.campaigns[campaignId];
          return c && c[weekMon] != null ? c[weekMon] : 0;
        };

        /* ---------- periods ---------- */
        /* Every page has its own period (what the owner is looking at) and a matching "before" period for the arrows. */
        AH.PRESETS = [['last_week', 'Last week'], ['this_week', 'This week so far'], ['last_7', 'Last 7 days'], ['last_14', 'Last 14 days'], ['last_28', 'Last 28 days'],
          ['this_month', 'This month so far'], ['last_month', 'Last month'], ['last_90', 'Last 90 days'], ['all', 'All time'], ['custom', 'Custom dates']];
        AH.yesterday = function () { return AH.addDays(AH.today(), -1); };
        AH.range = function (page) {
          var D = AH.data, P = AH.state.per[page] || { k: 'last_28' }, k = P.k, t = AH.today(), y = AH.yesterday(), from, to, prev = null, label;
          var n = { last_7: 7, last_14: 14, last_28: 28, last_90: 90 }[k];
          if (k === 'last_week') { from = AH.lastCompleteWeek(); to = AH.addDays(from, 6); prev = [AH.addDays(from, -7), AH.addDays(from, -1)]; }
          else if (k === 'this_week') { from = AH.weekStart(t); to = y < from ? from : y; prev = [AH.addDays(from, -7), AH.addDays(from, -7 + AH.daysBetween(from, to))]; }
          else if (n) { to = y; from = AH.addDays(y, -(n - 1)); }
          else if (k === 'this_month') { from = AH.monthStart(t); to = y < from ? from : y; var pm = AH.toDate(from); pm.setUTCMonth(pm.getUTCMonth() - 1); var pf = AH.iso(pm), pt = AH.addDays(pf, AH.daysBetween(from, to)); prev = [pf, pt < from ? pt : AH.addDays(from, -1)]; }   // after February: never into this month
          else if (k === 'last_month') { var e = AH.addDays(AH.monthStart(t), -1); from = AH.monthStart(e); to = e; var q = AH.toDate(from); q.setUTCMonth(q.getUTCMonth() - 1); var qf = AH.iso(q); prev = [qf, AH.addDays(from, -1)]; }
          else if (k === 'all') { from = D.firstDate; to = D.lastDate > y ? D.lastDate : y; }
          else { from = P.from || AH.addDays(y, -27); to = P.to || y; k = 'custom'; if (from > to) { var x = from; from = to; to = x; } }
          var days = AH.daysBetween(from, to) + 1;
          if (!prev && k !== 'all') prev = [AH.addDays(from, -days), AH.addDays(from, -1)];
          if ((k === 'this_week' || k === 'this_month') && y < from) prev = null;   // its first day: nothing is full yet
          var thin = !!prev && prev[1] < D.firstDate || !!prev && prev[0] < D.firstDate && AH.daysBetween(D.firstDate, prev[1]) < 0.7 * days;
          if (thin) prev = null;
          var preset = AH.PRESETS.filter(function (p) { return p[0] === k; })[0];
          label = k === 'custom' || k === 'all' ? AH.short(from) + ' to ' + AH.short(to) + (k === 'all' ? ' (all time)' : '') : preset[1] + ', ' + AH.short(from) + (to === from ? '' : ' to ' + (to.slice(5, 7) === from.slice(5, 7) ? +to.slice(8) : AH.short(to)));
          return { k: k, from: from, to: to, days: days, prev: prev, thin: thin, label: label };
        };
        AH.periodBar = function (page) {
          var P = AH.state.per[page], R = AH.range(page);
          var h = '<div class="ctrl periodbar"><label class="plabel" for="ahPeriod">Period</label><select id="ahPeriod" data-page="' + page + '">' + AH.PRESETS.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === R.k ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') + '</select>';
          if (R.k === 'custom') h += '<input type="date" id="ahDfrom" data-page="' + page + '" value="' + AH.esc(R.from) + '"> <input type="date" id="ahDto" data-page="' + page + '" value="' + AH.esc(R.to) + '">';
          h += '<span class="pnote">' + (R.prev ? 'Arrows compare with ' + AH.short(R.prev[0]) + ' to ' + AH.short(R.prev[1]) : R.thin ? 'No arrows: we do not have a full earlier period to compare with' : 'No earlier period to compare with') + '</span></div>';
          return h;
        };
        /* Unique reach exists only per full Monday to Sunday week, so a period reports the average of the full weeks inside it. */
        AH.periodAgg = function (cid, from, to) {
          var rows = AH.forCampaign(cid), label = AH.resultLabel(cid), a = AH.sum(AH.inRange(rows, from, to), label), D = AH.data;
          a.reach = null; a.fImp = 0; a.fReach = 0; a.reachWeeks = 0;
          var wsum = 0, mon = AH.weekStart(from); if (mon < from) mon = AH.addDays(mon, 7);
          for (; AH.addDays(mon, 6) <= to; mon = AH.addDays(mon, 7)) {
            var r = AH.weekReach(cid, mon);
            if (r == null) continue;
            wsum += r; a.reachWeeks++; a.fReach += r;
            a.fImp += AH.sum(AH.inRange(rows, mon, AH.addDays(mon, 6)), null).impressions;
          }
          if (a.reachWeeks) a.reach = Math.round(wsum / a.reachWeeks);
          a.start = from; a.end = to;
          return a;
        };
        AH.autoGran = function (days) { return days <= 35 ? 'day' : days <= 150 ? 'week' : 'month'; };
        AH.granFor = function (R, weekOnly) { var g = AH.state.gran; if (weekOnly) return 'week'; if (!g || g === 'auto') g = AH.autoGran(R.days); if (g === 'day' && R.days > 120) g = 'week'; return g; };
        AH.buckets = function (from, to, gran) {
          var out = [], d;
          if (gran === 'day') { for (d = from; d <= to; d = AH.addDays(d, 1)) out.push({ start: d, end: d, label: AH.short(d) }); }
          else if (gran === 'week') { for (d = AH.weekStart(from); d <= to; d = AH.addDays(d, 7)) out.push({ start: d < from ? from : d, end: AH.addDays(d, 6) > to ? to : AH.addDays(d, 6), label: 'wk ' + AH.short(d), mon: d, full: d >= from && AH.addDays(d, 6) <= to }); }
          else { for (d = AH.monthStart(from); d <= to; ) { var nx = AH.toDate(d); nx.setUTCMonth(nx.getUTCMonth() + 1); var nm = AH.iso(nx); out.push({ start: d < from ? from : d, end: AH.addDays(nm, -1) > to ? to : AH.addDays(nm, -1), label: AH.monthLabel(d) }); d = nm; } }
          return out;
        };
        /* One stat object per bucket across the period. */
        AH.series = function (cid, R, gran) {
          var rows = AH.forCampaign(cid), label = AH.resultLabel(cid);
          return AH.buckets(R.from, R.to, gran).map(function (b) {
            var a = AH.sum(AH.inRange(rows, b.start, b.end), label);
            a.label = b.label; a.start = b.start; a.fImp = 0; a.fReach = 0;
            a.reach = gran === 'week' && b.full ? AH.weekReach(cid, b.mon) : null;
            if (a.reach != null) { a.fImp = a.impressions; a.fReach = a.reach; }
            return a;
          });
        };
        AH.lastCompleteWeek = function () {
          var mon = AH.weekStart(AH.today());
          return AH.addDays(mon, -7);
        };

        /* ---------- metrics ---------- */
        AH.derived = {
          ctr: function (a) { return AH.div(a.link_clicks * 100, a.impressions); },
          cpc: function (a) { return AH.div(a.spend, a.link_clicks); },
          cpm: function (a) { return AH.div(a.spend * 1000, a.impressions); },
          cpr: function (a) { return AH.div(a.resSpend, a.results); },
          freq: function (a) { return a.fReach > 0 ? a.fImp / a.fReach : null; },
          hold: function (a) { return AH.div(a.thru * 100, a.plays); }
        };
        /* low: a drop is good news (shown green) */
        AH.metrics = [
          { k: 'spend', l: 'Spend', f: function (v) { return AH.money(v, 2); }, g: function (a) { return a.spend; }, low: true, info: 'Money Meta charged us for these ads in the period.' },
          { k: 'reach', l: 'Reach', f: AH.compact, g: function (a) { return a.reach; }, weekOnly: true, info: 'Different people who saw an ad at least once. One person seen twice counts once, so it can only be measured per week, never added up from days.' },
          { k: 'impressions', l: 'Impressions', f: AH.compact, g: function (a) { return a.impressions; }, info: 'How many times an ad was shown. One person can see it several times.' },
          { k: 'link_clicks', l: 'Link clicks', f: AH.int, g: function (a) { return a.link_clicks; }, info: 'Clicks on the link that takes someone to the website. Likes and comments are not included.' },
          { k: 'ctr', l: 'CTR', f: function (v) { return AH.pct(v, 2); }, g: AH.derived.ctr, info: 'Click through rate: out of every 100 times the ad was shown, how many link clicks it got.' },
          { k: 'cpc', l: 'CPC', f: function (v) { return AH.money(v, 2); }, g: AH.derived.cpc, low: true, info: 'Cost per link click: spend divided by link clicks. Lower is better.' },
          { k: 'cpm', l: 'CPM', f: function (v) { return AH.money(v, 2); }, g: AH.derived.cpm, low: true, info: 'Cost to show the ad 1,000 times. It tells you how pricey the audience is, before anyone clicks.' },
          { k: 'freq', l: 'Frequency', f: function (v) { return AH.dec(v, 2); }, g: AH.derived.freq, low: true, weekOnly: true, info: 'On average, how many times each person saw the ads that week. Above 3 usually means people are getting tired of it.' },
          { k: 'results', l: 'Results', f: AH.int, g: function (a) { return a.results; }, info: 'What the campaign is built to get, as Meta counts it (for example bookings or leads). We never recalculate it.' },
          { k: 'cpr', l: 'Cost per result', f: function (v) { return AH.money(v, 2); }, g: AH.derived.cpr, low: true, info: 'Spend divided by results. Shows a dash when there were no results yet.' },
          { k: 'lpv', l: 'Landing page views', f: AH.int, g: function (a) { return a.lpv; }, info: 'People who clicked and actually let the website page finish loading. A click that bounces early does not count.' },
          { k: 'plays', l: 'Video plays', f: AH.compact, g: function (a) { return a.plays; }, info: 'How many times a video ad started playing.' },
          { k: 'hold', l: 'Hold rate', f: function (v) { return AH.pct(v, 1); }, g: AH.derived.hold, info: 'Out of all video plays, the share watched to roughly the end (or 15 seconds, whichever is first). Higher means the video keeps attention.' }
        ];
        AH.metric = function (k) { return AH.metrics.filter(function (m) { return m.k === k; })[0]; };

        AH.delta = function (m, cur, prev) {
          var c = m.g(cur), p = m.g(prev);
          if (!AH.ok(c) || !AH.ok(p) || p === 0) return null;
          var pc = (c - p) / Math.abs(p) * 100;
          var good = m.low ? pc < 0 : pc > 0;
          var cls = Math.abs(pc) < 0.5 ? 'flat' : (good ? 'good' : 'bad');
          return '<span class="pill ' + cls + '">' + (pc >= 0 ? '▲' : '▼') + ' ' + Math.abs(pc).toFixed(0) + '%</span>';
        };

        AH.correlation = function (xs, ys) {
          var n = xs.length; if (n < 3) return null;
          var mx = xs.reduce(function (a, b) { return a + b; }, 0) / n, my = ys.reduce(function (a, b) { return a + b; }, 0) / n;
          var sxy = 0, sxx = 0, syy = 0;
          for (var i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += Math.pow(xs[i] - mx, 2); syy += Math.pow(ys[i] - my, 2); }
          return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
        };

        AH.isActive = function (status) { return status === 'ACTIVE'; };
        AH.thumb = function (ad) {
          var kind = /^static/i.test(ad.name) ? 'static' : 'video';
          if (ad.thumb) return '<img class="thumb" src="' + AH.esc(ad.thumb) + '" alt="" loading="lazy">';
          return '<div class="thumb ' + kind + '">' + (kind === 'static' ? 'IMG' : 'VID') + '</div>';
        };

        /* Hand-drawn inline SVG line charts, in the style of the reference. No chart library. */
        AH.line = function (o) {
          var W = o.w || 720, H = o.h || 170, padX = 10, padT = 12, padB = 10;
          var n = o.labels.length;
          if (!n) return '';
          var x = function (i) { return n === 1 ? W / 2 : padX + i * (W - 2 * padX) / (n - 1); };
          var out = '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + AH.esc(o.aria || 'chart') + '">';
          o.series.forEach(function (s, si) {
            var vals = s.v, good = vals.filter(AH.ok);
            if (!good.length) return;
            var max = Math.max.apply(null, good), min = Math.min.apply(null, good);
            var lo = min >= 0 && min < 0.6 * max ? 0 : min - (max - min) * 0.15;
            if (max === lo) max = lo + 1;
            var y = function (v) { return padT + (H - padT - padB) * (1 - (v - lo) / (max - lo)); };
            var segs = [], cur = [];
            vals.forEach(function (v, i) { if (AH.ok(v)) cur.push([x(i), y(v), i]); else if (cur.length) { segs.push(cur); cur = []; } });
            if (cur.length) segs.push(cur);
            if (s.fill) {
              segs.forEach(function (sg) {
                var d = 'M' + sg[0][0] + ',' + (H - padB) + ' L' + sg.map(function (p) { return p[0] + ',' + p[1]; }).join(' L') + ' L' + sg[sg.length - 1][0] + ',' + (H - padB) + ' Z';
                out += '<path d="' + d + '" fill="var(--ah-lime-soft)"/>';
              });
            }
            segs.forEach(function (sg) {
              if (sg.length > 1) out += '<polyline points="' + sg.map(function (p) { return p[0] + ',' + p[1]; }).join(' ') + '" fill="none" stroke="' + s.color + '" stroke-width="2" stroke-linejoin="round"/>';
            });
            var lastIdx = -1; vals.forEach(function (v, i) { if (AH.ok(v)) lastIdx = i; });
            segs.forEach(function (sg) {
              sg.forEach(function (p) {
                var isLast = p[2] === lastIdx && si === 0;
                var label = AH.esc(o.labels[p[2]] + ': ' + (s.fmt ? s.fmt(vals[p[2]]) : vals[p[2]]));
                out += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + (isLast ? 5 : 3.5) + '" fill="' + (isLast ? 'var(--ah-lime)' : s.color) + '" stroke="' + s.color + '" stroke-width="' + (isLast ? 1.5 : 0) + '"/>' +
                  '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="12" fill="transparent" role="img" aria-label="' + label + '" data-tip="' + label + '"></circle>';
              });
            });
          });
          if (!o.series.some(function (s) { return s.v.some(AH.ok); })) out += '<text x="' + W / 2 + '" y="' + H / 2 + '" text-anchor="middle" fill="#888" font-size="13">No data in this period</text>';
          return out + '</svg>';
        };

        /* Page renderers. Each returns an HTML string; app.js wires the clicks. */
        AH.state = { page: 'insights',  campaign: 'all', tile: 'spend', gran: 'auto', per: { insights: { k: 'last_week' }, dashboard: { k: 'last_90' }, analysis: { k: 'last_28' }, ads: { k: 'all' } }, ana: { level: 'ad', sort: 'spend', dir: -1 }, ads: { status: 'all', adset: 'all', never: false, sort: 'new' }, tip: {} };

        AH.stamp = function () {
          var m = AH.data.meta, d = m.generated_at ? new Date(m.generated_at) : null;
          if (!d || isNaN(d)) return '<div class="stamp">Read <span class="stale">not yet</span></div>';
          var age = (Date.now() - d.getTime()) / 36e5;
          var txt = d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
          return '<div class="stamp">Read ' + AH.esc(txt) + (age > 12 ? ' <span class="stale">stale</span>' : '') + '</div>';
        };
        AH.notice = function () {
          var m = AH.data.meta;
          if (AH.reloadError) return '<div class="ah-notice">Could not reload just now, so this may be out of date. ' + AH.esc(AH.reloadError) + '</div>';
  if (m.refresh_failed) return '<div class="ah-notice">The last refresh failed, so this is the previous data. ' + AH.esc(m.refresh_error || '') + '</div>';
          if (!AH.data.daily.length) return '<div class="ah-notice soft">No ad data has been loaded yet.</div>';
          var running = AH.data.entities.ads.some(function (a) { return AH.isActive(a.effective_status); });
          if (!running && AH.data.lastDate < AH.addDays(AH.today(), -2)) return '<div class="ah-notice soft">No ads are running right now. The last day with spend was ' + AH.short(AH.data.lastDate) + ', so periods after that show zeros.</div>';
          var d = m.generated_at ? new Date(m.generated_at) : null;
          if (d && !isNaN(d) && (Date.now() - d.getTime()) / 36e5 > 12) return '<div class="ah-notice soft">These numbers were last refreshed ' + AH.esc(d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + ', so the most recent days are missing.</div>';
          return '';
        };

        AH.header = function (title, sub, chips) {
          var h = '<div class="top"><h1>' + AH.esc(title) + '</h1><div class="stamps"><div>' + AH.esc(sub || '') + '</div>' + AH.stamp() + '</div></div>';
          h = AH.notice() + h;
          if (chips) h += AH.chips();
          return h;
        };

        AH.chips = function () {
          var D = AH.data, spent = {}, R = AH.range(AH.state.page);
          D.daily.forEach(function (r) { if (r.date >= R.from && r.date <= R.to && r.spend > 0) spent[r.campaign_id] = (spent[r.campaign_id] || 0) + r.spend; });
          if (AH.state.campaign !== 'all' && D.campaigns[AH.state.campaign]) spent[AH.state.campaign] = spent[AH.state.campaign] || 0;
          var ids = Object.keys(spent).sort(function (a, b) { return (D.campaigns[b].created_time || '').localeCompare(D.campaigns[a].created_time || ''); });
          var h = '<div class="chips"><button class="chip all' + (AH.state.campaign === 'all' ? ' on' : '') + '" data-act="camp" data-id="all">All campaigns</button>';
          ids.forEach(function (id) {
            var c = D.campaigns[id];
            h += '<button class="chip' + (AH.state.campaign === id ? ' on' : '') + '" data-act="camp" data-id="' + id + '" data-tip="' + AH.esc(c.name) + '"><span class="dot' + (AH.isActive(c.effective_status) ? ' act' : '') + '"></span>' + AH.esc(c.name) + '</button>';
          });
          return h + '</div>';
        };

        AH.infoBtn = function (key) {
          return '<button class="info" data-act="tip" data-id="' + AH.esc(key) + '" aria-label="What is this?">i</button>';
        };
        AH.tipBox = function (key, text) {
          return AH.state.tip[key] ? '<p class="tip">' + AH.esc(text) + '</p>' : '';
        };

        /* ---------------- Insights ---------------- */
        AH.granToggle = function () {
          var g = AH.state.gran || 'auto', h = '<div class="toggle" data-tip="How the chart is cut up">';
          [['auto', 'Auto'], ['day', 'Day'], ['week', 'Week'], ['month', 'Month']].forEach(function (x) { h += '<button data-act="gran" data-g="' + x[0] + '" class="' + (g === x[0] ? 'on' : '') + '">' + x[1] + '</button>'; });
          return h + '</div>';
        };
        AH.pageInsights = function () {
          var D = AH.data, S = AH.state, cid = S.campaign;
          var rows = AH.forCampaign(cid), label = AH.resultLabel(cid);
          var R = AH.range('insights');
          var cur = AH.periodAgg(cid, R.from, R.to), prev = R.prev ? AH.periodAgg(cid, R.prev[0], R.prev[1]) : null;
          var h = AH.header('Insights', R.label, true) + AH.periodBar('insights');
          h += '<div class="card"><div class="card-h"><span>' + AH.esc(R.label) + '</span>' + AH.infoBtn('insights') + '</div>';
          h += AH.tipBox('insights', 'Each box adds up the period you picked, with the change compared to the period right before it. Green is good news, red is bad news. For costs, a drop is good. Click a box to chart it.');
          h += '<div class="tiles">';
          ['spend', 'reach', 'link_clicks', 'ctr', 'cpc', 'results', 'cpr', 'freq'].forEach(function (k) {
            var m = AH.metric(k), v = m.g(cur), note = '';
            var empty = cur.days === 0 && !m.weekOnly;
            var name = m.l;
            if (k === 'results') note = AH.esc(label) + (cid === 'all' ? ' (biggest spend)' : '');
            if (k === 'cpr' && !AH.ok(v)) note = cur.results === 0 && cur.days > 0 ? 'No results yet' : '';
            if (m.weekOnly) {
              if (cur.reach == null) note = R.days < 7 ? 'Measured per full week, so not available for ' + R.days + (R.days === 1 ? ' day' : ' days') : 'No full week with reach data in this period';
              else if (cur.reachWeeks > 1) { note = 'Average over ' + cur.reachWeeks + ' full weeks'; if (k === 'reach') name = 'Reach per week'; }
            }
            var d = prev && (!m.weekOnly || (cur.reach != null && prev.reach != null)) ? AH.delta(m, cur, prev) : null;
            h += '<button class="tile' + (S.tile === k ? ' on' : '') + '" data-act="tile" data-id="' + k + '"><div class="l">' + name + '</div><div class="v">' + (empty ? AH.dash : m.f(v)) + '</div>' +
              (d ? d : '') + (note ? '<div class="n">' + note + '</div>' : '') + '</button>';
          });
          h += '</div>';
          var m = AH.metric(S.tile), gran = AH.granFor(R, m.weekOnly), ser = AH.series(cid, R, gran);
          var series = [{ v: ser.map(m.g), color: 'var(--ah-ink)', fill: true, fmt: m.f }];
          var legend = '<span><i style="background:var(--ah-ink)"></i>' + m.l + '</span>';
          if (S.tile === 'spend') {
            series.push({ v: ser.map(function (a) { return a.results; }), color: 'var(--ah-navy)', fmt: AH.int });
            legend += '<span><i style="background:var(--ah-navy)"></i>Results (own scale)</span>';
          }
          h += '<div class="bigrow"><div class="big">' + m.f(m.g(cur)) + '</div><span class="chart-cap">' + AH.esc(m.l) + ' by ' + gran + ', ' + AH.esc(cid === 'all' ? 'all campaigns' : D.campaigns[cid].name) + '</span></div>';
          h += '<div class="ctrl" style="margin:0 0 4px">' + (m.weekOnly ? '' : AH.granToggle()) + '</div>';
          h += '<div class="ah-chartwrap">' + AH.line({ labels: ser.map(function (a) { return a.label; }), series: series, aria: m.l + ' by ' + gran }) + '</div>';
          h += '<div class="chart-cap"><span>' + AH.esc(ser.length ? ser[0].label : '') + '</span><span>' + AH.esc(ser.length ? ser[ser.length - 1].label : '') + '</span></div><div class="legend">' + legend + '</div>';
          h += '<p class="note">Weeks run Monday to Sunday. Results are what each campaign is built to get, as Meta counts them.' + (m.weekOnly ? ' Reach and frequency are counted per full week only.' : '') + '</p></div>';

          var byAd = {};
          AH.inRange(rows, R.from, R.to).forEach(function (r) { (byAd[r.ad_id] = byAd[r.ad_id] || []).push(r); });
          var list = Object.keys(byAd).map(function (id) { var ad = D.ads[id]; return { ad: ad, a: AH.sum(byAd[id], D.campaigns[ad.campaign_id].result_label) }; });
          list.sort(function (x, y) { return (y.a.results - x.a.results) || (y.a.spend - x.a.spend); });
          h += '<div class="card"><div class="card-h"><span>Top ads in this period</span></div>';
          if (!list.length) h += '<p class="note">No ad spent money in this period.</p>';
          list.slice(0, 8).forEach(function (o) {
            h += '<div class="top-ad" data-act="open" data-type="ad" data-id="' + o.ad.id + '" style="cursor:pointer">' + AH.thumb(o.ad) + '<div class="t"><div class="nm">' + AH.esc(o.ad.name) + '</div><div class="sub">' + AH.esc(D.adsets[o.ad.adset_id].name) + '</div></div><div class="m"><b>' + AH.money(o.a.spend) + '</b> spend<br>' + (o.a.results ? AH.int(o.a.results) + (o.a.results === 1 ? ' result · ' : ' results · ') + AH.money(AH.derived.cpr(o.a)) + ' each' : 'No results') + '<br>CTR ' + AH.pct(AH.derived.ctr(o.a)) + '</div></div>';
          });
          h += '</div>';
          return h;
        };

        /* ---------------- Dashboard ---------------- */
        AH.pageDashboard = function () {
          var S = AH.state, cid = S.campaign, R = AH.range('dashboard');
          var cur = AH.periodAgg(cid, R.from, R.to), prev = R.prev ? AH.periodAgg(cid, R.prev[0], R.prev[1]) : null, label = AH.resultLabel(cid);
          var h = AH.header('Dashboard', R.label, true) + AH.periodBar('dashboard');
          h += '<div class="ctrl">' + AH.granToggle() + '</div><div class="grid">';
          AH.metrics.filter(function (m) { return ['spend', 'results', 'cpr', 'link_clicks', 'ctr', 'cpc', 'reach', 'freq'].indexOf(m.k) >= 0; }).forEach(function (m) {
            var gran = AH.granFor(R, m.weekOnly), ser = AH.series(cid, R, gran);
            var val = m.g(cur), d = prev && (!m.weekOnly || (cur.reach != null && prev.reach != null)) ? AH.delta(m, cur, prev) : null;
            var cap = m.weekOnly ? (cur.reachWeeks > 1 ? 'avg of ' + cur.reachWeeks + ' weeks' : cur.reach == null ? 'needs a full week' : '') : 'in this period';
            h += '<div class="card dcard"><div class="card-h"><span>' + AH.esc(m.l) + ' by ' + gran + '</span>' + AH.infoBtn('d' + m.k) + '</div>' + AH.tipBox('d' + m.k, m.info);
            h += '<div class="row"><div class="big">' + m.f(val) + ' ' + (d || '') + '</div><span class="chart-cap">' + cap + '</span></div>';
            h += '<div class="ah-chartwrap">' + AH.line({ labels: ser.map(function (a) { return a.label; }), series: [{ v: ser.map(m.g), color: 'var(--ah-ink)', fill: true, fmt: m.f }], w: 420, h: 110, aria: m.l }) + '</div>';
            h += '<div class="chart-cap"><span>' + (ser[0] ? AH.esc(ser[0].label) : '') + '</span><span>' + (ser.length ? AH.esc(ser[ser.length - 1].label) : '') + '</span></div>';
            if (m.k === 'results') h += '<p class="note" style="font-size:12px">' + AH.esc(label) + '</p>';
            h += '</div>';
          });
          return h + '</div>';
        };

        /* ---------------- Analysis ---------------- */
        AH.anaRange = function () { var R = AH.range('analysis'); return [R.from, R.to]; };
        AH.entityStatus = function (type, id) {
          var D = AH.data;
          if (type === 'campaign') return D.campaigns[id].effective_status;
          if (type === 'ad') return D.ads[id].effective_status;
          var act = D.entities.ads.some(function (a) { return a.adset_id === id && AH.isActive(a.effective_status); });
          return act ? 'ACTIVE' : 'PAUSED';
        };
        AH.groupRows = function (level, rows) {
          var key = { campaign: 'campaign_id', adset: 'adset_id', ad: 'ad_id' }[level], g = {};
          rows.forEach(function (r) { (g[r[key]] = g[r[key]] || []).push(r); });
          return g;
        };
        AH.anaTable = function () {
          var A = AH.state.ana, D = AH.data, rng = AH.anaRange(), rows = AH.inRange(D.daily, rng[0], rng[1]);
          var g = AH.groupRows(A.level, rows), names = { campaign: D.campaigns, adset: D.adsets, ad: D.ads };
          var list = Object.keys(g).map(function (id) {
            var cid = g[id][0].campaign_id, a = AH.sum(g[id], D.campaigns[cid].result_label);
            return { id: id, sub: A.level === 'campaign' ? '' : D.campaigns[cid].name, name: names[A.level][id].name, status: AH.entityStatus(A.level, id), a: a };
          });
          var cols = [
            ['name', 'Name', function (o) { return o.name.toLowerCase(); }],
            ['status', 'Status', function (o) { return o.status; }],
            ['spend', 'Spend', function (o) { return o.a.spend; }],
            ['clicks', 'Clicks', function (o) { return o.a.link_clicks; }],
            ['ctr', 'CTR', function (o) { return AH.derived.ctr(o.a); }],
            ['cpc', 'CPC', function (o) { return AH.derived.cpc(o.a); }],
            ['results', 'Results', function (o) { return o.a.results; }],
            ['cpr', 'Cost / result', function (o) { return AH.derived.cpr(o.a); }]
          ];
          var sc = cols.filter(function (c) { return c[0] === A.sort; })[0] || cols[2];
          list.sort(function (x, y) {
            var a = sc[2](x), b = sc[2](y);
            if (!AH.ok(a) && typeof a !== 'string') return 1;
            if (!AH.ok(b) && typeof b !== 'string') return -1;
            return (a > b ? 1 : a < b ? -1 : 0) * A.dir;
          });
          var tot = AH.sum(rows, null);
          var kinds = {}; list.forEach(function (o) { kinds[D.campaigns[g[o.id][0].campaign_id].result_label] = 1; });
          var mixed = Object.keys(kinds).length > 1;   // bookings and page views must never be added together
          var h = '<div class="scroll"><table><thead><tr>' + cols.map(function (c) {
            return '<th data-act="sort" data-id="' + c[0] + '" class="' + (c[0] === sc[0] ? 'sorted' : '') + '">' + c[1] + (c[0] === sc[0] ? (A.dir < 0 ? ' ▼' : ' ▲') : '') + '</th>';
          }).join('') + '</tr></thead><tbody>';
          list.forEach(function (o) {
            h += '<tr class="row" data-act="open" data-type="' + A.level + '" data-id="' + o.id + '"><td><div class="name" data-tip="' + AH.esc(o.name) + '">' + AH.esc(o.name) + (o.sub ? '<div class="sub">' + AH.esc(o.sub) + '</div>' : '') + '</div></td><td>' + (AH.isActive(o.status) ? 'Active' : 'Paused') + '</td><td class="ah-num">' + AH.money(o.a.spend) + '</td><td class="ah-num">' + AH.int(o.a.link_clicks) + '</td><td class="ah-num">' + AH.pct(AH.derived.ctr(o.a)) + '</td><td class="ah-num">' + AH.money(AH.derived.cpc(o.a)) + '</td><td class="ah-num">' + AH.int(o.a.results) + (mixed ? '<div class="sub">' + AH.esc(D.campaigns[g[o.id][0].campaign_id].result_label) + '</div>' : '') + '</td><td class="ah-num">' + AH.money(AH.derived.cpr(o.a)) + '</td></tr>';
          });
          if (!list.length) h += '<tr><td colspan="8" style="text-align:center;color:var(--ah-mute);padding:24px">Nothing spent in this period.</td></tr>';
          else h += '<tr class="tot"><td>Total</td><td></td><td class="ah-num">' + AH.money(tot.spend) + '</td><td class="ah-num">' + AH.int(tot.link_clicks) + '</td><td class="ah-num">' + AH.pct(AH.derived.ctr(tot)) + '</td><td class="ah-num">' + AH.money(AH.derived.cpc(tot)) + '</td><td class="ah-num">' + (mixed ? AH.dash : AH.int(tot.results)) + '</td><td class="ah-num">' + (mixed ? AH.dash : AH.money(AH.derived.cpr(tot))) + '</td></tr>';
          return h + '</tbody></table></div>';
        };
        AH.pageAnalysis = function () {
          var A = AH.state.ana, rng = AH.anaRange();
          var h = AH.header('Analysis', AH.short(rng[0]) + ' to ' + AH.short(rng[1]), false) + AH.periodBar('analysis');
          h += '<div class="ctrl"><div class="toggle">';
          [['campaign', 'Campaigns'], ['adset', 'Ad sets'], ['ad', 'Ads']].forEach(function (l) { h += '<button data-act="level" data-id="' + l[0] + '" class="' + (A.level === l[0] ? 'on' : '') + '">' + l[1] + '</button>'; });
          h += '</div></div><div class="card" id="anatable">' + AH.anaTable() + '</div>';
          h += '<p class="foot">Click a row for its daily trend. Reach and frequency are on Insights, because they cannot be added across days.</p>';
          return h;
        };

        /* ---------------- Ads ---------------- */
        AH.adStats = function (ad) {
          var D = AH.data, rows = D.daily.filter(function (r) { return r.ad_id === ad.id; });
          var days = {};
          rows.forEach(function (r) { if (r.spend > 0) days[r.date] = 1; });
          var dates = Object.keys(days).sort();
          var fatigue = false;
          if (ad.frequency_7d != null && ad.frequency_7d > 3) {
            var last5 = rows.filter(function (r) { return r.impressions > 0; }).sort(function (x, y) { return x.date < y.date ? -1 : 1; }).slice(-5).map(function (r) { return r.link_clicks / r.impressions; });
            if (last5.length === 5) {
              var up = 0; for (var i = 1; i < 5; i++) if (last5[i] > last5[i - 1]) up++;
              fatigue = up === 0 && last5[4] < last5[0];
            }
          }
          return { ranDays: dates.length, first: dates[0], last: dates[dates.length - 1], fatigue: fatigue };
        };
        AH.pageAds = function () {
          var D = AH.data, S = AH.state.ads, R = AH.range('ads');
          var h = AH.header('Ads', R.k === 'all' ? 'Every ad, all time' : R.label, false) + AH.periodBar('ads');
          var adsets = {};
          D.entities.ads.forEach(function (a) { adsets[a.campaign_id] = D.campaigns[a.campaign_id].name; });
          var ran = {}, stat = {};
          D.daily.forEach(function (r) { if (r.spend > 0 && r.date >= R.from && r.date <= R.to) ran[r.ad_id] = 1; });
          h += '<div class="ctrl"><div class="toggle">';
          [['all', 'All'], ['active', 'Active'], ['paused', 'Paused']].forEach(function (s) { h += '<button data-act="astatus" data-id="' + s[0] + '" class="' + (S.status === s[0] ? 'on' : '') + '">' + s[1] + '</button>'; });
          h += '</div><select id="ahAdset" aria-label="Campaign"><option value="all">All campaigns</option>' + Object.keys(adsets).map(function (id) { return '<option value="' + id + '"' + (S.adset === id ? ' selected' : '') + '>' + AH.esc(adsets[id]) + '</option>'; }).join('') + '</select>';
          h += '<select id="ahSort" aria-label="Sort ads">' + [['new', 'Newest first'], ['spend', 'Most spend'], ['results', 'Most results'], ['cpr', 'Lowest cost per result'], ['ctr', 'Best CTR']].map(function (o) { return '<option value="' + o[0] + '"' + (S.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>';
          var neverCount = D.entities.ads.filter(function (a) { return !ran[a.id]; }).length;
          if (neverCount) h += '<button type="button" class="chip' + (S.never ? ' on' : '') + '" data-act="never">' + (S.never ? 'Hide' : 'Show') + ' ' + neverCount + ' with no spend' + (R.k === 'all' ? '' : ' in this period') + '</button>';
          h += '</div>';
          D.entities.ads.forEach(function (ad) { stat[ad.id] = AH.sum(AH.inRange(D.daily.filter(function (r) { return r.ad_id === ad.id; }), R.from, R.to), D.campaigns[ad.campaign_id].result_label); });
          var sorts = { new: null, spend: function (a) { return stat[a.id].spend; }, results: function (a) { return stat[a.id].results; }, cpr: function (a) { return AH.derived.cpr(stat[a.id]); }, ctr: function (a) { return AH.derived.ctr(stat[a.id]); } };
          var ads = D.entities.ads.slice().sort(function (a, b) { return (b.created_time || '').localeCompare(a.created_time || ''); }).filter(function (a) {
            if (S.status === 'active' && !AH.isActive(a.effective_status)) return false;
            if (S.status === 'paused' && AH.isActive(a.effective_status)) return false;
            if (!S.never && !ran[a.id]) return false;
            return S.adset === 'all' || a.campaign_id === S.adset;
          });
          if (sorts[S.sort]) {
            var f = sorts[S.sort], lowBest = S.sort === 'cpr';
            ads = ads.filter(function (a) { return AH.ok(f(a)) || !lowBest; }).sort(function (a, b) { var x = f(a), y = f(b); if (!AH.ok(x)) return 1; if (!AH.ok(y)) return -1; return lowBest ? x - y : y - x; });
          }
          if (!ads.length) return h + '<div class="empty">' + (S.status === 'active' && S.adset === 'all' ? 'No ads are running right now.' : 'No ads match this filter.') + '</div>';
          h += '<div class="grid">';
          ads.forEach(function (ad) {
            var st = AH.adStats(ad), on = AH.isActive(ad.effective_status), c = D.campaigns[ad.campaign_id], a = stat[ad.id];
            h += '<div class="adcard" data-act="open" data-type="ad" data-id="' + ad.id + '" style="cursor:pointer"><div class="h">' + AH.thumb(ad) + '<div><div class="nm">' + AH.esc(ad.name) + '</div><div class="sub">' + AH.esc(c.name) + '</div><div class="st"><i class="' + (on ? 'on' : '') + '"></i>' + (on ? 'Active' : 'Paused') + (st.fatigue ? ' <span class="tag">Fatigue</span>' : '') + '</div></div></div>';
            h += '<div class="kv"><div><b>' + AH.money(a.spend) + '</b><span>Spend</span></div><div><b>' + AH.int(a.results) + '</b><span>Results</span></div><div><b>' + AH.money(AH.derived.cpr(a)) + '</b><span>Cost / result</span></div></div>';
            h += '<div class="sub">' + (st.ranDays ? 'Ran ' + st.ranDays + ' day' + (st.ranDays === 1 ? '' : 's') + ', ' + AH.short(st.first) + ' to ' + AH.short(st.last) : 'Never delivered') + '</div></div>';
          });
          return h + '</div>';
        };

        /* ---------------- Drawer ---------------- */
        AH.drawer = function (type, id) {
          var D = AH.data, rows, ent, label;
          if (type === 'ad') { ent = D.ads[id]; rows = D.daily.filter(function (r) { return r.ad_id === id; }); }
          else if (type === 'adset') { ent = D.adsets[id]; rows = D.daily.filter(function (r) { return r.adset_id === id; }); }
          else { ent = D.campaigns[id]; rows = D.daily.filter(function (r) { return r.campaign_id === id; }); }
          if (!ent) return '';
          var cid = type === 'campaign' ? id : ent.campaign_id; label = D.campaigns[cid].result_label;
          var a = AH.sum(rows, label);
          var start = rows.length ? rows.reduce(function (m, r) { return r.date < m ? r.date : m; }, '9') : null;
          var days = [];
          var end = rows.length ? rows.reduce(function (m, r) { return r.date > m ? r.date : m; }, '0') : null;   // stop at the last day it ran, not at today
          if (start) for (var d = start; d <= end; d = AH.addDays(d, 1)) days.push(d);
          var by = {}; rows.forEach(function (r) { by[r.date] = AH.sum([r], label); });
          var z = AH.blank();
          var h = '<div class="panel" style="position:relative"><button class="x" data-act="close" aria-label="Close">×</button><h2>' + AH.esc(ent.name) + '</h2>';
          h += '<div style="color:var(--ah-mute);font-size:12px">' + AH.esc(type === 'campaign' ? 'Campaign' : type === 'adset' ? 'Ad set in ' + D.campaigns[ent.campaign_id].name : 'Ad in ' + (D.campaigns[ent.campaign_id] ? D.campaigns[ent.campaign_id].name : 'an unknown campaign')) + '</div>';
          if (type === 'ad') h += ent.thumb ? '<img class="pv" src="' + AH.esc(ent.thumb) + '" alt="Creative preview">' : '<div class="ph">No preview image saved for this ad yet</div>';
          h += '<div class="tiles" style="grid-template-columns:repeat(2,1fr);margin-top:10px">';
          [['Spend', AH.money(a.spend)], ['Results', AH.int(a.results) + ' <span style="font-size:12px;font-weight:400">' + AH.esc(label) + '</span>'], ['Cost per result', AH.money(AH.derived.cpr(a))], ['CTR', AH.pct(AH.derived.ctr(a))], ['CPC', AH.money(AH.derived.cpc(a))], ['Link clicks', AH.int(a.link_clicks)]].forEach(function (t) {
            h += '<div class="tile" style="cursor:default;min-height:0"><div class="l">' + t[0] + '</div><div class="v" style="font-size:20px">' + t[1] + '</div></div>';
          });
          h += '</div><div class="big" style="font-size:16px">Daily trend</div>';
          h += '<div class="ah-chartwrap">' + AH.line({ labels: days.map(AH.short), series: [{ v: days.map(function (x) { return (by[x] || z).spend; }), color: 'var(--ah-ink)', fill: true, fmt: function (v) { return AH.money(v); } }, { v: days.map(function (x) { return (by[x] || z).results; }), color: 'var(--ah-navy)', fmt: AH.int }].filter(function (se, i) { return i === 0 || se.v.some(function (v) { return v > 0; }); }), w: 460, h: 130 }) + '</div>';
          h += '<div class="legend"><span><i style="background:var(--ah-ink)"></i>Spend</span>' + (a.results ? '<span><i style="background:var(--ah-navy)"></i>Results (own scale)</span>' : '') + '</div>';
          h += '<p class="note">' + (days.length ? AH.short(days[0]) + ' to ' + AH.short(days[days.length - 1]) + ', all time.' : 'This one never spent money.') + '</p></div>';
          return h;
        };


        var ICONS = {
            insights: '<svg viewBox="0 0 16 16"><path d="M8 14S2 10 2 6a3 3 0 0 1 6-1 3 3 0 0 1 6 1c0 4-6 8-6 8z" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
            dashboard: '<svg viewBox="0 0 16 16"><path d="M2 2h5v5H2zM9 2h5v3H9zM9 7h5v7H9zM2 9h5v5H2z" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
            analysis: '<svg viewBox="0 0 16 16"><path d="M2 13V8M6 13V3M10 13V6M14 13V9" stroke="currentColor" stroke-width="1.8" fill="none"/></svg>',
            ads: '<svg viewBox="0 0 16 16"><path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" stroke-width="1.8" fill="none"/></svg>'
        };
        var PAGES = { insights: ['pageInsights', 'Insights'], dashboard: ['pageDashboard', 'Dashboard'], analysis: ['pageAnalysis', 'Analysis'], ads: ['pageAds', 'Ads'] };
        var loading = false;

        function parts(host) { return { ah: host, main: host.querySelector('.ah-main'), drawer: host.querySelector('.ah-drawer') }; }
        function draw(root) {
            var p = parts(root);
            if (!p.ah || !document.body.contains(p.ah)) return;
            try { p.main.innerHTML = AH[PAGES[AH.state.page][0]](); }
            catch (e) { p.main.innerHTML = '<div class="err">Something went wrong drawing this page: ' + AH.esc(e.message) + '</div>'; }
        }
        var cur = null;
        function load(root) {
            cur = root;
            if (loading) return;
            loading = true;
            AH.load().then(function () { loading = false; AH.reloadError = ''; draw(cur); }).catch(function (e) {
                loading = false;
                if (AH.data) { AH.reloadError = e.message; draw(cur); }
                var p = parts(cur);
                if (p.main && !AH.data) p.main.innerHTML = '<div class="err">Could not load the data. ' + AH.esc(e.message) + '</div>';
            });
        }
        function wire(root) {
            var p = parts(root), S = AH.state;
            function closeDrawer() { p.drawer.hidden = true; p.drawer.innerHTML = ''; }
            p.ah.addEventListener('click', function (e) {
                if (e.target === p.drawer) return closeDrawer();
                var el = e.target.closest('[data-act]'); if (!el) return;
                var act = el.dataset.act, id = el.dataset.id;
                if (act === 'camp') S.campaign = id;
                else if (act === 'tile') S.tile = id;
                else if (act === 'tip') S.tip[id] = !S.tip[id];
                else if (act === 'gran') S.gran = el.dataset.g;
                else if (act === 'level') S.ana.level = id;
                else if (act === 'sort') { if (S.ana.sort === id) S.ana.dir *= -1; else { S.ana.sort = id; S.ana.dir = id === 'name' || id === 'status' ? 1 : -1; } }
                else if (act === 'astatus') S.ads.status = id;
                else if (act === 'never') S.ads.never = !S.ads.never;
                else if (act === 'open') { p.drawer.innerHTML = AH.drawer(el.dataset.type, id); p.drawer.hidden = false; p.drawer.focus(); return; }
                else if (act === 'close') return closeDrawer();
                draw(root);
            });
            p.ah.addEventListener('change', function (e) {
                var t = e.target, pg = t.dataset && t.dataset.page, P = pg && S.per[pg];
                if (t.id === 'ahPeriod' && P) {
                    var r0 = AH.range(pg);
                    P.k = t.value;
                    if (t.value === 'custom') { P.from = r0.from; P.to = r0.to; }
                } else if (t.id === 'ahDfrom' && P) P.from = t.value;
                else if (t.id === 'ahDto' && P) P.to = t.value;
                else if (t.id === 'ahAdset') S.ads.adset = t.value;
                else if (t.id === 'ahSort') S.ads.sort = t.value;
                else return;
                if (P && P.k === 'custom' && (!P.from || !P.to)) return;
                draw(root);
            });
            p.ah.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDrawer(); });
        }

        /* The Hub page owns the sidebar: it calls mount() with a host element and the page to show. */
        var FRESH_MS = 60000, loadedAt = 0;
        return {
            id: 'ads', title: 'Ads',
            pages: Object.keys(PAGES).map(function (k) { return { id: k, label: PAGES[k][1], icon: ICONS[k] }; }),
            mount: function (host, pageId, force) {
                if (PAGES[pageId]) AH.state.page = pageId;
                host.innerHTML = '<div class="ah-main"><div class="ah-skel" aria-hidden="true"><i></i><i></i><i></i></div></div><div class="ah-drawer drawer" tabindex="-1" role="dialog" aria-label="Details" hidden></div>';
                wire(host);
                if (AH.data) draw(host);
                if (!AH.data || force || Date.now() - loadedAt > FRESH_MS) { loadedAt = Date.now(); load(host); }
            }
        };
    })();
})();

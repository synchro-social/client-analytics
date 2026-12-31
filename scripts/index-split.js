'use strict';
/*
 * index-split.js — the served page, as one file or split into several.
 * Plan: docs/plans/2026-09-28-load-per-tab-plan.md, step 2.
 *
 * GitHub Pages serves this repository's files as they are, so every served
 * file is a build output committed next to index.html. src/index/split.json
 * is the switch:
 *
 *   { "enabled": false }  index.html is the plain concatenation of the
 *                         fragments, exactly as before this file existed. No
 *                         other file is written. This is the default, and
 *                         turning the switch back off is the way back.
 *   { "enabled": true }   index.html keeps every byte outside the main
 *                         script, but the main script's body is replaced by a
 *                         small loader, and the code is served from js/:
 *                           js/sv-full-<hash>.js  the whole main script, the
 *                             same bytes that were inline, as one file;
 *                           js/sv-NN-<area>-<hash>.js  the same code cut into
 *                             runs of consecutive fragments of one area
 *                             (src/index/areas.txt), in page order.
 *
 * The loader picks, while the page is still being read:
 *   - "full" for the onboarding and intake forms, the SMM weekly report and
 *     signed-out visitors. These public entries get it even in a browser that
 *     also holds a staff sign-in; the address is read through svRoute, so clean
 *     paths (/intake, /onboarding/<id>) count. They run the same single script
 *     as before the split.
 *   - "parts" for signed-in staff on any other address, and (plan step 5) for
 *     client share links (?c= / ?t=) when split.json says "clients": true: the
 *     runs, in the same order, each as its own <script>, except the areas
 *     split.json lists as "lazy": those are left out and fetched the first time
 *     their tab asks (040's svArea). Staff also get them quietly once the first
 *     screen is up; a client link never does (it has no such tabs). A lazy area
 *     made of several runs (core between them) is one file.
 * The loader also honours a per-browser opt-out, ?split=0 (sticky; ?split=1
 * clears it), which sends that browser the whole script as one file. It works on
 * a client link too. Ways back: "enabled": false (everyone), "clients": false
 * (client links only), ?split=0 (one browser).
 * Both are parser-blocking scripts written at the exact place the inline
 * script stood, so they run at the same moment relative to the page's
 * markup as the inline script did.
 *
 * File names carry a hash of their contents, so a page kept in a browser's
 * cache only ever asks for the files it was built with. The build never
 * deletes older js/ files (a tab left open may still need them); a pruning
 * script for the ones no recent index.html names comes with the switch-on
 * step (plan step 4), since nothing is written while the switch is off.
 *
 * Every js/ file ends by recording its name in self.__svParts; the loader
 * checks that every file it asked for ran. If one did not, the page is read
 * again at once. Missing a second time (in the first moment after a publish
 * the host does not have every file everywhere yet), the next reading starts
 * no script at all: the grey shape of the page stays, the files are asked for
 * after 2, 5, 10 and 20 seconds, and the page is read again only when all of
 * them answer. Three such waits at most, then "could not be loaded" with a
 * button. A file that is there and still does not run to its end is not waited
 * for again: the page starts with what ran, as before (30 Dec 2026).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { servedBytes } = require('./index-modules');
const { minifyScript } = require('./index-minify');

const CONFIG_FILE = 'split.json';
const AREAS_FILE = 'areas.txt';
const JS_DIR = 'js';
const OPEN = Buffer.from('<script>\n');
const CLOSE = Buffer.from('</script>');

function readSplitConfig(srcDir) {
  const file = path.join(srcDir, CONFIG_FILE);
  if (!fs.existsSync(file)) return { enabled: false };
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (typeof cfg.enabled !== 'boolean') throw new Error(`${CONFIG_FILE}: "enabled" must be true or false`);
  if (cfg.lazy !== undefined && (!Array.isArray(cfg.lazy) || cfg.lazy.some(a => typeof a !== 'string'))) throw new Error(`${CONFIG_FILE}: "lazy" must be a list of area names`);
  if (cfg.clients !== undefined && typeof cfg.clients !== 'boolean') throw new Error(`${CONFIG_FILE}: "clients" must be true or false`);
  if (cfg.minify !== undefined && typeof cfg.minify !== 'boolean') throw new Error(`${CONFIG_FILE}: "minify" must be true or false`);
  return cfg;
}

function readAreas(srcDir) {
  const areas = new Map();
  for (const line of fs.readFileSync(path.join(srcDir, AREAS_FILE), 'utf8').split(/\r?\n/)) {
    const [frag, area] = line.replace(/#.*/, '').trim().split(/\s+/);
    if (frag && area) areas.set(frag, area.replace(/!$/, ''));
  }
  return areas;
}

const hash = buf => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);

/*
 * Returns Map(relative path -> Buffer) of every served file this build
 * writes. `force` ('split' | 'parts') builds the split version whatever
 * split.json says; 'parts' also sends everyone, clients included, the parts
 * (used only by the split-preview CI job, never committed).
 */
function buildOutputs(srcDir, entries, bufs, modules, force) {
  const served = entries.map((e, i) => servedBytes(e, bufs[i], modules));
  const cfg = readSplitConfig(srcDir);
  if (!cfg.enabled && !force) return new Map([['index.html', Buffer.concat(served)]]);

  // The main script is the contiguous run of .js.part fragments, opened by
  // the fragment before it and closed by the one after it.
  const first = entries.findIndex(e => e.endsWith('.js.part'));
  let last = first;
  while (last + 1 < entries.length && entries[last + 1].endsWith('.js.part')) last++;
  if (first < 1 || entries.slice(last + 1).some(e => e.endsWith('.js.part'))) {
    throw new Error('index-split: the .js.part fragments must be one contiguous run');
  }
  const before = served[first - 1];
  const after = served[last + 1];
  if (!before.subarray(before.length - OPEN.length).equals(OPEN) || !after.subarray(0, CLOSE.length).equals(CLOSE)) {
    throw new Error('index-split: the main script must open at the end of the fragment before it and close at the start of the one after it');
  }

  const areas = readAreas(srcDir);
  const out = new Map();
  const marker = name => Buffer.from(`\n;(self.__svParts || (self.__svParts = [])).push(${JSON.stringify(name)});\n`);
  // "minify": true shrinks the parts and the on-demand files, never sv-full
  // (the readable whole script: forms, ?split=0, and the way back).
  const file = (stem, body, minify) => {
    if (minify && cfg.minify === true) body = minifyScript(body);
    const name = `${JS_DIR}/${stem}-${hash(body)}.js`;
    out.set(name, Buffer.concat([body, marker(name)]));
    return name;
  };
  const full = file('sv-full', Buffer.concat(served.slice(first, last + 1)), false);
  const lazyAreas = new Set(cfg.lazy || []);
  const parts = [];
  const lazy = {};
  // An on-demand area may be several runs with core between them (Workload's
  // shared pieces were cut out into core in place). Its runs become ONE file,
  // in page order: it only ever runs after every core part has, so nothing
  // the runs need from the core between them is missing.
  const lazyRuns = new Map();   // area -> { n, bufs }
  let n = 0;
  for (let i = first; i <= last;) {
    const area = areas.get(entries[i]);
    if (!area) throw new Error(`index-split: ${AREAS_FILE} does not list ${entries[i]}`);
    let j = i;
    while (j + 1 <= last && areas.get(entries[j + 1]) === area) j++;
    const body = Buffer.concat(served.slice(i, j + 1));
    if (lazyAreas.has(area)) {
      if (!lazyRuns.has(area)) lazyRuns.set(area, { n: ++n, bufs: [] });
      lazyRuns.get(area).bufs.push(body);
    } else {
      parts.push(file(`sv-${String(++n).padStart(2, '0')}-${area}`, body, true));
    }
    i = j + 1;
  }
  for (const [area, run] of lazyRuns) {
    lazy[area] = file(`sv-${String(run.n).padStart(2, '0')}-${area}`, Buffer.concat(run.bufs), true);
  }
  for (const a of lazyAreas) {
    if (a === 'core') throw new Error('index-split: core can never be lazy');
    if (!lazy[a]) throw new Error(`index-split: ${CONFIG_FILE} lists lazy area "${a}", which has no fragments`);
  }

  const loader = Buffer.from(loaderSource({ full, parts, lazy, clients: cfg.clients === true, force: force === 'parts' ? 'parts' : null }));
  out.set('index.html', Buffer.concat([...served.slice(0, first), loader, ...served.slice(last + 1)]));
  return out;
}

function loaderSource({ full, parts, lazy, clients, force }) {
  return `    /* SyncView loader. Generated by scripts/index-split.js from src/index/split.json;
       plan: docs/plans/2026-09-28-load-per-tab-plan.md. Signed-in staff and client
       share links get the code in parts; everyone else (forms, signed-out visitors)
       gets the whole script as one file. Must never throw. */
    (function () {
        var FULL = ${JSON.stringify(full)};
        var PARTS = ${JSON.stringify(parts)};
        var LAZY = ${JSON.stringify(lazy)};
        var FORCE = ${JSON.stringify(force)};
        var CLIENTS = ${JSON.stringify(clients)};
        var isClient = false;
        function useParts() {
            if (FORCE) { try { var f = new URLSearchParams(self.svRoute ? self.svRoute.search() : location.search); isClient = f.has('c') || f.has('t'); } catch (e) {} return FORCE === 'parts'; }
            try {
                // Read the address the way the app does: svRoute (003, which ran
                // first) turns clean paths such as /intake or /onboarding/<id>
                // back into their query and hash form. The forms and the weekly
                // report, which never meet the staff gate or a client link, get
                // the full file even in a browser that also holds a staff sign-in.
                var r = self.svRoute;
                var q = new URLSearchParams(r ? r.search() : location.search);
                var h = String(r ? r.hash() : location.hash).replace(/^#/, '').split(/[/?]/)[0];
                if (q.has('onboarding') || q.has('onboarding_view') || q.get('intake') === '1') return false;
                if (h === 'smm-weekly-report' || h === 'smm-weekly-reports') return false;
                isClient = q.has('c') || q.has('t');
                // A per-browser way back, no deploy needed: ?split=0 sticks (this
                // browser gets the whole script as one file), ?split=1 clears it.
                // It works on a client link too.
                // Exactly one split key counts: a repeated one is left alone (the client
                // link check refuses it), so nothing here can turn a refused link into a valid one.
                var splits = q.getAll('split');
                var sp = splits.length === 1 ? splits[0] : null;
                if (sp === '0') localStorage.setItem('syncview_split_off', '1');
                else if (sp === '1') localStorage.removeItem('syncview_split_off');
                // The client link check refuses keys it does not know, so once the
                // choice is read, take ?split=0|1 out of a client link's address
                // (only those two values, nothing else in the address is touched).
                if (isClient && (sp === '0' || sp === '1')) {
                    try {
                        var kept = location.search.replace(/[?&]split=[01](?=&|$)/, '').replace(/^&/, '?');
                        history.replaceState(history.state, '', location.pathname + kept + location.hash);
                    } catch (e) {}
                }
                if (localStorage.getItem('syncview_split_off') === '1') return false;
                // A client share link gets the parts only when split.json says
                // "clients": true (the way back for clients alone is to set it false).
                if (isClient) return CLIENTS;
                return !!localStorage.getItem('syncview_staff_identity_v1');
            } catch (e) { return false; }
        }
        var list = useParts() ? PARTS : [FULL];
        self.__svLoad = { mode: list === PARTS ? 'parts' : 'full', files: list, lazy: list === PARTS ? LAZY : {}, client: list === PARTS && isClient };
        // A file of this page was missing twice (the check at the end of this script wrote that down): wait for it.
        var missed = null;
        try { missed = JSON.parse(sessionStorage.getItem('syncview_split_reload')); } catch (e) {}
        if (missed && missed.wait && list.indexOf(missed.file) >= 0 && Date.now() - missed.at < 120000) {
            // The new phone interface waits in its own way (030); the reading after that one starts the app again.
            if (self.svpEarly && self.svPhoneNew && self.svPhoneNew()) {
                missed.wait = false;
                try { sessionStorage.setItem('syncview_split_reload', JSON.stringify(missed)); } catch (e) {}
                self.svpEarly.lost(missed.file);
                return;
            }
            (${waitForParts})(list, missed);
            return;
        }
        // The desktop review list can already be loading from the head.
        // This is the first point that knows the matching script name and
        // the split choice. Download it now, leaving execution to svArea
        // after the core scripts and the usual staff checks.
        try {
            var page = document.documentElement.classList;
            var board = !isClient && page.contains('sv-kboot') && self.matchMedia('(min-width: 1024px)').matches;
            // A client link that opens on the review page needs the same script (the class is the head's, 005).
            // Not in the new phone interface: that draws the review itself, and asks for this script once it stands (470).
            if (list === PARTS && LAZY.reviewstage && (board || (isClient && page.contains('sv-rs-paint') && !page.contains('sv-phone-new')))) {
                [LAZY.reviewstage, board && LAZY.kasper].forEach(function (file) {
                    if (!file) return;
                    var review = document.createElement('link');
                    review.rel = 'preload';
                    review.as = 'script';
                    review.href = '/' + file;
                    document.head.appendChild(review);
                });
            }
        } catch (e) {}
        // The new phone interface draws every page a phone opens (002 decided before the first paint): its script travels
        // with the others, not after them. It still runs last, through svArea.
        try {
            if (list === PARTS && LAZY.phone && self.svPhoneNew && self.svPhoneNew()) {
                [LAZY.phone, document.documentElement.getAttribute('data-boot-nav') === 'kasper' && LAZY.kasper].forEach(function (file) {   // his list needs his own script too
                    if (!file) return;
                    var phone = document.createElement('link');
                    phone.rel = 'preload';
                    phone.as = 'script';
                    phone.href = '/' + file;
                    document.head.appendChild(phone);
                });
            }
        } catch (e) {}
        for (var i = 0; i < list.length; i++) document.write('<script src="/' + list[i] + '"><\\/script>');
        document.write('<script>(' + function () {
            try {
                var want = self.__svLoad.files, ran = self.__svParts || [], key = 'syncview_split_reload';
                for (var i = 0; i < want.length; i++) {
                    if (ran.indexOf(want[i]) === -1) {
                        var was = null;
                        try { was = JSON.parse(sessionStorage.getItem(key)); } catch (e) {}
                        // It was waited for, it is there, and it still did not run to its end (an old browser, an extension):
                        // the page goes on with what ran, as in every later opening of this tab. Said once in the log.
                        if (was && was.there && was.file === want[i]) {
                            if (!was.said) {
                                was.said = 1; sessionStorage.setItem(key, JSON.stringify(was));
                                self.__svPartMissed = JSON.parse(localStorage.getItem('syncview_part_missing_v1')) || { file: want[i], at: Date.now(), n: 0 };
                                self.__svPartMissed.there = 1;
                                localStorage.removeItem('syncview_part_missing_v1');
                            }
                            return;
                        }
                        // Kept for the report (120, part_missing), which leaves once the page is whole.
                        try {
                            var told = JSON.parse(localStorage.getItem('syncview_part_missing_v1')) || { file: want[i], at: Date.now(), n: 0 };
                            told.n++;
                            localStorage.setItem('syncview_part_missing_v1', JSON.stringify(told));
                        } catch (e) {}
                        // The new phone interface has drawn its first screen already: it says so there, asks for the file
                        // again, and reads the page again only when that can be had (030, svpEarly.lost).
                        // Once at once; from the second time on the next reading waits for the file (waitForParts).
                        var n = was && Date.now() - was.at < 120000 ? was.n + 1 : 1;
                        var phone = self.svpEarly && self.svPhoneNew && self.svPhoneNew();
                        try { sessionStorage.setItem(key, JSON.stringify({ n: n, file: want[i], wait: phone ? n === 1 : n > 1, at: Date.now() })); } catch (e) { if (!phone) return; }
                        if (phone) { self.svpEarly.lost(want[i]); return; }
                        location.reload();
                        return;
                    }
                }
                sessionStorage.removeItem(key);
                self.__svPartMissed = JSON.parse(localStorage.getItem('syncview_part_missing_v1'));
                localStorage.removeItem('syncview_part_missing_v1');
            } catch (e) {}
        } + ')();<\\/script>');
    })();
`;
}

/*
 * A PAGE THAT WAITS FOR ITS FILES. Written into the page as it stands here (toString), so it may use nothing from this
 * file. No script of the app has started: what is on screen is the page's first markup, its grey shape.
 */
function waitForParts(files, missed) {
  var KEY = 'syncview_split_reload', PAUSES = [2, 5, 10, 20], tries = 0, due = 0, asking = false, over = false, note = null;
  clearTimeout(self.__svKHoldT);      // the review's grey shape (030) would be taken away after 12 seconds
  function say(words, button) {
    if (!note) { note = document.createElement('div'); note.setAttribute('role', 'status'); document.body.appendChild(note); }
    note.className = 'sv-toast show';
    note.innerHTML = '<span class="sv-toast-msg">' + words + '</span>' + (button ? '<button type="button" class="sv-toast-action">Try again</button>' : '');
    if (button) note.querySelector('button').onclick = function () { location.reload(); };
  }
  function stop() {
    over = true;
    // A new reading, by the button or by hand, starts from the beginning.
    try { sessionStorage.removeItem(KEY); } catch (e) {}
    try { var told = JSON.parse(localStorage.getItem('syncview_part_missing_v1')); told.gave = 1; localStorage.setItem('syncview_part_missing_v1', JSON.stringify(told)); } catch (e) {}
    say('This page could not be loaded.', true);
  }
  function later() {
    if (tries >= PAUSES.length) return stop();
    if (tries === 2) say('One moment, this takes a little longer.');
    due = setTimeout(ask, PAUSES[tries++] * 1000);
  }
  function ask() {
    if (asking || over) return;
    asking = true;
    var cut = new AbortController(), t = setTimeout(function () { cut.abort(); }, 30000);
    Promise.all(files.map(function (f) {
      return fetch('/' + f, { signal: cut.signal }).then(function (a) { return a.ok ? a.arrayBuffer().then(function () { return true; }) : false; }).catch(function () { return false; });
    })).then(function (got) {
      clearTimeout(t); asking = false;
      if (got.indexOf(false) >= 0) return later();
      try { sessionStorage.setItem(KEY, JSON.stringify({ n: missed.n, file: missed.file, wait: false, there: 1, at: Date.now() })); } catch (e) { return stop(); }
      location.reload();
    });
  }
  if (missed.n > 4) return stop();
  addEventListener('online', function () { if (over) return; clearTimeout(due); tries = 0; ask(); });
  later();
}

/*
 * THE NEW PHONE INTERFACE'S FIRST FILE (002-phone-switch.html.part).
 *
 * Its styles and its first script have to be there before the first paint, but only on a phone that has it. So a split
 * build takes them out of the page into js/sv-phone-start-<hash>.js: every *-phone-*.css.part, and what stands between
 * the "phone-start" comments of the page. The page names the file in one slot; 002 asks for it when its switch says
 * yes, and nobody else downloads it. A build in one file (split.json off) keeps everything in the page, where it works
 * the same.
 */
const PHONE_SLOT = '%SV_PHONE_START%';

/*
 * THE STYLES, SHRUNK THE CAREFUL WAY ("minify": true, a split build only).
 *
 * A quarter of the page a browser downloads was the comments and the indentation of the styles. They are left out here,
 * and nothing else: no rule is rewritten, joined or put in another order. A quoted text and an address in url() stay
 * letter for letter. A comment that stands between two words without a space keeps its place as an empty one, because
 * there it is what keeps the two words apart.
 */
function squeezeStyles(css) {
  const whole = /"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|url\(\s*[^"'\s)][^)]*\)|\/\*[\s\S]*?\*\/|[ \t]*\r?\n\s*/gi;
  const kept = css.replace(whole, (t, at) => {
    if (/^\s/.test(t)) return '\n';
    if (!t.startsWith('/*')) return t;
    const before = css[at - 1], after = css[at + t.length];
    return [before, after].some((c) => c === undefined || /[\s{};,]/.test(c)) ? '' : '/**/';
  });
  return kept.replace(/^\n+/, '\n').replace(whole, (t) => (/^\s/.test(t) ? '\n' : t));     // the empty lines the comments left
}

function phoneStart(outputs, entries, bufs, minify) {
  let page = outputs.get('index.html').toString('utf8');
  const css = [];
  entries.forEach((e, i) => {
    const phone = /-phone-.*\.css\.part$/.test(e);
    if (!phone && !(minify && e.endsWith('.css.part'))) return;
    const part = bufs[i].toString('utf8'), small = minify ? squeezeStyles(part) : part;
    if (page.split(part).length !== 2) throw new Error(`index-split: the page does not hold the styles of ${e} once`);
    page = page.replace(part, () => (phone ? '' : small));
    if (phone) css.push(small);
  });
  const code = [];
  page = page.replace(/[ \t]*\/\* phone-start \*\/\n([\s\S]*?)[ \t]*\/\* \/phone-start \*\/\n/g, (all, body) => { code.push(body); return ''; });
  if (!css.length || !code.length || page.includes('phone-start */') || page.split(PHONE_SLOT).length !== 2) throw new Error('index-split: the phone interface\'s styles, its "phone-start" comments or its one slot are missing');
  let body = Buffer.from(`(function () { var css = document.createElement('style'); css.textContent = ${JSON.stringify(css.join(''))}; document.currentScript.after(css); })();\n${code.join('')}`);
  if (minify) body = minifyScript(body);
  const name = `${JS_DIR}/sv-phone-start-${hash(body)}.js`;
  body = Buffer.concat([body, Buffer.from(`\n;(self.__svParts || (self.__svParts = [])).push(${JSON.stringify(name)});\n`)]);     // its last line, as in every script file: a later publish knows it is whole by it (pages-keep-files.js)
  return new Map([...outputs, ['index.html', Buffer.from(page.replace(PHONE_SLOT, name))], [name, body]]);
}

/*
 * THE BUILD'S OWN NAME (OPEN_REPAIRS 813).
 *
 * The page's update check (350-footer.html.part) holds one slot. The build (scripts/build-index.js) writes the
 * page's own name into it and writes the same name to version.json, published beside the page. A tab left open
 * compares the two, so it can tell that a newer build is out on a host that sends neither an ETag nor a
 * Last-Modified on the page (Cloudflare Pages, the host since 9 Dec 2026; until this the "new version" reminder
 * had nothing to compare there and was silent).
 *
 * The name is the first 16 hex digits of the SHA-256 of the page as built, before the name is written in. The
 * page names every script file it loads by that file's own hash, so any change to the page or to a script
 * changes the name, and two builds of the same source get the same name. A page that does not hold the slot
 * exactly once is refused: a build that quietly named nothing is how the reminder would go silent again.
 */
const BUILD_SLOT = '%SV_BUILD%';
const VERSION_FILE = 'version.json';
function stampBuild(page) {
  const slot = Buffer.from(BUILD_SLOT);
  const at = page.indexOf(slot);
  if (at < 0) throw new Error(`index-split: the page has no ${BUILD_SLOT} slot (the update check in 350-footer.html.part holds it)`);
  if (page.indexOf(slot, at + 1) >= 0) throw new Error(`index-split: the page holds the ${BUILD_SLOT} slot more than once`);
  const name = crypto.createHash('sha256').update(page).digest('hex').slice(0, 16);
  return {
    name,
    page: Buffer.concat([page.subarray(0, at), Buffer.from(name), page.subarray(at + slot.length)]),
    json: Buffer.from(JSON.stringify({ build: name }) + '\n'),
  };
}

module.exports = { CONFIG_FILE, JS_DIR, BUILD_SLOT, VERSION_FILE, readSplitConfig, buildOutputs, phoneStart, squeezeStyles, stampBuild };

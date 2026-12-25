'use strict';
/*
 * pages-keep-files.js -- before a publish, puts the script files of the releases people may still have open back into
 * the site folder. Used by scripts/cloudflare-site-deploy.js, for the live site only.
 *
 * WHY. Every js/sv-* name (scripts, and a style file if the page has one) carries a hash of its contents, so a page
 * asks for exactly the files it was built with. A build writes only its own files, and Cloudflare Pages answers 404 for
 * whatever the newest upload does not hold. But an older page is still around: for up to half a minute after a publish
 * some servers still hand it out, and an open tab loads parts of the app later. Both then missed their scripts
 * (24 Dec 2026).
 *
 * WHICH. Every release that was live in the last KEEP_HOURS, read from its own permanent address
 * (https://<id>.<project>.pages.dev). Nothing is remembered between publishes, so a publish that kept too little is
 * made good by the next one. sv-full (the whole script in one file, 9 MB) is only asked for while a page is being
 * read, so it is kept for the release being replaced and for those of the last FULL_MINUTES.
 *
 * WHEN IT CANNOT. If the release being replaced cannot be read, the publish stops before anything is uploaded: the
 * site stays as it was, run it again. An older release that cannot be read is a WARN line.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const KEEP_HOURS = 48;
const FULL_MINUTES = 60;
const MAX_RELEASES = 60;
const PAGES_TO_READ = 6; // 25 releases a page
const AT_ONCE = 6;
const NAMED = /js\/sv-[a-z0-9-]+-[0-9a-f]{12}\.(?:js|css)/g;
const isFull = file => /^js\/sv-full-/.test(file);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// The releases to read, the one that is live now first. `releases` is Cloudflare's list, newest first. A release was
// live until the next one was published, so the one published just before the window still counts.
function pickReleases(releases, liveId, now) {
  const usable = releases.filter(d => d.environment === 'production' && !d.is_skipped && d.latest_stage && d.latest_stage.status === 'success');
  const since = now - KEEP_HOURS * 3600e3;
  const recent = usable.filter((d, i) => i === 0 || Date.parse(usable[i - 1].created_on) >= since);
  const live = usable.find(d => d.id === liveId);
  const picked = live ? [live, ...recent.filter(d => d !== live)] : recent;
  return picked.slice(0, MAX_RELEASES).map(d => ({
    id: d.id, url: d.url, live: d.id === liveId,
    full: d.id === liveId || Date.parse(d.created_on) >= now - FULL_MINUTES * 60e3,
  }));
}

// A file is named after its contents. index-split.js then adds one last line to a script, saying the name; a style file
// is hashed whole.
function isWhole(file, bytes) {
  const hash = /-([0-9a-f]{12})\.(js|css)$/.exec(file);
  const sha = body => crypto.createHash('sha256').update(body).digest('hex').slice(0, 12);
  if (!hash) return false;
  if (hash[2] === 'css') return sha(bytes) === hash[1];
  const mark = Buffer.from(`\n;(self.__svParts || (self.__svParts = [])).push(${JSON.stringify(file)});\n`);
  const body = bytes.subarray(0, Math.max(0, bytes.length - mark.length));
  return bytes.subarray(body.length).equals(mark) && sha(body) === hash[1];
}

async function keepFiles({ dir, listReleases, liveId, fetchImpl = fetch, wait = sleep, now = Date.now(), log = console.log }) {
  const releases = [];
  for (let page = 1; page <= PAGES_TO_READ; page++) {
    const part = await listReleases(page);
    releases.push(...part);
    if (part.length < 25) break;
  }
  const picked = pickReleases(releases, liveId, now);
  if (!picked.length) { log('No earlier release: no older files to keep.'); return { kept: [], missed: [] }; }
  if (!picked[0].live) throw new Error('the live release is not in the list of releases, so its files cannot be kept');

  const get = async url => {
    let why;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const r = await fetchImpl(url, { cache: 'no-store' });
        if (r.status === 200) return Buffer.from(await r.arrayBuffer());
        why = `answered ${r.status}`;
      } catch (e) { why = String((e && e.message) || e); }
      if (attempt < 3) await wait(attempt * 2000);
    }
    throw new Error(`${url} ${why}`);
  };
  const missed = [];
  const orMiss = (release, error) => {
    if (release.live) throw new Error(`the files of the live release could not be read, so nothing was published: ${error.message}`);
    missed.push(error.message);
    log(`WARN: not kept: ${error.message}`);
  };
  const each = async (items, work) => {
    const queue = [...items];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (queue.length) await work(queue.shift()); }));
  };

  const named = new Map(); // release -> the script files its page names
  await each(picked, async release => {
    try {
      const files = [...new Set((await get(`${release.url}/`)).toString('utf8').match(NAMED) || [])];
      if (!files.length) throw new Error(`${release.url}/ names no script or style file`);
      named.set(release, files);
    } catch (e) { orMiss(release, e); }
  });
  const wanted = new Map(); // file -> a release that has it; the live one wins
  for (const release of picked) {
    for (const file of named.get(release) || []) {
      if ((!isFull(file) || release.full) && !wanted.has(file) && !fs.existsSync(path.join(dir, file))) wanted.set(file, release);
    }
  }
  const kept = [];
  let size = 0;
  await each(wanted, async ([file, release]) => {
    try {
      const bytes = await get(`${release.url}/${file}`);
      if (!isWhole(file, bytes)) throw new Error(`${release.url}/${file} is not the file its name says`);
      fs.writeFileSync(path.join(dir, file), bytes);
      kept.push(file);
      size += bytes.length;
    } catch (e) { orMiss(release, e); }
  });
  log(`Kept ${kept.length} file(s), ${(size / 1e6).toFixed(1)} MB, of ${named.size} earlier release(s), so a page opened before this publish still finds its own.`);
  return { kept: kept.sort(), missed };
}

module.exports = { KEEP_HOURS, FULL_MINUTES, MAX_RELEASES, pickReleases, isWhole, keepFiles };

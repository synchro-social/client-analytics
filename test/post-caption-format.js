'use strict';
// A caption reaches Post For Me with the exact lines and spaces the manager typed (the owner, 19 Nov; OPEN_REPAIRS
// 731). The pure builders of tiktok-upload and instagram-upload, no network:
//   1. blank lines, two blank lines in a row, two spaces, a space at the end of a line, a tab, a many-part emoji
//      and a line holding only the invisible U+2800 leave unchanged, in the queue row and in the request, for a
//      TikTok video, a TikTok photo carousel, an Instagram Reel and an Instagram carousel;
//   2. Windows line endings (CRLF, or a lone CR) never leave: each becomes one line break, so a caption that
//      arrives from outside the page's own boxes cannot post with doubled or missing breaks;
//   3. the length limit counts the caption as it will be sent.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
let checks = 0;
const eq = (a, b, m) => { assert.equal(a, b, m); checks++; };
const ok = (c, m) => { assert.ok(c, m); checks++; };

const CAPTION = [
  'First line  with two spaces ✨',
  '',
  'Second paragraph, a space at the end ',
  '',
  '',
  'After two blank lines \u{1F469}‍\u{1F469}‍\u{1F467} #fixture',
  '⠀',
  'Last line\twith a tab',
].join('\n');
const CRLF = CAPTION.replace(/\n/g, '\r\n');
const CR = CAPTION.replace(/\n/g, '\r');

(async () => {
  const Q = await import(pathToFileURL(path.join(ROOT, 'supabase/functions/_shared/tiktok-queue.mjs')).href);
  const L = await import(pathToFileURL(path.join(ROOT, 'supabase/functions/instagram-upload/logic.mjs')).href);
  const NOW = Date.parse('2026-11-19T12:00:00.000Z');
  const photos = ['https://data.postforme.dev/a.jpg', 'https://data.postforme.dev/b.jpg', 'https://data.postforme.dev/c.jpg'];
  const shapes = {
    'TikTok video': (title) => Q.buildCreate({ clientName: 'Fixture Client A', socialAccountId: 'spc_fixtureTikTok0001', title, mediaUrl: 'https://data.postforme.dev/x.mp4', idempotencyKey: 'k1' }, NOW, 'smm'),
    'TikTok photo carousel': (title) => Q.buildCreate({ clientName: 'Fixture Client A', socialAccountId: 'spc_fixtureTikTok0001', title, mediaUrls: photos, idempotencyKey: 'k2' }, NOW, 'smm'),
    'Instagram Reel': (title) => L.buildCreate({ clientName: 'Fixture Client A', socialAccountId: 'spc_fixtureInstagram01', title, mediaUrl: 'https://data.postforme.dev/x.mp4', idempotencyKey: 'k3' }, NOW, 'smm'),
    'Instagram carousel': (title) => L.buildCreate({ clientName: 'Fixture Client A', socialAccountId: 'spc_fixtureInstagram01', title, kind: 'carousel', mediaUrls: photos, idempotencyKey: 'k4' }, NOW, 'smm'),
  };
  for (const [name, build] of Object.entries(shapes)) {
    // 1. exact
    const plain = build(CAPTION);
    ok(plain.ok, name + ': built (' + plain.error + ')');
    eq(plain.postBody.caption, CAPTION, name + ': the request carries the caption exactly');
    eq(plain.row.title, CAPTION, name + ': the queue row keeps the caption exactly');
    // 2. Windows line endings
    for (const [label, text] of [['CRLF', CRLF], ['a lone CR', CR]]) {
      const out = build(text);
      ok(out.ok, name + ', ' + label + ': built');
      eq(out.postBody.caption, CAPTION, name + ', ' + label + ': one line break each, nothing else changed');
      ok(!/\r/.test(JSON.stringify(out.postBody)) && !/\r/.test(out.row.title), name + ', ' + label + ': no carriage return leaves');
    }
  }
  // 3. the limit counts what is sent: 2,000 short lines are 3,999 characters with LF and 5,999 with CRLF.
  const many = Array.from({ length: 2000 }, () => 'a').join('\r\n');
  const long = shapes['TikTok video'](many);
  ok(long.ok, 'a CRLF caption that fits once its line endings are single is accepted (' + long.error + ')');
  eq(long.postBody.caption.length, 3999, 'and is sent at its real length');
  console.log(`post-caption-format: ${checks} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
